"""aiohttp server: serves the UI, a small JSON API, and a WebSocket that streams board events."""

import asyncio
import logging
import shutil
import subprocess
import sys
from pathlib import Path

from aiohttp import WSMsgType, web

from .inputs import InputManager, list_serial_ports
from .storage import Storage

log = logging.getLogger("dartpi")


class DartServer:
    def __init__(self, storage: Storage, web_dir: Path):
        self.storage = storage
        self.web_dir = web_dir
        self.clients = set()
        self.mapping = storage.mapping()
        self.inputs = None
        self._speech = None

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
        patch = await req.json()
        before = self.storage.config()
        cfg = self.storage.update_config(patch)
        if cfg["input"] != before["input"] or cfg["gpio"] != before["gpio"]:
            await self.inputs.restart(cfg)
            self.on_status(self.inputs.status)
        return web.json_response(cfg)

    async def put_mapping(self, req):
        self.mapping = self.storage.set_mapping(await req.json())
        return web.json_response(self.mapping)

    async def put_players(self, req):
        self.storage.set_players(await req.json())
        return web.json_response({"ok": True})

    async def get_history(self, req):
        try:
            limit = int(req.query.get("limit", "1000"))
        except ValueError:
            limit = 1000
        return web.json_response(self.storage.history(limit))

    async def post_history(self, req):
        self.storage.add_history(await req.json())
        return web.json_response({"ok": True})

    async def ports(self, _req):
        return web.json_response([{"device": p["device"], "description": p["description"]} for p in list_serial_ports()])

    async def speak(self, req):
        body = await req.json()
        text = str(body.get("text", ""))[:200]
        exe = shutil.which("espeak-ng") or shutil.which("espeak")
        if not exe or not text:
            return web.json_response({"ok": False, "reason": "espeak not installed" if not exe else "empty"})
        if self._speech and self._speech.poll() is None:
            self._speech.terminate()
        self._speech = subprocess.Popen([exe, "-s", "165", "-a", "160", "-v", "en-gb", text],
                                        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return web.json_response({"ok": True})

    async def system(self, req):
        action = (await req.json()).get("action")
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
                    data = msg.json()
                except ValueError:
                    continue
                if data.get("type") == "reconnect":
                    await self.inputs.restart(self.storage.config())
                    self.on_status(self.inputs.status)
                elif data.get("type") == "simulate" and data.get("raw") is not None:
                    self.inputs.inject(data["raw"])
                elif data.get("type") == "simulate-button" and data.get("name"):
                    self.on_input({"kind": "button", "name": str(data["name"])})
        finally:
            self.clients.discard(ws)
        return ws


@web.middleware
async def no_cache(request, handler):
    resp = await handler(request)
    resp.headers["Cache-Control"] = "no-cache"
    return resp


def create_app(data_dir, web_dir):
    web_dir = Path(web_dir).resolve()
    srv = DartServer(Storage(data_dir), web_dir)
    app = web.Application(middlewares=[no_cache])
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
    app.router.add_static("/", web_dir, show_index=False)
    return app
