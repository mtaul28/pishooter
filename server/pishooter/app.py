"""aiohttp server: serves the UI, a small JSON API, and a WebSocket that streams board events."""

import asyncio
import json
import logging
import shutil
import subprocess
import sys
import time
from pathlib import Path

from aiohttp import WSMsgType, web

from .inputs import InputManager, list_serial_ports
from .security import (Guard, sanitize_config_patch, sanitize_history, sanitize_mapping,
                       sanitize_players, text)
from .storage import Storage

log = logging.getLogger("pishooter")


class DartServer:
    def __init__(self, storage: Storage, web_dir: Path):
        self.storage = storage
        self.web_dir = web_dir
        self.clients = set()
        self.mapping = storage.mapping()
        self.inputs = None
        self._speech = None
        self._last_reconnect = 0.0

    # ---- board events -> browsers ---------------------------------------------------------
    def broadcast(self, msg):
        for ws in list(self.clients):
            if ws.closed:
                self.clients.discard(ws)
                continue
            asyncio.ensure_future(self._send(ws, msg))

    async def _send(self, ws, msg):
        try:
            await ws.send_json(msg)
        except (ConnectionResetError, RuntimeError):
            self.clients.discard(ws)

    def on_input(self, ev):
        kind = ev.get("kind")
        if kind == "raw":
            raw = ev["raw"]
            code = self.mapping.get(raw)
            log.debug("hit raw=%s code=%s", raw, code)
            self.broadcast({"type": "hit", "raw": raw, "code": code})
        elif kind == "button":
            self.broadcast({"type": "button", "name": ev["name"]})
        elif kind == "miss":
            self.broadcast({"type": "miss"})

    def on_status(self, status):
        self.broadcast({"type": "status", "status": status})

    # ---- lifecycle ------------------------------------------------------------------------------
    async def on_startup(self, _app):
        self.inputs = InputManager(asyncio.get_running_loop(), self.on_input, self.on_status)
        self.inputs.start(self.storage.config())

    async def on_shutdown(self, _app):
        for ws in list(self.clients):
            await ws.close()
        if self.inputs:
            await self.inputs.stop()

    # ---- HTTP handlers ----------------------------------------------------------------------------
    @staticmethod
    async def body(req):
        try:
            return await req.json()
        except (ValueError, UnicodeDecodeError):
            raise web.HTTPBadRequest(text="invalid JSON")

    async def index(self, _req):
        return web.FileResponse(self.web_dir / "index.html")

    async def state(self, _req):
        return web.json_response({
            "config": self.storage.config(),
            "mapping": self.mapping,
            "players": self.storage.players(),
            "status": self.inputs.status if self.inputs else None,
        })

    async def put_config(self, req):
        try:
            patch = sanitize_config_patch(await self.body(req))
        except ValueError as e:
            raise web.HTTPBadRequest(text=str(e))
        before = self.storage.config()
        cfg = self.storage.update_config(patch)
        if cfg["input"] != before["input"] or cfg["gpio"] != before["gpio"]:
            await self.inputs.restart(cfg)
            self.on_status(self.inputs.status)
        return web.json_response(cfg)

    async def put_mapping(self, req):
        try:
            self.mapping = self.storage.set_mapping(sanitize_mapping(await self.body(req)))
        except ValueError as e:
            raise web.HTTPBadRequest(text=str(e))
        return web.json_response(self.mapping)

    async def put_players(self, req):
        try:
            self.storage.set_players(sanitize_players(await self.body(req)))
        except ValueError as e:
            raise web.HTTPBadRequest(text=str(e))
        return web.json_response({"ok": True})

    async def get_history(self, req):
        try:
            limit = int(req.query.get("limit", "1000"))
        except ValueError:
            limit = 1000
        return web.json_response(self.storage.history(limit))

    async def post_history(self, req):
        try:
            self.storage.add_history(sanitize_history(await self.body(req)))
        except ValueError as e:
            raise web.HTTPBadRequest(text=str(e))
        return web.json_response({"ok": True})

    async def ports(self, _req):
        return web.json_response([{"device": p["device"], "description": p["description"]} for p in list_serial_ports()])

    async def speak(self, req):
        body = await self.body(req)
        words = text(body.get("text") if isinstance(body, dict) else "", 200).strip()
        exe = shutil.which("espeak-ng") or shutil.which("espeak")
        if not exe or not words:
            return web.json_response({"ok": False, "reason": "espeak not installed" if not exe else "empty"})
        if self._speech and self._speech.poll() is None:
            self._speech.terminate()
        # The text goes in on stdin, never on the command line: a leading "-" would otherwise be
        # parsed as an espeak option (e.g. "-w <file>" writes audio over any file).
        self._speech = subprocess.Popen([exe, "-s", "165", "-a", "160", "-v", "en-gb", "--stdin"],
                                        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        try:
            self._speech.stdin.write(words.encode("utf-8"))
            self._speech.stdin.close()
        except OSError:
            pass
        return web.json_response({"ok": True})

    async def system(self, req):
        # Power control only from the Pi itself, never from the LAN.
        if not Guard.is_local(req):
            raise web.HTTPForbidden(text="reboot/shutdown is only allowed from the Pi itself")
        body = await self.body(req)
        action = body.get("action") if isinstance(body, dict) else None
        cmd = {"reboot": "reboot", "shutdown": "poweroff"}.get(action)
        if not cmd:
            raise web.HTTPBadRequest(text="unknown action")
        if not sys.platform.startswith("linux"):
            return web.json_response({"ok": False, "reason": "only supported on the Raspberry Pi"})
        subprocess.Popen(["sudo", "-n", "systemctl", cmd])
        return web.json_response({"ok": True}, status=202)

    async def websocket(self, req):
        ws = web.WebSocketResponse(heartbeat=20)
        await ws.prepare(req)
        self.clients.add(ws)
        if self.inputs:
            await ws.send_json({"type": "status", "status": self.inputs.status})
        try:
            async for msg in ws:
                if msg.type != WSMsgType.TEXT:
                    continue
                try:
                    data = json.loads(msg.data)
                except ValueError:
                    continue
                if not isinstance(data, dict):
                    continue
                kind = data.get("type")
                if kind == "reconnect":
                    if time.monotonic() - self._last_reconnect < 3:
                        continue
                    self._last_reconnect = time.monotonic()
                    await self.inputs.restart(self.storage.config())
                    self.on_status(self.inputs.status)
                elif kind == "simulate" and text(data.get("raw"), 64):
                    self.inputs.inject(text(data.get("raw"), 64))
                elif kind == "simulate-button" and data.get("name") in BUTTON_NAMES:
                    self.on_input({"kind": "button", "name": data["name"]})
        finally:
            self.clients.discard(ws)
        return ws


BUTTON_NAMES = {"next", "undo", "miss", "menu", "select", "select_hold", "back", "up", "down", "left", "right"}


@web.middleware
async def no_cache(request, handler):
    resp = await handler(request)
    resp.headers["Cache-Control"] = "no-cache"
    return resp


def create_app(data_dir, web_dir, allowed_hosts=(), pin=None, media_dir=None):
    web_dir = Path(web_dir).resolve()
    # Optional local media pack (award animations, sounds, attract loop); see scripts/import_media.py.
    media_dir = Path(media_dir or Path(data_dir) / "media").expanduser()
    media_dir.mkdir(parents=True, exist_ok=True)
    srv = DartServer(Storage(data_dir), web_dir)
    guard = Guard(allowed_hosts, pin)
    app = web.Application(middlewares=[guard.middleware(), no_cache], client_max_size=256 * 1024)
    app["server"] = srv
    app.on_startup.append(srv.on_startup)
    app.on_shutdown.append(srv.on_shutdown)
    app.router.add_get("/", srv.index)
    app.router.add_get("/ws", srv.websocket)
    app.router.add_get("/api/state", srv.state)
    app.router.add_put("/api/config", srv.put_config)
    app.router.add_put("/api/mapping", srv.put_mapping)
    app.router.add_put("/api/players", srv.put_players)
    app.router.add_get("/api/history", srv.get_history)
    app.router.add_post("/api/history", srv.post_history)
    app.router.add_get("/api/ports", srv.ports)
    app.router.add_post("/api/speak", srv.speak)
    app.router.add_post("/api/system", srv.system)
    app.router.add_static("/media/", media_dir, show_index=False)
    app.router.add_static("/", web_dir, show_index=False)
    return app
