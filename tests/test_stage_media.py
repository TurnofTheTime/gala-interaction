"""An independent projector fetches media directly, without an admin cookie."""

import os
import secrets
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

from aiohttp import DummyCookieJar
from aiohttp.test_utils import TestClient, TestServer
from PIL import Image

from gala.server import create


class StageMedia(unittest.IsolatedAsyncioTestCase):
    async def setup_site(self, cloud=False):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        origin = "https://gala.example.org" if cloud else "http://127.0.0.1"
        password = secrets.token_urlsafe(24)
        env = patch.dict(os.environ, {"GALA_USER": "admin"})
        env.start()
        self.addCleanup(env.stop)
        app = create(Path(temp.name), password, origin, rehearsal_only=cloud)
        self.client = TestClient(TestServer(app), cookie_jar=DummyCookieJar())
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.admin = {"X-Gala": "1", "Origin": origin, "X-Role": "admin"}
        login = await self.client.post(
            "/api/login",
            headers=self.admin,
            json={"user": "admin", "password": password},
        )
        self.assertEqual(login.status, 200)
        self.admin["Cookie"] = (
            "admin_rehearsal=" + login.cookies["admin_rehearsal"].value
        )
        token = await self.client.post("/api/screen", json={}, headers=self.admin)
        self.screen = {"X-Role": "screen", "X-Screen": (await token.json())["token"]}
        await self.control("seed", count=10)

    async def state(self, headers):
        response = await self.client.get("/api/state", headers=headers)
        self.assertEqual(response.status, 200)
        return await response.json()

    async def control(self, op, **values):
        state = await self.state(self.admin)
        response = await self.client.post(
            "/api/do",
            json={"op": op, "rev": state["rev"], **values},
            headers=self.admin,
        )
        self.assertEqual(response.status, 200, await response.text())

    async def upload(self, video=False):
        if video:
            mime, data = "video/mp4", b"test mp4 payload"
        else:
            buf = BytesIO()
            Image.new("RGB", (4, 4)).save(buf, "PNG")
            mime, data = "image/png", buf.getvalue()
        result = await self.client.post(
            "/api/upload?kind=media",
            headers={**self.admin, "Content-Type": mime},
            data=data,
        )
        self.assertEqual(result.status, 200)
        return (await result.json())["key"]

    async def assert_stage(self, expected, hidden):
        for headers in (self.screen, self.admin):
            view = await self.state(headers)
            self.assertEqual(view["prizeAsset"], expected)
            self.assertEqual(view["live"].get("media", ""), expected)
        # Actual <img>, <video> and Cache.add requests have no role headers.
        if expected:
            response = await self.client.get("/asset?env=rehearsal&id=" + expected)
            self.assertEqual(response.status, 200)
            self.assertEqual(
                response.content_type,
                "video/mp4" if expected.startswith("v") else "image/jpeg",
            )
            self.assertTrue(await response.read())
        for key in hidden:
            url = "/asset?env=rehearsal&id=" + key
            self.assertEqual((await self.client.get(url)).status, 400)
            self.assertEqual(
                (await self.client.get(url, headers=self.screen)).status, 400
            )
            self.assertEqual(
                (await self.client.get(url, headers=self.admin)).status, 200
            )

    async def test_cloud_preset_intro_draw_redraw_and_exit(self):
        await self.setup_site(cloud=True)
        global_key = await self.upload(video=True)
        preset = await self.upload()
        later = await self.upload(video=True)
        state = await self.state(self.admin)
        manual = {**state["config"]["draw"], "media": global_key}
        await self.control("save", key="draw", value=manual)
        lineup = state["lineup"]
        first, second, last = [x for x in lineup if x["kind"] == "draw"]
        first["spec"].update(media=preset, duration=120)
        second["spec"].update(media=later)
        await self.control("save", key="lineup", value=lineup)
        await self.control("cut", kind="draw")
        await self.assert_stage("", [global_key, preset, later])
        await self.control("cut", kind="intro", step=first["id"])
        await self.assert_stage(preset, [global_key, later])
        await self.control("start", kind="draw", step=first["id"])
        await self.assert_stage(preset, [global_key, later])
        await self.control("pause")
        await self.assert_stage(preset, [global_key, later])
        await self.control("end", confirm=True)
        await self.control("cut", kind="wall")
        await self.assert_stage("", [global_key, preset, later])
        await self.control("start", kind="draw", redo=True)
        await self.assert_stage(preset, [global_key, later])
        await self.control("end", confirm=True)
        await self.control("closeRedraw", confirm=True)
        await self.control("cut", kind="intro", step=second["id"])
        await self.assert_stage(later, [global_key, preset])
        await self.control("cut", kind="intro", step=last["id"])
        await self.assert_stage("", [global_key, preset, later])

    async def test_manual_award_stays_frozen_and_is_room_scoped(self):
        await self.setup_site()
        first, next_key = await self.upload(), await self.upload()
        spec = (await self.state(self.admin))["config"]["draw"]
        spec.update(media=first, duration=120)
        await self.control("save", key="draw", value=spec)
        await self.control("cut", kind="intro")
        spec.update(media=next_key)
        await self.control("save", key="draw", value=spec)
        await self.assert_stage(first, [next_key])
        self.assertEqual(
            (await self.client.get("/asset?env=live&id=" + first)).status, 400
        )
        await self.control("start", kind="draw")
        await self.assert_stage(first, [next_key])
        await self.control("end", confirm=True)
        await self.control("closeRedraw", confirm=True)
        await self.control("cut", kind="home")
        await self.assert_stage("", [first, next_key])
        await self.control("start", kind="draw")
        await self.assert_stage(next_key, [first])
