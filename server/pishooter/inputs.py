"""Hardware inputs: USB serial controller, Bluetooth board, Pi GPIO buttons.

Every backend reports events through one callback, always on the asyncio loop:
    {"kind": "raw", "raw": "3-12"}      a segment contact (mapped to a score by calibration)
    {"kind": "button", "name": "next"}  a physical button
    {"kind": "miss"}                    the miss/bounce sensor fired

Serial line protocol (see firmware/pishooter_matrix):
    H <a> <b>   contact between matrix lines a and b      -> raw "a-b"
    B <name>    button pressed                           -> button
    M           miss sensor                              -> miss
    READY ...   banner, # ... comment                     -> ignored
Any other line is treated as an opaque raw id, so other boards/firmware can be
used by simply printing one line per hit.
"""

import asyncio
import logging
import sys
import threading
import time

log = logging.getLogger("pishooter.inputs")

# USB vendor ids of common microcontroller boards / USB-serial chips.
KNOWN_VIDS = {
    0x2E8A,  # Raspberry Pi (Pico / RP2040)
    0x2341,  # Arduino
    0x2A03,  # Arduino.org
    0x1B4F,  # SparkFun
    0x239A,  # Adafruit
    0x1A86,  # CH340
    0x0403,  # FTDI
    0x10C4,  # CP210x
    0x303A,  # Espressif
}


def list_serial_ports():
    try:
        from serial.tools import list_ports
    except ImportError:
        return []
    out = []
    for p in list_ports.comports():
        if "Bluetooth" in (p.device or "") or "debug-console" in (p.device or ""):
            continue
        out.append({"device": p.device, "description": p.description or "", "vid": p.vid, "pid": p.pid})
    return out


def find_controller_port():
    ports = list_serial_ports()
    for p in ports:
        if p["vid"] in KNOWN_VIDS:
            return p["device"]
    for p in ports:
        d = p["device"]
        if any(k in d for k in ("ttyACM", "ttyUSB", "usbmodem", "usbserial", "COM")):
            return d
    return None


def parse_line(line):
    """Turn one serial line into an event dict (or None)."""
    line = line.strip()
    if not line or line.startswith("#") or line.upper().startswith("READY"):
        return None
    parts = line.replace(":", " ").replace(",", " ").split()
    tag = parts[0].upper()
    if tag == "H" and len(parts) >= 3:
        return {"kind": "raw", "raw": f"{parts[1]}-{parts[2]}"}
    if tag == "B" and len(parts) >= 2:
        return {"kind": "button", "name": parts[1].lower()}
    if tag == "M" and len(parts) == 1:
        return {"kind": "miss"}
    return {"kind": "raw", "raw": line}


