"""Factory reset through isolated HTTP clients. No deployment or external services."""

import asyncio
import secrets
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from threading import Event
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from aiohttp import DummyCookieJar
from aiohttp.test_utils import TestClient, TestServer

from gala.config import DEFAULT
from gala.server import create
from gala.wechat import WechatNames


class FactoryReset(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.password = secrets.token_urlsafe(24)
        self.enterContext(patch.dict("os.environ", {
            "GALA_USER": "admin", "GALA_ENTRY": "h5", "BANQUET_WX_HOST": "",
            "DEEPSEEK_API_KEY": "", "GALA_PHOTO_REVIEW_URL": "",
        }))
        self.clock = self.enterContext(patch("gala.engine.now", return_value=150_000))
        self.enterContext(patch("gala.server.now", return_value=150_000))

    async def open_server(self, cloud=False):
        self.origin = "https://gala.example.org" if cloud else "http://127.0.0.1"
        app = create(self.folder, self.password, self.origin, rehearsal_only=cloud)
        # Retain old cookies explicitly, even if reset expires the browser's copy.
        self.client = TestClient(TestServer(app), cookie_jar=DummyCookieJar())
        self.addAsyncCleanup(self.client.close)
        await self.client.start_server()
        self.admin = {}
        for env in (["rehearsal"] if cloud else ["rehearsal", "live"]):
            await self.login(env)

    async def post(self, path, env, headers, body):
        return await self.client.post(
            path, params={"env": env}, json=body,
            headers={"X-Gala": "1", "Origin": self.origin, **headers},
        )

    async def login(self, env):
        response = await self.post("/api/login", env, {}, {
            "user": "admin", "password": self.password, "confirm": True,
        })
        self.assertEqual(response.status, 200)
        key = "admin_" + env
        self.admin[env] = {"X-Role": "admin", "Cookie": key + "=" + response.cookies[key].value}

    async def state(self, env="rehearsal", headers=None):
        response = await self.client.get(
            "/api/state", params={"env": env},
            headers=self.admin[env] if headers is None else headers,
        )
        self.assertEqual(response.status, 200)
        return await response.json()

    async def control(self, op, env="rehearsal", **data):
        rev = (await self.state(env))["rev"]
        response = await self.post("/api/do", env, self.admin[env], dict(op=op, rev=rev, **data))
        self.assertEqual(response.status, 200, await response.text())

    async def reset(self, env="rehearsal", *, denied=False, headers=None, **data):
        body = dict(confirm=True, phrase="完全重置", password=self.password,
                    rev=(await self.state(env))["rev"])
        response = await self.post(
            "/api/factory-reset", env,
            self.admin[env] if headers is None else headers, {**body, **data},
        )
        if denied:
            self.assertTrue(400 <= response.status < 500, response.status)
        else:
            self.assertEqual(response.status, 200, await response.text())
            self.assertTrue((await response.json())["ok"])

    async def register(self, path):
        scan = await self.client.get(path, allow_redirects=False)
        form = {"Cookie": "form_rehearsal=" + scan.cookies["form_rehearsal"].value}
        joined = await self.post("/api/do", "rehearsal", form,
                                 dict(op="join", name="小云", wish="新年快乐"))
        self.assertEqual(joined.status, 200)
        guest = {"Cookie": "guest_rehearsal=" + joined.cookies["guest_rehearsal"].value}
        self.assertEqual((await self.state(headers=guest))["me"]["id"], 1)
        return form, guest

    async def test_requires_current_admin_explicit_confirmation_password_and_revision(self):
        await self.open_server()
        await self.control("seed", count=2)
        for invalid in (
            {"headers": {}}, {"headers": self.admin["live"]},
            {"headers": {**self.admin["rehearsal"], "X-Role": "guest"}},
            {"password": "wrong"}, {"confirm": False}, {"confirm": 1},
            {"phrase": "重置彩排"}, {"rev": 0},
        ):
            with self.subTest(field=next(iter(invalid))):
                await self.reset(denied=True, **invalid)
                self.assertEqual((await self.state())["count"], 2)

    async def test_other_room_busy_or_automatic_blocks_reset(self):
        await self.open_server()
        await self.control("seed", count=2)
        await self.control("start", "live", kind="quiz")
        await self.reset(denied=True)
        await self.control("pause", "live")
        await self.reset(denied=True)
        self.assertEqual((await self.state())["count"], 2)
        await self.control("end", "live", confirm=True)
        await self.control("auto")
        self.assertTrue((await self.state())["auto"])
        await self.reset("live", denied=True)
        await self.control("manual")
        await self.reset("live")
        await self.login("rehearsal")
        self.assertEqual((await self.state())["people"], [])

    async def test_clear_both_rooms_sessions_assets_and_accounting_across_restart(self):
        await self.open_server()
        env = "rehearsal"
        old_admin = self.admin.copy()
        url = (await self.state())["url"].removeprefix(self.origin)
        form, guest = await self.register(url)
        await self.control("seed", count=3)
        await self.control("save", key="rain", value={"plan": [5000]}, confirm=True)
        await self.control("start", kind="rain")
        self.clock.return_value += 5100
        await self.control("bots")
        await self.control("end", confirm=True)
        await self.control("start", kind="quiz")
        await self.control("bots")
        await self.control("end", confirm=True)
        self.assertGreater((await self.state())["spent"], 0)
        await self.control("save", "live", key="landing", value="photos")
        sound = await self.client.post(
            "/api/upload?env=live&kind=sound", data=b"sample",
            headers={**self.admin["live"], "X-Gala": "1", "Content-Type": "audio/mpeg"},
        )
        self.assertEqual(sound.status, 200)
        key = (await sound.json())["key"]
        await self.control("save", "live", key="theme", value={**DEFAULT["theme"], "sound": key})
        issue = await self.post("/api/screen", env, self.admin[env], {})
        screen = {"X-Role": "screen", "X-Screen": (await issue.json())["token"]}
        frame = (await self.state(headers=screen))["frame"]
        receipt = await self.post("/api/projection", env, screen,
                                  dict(tab=secrets.token_hex(16), seq=1, frame=frame))
        self.assertTrue((await receipt.json())["primary"])
        tables = ("people", "posts", "answers", "ledger", "results", "assets", "sessions")
        db_path = self.folder / "event.sqlite3"
        with closing(sqlite3.connect(db_path)) as db:
            for table in tables:
                self.assertTrue(db.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone(), table)
        await self.reset()
        with closing(sqlite3.connect(db_path)) as db:
            for table in tables:
                self.assertFalse(db.execute(f"SELECT 1 FROM {table} LIMIT 1").fetchone(), table)
        for room, headers in [*old_admin.items(), (env, screen)]:
            response = await self.client.get("/api/state?env=" + room, headers=headers)
            self.assertEqual(response.status, 401)
        stale = await self.client.get(url, allow_redirects=False)
        self.assertIn("expired=1", stale.headers["Location"])
        for headers in (form, guest):
            response = await self.post("/api/do", env, headers, dict(op="join", name="旧会话"))
            self.assertTrue(400 <= response.status < 500)
        for room in old_admin:
            await self.login(room)
        for restarted in (False, True):
            if restarted:
                await self.client.close()
                await self.open_server()
            for room in old_admin:
                state = await self.state(room)
                self.assertEqual(state["config"], DEFAULT)
                self.assertEqual(state["live"]["kind"], "home")
                self.assertEqual((state["people"], state["posts"], state["spent"]), ([], [], 0))
                self.assertFalse(state["projection"]["primary"] or state["projection"]["devices"])
                self.assertFalse(state["backup"] or state["redraw"] or state["auto"])
        await self.register((await self.state())["url"].removeprefix(self.origin))
        self.assertNotIn("me", await self.state(headers=guest))

    async def test_cloud_reset_stays_rehearsal_only(self):
        await self.open_server(cloud=True)
        await self.control("seed", count=3)
        await self.reset()
        await self.login("rehearsal")
        self.assertEqual((await self.state())["people"], [])
        for path in ("/api/state", "/api/factory-reset"):
            res = await self.post(path, "live", self.admin["rehearsal"], {})
            self.assertEqual(res.status, 403)
        health = await (await self.client.get("/api/health")).json()
        self.assertEqual(health, {"ok": True, "rehearsalOnly": True, "origin": self.origin})

    async def test_sqlite_failure_rolls_back_deletions_and_preserves_sessions(self):
        await self.open_server()
        env = "rehearsal"
        await self.control("save", "live", key="landing", value="photos")
        await self.control("toggle", key="uploads")
        before = await self.state()
        form, guest = await self.register(before["url"].removeprefix(self.origin))
        with closing(sqlite3.connect(self.folder / "event.sqlite3")) as db:
            # The room deletion follows removal of guests, wishes and sessions.
            db.execute("""CREATE TRIGGER fail_reset BEFORE DELETE ON room
                          BEGIN SELECT RAISE(ABORT, 'test failure'); END""")
            snapshot = list(db.iterdump())
            with self.assertLogs(level="ERROR"):
                response = await self.post("/api/factory-reset", env, self.admin[env], {
                    "confirm": True, "phrase": "完全重置",
                    "password": self.password, "rev": before["rev"],
                })
            self.assertEqual(response.status, 500)
            self.assertEqual(list(db.iterdump()), snapshot)
            db.execute("DROP TRIGGER fail_reset")
        self.assertEqual((await self.state("live"))["config"]["landing"], "photos")
        self.assertEqual((await self.state())["url"], before["url"])
        self.assertTrue((await self.state(headers=form))["form"])
        self.assertEqual((await self.state(headers=guest))["me"]["name"], "小云")
        await self.reset()

    async def test_reset_forgets_cached_pending_and_in_flight_wechat_names(self):
        names = WechatNames("gala.example.org", "test-app", "test-secret")
        with patch.object(WechatNames, "configured", return_value=names):
            await self.open_server()
        env = "rehearsal"

        def start(key):
            return parse_qs(urlsplit(names.begin(env, key)).query)["state"][0]

        waiting, release = Event(), Event()

        def mock_wechat(endpoint, **params):
            if endpoint == "oauth2/access_token":
                return dict(scope="snsapi_userinfo", access_token=params["code"], openid="test-id")
            if params["access_token"] == "delayed":
                waiting.set()
                if not release.wait(timeout=5):
                    raise AssertionError("Test did not release the simulated profile response")
            return dict(openid="test-id", nickname="小云")

        with patch("gala.wechat.wechat_get", side_effect=mock_wechat):
            self.assertTrue(names.finish(env, "cached", start("cached"), "immediate"))
            self.assertTrue(names.suggestion(env, "cached"))
            pending = start("pending")
            late = asyncio.create_task(asyncio.to_thread(
                names.finish, env, "late", start("late"), "delayed",
            ))
            try:
                self.assertTrue(await asyncio.to_thread(waiting.wait, 3))
                await self.reset()
            finally:
                release.set()
                accepted = await late
            self.assertFalse(accepted)
            self.assertFalse(names.finish(env, "pending", pending, "immediate"))
            self.assertFalse(names.suggestion(env, "cached"))
            self.assertFalse(names.suggestion(env, "late"))
            self.assertTrue(names.finish(env, "fresh", start("fresh"), "immediate"))
