"""Request guard and input validation.

The server has no user accounts, so it relies on these rules:
  * Host allow-list      - blocks DNS-rebinding (a malicious domain pointed at 127.0.0.1)
  * Same-origin check    - blocks other websites calling the API or opening the WebSocket
  * JSON content type    - state-changing requests must be application/json, which a
                           cross-site form or "simple" fetch cannot send without a CORS preflight
  * Optional PIN         - required from non-local clients when served on the LAN
  * Schema validation    - everything stored is coerced to the expected shape and size
"""

import hmac
import ipaddress
import json
import math
import re
import socket
from urllib.parse import urlsplit

from aiohttp import web

LOOPBACK_NAMES = {"localhost", "127.0.0.1", "::1"}
MUTATING = {"POST", "PUT", "PATCH", "DELETE"}


def _hostname(host):
    """'[::1]:8080' -> '::1', 'Pi.local:8080' -> 'pi.local'."""
    host = (host or "").strip().lower()
    if host.startswith("["):
        return host[1:].split("]", 1)[0]
    if host.count(":") == 1:
        return host.rsplit(":", 1)[0]
    return host


def _is_ip(name):
    try:
        ipaddress.ip_address(name)
        return True
    except ValueError:
        return False


def is_loopback(addr):
    try:
        ip = ipaddress.ip_address(addr or "")
    except ValueError:
        return False
    if getattr(ip, "ipv4_mapped", None):
        ip = ip.ipv4_mapped
    return ip.is_loopback


class Guard:
    def __init__(self, allowed_hosts=(), pin=None):
        me = socket.gethostname().lower()
        self.allowed = set(LOOPBACK_NAMES) | {me, me.split(".")[0] + ".local"}
        self.allowed |= {h.strip().lower() for h in allowed_hosts if h and h.strip()}
        self.pin = str(pin) if pin else None

    def host_ok(self, host):
        name = _hostname(host)
        # IP literals can't be used for DNS rebinding, so any IP is fine.
        return bool(name) and (name in self.allowed or _is_ip(name))

    @staticmethod
    def same_origin(request):
        origin = request.headers.get("Origin")
        if not origin:
            return True  # non-browser clients (curl, scripts) and same-origin GETs
        if origin == "null":
            return False
        return urlsplit(origin).netloc.lower() == (request.host or "").lower()

    @staticmethod
    def is_local(request):
        return is_loopback(request.remote)

    def pin_ok(self, request):
        if not self.pin or self.is_local(request):
            return True
        supplied = request.headers.get("X-PiShooter-Pin") or request.query.get("pin", "")
        return hmac.compare_digest(supplied.encode(), self.pin.encode())

    def middleware(self):
        guard = self

        @web.middleware
        async def guard_mw(request, handler):
            if not guard.host_ok(request.host):
                return web.Response(status=421, text="Unrecognised Host header")
            if request.path.startswith("/api/") or request.path == "/ws":
                if not guard.same_origin(request):
                    return web.json_response({"error": "cross-origin request refused"}, status=403)
                if request.method in MUTATING and request.content_type != "application/json":
                    return web.json_response({"error": "expected application/json"}, status=415)
                if not guard.pin_ok(request):
                    return web.json_response({"error": "pin"}, status=401)
            return await handler(request)

        return guard_mw


# ---- validation ------------------------------------------------------------------------------
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,40}$")
CODE_RE = re.compile(
    r"^(MISS|SB|DB|(SO|SI|S|D|T)([1-9]|1[0-9]|20)"
    r"|BTN:(next|undo|miss|menu|select|select_hold|back|up|down|left|right))$"
)
CONTROL_RE = re.compile(r"[\x00-\x1f\x7f]")
BAUDS = {9600, 19200, 38400, 57600, 115200, 230400, 250000, 500000, 1000000}
BUTTONS = {"next", "undo", "miss", "menu", "select", "back", "up", "down", "left", "right"}


def text(v, limit):
    if isinstance(v, bool) or not isinstance(v, (str, int, float)):
        return ""
    return CONTROL_RE.sub(" ", str(v))[:limit]


def num(v, lo=0.0, hi=1e9):
    if isinstance(v, bool):
        return 0
    try:
        f = float(v)
    except (TypeError, ValueError):
        return 0
    if not math.isfinite(f):
        return 0
    f = float(min(max(f, lo), hi))
    return int(f) if f.is_integer() else f


def lst(v, limit):
    return v[:limit] if isinstance(v, list) else []


def ident(v):
    v = text(v, 40)
    return v if ID_RE.match(v) else None


def scalar_dict(d, max_keys=20):
    out = {}
    if not isinstance(d, dict):
        return out
    for k, v in list(d.items())[:max_keys]:
        k = text(k, 32)
        if isinstance(v, bool):
            out[k] = v
        elif isinstance(v, (int, float)):
            out[k] = num(v, -1e9)
        else:
            out[k] = text(v, 32)
    return out


def sanitize_players(data):
    if not isinstance(data, list):
        raise ValueError("players must be a list")
    out, seen = [], set()
    for p in data[:200]:
        if not isinstance(p, dict):
            continue
        pid, name = ident(p.get("id")), text(p.get("name"), 24).strip()
        if not pid or not name or pid in seen:
            continue
        seen.add(pid)
        out.append({"id": pid, "name": name, "created": num(p.get("created"), 0, 1e14)})
    return out