class InputManager:
    def __init__(self, loop, on_event, on_status):
        self.loop = loop
        self._on_event = on_event
        self._on_status = on_status
        self.status = {"type": "none", "state": "disabled", "detail": ""}
        self._stop = threading.Event()
        self._thread = None
        self._task = None
        self._buttons = []
        self._last_raw = (None, 0.0)

    # ---- plumbing ---------------------------------------------------------------------
    def _emit(self, ev):
        """Thread-safe: deliver an event on the asyncio loop."""
        if ev.get("kind") == "raw":
            ev["raw"] = ev["raw"][:64]
            raw, t = self._last_raw
            now = time.monotonic()
            # Drop duplicate reports of one physical hit (some boards repeat notifications).
            if ev["raw"] == raw and now - t < 0.08:
                return
            self._last_raw = (ev["raw"], now)
        self.loop.call_soon_threadsafe(self._on_event, ev)

    def _set_status(self, state, detail=""):
        st = {"type": self.status.get("type", "none"), "state": state, "detail": detail}
        if st != self.status:
            self.status = st
            log.info("input %s: %s %s", st["type"], state, detail)
            self.loop.call_soon_threadsafe(self._on_status, dict(st))

    def inject(self, raw):
        """Simulate a raw contact (used for testing without hardware)."""
        self._emit({"kind": "raw", "raw": str(raw)})

    # ---- lifecycle -----------------------------------------------------------------------
    def start(self, config):
        inp = config.get("input", {})
        kind = inp.get("type", "serial")
        self.status = {"type": kind, "state": "starting", "detail": ""}
        self._stop = threading.Event()
        if kind == "serial":
            self._thread = threading.Thread(target=self._serial_loop, args=(dict(inp), self._stop), daemon=True)
            self._thread.start()
        elif kind == "ble":
            self._task = self.loop.create_task(self._ble_loop(dict(inp)))
        else:
            self._set_status("disabled", "")
        self._start_gpio(config.get("gpio", {}))

    async def stop(self):
        self._stop.set()
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None
        if self._thread:
            await self.loop.run_in_executor(None, self._thread.join, 3)
            self._thread = None
        for b in self._buttons:
            try:
                b.close()
            except Exception:
                pass
        self._buttons = []

    async def restart(self, config):
        await self.stop()
        self.start(config)

    # ---- USB serial controller ---------------------------------------------------------------
    def _serial_loop(self, cfg, stop):
        try:
            import serial
        except ImportError:
            self._set_status("error", "pyserial not installed")
            return
        try:
            baud = int(cfg.get("baud") or 115200)
        except (TypeError, ValueError):
            baud = 115200
        while not stop.is_set():
            try:
                self._serial_session(serial, cfg, baud, stop)
            except Exception as e:  # never let the reader thread die
                log.exception("serial reader crashed")
                self._set_status("error", f"serial: {e}")
                stop.wait(2)

    def _serial_session(self, serial, cfg, baud, stop):
        while not stop.is_set():
            port = cfg.get("port") or "auto"
            if port == "auto":
                port = find_controller_port()
            if not port:
                self._set_status("searching", "No USB controller found")
                stop.wait(2)
                continue
            try:
                with serial.Serial(port, baud, timeout=0.5) as ser:
                    self._set_status("connected", port)
                    while not stop.is_set():
                        line = ser.readline(512)  # bounded: a faulty device can't exhaust memory
                        if not line:
                            continue
                        text = line.decode("utf-8", errors="ignore").strip()
                        if text.upper().startswith("READY"):
                            self._set_status("connected", f"{port} · {text[5:].strip() or 'ready'}")
                            continue
                        ev = parse_line(text)
                        if ev:
                            self._emit(ev)
            except (serial.SerialException, OSError, ValueError) as e:
                self._set_status("error", f"{port}: {e}")
                stop.wait(2)

    # ---- Bluetooth LE board (e.g. Granboard) ------------------------------------------------------
    async def _ble_loop(self, cfg):
        try:
            from bleak import BleakClient, BleakScanner
        except ImportError:
            self._set_status("error", "Bluetooth needs 'bleak' (pip install bleak)")
            return
        want = (cfg.get("ble_name") or "").upper()

        def match(dev, adv):
            name = (dev.name or getattr(adv, "local_name", None) or "").upper()
            return bool(name) and want in name

        while True:
            try:
                self._set_status("searching", f"Scanning for Bluetooth board {want}".strip())
                dev = await BleakScanner.find_device_by_filter(match, timeout=10.0)
                if not dev:
                    continue
                gone = asyncio.Event()
                async with BleakClient(dev, disconnected_callback=lambda _c: gone.set()) as client:
                    count = 0
                    for svc in client.services:
                        for ch in svc.characteristics:
                            if "notify" in ch.properties:
                                await client.start_notify(ch, self._ble_data)
                                count += 1
                    self._set_status("connected", f"{dev.name} (Bluetooth, {count} channels)")
                    await gone.wait()
            except asyncio.CancelledError:
                raise
            except Exception as e:  # bleak raises many platform-specific errors
                self._set_status("error", f"Bluetooth: {e}")
                await asyncio.sleep(3)

    def _ble_data(self, _sender, data):
        b = bytes(data)
        text = b.decode("ascii", errors="ignore").strip().strip("\x00")
        raw = text if text and text.isprintable() else b.hex()
        if raw:
            self._emit({"kind": "raw", "raw": raw})

    # ---- Raspberry Pi GPIO buttons ----------------------------------------------------------------
    def _start_gpio(self, gcfg):
        if not gcfg or not gcfg.get("enabled"):
            return
        if not sys.platform.startswith("linux"):
            log.warning("GPIO buttons are only available on the Raspberry Pi")
            return
        try:
            from gpiozero import Button
        except ImportError:
            log.warning("gpiozero not available; GPIO buttons disabled")
            return
        for name, pin in (gcfg.get("pins") or {}).items():
            try:
                if name == "select":
                    # Multifunction SELECT: tap = "select" (on release), hold = "select_hold".
                    b = Button(int(pin), pull_up=True, bounce_time=0.03, hold_time=0.7)
                    state = {"held": False}

                    def on_press(state=state):
                        state["held"] = False

                    def on_hold(state=state):
                        state["held"] = True
                        self._emit({"kind": "button", "name": "select_hold"})

                    def on_release(state=state):
                        if not state["held"]:
                            self._emit({"kind": "button", "name": "select"})

                    b.when_pressed, b.when_held, b.when_released = on_press, on_hold, on_release
                else:
                    b = Button(int(pin), pull_up=True, bounce_time=0.03)
                    b.when_pressed = lambda n=name: self._emit({"kind": "button", "name": n})
                self._buttons.append(b)
            except Exception as e:
                log.warning("GPIO %s on pin %s failed: %s", name, pin, e)
