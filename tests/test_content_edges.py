"""Synthetic guests and local data only, including HTTP tests on a random port."""

import asyncio
import os
import secrets
import tempfile
import threading
import unittest
from io import BytesIO
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

from aiohttp import web
from aiohttp.test_utils import TestClient, TestServer
from openpyxl import load_workbook
from PIL import Image

from gala.archive import archive
from gala.config import Rule
from gala.engine import Room, database
from gala.server import create, photo


class Content(unittest.TestCase):
    def setUp(self):
        db = database(":memory:")
        self.addCleanup(db.close)
        self.r = Room(db, "rehearsal")
        self.live = Room(db, "live")
        self.a = self.r.transaction(self.r.join, "a", "同名", "首条祝福")
        self.r.transaction(
            self.r.control, {"op": "toggle", "key": "uploads", "rev": 0}, control=True
        )

    def test_join_and_wishes(self):
        r = self.r
        self.assertEqual(r.transaction(r.join, "a", "其他", "重复签到"), self.a)
        self.assertEqual(r.transaction(r.join, "b", "同名"), 2)
        self.assertEqual(r.members(), {1: "同名", 2: "同名"})
        r.transaction(r.post, self.a, "wish", "第二条")
        r.transaction(r.post, self.a, "wish", "违规测试")
        r.transaction(r.control, {"op": "cut", "kind": "wall", "rev": 1}, control=True)
        self.assertCountEqual(
            [p["body"] for p in r.feed("screen")["posts"]], ["首条祝福", "第二条"]
        )
        self.assertEqual(len(r.feed("guest", self.a)["me"]["posts"]), 3)
        self.assertEqual(r.feed("guest", 2)["me"]["posts"], [])

    def test_live_moderation_and_isolation(self):
        r = self.live
        self.assertEqual(r.transaction(r.join, "a", "另一位", "待审祝福"), 1)
        r.transaction(r.control, {"op": "cut", "kind": "wall", "rev": 0}, control=True)
        (item,) = r.feed("admin")["posts"]
        self.assertEqual(item["status"], "pending")
        self.assertEqual(r.feed("screen")["posts"], [])
        with self.assertRaises(Rule):
            self.r.transaction(self.r.review, item["id"], "approved", "wish")
        r.transaction(r.review, item["id"], "approved", "wish")
        self.assertEqual([p["body"] for p in r.feed("screen")["posts"]], ["待审祝福"])
        self.r.transaction(
            self.r.control, {"op": "reset", "rev": 1, "confirm": True}, control=True
        )
        self.assertEqual(self.r.members(), {})
        self.assertEqual(r.members(), {1: "另一位"})

    def test_photo_quota(self):
        r = self.r
        keys = [r.transaction(r.post, self.a, "photo", str(i)) for i in range(5)]
        r.transaction(r.review, keys[0], "approved")
        with self.assertRaisesRegex(Rule, "最多上传"):
            r.transaction(r.post, self.a, "photo", "over")
        r.transaction(r.review, keys[1], "rejected")
        r.transaction(r.post, self.a, "photo", "replacement")
        with self.assertRaisesRegex(Rule, "最多上传"):
            r.transaction(r.post, self.a, "photo", "over")
        with self.assertRaises(Rule):
            r.transaction(r.review, keys[1], "approved")

    def test_intervening_pending_photo_breaks_rejection_streak(self):
        r = self.r
        keys = [r.transaction(r.post, self.a, "photo", str(i)) for i in range(4)]
        for i in (0, 1, 3):
            r.transaction(r.review, keys[i], "rejected")
        r.transaction(r.review, keys[2], "approved")
        self.assertFalse(r.person("a")["ban"])
        for i in range(2):
            key = r.transaction(r.post, self.a, "photo", str(i + 4))
            r.transaction(r.review, key, "rejected")
        self.assertTrue(r.person("a")["ban"])
        with self.assertRaisesRegex(Rule, "暂停"):
            r.transaction(r.post, self.a, "photo", "blocked")
        r.transaction(r.control, {"op": "unban", "id": self.a, "rev": 1}, control=True)
        r.transaction(r.post, self.a, "photo", "restored")

    def test_archive_and_screen_only_contain_approved_photos(self):
        r = self.r
        self.live.transaction(self.live.join, "a", "别场", "其他")
        r.transaction(
            r.control, {"op": "cut", "kind": "photos", "rev": 1}, control=True
        )
        for key in ("approved", "pending", "rejected", "removed"):
            r.db.execute(
                "insert into assets values(?,?,?,?)",
                (key, r.env, "image/jpeg", key.encode()),
            )
            post = r.transaction(r.post, self.a, "photo", key)
            if key != "pending":
                r.transaction(r.review, post, "approved" if key == "removed" else key)
            if key == "removed":
                r.transaction(r.review, post, "removed")
        self.assertEqual([p["body"] for p in r.feed("screen")["posts"]], ["approved"])
        with ZipFile(BytesIO(archive(r))) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(
                [p for p in z.namelist() if p.startswith("photos/")],
                ["photos/approved.jpg"],
            )
            self.assertEqual(z.read("photos/approved.jpg"), b"approved")

            def rows(file):
                return list(
                    load_workbook(BytesIO(z.read(file + ".xlsx"))).active.values
                )[1:]

            self.assertEqual(rows("06-照片"), [(1, "approved.jpg")])
            self.assertEqual([row[:2] for row in rows("01-签到")], [(1, "同名")])
            self.assertEqual(
                [row[:3] for row in rows("02-祝福")], [(1, "首条祝福", "approved")]
            )
            self.assertEqual(rows("07-统计")[0][:3], ("rehearsal", 1, 5))