def sanitize_mapping(data):
    if not isinstance(data, dict):
        raise ValueError("mapping must be an object")
    out = {}
    for raw, code in list(data.items())[:500]:
        raw, code = text(raw, 64), text(code, 16)
        if raw and CODE_RE.match(code):
            out[raw] = code
    return out


def sanitize_history(rec):
    if not isinstance(rec, dict):
        raise ValueError("history record must be an object")
    players = []
    for p in lst(rec.get("players"), 16):
        if not isinstance(p, dict):
            continue
        awards = {}
        if isinstance(p.get("awards"), dict):
            for k, n in list(p["awards"].items())[:30]:
                k = text(k, 24)
                if re.match(r"^[A-Za-z0-9]+$", k):
                    awards[k] = int(num(n, 0, 10000))
        players.append({
            "side": int(num(p.get("side"), 0, 15)),
            "sideName": text(p.get("sideName"), 24),
            "id": ident(p.get("id")),
            "name": text(p.get("name"), 24),
            "darts": int(num(p.get("darts"), 0, 100000)),
            "points": num(p.get("points"), -1e6, 1e7),
            "marks": int(num(p.get("marks"), 0, 100000)),
            "hits": int(num(p.get("hits"), 0, 100000)),
            "turns": int(num(p.get("turns"), 0, 100000)),
            "highTurn": int(num(p.get("highTurn"), 0, 180)),
            "ppd": num(p.get("ppd"), 0, 60),
            "mpr": num(p.get("mpr"), 0, 9),
            "won": p.get("won") is True,
            "awards": awards,
        })
    sides = []
    for sd in lst(rec.get("sides"), 16):
        if isinstance(sd, dict):
            sides.append({"name": text(sd.get("name"), 24), "members": [text(m, 24) for m in lst(sd.get("members"), 8)]})

    def ints(v, hi):
        return [int(num(x, 0, hi)) for x in lst(v, 16)]

    placing = []
    for pl in lst(rec.get("placing"), 16):
        if isinstance(pl, dict):
            placing.append({"side": int(num(pl.get("side"), 0, 15)), "place": int(num(pl.get("place"), 1, 16))})
    return {
        "id": text(rec.get("id"), 40),
        "date": int(num(rec.get("date"), 0, 1e14)),
        "duration": int(num(rec.get("duration"), 0, 1e7)),
        "game": text(rec.get("game"), 24),
        "tile": text(rec.get("tile"), 24),
        "title": text(rec.get("title"), 40),
        "options": scalar_dict(rec.get("options")),
        "legs": int(num(rec.get("legs"), 1, 99)),
        "legWins": ints(rec.get("legWins"), 99),
        "sides": sides,
        "winners": [w for w in ints(rec.get("winners"), 15) if w < len(sides)],
        "placing": placing,
        "players": players,
    }


def sanitize_config_patch(patch):
    """Validate a partial config update. Raises ValueError on anything unexpected."""
    if not isinstance(patch, dict):
        raise ValueError("config must be an object")
    out = {}
    if "input" in patch:
        inp = patch["input"]
        if not isinstance(inp, dict):
            raise ValueError("input must be an object")
        o = {}
        if "type" in inp:
            if inp["type"] not in ("serial", "ble", "none"):
                raise ValueError("input.type must be serial, ble or none")
            o["type"] = inp["type"]
        if "port" in inp:
            port = text(inp["port"], 128)
            if not (port == "auto" or re.match(r"^/dev/[A-Za-z0-9._/-]+$", port) or re.match(r"^COM\d{1,3}$", port)) or ".." in port:
                raise ValueError("input.port must be 'auto' or a /dev/ serial device")
            o["port"] = port
        if "baud" in inp:
            baud = num(inp["baud"])
            if baud not in BAUDS:
                raise ValueError("unsupported baud rate")
            o["baud"] = int(baud)
        if "ble_name" in inp:
            o["ble_name"] = text(inp["ble_name"], 32)
        out["input"] = o
    if "gpio" in patch:
        g = patch["gpio"]
        if not isinstance(g, dict):
            raise ValueError("gpio must be an object")
        o = {}
        if "enabled" in g:
            o["enabled"] = g["enabled"] is True
        if "pins" in g:
            if not isinstance(g["pins"], dict):
                raise ValueError("gpio.pins must be an object")
            pins = {}
            for name, pin in g["pins"].items():
                if name not in BUTTONS:
                    raise ValueError(f"unknown button '{text(name, 16)}'")
                p = num(pin, -1, 99)
                if not (isinstance(p, int) and 0 <= p <= 27):
                    raise ValueError("GPIO pins must be BCM 0-27")
                pins[name] = p
            o["pins"] = pins
        out["gpio"] = o
    if "ui" in patch:
        if not isinstance(patch["ui"], dict) or len(json.dumps(patch["ui"])) > 16384:
            raise ValueError("ui settings must be an object under 16 KB")
        out["ui"] = patch["ui"]
    return out
