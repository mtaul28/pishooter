"""Security regression tests. Run from server/:  python -m unittest discover -s tests -v"""

import asyncio
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import aiohttp
from aiohttp.test_utils import AioHTTPTestCase

from pishooter.app import create_app
from pishooter.inputs import InputManager
from pishooter.security import Guard, sanitize_config_patch

WEB = Path(__file__).resolve().parents[2] / "web"
EVIL = "https://evil.example"


class ServerTest(AioHTTPTestCase):
    pin = None

    async def get_application(self):
        self.tmp = tempfile.TemporaryDirectory()
        return create_app(self.tmp.name, WEB, pin=self.pin)

    async def asyncTearDown(self):
        await super().asyncTearDown()
        self.tmp.cleanup()

    def origin(self):
        return f"http://{self.client.host}:{self.client.port}"

    async def post_json(self, path, body, **headers):
        return await self.client.post(path, data=json.dumps(body), headers={"Content-Type": "application/json", **headers})


class RequestGuardTests(ServerTest):
    async def test_dns_rebinding_host_rejected(self):
        r = await self.client.get("/api/state", headers={"Host": "attacker.example:8080"})
        self.assertEqual(r.status, 421)

    async def test_local_and_ip_hosts_allowed(self):
        for host in ("localhost:8080", "127.0.0.1:8080", "192.168.1.20:8080", "[::1]:8080"):
            r = await self.client.get("/api/state", headers={"Host": host})
            self.assertEqual(r.status, 200, host)

    async def test_cross_site_simple_post_rejected(self):
        # What a malicious page can send without a CORS preflight.
        for path in ("/api/system", "/api/speak", "/api/history"):
            r = await self.client.post(path, data='{"action":"reboot"}',
                                       headers={"Content-Type": "text/plain", "Origin": EVIL})
            self.assertIn(r.status, (403, 415), path)
            r = await self.client.post(path, data='{"action":"reboot"}', headers={"Content-Type": "text/plain"})
            self.assertEqual(r.status, 415, path)

    async def test_foreign_origin_json_rejected(self):
        r = await self.post_json("/api/history", {}, Origin=EVIL)
        self.assertEqual(r.status, 403)

    async def test_same_origin_json_allowed(self):
        r = await self.post_json("/api/history", {"title": "501"}, Origin=self.origin())
        self.assertEqual(r.status, 200)

    async def test_websocket_foreign_origin_rejected(self):
        with self.assertRaises(aiohttp.WSServerHandshakeError) as ctx:
            await self.client.ws_connect("/ws", origin=EVIL)
        self.assertEqual(ctx.exception.status, 403)

    async def test_websocket_same_origin_allowed(self):
        ws = await self.client.ws_connect("/ws", origin=self.origin())
        msg = await ws.receive_json()
        self.assertEqual(msg["type"], "status")
        await ws.close()

    async def test_system_refused_from_network(self):
        with mock.patch.object(Guard, "is_local", return_value=False):
            r = await self.post_json("/api/system", {"action": "reboot"})
        self.assertEqual(r.status, 403)


class PinTests(ServerTest):
    pin = "4321"

    async def test_remote_client_needs_pin(self):
        with mock.patch.object(Guard, "is_local", return_value=False):
            self.assertEqual((await self.client.get("/api/state")).status, 401)
            self.assertEqual((await self.client.get("/api/state", headers={"X-PiShooter-Pin": "0000"})).status, 401)
            self.assertEqual((await self.client.get("/api/state", headers={"X-PiShooter-Pin": "4321"})).status, 200)
            self.assertEqual((await self.client.get("/api/state?pin=4321")).status, 200)

    async def test_pi_itself_needs_no_pin(self):
        self.assertEqual((await self.client.get("/api/state")).status, 200)


