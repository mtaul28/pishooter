# PiShooter hardware build guide

PiShooter reads a real soft-tip dartboard through a small microcontroller, the way
commercial machines such as the Arachnid Bullshooter do internally. There are
two ways to connect a board:

| | **A. Converted soft-tip board** (recommended) | **B. Granboard over Bluetooth** (experimental) |
|---|---|---|
| Cost | ~$40–80 for a donor board + $5 for a Pico | ~$150+ |
| Soldering | A few wires | None |
| Latency | ~2 ms, wired | Bluetooth, depends on the board |
| Buttons and miss sensor | Wire as many as you like | The board's own button |

---

## A. Converting an off-the-shelf electronic dartboard

### Parts list

| Part | Notes |
|---|---|
| Raspberry Pi 4 (2 GB+) or Pi 5 | A Pi 3B+ works but menus are slower. Use the official power supply. |
| microSD card, 16 GB+ | Raspberry Pi OS **with desktop** (Bookworm or newer, 64-bit). |
| Monitor or TV (HDMI) + cable | Pi 4/5 need micro-HDMI. Any resolution works; 1080p looks best. |
| Speakers | HDMI audio from the TV, or USB/3.5 mm speakers. |
| **Donor soft-tip dartboard** | Any 15.5″ regulation soft-tip board with a membrane, e.g. Arachnid CricketPro, Viper, WIN.MAX, or GLD/Fat Cat. Cheap boards work fine: we only use the target and membrane. |
| **Raspberry Pi Pico** (or Pico 2 / Pico H) | About $4–5. An Arduino Mega, Uno/Nano or Pro Micro also works, see the pin tables in the firmware. |
| Micro-USB cable | Pico to Pi. It carries power and data. |
| Ribbon breakout | Two FFC/FPC connectors or breakouts matching the membrane tails. You can also re-use the board's original connectors, see step 3. |
| Jumper wires, perfboard | |
| 3 arcade buttons (+1 optional) | UP, DOWN and SELECT / PLAYER CHANGE, like a G3. Optionally add UNDO (bounce-out). |
| Optional: SW-420 vibration sensor module | Mounted on the catch ring, it counts darts that miss the board. |
| Optional: USB numeric keypad | A cheap, complete controller (see *Controls* in the README). |

### 1. How the board works

Behind the plastic segments is a **membrane switch matrix**: two thin plastic
sheets printed with conductive traces. Each segment sits over one crossing of a
trace from sheet A and a trace from sheet B. When a dart pushes the segment in,
those two traces touch for a few milliseconds.

The sheets end in **two ribbon tails** that plug into the board's circuit board.
Typical boards have 7–8 lines on one tail and 9–12 on the other, 16–20 lines in
total. The PiShooter firmware scans **every pair of lines**, so:

* you don't need to know which tail is rows and which is columns
* the wiring order doesn't matter
* no resistors or diodes are needed, because the Pico's internal pull-ups do the work.

The calibration wizard later learns which pair is which segment.

### 2. Open the board

1. Remove the batteries or unplug the power adapter.
2. Unscrew the back and lift out the circuit board (PCB). Keep the membrane and target assembly intact.
3. Find the two ribbon tails plugged into the PCB. **Count the lines on each tail.** Write down the total.

> If the total is more than 20, use the extra Pico pins (GP20–22 and GP26–28) for
> the matrix and wire buttons to the Pi's GPIO instead, or use an Arduino Mega.

### 3. Connect the ribbon tails

Choose the option that suits your tools:

* **Option 1: re-use the original connectors (easiest).** Desolder the two ribbon
  connectors from the original PCB and solder them onto perfboard. Solder a wire from
  each connector pin to the Pico. The original electronics must be **removed or
  isolated**. Don't leave the old chip connected to the lines.
* **Option 2: breakout boards.** Buy FFC/FPC breakout boards with the same pin count
  and pitch as the tails (usually 2.54 mm; measure yours). Plug the tails in and wire
  the breakout pins to the Pico.
* **Option 3: cut the original PCB.** Cut the traces between the connectors and the
  old chip, then solder wires to the connector pins.

Handle the membrane tails gently. The printed carbon contacts crack if they're folded sharply.

### 4. Wire the Pico

Default pins (edit `firmware/pishooter_matrix/pishooter_matrix.ino` to change):

| Pico pin | Use |
|---|---|
| GP0 – GP19 | Matrix lines 0–19. Connect **every** ribbon line to one of these, in any order. Leave any extra pins unconnected. |
| GP20 | Button **UP** (other leg to GND) |
| GP21 | Button **DOWN** (other leg to GND) |
| GP22 | Button **SELECT / PLAYER CHANGE**, multifunction: tap = select, hold ≥ 0.7 s = back / game menu |
| GP26 | Optional button **UNDO / BOUNCE-OUT** (other leg to GND) |
| GP27 | Optional SW-420 vibration sensor `DO` pin (sensor VCC → 3V3, GND → GND). Off in the firmware until you set `MISS_PIN = 27`, see step 8. |

