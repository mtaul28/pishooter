# PiShooter G3

An open-source electronic dart machine for the Raspberry Pi, in the style of the
Arachnid Bullshooter. It uses a real off-the-shelf soft-tip dartboard, read by a
$4 Raspberry Pi Pico. You play on a TV or monitor, with arcade-style animations,
sound effects, a voice announcer, awards, player profiles and stats.

*PiShooter G3 is an independent hobby project. It is not affiliated with or endorsed by Arachnid.*

## Features

* **24 game variants**, grouped in four menus:
  * **01 games**: 301, 501, 701, 901, 1001, Double-In 301. Options for open/double/master in and out, split or fat bull, round limits and best-of-N legs. Includes checkout suggestions.
  * **Cricket**: Standard, Cut-Throat, No-Score, Wild Card (random numbers) and Tactics (10–20). Round limits, MPR, and a proper marks board.
  * **Party games**: Count-Up, Shanghai, Killer, Baseball (with extra innings), Halve-It, Bermuda Triangle, Gotcha and Golf.
  * **Practice**: Round the Clock (any, doubles or triples), Bob's 27 and a 9-Dart Shootout.
* **1–8 players or two teams.** Team members rotate automatically.
* **Awards**: Ton 80, High Ton, Low Ton, Hat Trick, 3 in the Black, 3 in a Bed, White Horse, 5–9 Mark rounds, Ton-Out and Shanghai. Each has animations, synthesised sound effects and a voice announcer.
* **Arcade turn flow**: after 3 darts the turn locks ("remove darts"), so pulling darts out doesn't score. There's unlimited undo and optional auto-advance, and bust handling follows the rules of each game.
* **Crash-proof**: every dart is saved, so a power cut mid-game offers **Resume**.
* **Player profiles, stats and history**: 3-dart average, PPD, MPR, win rate, best games, award counts and a leaderboard.
* **Hardware**: a USB matrix scanner firmware for Pico, Arduino Mega, Uno or Pro Micro, which works with any soft-tip board. There's also Granboard Bluetooth (experimental), Pi GPIO buttons, a miss/bounce-out vibration sensor, and a USB numpad or touchscreen as controllers.
* **Calibration wizard**, so it works with any dartboard's wiring.
* **Kiosk mode**: boots straight into the game full-screen.

## Quick start on the Raspberry Pi

1. Flash **Raspberry Pi OS (64-bit, with desktop)** and boot the Pi.
2. Build the board interface. See **[docs/HARDWARE.md](docs/HARDWARE.md)** for wiring the dartboard to a Pico and flashing `firmware/pishooter_matrix`.
3. Install PiShooter:
   ```bash
   git clone <this repo> ~/pishooter
   cd ~/pishooter
   ./scripts/install.sh
   sudo reboot
   ```
4. The Pi boots into PiShooter full-screen. Go to **Settings → Calibrate board** and press each segment once.

## Try it on a laptop (no hardware)

```bash
./scripts/dev.sh
```

Then open <http://localhost:8080>. You can score by clicking the on-screen dartboard, or
from the browser console with `dart('T20')`, `dart('DB')` or `dart('MISS')`.

## Controls

Like a Bullshooter G3, the whole machine runs on three buttons: **UP**, **DOWN** and a multifunction **SELECT**.

| | UP / DOWN | SELECT (tap) | SELECT (hold) |
|---|---|---|---|
| Menus | Step through the items in order (wraps around) | Choose | Back |
| Option rows | Change the value while editing | Start / finish editing the row | Back |
| During a game | UP = game menu (Unthrow last dart, Resume, Modify, Restart, Cancel) · DOWN = miss | Player change / continue | Game menu |
| Name entry | Spin the current letter (A–Z, 0–9, space, ⌫) | Next letter (on ⌫: step back one) | Done |

Wire them to the Pico (see [docs/HARDWARE.md](docs/HARDWARE.md)) or to the Pi's GPIO pins. A USB arcade-button encoder or keyboard works too:

