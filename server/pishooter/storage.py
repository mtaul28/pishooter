"""JSON file storage in the data directory (default ~/.pishooter)."""

import json
import os
import tempfile
import threading
from pathlib import Path

DEFAULT_CONFIG = {
    "input": {
        "type": "serial",        # serial | ble | none
        "port": "auto",          # 'auto' or a device path like /dev/ttyACM0
        "baud": 115200,
        "ble_name": "GRANBOARD",
    },
    "gpio": {
        "enabled": False,
        # BCM pin numbers -> action. Buttons wire between the pin and GND.
        # G3-style panel: UP, DOWN and a multifunction SELECT (tap = select/player change,
        # hold = back/game menu), plus an optional bounce-out/undo button.
        "pins": {"up": 17, "down": 27, "select": 22, "undo": 23},
    },
    "ui": {},
}


def _merge(base, extra):
    out = dict(base)
    for k, v in (extra or {}).items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


class Storage:
    def __init__(self, data_dir):
        self.dir = Path(data_dir).expanduser()
        self.dir.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()

    def _path(self, name):
        return self.dir / name

    def _read(self, name, default):
        p = self._path(name)
        try:
            with p.open("r", encoding="utf-8") as f:
                return json.load(f)
        except FileNotFoundError:
            return default
        except (OSError, ValueError):
            # Corrupt file (e.g. power loss mid-write on an older version): keep a copy, start fresh.
            try:
                p.rename(p.with_suffix(p.suffix + ".bad"))
            except OSError:
                pass
            return default

    def _write(self, name, data):
        # Atomic write so a power cut can't leave a half-written file.
        with self._lock:
            fd, tmp = tempfile.mkstemp(dir=str(self.dir), prefix=".tmp-")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=1)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp, self._path(name))
            finally:
                if os.path.exists(tmp):
                    os.unlink(tmp)

    # ---- config ---------------------------------------------------------------------
    def config(self):
        return _merge(DEFAULT_CONFIG, self._read("config.json", {}))

    def update_config(self, patch):
        cfg = self.config()
        for key in ("input", "gpio"):
            if key in patch and isinstance(patch[key], dict):
                cfg[key] = _merge(cfg[key], patch[key])
        if "ui" in patch and isinstance(patch["ui"], dict):
            cfg["ui"] = patch["ui"]
        self._write("config.json", cfg)
        return cfg

    # ---- mapping: raw contact id -> segment code ----------------------------------------
    def mapping(self):
        return self._read("mapping.json", {})

    def set_mapping(self, m):
        clean = {str(k): str(v) for k, v in (m or {}).items()}
        self._write("mapping.json", clean)
        return clean

    # ---- players ------------------------------------------------------------------------------
    def players(self):
        return self._read("players.json", [])

    def set_players(self, players):
        self._write("players.json", players if isinstance(players, list) else [])

    # ---- history (JSON lines, append only) ----------------------------------------------------
    MAX_HISTORY_BYTES = 8 * 1024 * 1024
    KEEP_HISTORY = 5000

    def add_history(self, rec):
        line = json.dumps(rec, separators=(",", ":"))
        p = self._path("history.jsonl")
        with self._lock:
            with p.open("a", encoding="utf-8") as f:
                f.write(line + "\n")
                f.flush()
                os.fsync(f.fileno())
            too_big = p.stat().st_size > self.MAX_HISTORY_BYTES
        if too_big:
            # Keep the most recent games so the SD card can't fill up.
            self._write_lines("history.jsonl", self.history(self.KEEP_HISTORY))

    def _write_lines(self, name, records):
        with self._lock:
            fd, tmp = tempfile.mkstemp(dir=str(self.dir), prefix=".tmp-")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    for r in records:
                        f.write(json.dumps(r, separators=(",", ":")) + "\n")
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp, self._path(name))
            finally:
                if os.path.exists(tmp):
                    os.unlink(tmp)

    def history(self, limit=1000):
        p = self._path("history.jsonl")
        if not p.exists():
            return []
        out = []
        with p.open("r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if not line:
                    continue
                try:
                    out.append(json.loads(line))
                except ValueError:
                    continue
        return out[-limit:] if limit else out