```
 Dartboard membrane                 Raspberry Pi Pico              Raspberry Pi
 ┌──────────────┐  tail A (7-8)   ┌──────────────────┐   USB      ┌──────────┐
 │  segments =  │════════════════▶│ GP0 … GP7        │═══════════▶│ USB port │
 │  switches at │  tail B (9-12)  │ GP8 … GP19       │            └──────────┘
 │  A × B cross │════════════════▶│                  │
 └──────────────┘                 │ GP20-22,26 ◀─ UP/DOWN/SELECT/UNDO ─ GND
                                  │ GP27 ◀─ vibration sensor (optional)
                                  └──────────────────┘
```

### 5. Flash the firmware

1. Install the [Arduino IDE](https://www.arduino.cc/en/software).
2. Add the Pico core. Under **File → Preferences → Additional boards manager URLs**, add
   `https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json`,
   then install **Raspberry Pi Pico/RP2040/RP2350** from the Boards Manager.
3. Open `firmware/pishooter_matrix/pishooter_matrix.ino`.
4. Select **Tools → Board → Raspberry Pi Pico** (or Pico 2).
5. Hold **BOOTSEL** while you plug the Pico in (first time only), then click **Upload**.
6. Open **Serial Monitor** at 115200 baud. You should see `READY pishooter-matrix 1.2 20`.
   Press a segment with a dart tip and you'll see a line such as `H 3 12`.

If nothing appears when you press segments, check the ribbon connection first.

### 6. Connect to the Pi and calibrate

1. Plug the Pico into the Pi with USB.
2. In PiShooter, go to **Settings → Board connection → USB (PiShooter controller)**. The status pill in the corner should turn green.
3. **Settings → Calibrate board**. The wizard highlights each of the 82 segments in turn
   (double, outer single, triple, inner single, clockwise from 20, then both bulls).
   Press each one firmly with a dart tip.
   * On many boards the inner and outer single of a number share one contact. The wizard detects this and stores a plain "single".
   * If a contact is already used by a *different* segment, you'll see a warning. Usually the dart hit the wrong segment. Press again, or choose **Assign anyway**.
   * **Skip** and **Back** let you fix mistakes. Nothing is stored until you press **Save**.
4. **Settings → Test board**: throw a few darts and check each one shows the right segment.

If the board has its own buttons, they are usually on the same membrane. Use
**Settings → Learn board buttons** to map them to UP, DOWN, SELECT, MENU and UNDO.
Board buttons report a single contact and can't be held, so map one of them to MENU for "back".

### 7. Buttons and controls (pick any combination)

* **Firmware buttons** on the Pico pins above. They work immediately.
* **Pi GPIO buttons** between a GPIO pin and GND: BCM 17 = UP, 27 = DOWN, 22 = SELECT (tap/hold), 23 = UNDO.
  Turn them on in **Settings → Pi GPIO buttons**. Change the pins in `~/.pishooter/config.json`.
* **The board's own buttons** through *Learn board buttons*.
* **USB keyboard or numpad**. See the controls table in the README.
* **Touchscreen**. Every screen can be tapped, and the on-screen dartboard can be tapped to score.

### 8. Miss detection (optional)

Mount an SW-420 vibration module on the catch ring or cabinet, not on the target.
The sensor is off in the firmware by default, because an unconnected pin floats and
would report phantom misses. After wiring it, set `MISS_PIN = 27` (Pico) or `6` (Mega)
in the sketch and upload it again. When it senses a thump but no segment registered
within 180 ms, the firmware sends a miss. Adjust the module's sensitivity potentiometer so that a dart hitting the
surround triggers it but footsteps don't. If you don't use one, the unthrown darts
count as misses when you press NEXT.

---

## B. Granboard (Bluetooth, experimental)

1. On the Pi, go to **Settings → Board connection → Bluetooth (Granboard)**.
2. Turn the Granboard on. PiShooter scans for a device whose name contains `GRANBOARD`
   and subscribes to all of its notification channels.
3. Run **Calibrate board** as above. Every message the board sends is learned as a
   contact, so no protocol table is needed. Use **Learn board buttons** for its button.

Other Bluetooth boards may work the same way. Choose *Any board* as the name filter,
but only when no other Bluetooth devices are nearby.

## Using other hardware

The server accepts **any** serial device that prints one line per hit. Lines it
doesn't recognise become contact IDs that the calibration wizard can learn. So an
ESP32, an existing DIY scanner, or a board's own serial output can be used without
code changes. The full protocol is in `server/pishooter/inputs.py`.

## Troubleshooting

| Symptom | Fix |
|---|---|
| Status pill says *No USB controller found* | Check the cable carries data, not just power. Run `ls /dev/ttyACM*`. Choose the port manually in Settings. |
| *Permission denied* on the serial port | The installer adds you to the `dialout` group. Reboot once after installing. |
| A segment never registers | A broken line or loose wire. Use **Test board**: every segment on that line will be dead. |
| Two numbers give the same contact | Two wires are shorted, or a line is connected to two pins. |
| Phantom hits | Check for bare wires touching. Raise `CONFIRM_US` in the firmware (e.g. to 3000) to filter shorter glitches. |
| Real hits sometimes missed | Lower `CONFIRM_US` (e.g. to 800). Some membranes close for only a moment. |
| Hits register when pulling darts out | Normal on some boards. PiShooter locks the turn after 3 darts until NEXT is pressed. |
| No sound | Check `raspi-config` → Audio output, and the volume in Settings. The announcer uses `espeak-ng`. |
