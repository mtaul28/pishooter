"""Run the DartPi server:  python -m dartpi [--host 0.0.0.0] [--port 8080] [--data ~/.dartpi]"""

import argparse
import logging
import os
from pathlib import Path

from aiohttp import web

from .app import create_app
from .security import is_loopback

ROOT = Path(__file__).resolve().parents[2]


def main():
    ap = argparse.ArgumentParser(prog="dartpi", description="DartPi electronic dart machine server")
    ap.add_argument("--host", default=os.environ.get("DARTPI_HOST", "127.0.0.1"),
                    help="interface to listen on (use 0.0.0.0 to allow phones/tablets on your LAN)")
    ap.add_argument("--port", type=int, default=int(os.environ.get("DARTPI_PORT", "8080")))
    ap.add_argument("--data", default=os.environ.get("DARTPI_DATA", "~/.dartpi"), help="data directory")
    ap.add_argument("--web", default=str(ROOT / "web"), help="path to the web UI")
    ap.add_argument("--media", default=os.environ.get("DARTPI_MEDIA"),
                    help="media pack folder (default <data>/media; build one with scripts/import_media.py)")
    ap.add_argument("--pin", default=os.environ.get("DARTPI_PIN"),
                    help="PIN that phones/tablets on the LAN must enter (required with a non-local --host)")
    ap.add_argument("--allow-host", action="append", default=os.environ.get("DARTPI_ALLOWED_HOSTS", "").split(","),
                    help="extra hostname the UI may be reached by, e.g. dartpi.home (repeatable)")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args()

    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    lan = args.host != "localhost" and not is_loopback(args.host)
    if lan and not args.pin:
        ap.error("listening on the network needs a PIN: add --pin 1234 (or set DARTPI_PIN)")
    app = create_app(args.data, args.web, allowed_hosts=args.allow_host, pin=args.pin, media_dir=args.media)
    print(f"DartPi running at http://{args.host}:{args.port}")
    web.run_app(app, host=args.host, port=args.port, print=None)


if __name__ == "__main__":
    main()
