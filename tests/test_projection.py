"""Visible frame receipts, screen failover and preview isolation."""

import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer

from gala.server import create


class ProjectionTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.password = secrets.token_urlsafe(24)
        self.client = TestClient(
            TestServer(create(Path(folder.name), self.password, "http://127.0.0.1"))
        )
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.admin = {"X-Role": "admin", "X-Gala": "1"}
        with patch.dict("os.environ", {"GALA_USER": "admin"}):
            response = await self.client.post(
                "/api/login",
                headers=self.admin,
                json={"user": "admin", "password": self.password},
            )
        self.assertEqual(response.status, 200)
        token = await (
            await self.client.post("/api/screen", headers=self.admin, json={})
        ).json()
        self.screen = {"X-Role": "screen", "X-Screen": token["token"], "X-Gala": "1"}
        self.main = secrets.token_hex(16)
        self.backup = secrets.token_hex(16)

    async def state(self, headers=None, **params):
        response = await self.client.get(
            "/api/state", headers=headers or self.admin, params=params
        )
        self.assertEqual(response.status, 200)
        return await response.json()

    async def post(self, headers, expected=200, **values):
        response = await self.client.post(
            "/api/projection", headers=headers, json=values
        )
        self.assertEqual(response.status, expected)
        return await response.json()

    async def test_screen_reads_do_not_acknowledge_display(self):
        frame = (await self.state(self.screen))["frame"]
        before = await self.state()
        self.assertFalse(before["online"])
        await self.post(
            {**self.screen, "X-Preview": "1"}, 400, tab=self.main, seq=1, frame=frame
        )
        await self.post(
            {"X-Role": "guest", "X-Gala": "1"}, 400, tab=self.main, seq=1, frame=frame
        )
        self.assertFalse((await self.state())["online"])
        info = await self.post(self.screen, tab=self.main, seq=2, frame=frame)
        self.assertTrue(info["primary"])
        after = await self.state(tag=before["tag"])
        self.assertTrue(after["same"] and after["online"])
        self.assertEqual(after["projection"]["primary"], info["device"])
        for role in (self.screen, {"X-Role": "guest"}):
            self.assertNotIn("projection", await self.state(role))

    async def test_hidden_primary_and_explicit_failover(self):
        frame = (await self.state(self.screen))["frame"]
        main = await self.post(self.screen, tab=self.main, seq=1, frame=frame)
        # Two displays opened from the same screen URL must have different IDs.
        backup = await self.post(self.screen, tab=self.backup, seq=1, frame=frame)
        self.assertNotEqual(main["device"], backup["device"])
        self.assertFalse(backup["primary"])
        await self.post(self.screen, tab=self.main, seq=3, hidden=True)
        await self.post(self.screen, tab=self.main, seq=2, frame=frame)
        await self.post(self.screen, tab=self.backup, seq=2, frame=frame)
        self.assertFalse((await self.state())["online"])
        await self.post(self.admin, 400, previous="", device=backup["device"])
        await self.post(
            self.screen, 400, previous=main["device"], device=backup["device"]
        )
        await self.post(self.admin, previous=main["device"], device=backup["device"])
        current = await self.state()
        self.assertTrue(current["online"])
        self.assertEqual(current["projection"]["primary"], backup["device"])
        # The old screen cannot reclaim primary by reconnecting.
        recovered = await self.post(self.screen, tab=self.main, seq=4, frame=frame)
        self.assertFalse(recovered["primary"])
        self.assertEqual(len((await self.state())["projection"]["devices"]), 2)

    async def test_stale_frame_and_timeout(self):
        old = (await self.state(self.screen))["frame"]
        await self.post(self.screen, tab=self.main, seq=1, frame=old)
        state = await self.state()
        response = await self.client.post(
            "/api/do",
            headers=self.admin,
            json={"op": "cut", "kind": "wall", "rev": state["rev"]},
        )
        self.assertEqual(response.status, 200)
        changed = await self.state()
        self.assertFalse(changed["online"])
        self.assertTrue(changed["projection"]["devices"][0]["online"])
        self.assertFalse(changed["projection"]["devices"][0]["synced"])
        await self.post(self.screen, 400, tab=self.main, seq=2, frame=old)
        new = (await self.state(self.screen))["frame"]
        await self.post(self.screen, tab=self.main, seq=3, frame=new)
        self.assertTrue((await self.state())["online"])
        future = changed["time"] + 2999
        with patch("gala.server.now", return_value=future):
            await self.post(self.screen, tab=self.backup, seq=1, frame=new)
            state = await self.state()
            self.assertFalse(state["online"])
            self.assertTrue(state["projection"]["devices"][1]["synced"])

    async def test_qr_layout_is_admin_only_and_requires_a_fresh_display_receipt(self):
        view = await self.state(self.screen)
        await self.post(self.screen, tab=self.main, seq=1, frame=view["frame"])
        change = {
            "rev": view["rev"], "op": "qrLayout", "size": 88,
            "x": 9, "y": 21, "layer": "avoid",
        }
        for headers in (self.screen, {"X-Role": "guest", "X-Gala": "1"}):
            denied = await self.client.post("/api/do", headers=headers, json=change)
            self.assertEqual(denied.status, 400)
        saved = await self.client.post("/api/do", headers=self.admin, json=change)
        self.assertEqual(saved.status, 200)
        self.assertFalse((await self.state())["online"])
        newer = await self.state(self.screen)
        self.assertEqual(newer["config"]["theme"]["qrLayer"], "avoid")
        self.assertEqual(newer["config"]["theme"]["qrX"], 9)
        await self.post(self.screen, 400, tab=self.main, seq=2, frame=view["frame"])
        await self.post(self.screen, tab=self.main, seq=3, frame=newer["frame"])
        self.assertTrue((await self.state())["online"])

    async def test_reset_forgets_projection(self):
        frame = (await self.state(self.screen))["frame"]
        await self.post(self.screen, tab=self.main, seq=1, frame=frame)
        state = await self.state()
        response = await self.client.post(
            "/api/do",
            headers=self.admin,
            json={"op": "reset", "confirm": True, "rev": state["rev"]},
        )
        self.assertEqual(response.status, 200)
        self.assertFalse((await self.state())["projection"]["primary"])
        await self.post(self.screen, 401, tab=self.main, seq=2, frame=frame)
