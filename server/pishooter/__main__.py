"""Run the PiShooter server:  python -m pishooter [--host 0.0.0.0] [--port 8080] [--data ~/.pishooter]"""

import argparse
import logging
import os
from pathlib import Path

from aiohttp import web

from .app import create_app
from .security import is_loopback

ROOT = Path(__file__).resolve().parents[2]


def migrate_legacy_data():
    """The project used to be called DartPi: move ~/.dartpi to ~/.pishooter once."""
    old, new = Path("~/.dartpi").expanduser(), Path("~/.pishooter").expanduser()
    if old.is_dir() and not new.exists():
        old.rename(new)
        print(f"Moved {old} to {new}")


def main():
    migrate_legacy_data()
    ap = argparse.ArgumentParser(prog="pishooter", description="PiShooter electronic dart machine server")
    ap.add_argument("--host", default=os.environ.get("PISHOOTER_HOST", "127.0.0.1"),
                    help="interface to listen on (use 0.0.0.0 to allow phones/tablets on your LAN)")
    ap.add_argument("--port", type=int, default=int(os.environ.get("PISHOOTER_PORT", "8080")))
    ap.add_argument("--data", default=os.environ.get("PISHOOTER_DATA", "~/.pishooter"), help="data directory")
    ap.add_argument("--web", default=str(ROOT / "web"), help="path to the web UI")
    ap.add_argument("--media", default=os.environ.get("PISHOOTER_MEDIA"),
                    help="media pack folder (default <data>/media; build one with scripts/import_media.py)")
    ap.add_argument("--pin", default=os.environ.get("PISHOOTER_PIN"),
                    help="PIN that phones/tablets on the LAN must enter (required with a non-local --host)")
    ap.add_argument("--allow-host", action="append", default=os.environ.get("PISHOOTER_ALLOWED_HOSTS", "").split(","),
                    help="extra hostname the UI may be reached by, e.g. pishooter.home (repeatable)")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args()

    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    lan = args.host != "localhost" and not is_loopback(args.host)
    if lan and not args.pin:
        ap.error("listening on the network needs a PIN: add --pin 1234 (or set PISHOOTER_PIN)")
    app = create_app(args.data, args.web, allowed_hosts=args.allow_host, pin=args.pin, media_dir=args.media)
    print(f"PiShooter running at http://{args.host}:{args.port}")
    web.run_app(app, host=args.host, port=args.port, print=None)


if __name__ == "__main__":
    main()