class PhotoHTTP(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        env = patch.dict(os.environ, {"GALA_USER": "admin", "DEEPSEEK_API_KEY": ""})
        env.start()
        self.addCleanup(env.stop)
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        pw = secrets.token_hex(16)
        server = TestServer(create(Path(folder.name), pw, "http://127.0.0.1"))
        self.host = TestClient(server)
        self.guest = TestClient(server)
        await self.host.start_server()
        self.addAsyncCleanup(self.host.close)
        self.addAsyncCleanup(self.guest.close)
        self.admin = {"X-Role": "admin", "X-Gala": "1"}
        self.headers = {"X-Gala": "1"}
        resp = await self.host.post(
            "/api/login", json={"user": "admin", "password": pw}, headers=self.admin
        )
        self.assertEqual(resp.status, 200)
        await self.control("toggle", key="uploads")
        await self.join("甲")
        buf = BytesIO()
        Image.new("RGB", (6, 6)).save(buf, "PNG")
        self.raw = buf.getvalue()

    async def state(self):
        return await (await self.host.get("/api/state", headers=self.admin)).json()

    async def control(self, op, **values):
        payload = dict(op=op, rev=(await self.state())["rev"], **values)
        resp = await self.host.post("/api/do", json=payload, headers=self.admin)
        self.assertEqual(resp.status, 200, await resp.text())

    async def join(self, name):
        await self.guest.get(
            (await self.state())["url"].replace("http://127.0.0.1", "")
        )
        resp = await self.guest.post(
            "/api/do", headers=self.headers, json={"op": "join", "name": name}
        )
        self.assertEqual(resp.status, 200, await resp.text())

    async def upload(self):
        return await self.guest.post("/api/upload", data=self.raw, headers=self.headers)

    async def test_photo_access_by_review_state(self):
        resp = await self.upload()
        self.assertEqual(resp.status, 200)
        url = "/asset?id=" + (await resp.json())["key"]
        (item,) = (await self.state())["posts"]
        self.assertEqual((await self.guest.get(url)).status, 400)
        await self.control("review", id=item["id"], status="approved")
        self.assertEqual(await (await self.guest.get(url)).read(), photo(self.raw))
        self.assertEqual((await self.guest.get(url + "&env=live")).status, 400)
        await self.control("review", id=item["id"], status="removed")
        self.assertEqual((await self.guest.get(url)).status, 400)

    async def test_reset_during_upload_does_not_attribute_photo_to_new_guest(self):
        loop = asyncio.get_running_loop()
        processing = asyncio.Event()
        proceed = threading.Event()

        def delayed(raw):
            loop.call_soon_threadsafe(processing.set)
            if not proceed.wait(5):
                raise TimeoutError
            return photo(raw)

        with patch("gala.server.photo", delayed):
            task = asyncio.create_task(self.upload())
            try:
                await asyncio.wait_for(processing.wait(), 3)
                await self.control("reset", confirm=True)
                await self.control("toggle", key="uploads")
                await self.join("乙")
            finally:
                proceed.set()
                response = await task
        self.assertEqual((await self.state())["posts"], [])
        self.assertIn(response.status, (400, 401, 403, 409))

    async def test_reset_during_wish_does_not_publish_under_new_name(self):
        processing = asyncio.Event()
        proceed = asyncio.Event()
        original = web.Request.json

        async def delayed(req, *args, **kwargs):
            data = await original(req, *args, **kwargs)
            if data.get("op") == "wish":
                processing.set()
                await asyncio.wait_for(proceed.wait(), 5)
            return data

        async def submit():
            return await self.guest.post(
                "/api/do", headers=self.headers, json={"op": "wish", "text": "旧场祝福"}
            )

        with patch.object(web.Request, "json", delayed):
            task = asyncio.create_task(submit())
            try:
                await asyncio.wait_for(processing.wait(), 3)
                await self.control("reset", confirm=True)
                await self.join("乙")
            finally:
                proceed.set()
                response = await task
        self.assertEqual((await self.state())["posts"], [])
        self.assertIn(response.status, (400, 401, 403, 409))