class InputValidationTests(ServerTest):
    async def test_speak_text_never_reaches_command_line(self):
        proc = mock.MagicMock()
        proc.poll.return_value = 0
        with mock.patch("pishooter.app.shutil.which", return_value="/usr/bin/espeak-ng"), \
             mock.patch("pishooter.app.subprocess.Popen", return_value=proc) as popen:
            r = await self.post_json("/api/speak", {"text": "-w/home/pi/.bashrc"})
        self.assertEqual(r.status, 200)
        argv = popen.call_args[0][0]
        self.assertIn("--stdin", argv)
        self.assertFalse(any("bashrc" in a for a in argv))
        proc.stdin.write.assert_called_once_with(b"-w/home/pi/.bashrc")

    async def test_history_record_is_sanitised(self):
        evil = {
            "title": "<script>x</script>", "game": "x01", "sides": [{"name": "a"}], "winners": [0, 99],
            "players": [{"id": 'p" onmouseover="x', "name": "V", "darts": "9", "points": "1e400",
                         "awards": {"ton80": "<img src=x onerror=alert(1)>", "bad key!": 5}}],
        }
        self.assertEqual((await self.post_json("/api/history", evil)).status, 200)
        rec = (await (await self.client.get("/api/history")).json())[-1]
        p = rec["players"][0]
        self.assertIsNone(p["id"])
        self.assertEqual(p["awards"], {"ton80": 0})
        self.assertEqual(p["darts"], 9)
        self.assertEqual(p["points"], 0)
        self.assertEqual(rec["winners"], [0])

    async def test_players_and_mapping_sanitised(self):
        players = [{"id": "ok_1", "name": "Max"}, {"id": "<bad>", "name": "X"}, "junk", {"id": "ok_1", "name": "dupe"}]
        self.assertEqual((await self.client.put("/api/players", data=json.dumps(players),
                                                headers={"Content-Type": "application/json"})).status, 200)
        state = await (await self.client.get("/api/state")).json()
        self.assertEqual([p["id"] for p in state["players"]], ["ok_1"])
        mapping = {"3-12": "T20", "4-9": "<b>", "5-5": "BTN:next", "6-6": "BTN:rm -rf"}
        r = await self.client.put("/api/mapping", data=json.dumps(mapping), headers={"Content-Type": "application/json"})
        self.assertEqual(await r.json(), {"3-12": "T20", "5-5": "BTN:next"})

    async def test_bad_config_rejected(self):
        for patch in ({"input": {"baud": "abc"}}, {"input": {"port": "/etc/passwd"}},
                      {"input": {"port": "/dev/../etc/shadow"}}, {"input": {"type": "shell"}},
                      {"gpio": {"pins": {"next": 99}}}, {"ui": "x"}):
            r = await self.client.put("/api/config", data=json.dumps(patch), headers={"Content-Type": "application/json"})
            self.assertEqual(r.status, 400, patch)

    async def test_invalid_json_is_400(self):
        r = await self.client.put("/api/players", data="{nope", headers={"Content-Type": "application/json"})
        self.assertEqual(r.status, 400)


class SerialResilienceTests(unittest.IsolatedAsyncioTestCase):
    async def test_bad_baud_does_not_kill_reader(self):
        mgr = InputManager(asyncio.get_running_loop(), lambda e: None, lambda s: None)
        mgr.start({"input": {"type": "serial", "port": "/dev/does-not-exist", "baud": "abc"}})
        await asyncio.sleep(0.3)
        self.assertTrue(mgr._thread.is_alive())
        await mgr.stop()


class ConfigSanitiserTests(unittest.TestCase):
    def test_valid_patch_passes(self):
        out = sanitize_config_patch({"input": {"type": "serial", "port": "/dev/ttyACM0", "baud": 115200},
                                     "gpio": {"enabled": True, "pins": {"next": 17}}, "ui": {"volume": 0.5}})
        self.assertEqual(out["input"]["port"], "/dev/ttyACM0")
        self.assertEqual(out["gpio"]["pins"], {"next": 17})


if __name__ == "__main__":
    unittest.main()


class GpioButtonTests(unittest.IsolatedAsyncioTestCase):
    """The multifunction SELECT on Pi GPIO: tap = select, hold = select_hold (release ignored)."""

    async def test_select_tap_and_hold(self):
        import sys
        import types

        made = {}

        class FakeButton:
            def __init__(self, pin, **kw):
                self.pin, self.kw = pin, kw
                self.when_pressed = self.when_held = self.when_released = None
                made[pin] = self

            def close(self):
                pass

        fake = types.ModuleType("gpiozero")
        fake.Button = FakeButton
        events = []
        loop = asyncio.get_running_loop()
        mgr = InputManager(loop, events.append, lambda s: None)
        with mock.patch.dict(sys.modules, {"gpiozero": fake}), mock.patch.object(sys, "platform", "linux"):
            mgr._start_gpio({"enabled": True, "pins": {"up": 17, "down": 27, "select": 22}})
        sel, up = made[22], made[17]
        self.assertEqual(sel.kw.get("hold_time"), 0.7)
        # tap
        sel.when_pressed(); sel.when_released()
        # hold then release
        sel.when_pressed(); sel.when_held(); sel.when_released()
        up.when_pressed()
        await asyncio.sleep(0.05)
        self.assertEqual([e["name"] for e in events], ["select", "select_hold", "up"])
        await mgr.stop()