| Action | Keyboard | Numpad | Board (in menus) |
|---|---|---|---|
| Up / down | ↑ / ↓ | 8 / 2 | 20 / 3 |
| Left / right | ← / → | 4 / 6 | 11 / 6 |
| Select (hold = back / game menu) | Enter or Space | Enter or 5 | Bull |
| Next player | N | + | |
| Unthrow last dart (bounce-out) directly | Backspace · U · Delete | − | |
| Miss | M | 0 or * | |
| Menu / back | Esc | / | |

## How it works

```
 dartboard membrane ──▶ Pico firmware ──USB──▶ Python server ──WebSocket──▶ Chromium kiosk UI
   (switch matrix)     "H 3 12" per hit        maps contacts to              game engine, sounds,
                                               segments, buttons,            menus, stats
                                               storage, TTS
```

* `firmware/pishooter_matrix/`: an Arduino sketch that scans every pair of membrane lines and reports contacts. You don't need to know the board's wiring.
* `server/pishooter/`: an aiohttp server. It handles USB serial, Bluetooth and GPIO input, maps contacts to segments, stores JSON files in `~/.pishooter`, and provides the announcer through `espeak-ng`.
* `web/`: the UI, written in dependency-free ES modules.
  * `web/js/engine/`: pure game rules. Each game is a class with hooks, and state is plain JSON, which makes undo, resume and tests simple.
  * `web/js/screens/`: menus, setup, the game screen, results, stats, settings and calibration.
* `scripts/`: the installer, kiosk launcher and dev runner.

## Tests

* **Game engine:** open <http://localhost:8080/tests.html> while the server runs. The page runs the engine test suite in the browser.
* **Server and security:** from `server/`, run `../.venv/bin/python -m unittest discover -s tests -v`.

## Adding a game

1. Subclass `Game` in `web/js/engine/games/` and implement the hooks: `setup`, `onDart`, `onTurnEnd`, `onRoundEnd`, `compare`, plus the display helpers `sideScore`, `sideSub`, `center` and `highlights`.
2. Register it in `GAMES` in `web/js/engine/registry.js` with its options, and add one or more menu `TILES`.
3. Add a test to `web/js/tests.js`.

## Media packs (optional)

PiShooter's own effects are built in. On your own machine you can also add a local **media pack**. It supplies full-screen award animations with sound (Ton 80, Hat Trick, Bust, Win and others), a hit animation for every segment, an attract-mode loop that plays when the machine sits idle, and backgrounds and fonts for the arcade layout.

Packs live **outside the repository** in `~/.pishooter/media` and are never committed. To build one from a folder of G3-style machine assets:

```bash
python3 scripts/import_media.py "/path/to/assets" --name "My pack"
```

The importer needs `ffmpeg` (`sudo apt install ffmpeg`, or `brew install ffmpeg` on a Mac). It converts Ogg Theora videos to WebM, which is required because Chromium can no longer play Theora. It also merges each clip's colour and alpha layers into one transparent video and restores held frames so every clip keeps its original timing. It then writes `pack.json`, which maps files to PiShooter events. You can edit that file by hand. Only use assets you have the rights to use.

Everything can be switched on or off in **Settings → Animations**. That includes the pack itself, the dart hit animations and the attract-mode delay. Settings also has a **Game screen layout** choice: **Arcade**, with player boxes down the sides, a dart ticker and a Temp Score box, or **Classic**.

## Configuration

`~/.pishooter/config.json` holds the input type and serial port, the GPIO button pins and the UI settings. Most of these can be changed in the Settings screen.
Other files in `~/.pishooter`: `mapping.json` (calibration), `players.json`, and `history.jsonl` (one finished game per line).

## Security

By default the server only listens on the Pi itself. It also refuses requests from other websites, so a web page open in a browser can't call its API or join the live game feed. Anything sent to the server is checked before it's saved.

To use phones or tablets on your network as extra scoreboards, add `--host 0.0.0.0 --pin 1234` (with your own PIN) to `ExecStart` in `/etc/systemd/system/pishooter.service`, then restart the service. Other devices then open `http://<pi-ip>:8080` and enter the PIN once. The server won't start on the network without a PIN, and reboot/shutdown only ever works from the Pi itself. If you reach the Pi by a custom hostname, add `--allow-host pishooter.home`.
