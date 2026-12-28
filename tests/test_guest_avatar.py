"""Private guest pictures. Use isolated SQLite, synthetic pixels and fake Mini IDs."""

import asyncio
from base64 import b64decode, b64encode
from io import BytesIO
import json
from pathlib import Path
import secrets
import sqlite3
import tempfile
from threading import Event
import unittest
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from zipfile import ZipFile

from aiohttp import DummyCookieJar
from aiohttp.test_utils import TestClient, TestServer
from PIL import Image

from gala.server import Service, create
from gala.engine import database, Room


class ExistingGuests(unittest.TestCase):
    def test_open_the_pre_portrait_database_twice(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "event.sqlite3"
            old = sqlite3.connect(path)
            old.executescript("""
                CREATE TABLE people(env TEXT,id INTEGER,identity TEXT,name TEXT,joined INTEGER,
                                    bot INTEGER,ban INTEGER DEFAULT 0,
                                    PRIMARY KEY(env,id),UNIQUE(env,identity));
                INSERT INTO people VALUES ('rehearsal',1,'demo:old','旧来宾',10,0,0);
            """)
            old.close()
            for _ in range(2):
                db = database(path)
                try:
                    room = Room(db, "rehearsal")
                    self.assertEqual(room.transaction(room.join, "demo:old", "新昵称"), 1)
                    self.assertEqual(room.members()[1], "旧来宾")
                    self.assertFalse(room.feed("guest", 1)["me"].get("avatar"))
                    self.assertEqual(room.transaction(room.join, "demo:other", "小满"), 2)
                finally:
                    db.close()


class GuestAvatar(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict("os.environ", {
            "GALA_USER": "admin", "GALA_ENTRY": "mini",
            "GALA_MINI_APPID": "mock-app", "GALA_MINI_SECRET": "mock-secret",
            "BANQUET_WX_HOST": "", "DEEPSEEK_API_KEY": "", "GALA_PHOTO_REVIEW_URL": "",
        }))
        self.enterContext(patch.object(Service, "mini_identity", return_value="mini:test-user"))
        self.password = secrets.token_urlsafe(24)
        self.origin = "http://127.0.0.1"
        app = create(folder, self.password, self.origin)
        self.client = TestClient(TestServer(app), cookie_jar=DummyCookieJar())
        self.addAsyncCleanup(self.client.close)
        await self.client.start_server()
        self.admin = {}
        for env in ("rehearsal", "live"):
            res = await self.post("/api/login", {}, env, user="admin",
                                  password=self.password, confirm=True)
            key = "admin_" + env
            self.admin[env] = {"X-Role": "admin", "Cookie": key + "=" + res.cookies[key].value}
        buf = BytesIO()
        Image.new("RGBA", (720, 480), (68, 134, 80, 200)).save(buf, format="PNG")
        self.png = buf.getvalue()
        self.avatar = b64encode(self.png).decode("ascii")

    async def post(self, path, headers, env="rehearsal", *, denied=False, **body):
        response = await self.client.post(
            path, params={"env": env}, data=BytesIO(json.dumps(body).encode()),
            headers={"X-Gala": "1", "Origin": self.origin, "Content-Type": "application/json", **headers},
        )
        if denied:
            self.assertTrue(400 <= response.status < 500, response.status)
        else:
            self.assertEqual(response.status, 200, await response.text())
        return response

    async def state(self, headers=None, env="rehearsal"):
        res = await self.client.get("/api/state", params={"env": env},
                                    headers=self.admin[env] if headers is None else headers)
        self.assertEqual(res.status, 200)
        return await res.json()

    async def control(self, op, **data):
        await self.post("/api/do", self.admin["rehearsal"], op=op, rev=(await self.state())["rev"], **data)

    async def form(self):
        url = (await self.state())["url"].removeprefix(self.origin)
        scan = await self.client.get(url, allow_redirects=False)
        return {"Cookie": "form_rehearsal=" + scan.cookies["form_rehearsal"].value}

    async def join(self, name, **extras):
        joined = await self.post("/api/do", await self.form(), op="join", name=name, **extras)
        return {"Cookie": "guest_rehearsal=" + joined.cookies["guest_rehearsal"].value}

    def check_avatar(self, me):
        prefix, encoded = me["avatar"].split(",", 1)
        self.assertEqual(prefix, "data:image/jpeg;base64")
        with Image.open(BytesIO(b64decode(encoded, validate=True))) as image:
            image.load()
            self.assertEqual(image.format, "JPEG")
            self.assertLessEqual(max(image.size), 256)
        return encoded

    async def test_h5_avatar_is_only_visible_to_its_owner(self):
        phone = await self.join("枫叶", avatar=self.avatar, id=9999, wish="新年快乐")
        me = (await self.state(phone))["me"]
        self.assertEqual((me["name"], me["id"]), ("枫叶", 1))
        encoded = self.check_avatar(me)
        other = await self.join("云朵")
        self.assertFalse((await self.state(other))["me"].get("avatar"))
        ticket = await (await self.post("/api/screen", self.admin["rehearsal"])).json()
        screen = {"X-Role": "screen", "X-Screen": ticket["token"]}
        for scene in ("wall", "photos"):
            await self.control("cut", kind=scene)
            for headers in (None, screen, other, {}):
                state = await self.state(headers)
                payload = json.dumps(state)
                self.assertNotIn(encoded, payload)
                self.assertNotIn(self.avatar, payload)
                self.assertFalse(any(post["kind"] == "photo" for post in state.get("posts", [])))
        self.assertEqual((await self.state(phone))["me"]["avatar"], me["avatar"])
        archive = await self.client.get("/api/archive", headers=self.admin["rehearsal"])
        self.assertEqual(archive.status, 200)
        with ZipFile(BytesIO(await archive.read())) as package:
            self.assertFalse(any(name.startswith("photos/") for name in package.namelist()))
            for name in package.namelist():
                raw = package.read(name)
                self.assertNotIn(encoded.encode(), raw)
                self.assertNotIn(b64decode(encoded), raw)

    async def test_repeated_mini_openid_keeps_one_registration_and_avatar(self):
        async def scan():
            url = (await self.state(env="live"))["url"]
            ticket = parse_qs(urlsplit(url).query)["t"][0]
            res = await self.post("/api/mini", {}, "live", ticket=ticket, code="test-code")
            return {"X-Mini": (await res.json())["session"]}

        joined = await self.post("/api/do", await scan(), "live", op="join",
                                 name="小岚", avatar=self.avatar)
        guest = {"X-Mini": (await joined.json())["session"]}
        me = (await self.state(guest, "live"))["me"]
        self.assertEqual((me["id"], me["name"]), (1, "小岚"))
        encoded = self.check_avatar(me)
        again = (await self.state(await scan(), "live"))["me"]
        self.assertEqual((again["id"], again["avatar"]), (1, me["avatar"]))
        admin = await self.state(env="live")
        self.assertEqual(admin["count"], 1)
        self.assertNotIn(encoded, json.dumps(admin))

    async def test_invalid_or_oversize_avatar_does_not_consume_an_id(self):
        form = await self.form()
        # The PNG is valid even with trailing padding. Enforce the decoded byte limit.
        oversized = self.png.ljust(2 * 1024 * 1024 + 1, b"\0")
        for avatar in ("!bad!", "data:image/png;base64," + self.avatar,
                       b64encode(b"not an image").decode(), b64encode(oversized).decode()):
            await self.post("/api/do", form, denied=True, op="join", name="测试", avatar=avatar)
        self.assertEqual((await self.state())["count"], 0)
        phone = await self.join("访客")
        self.assertEqual((await self.state(phone))["me"]["id"], 1)

    async def test_pack_restores_original_avatar_and_reset_clears_it(self):
        guest = await self.join("小雪", avatar=self.avatar)
        original = (await self.state(guest))["me"]
        encoded = self.check_avatar(original)
        await self.control("useTestPack")
        self.assertNotIn(encoded, json.dumps(await self.state(guest)))
        self.assertNotIn(encoded, json.dumps(await self.state()))
        await self.control("leaveTestPack", confirm=True)
        self.assertEqual((await self.state(guest))["me"]["avatar"], original["avatar"])
        await self.control("reset", confirm=True)
        new = (await self.state(await self.join("新来宾")))["me"]
        self.assertEqual(new["id"], original["id"])
        self.assertFalse(new.get("avatar"))
        self.assertNotIn("me", await self.state(guest))

    async def test_inflight_avatar_cannot_recreate_a_guest_after_factory_reset(self):
        started, resume = Event(), Event()

        def delayed(_):
            started.set()
            if not resume.wait(timeout=5):
                raise AssertionError("Test did not release the avatar worker")
            return b"delayed-image"

        with patch("gala.server.portrait", side_effect=delayed):
            pending = asyncio.create_task(self.post(
                "/api/do", await self.form(), denied=True, op="join", name="迟到", avatar=self.avatar,
            ))
            try:
                self.assertTrue(await asyncio.to_thread(started.wait, 3))
                await self.post("/api/factory-reset", self.admin["rehearsal"],
                                confirm=True, phrase="完全重置", password=self.password,
                                rev=(await self.state())["rev"])
            finally:
                resume.set()
                await pending
        self.assertEqual((await self.state({}))["count"], 0)
