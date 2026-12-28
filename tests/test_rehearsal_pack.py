"""Switch a temporary rehearsal into and out of the bundled demo, entirely offline."""

import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp import DummyCookieJar
from aiohttp.test_utils import TestClient, TestServer

from gala.config import DEFAULT
from gala.server import create


class RehearsalPack(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.password = secrets.token_urlsafe(24)
        self.origin = "http://127.0.0.1"
        self.enterContext(patch.dict("os.environ", {
            "GALA_USER": "admin", "GALA_ENTRY": "h5", "BANQUET_WX_HOST": "",
            "DEEPSEEK_API_KEY": "", "GALA_PHOTO_REVIEW_URL": "",
        }))
        self.clock = self.enterContext(patch("gala.engine.now", return_value=150_000))
        self.enterContext(patch("gala.server.now", return_value=150_000))
        await self.open_server()

    async def open_server(self):
        app = create(self.folder, self.password, self.origin)
        self.client = TestClient(TestServer(app), cookie_jar=DummyCookieJar())
        self.addAsyncCleanup(self.client.close)
        await self.client.start_server()
        self.admin = {}
        for env in ("rehearsal", "live"):
            response = await self.post("/api/login", {
                "user": "admin", "password": self.password, "confirm": True,
            }, env, {})
            key = "admin_" + env
            self.admin[env] = {"X-Role": "admin", "Cookie": key + "=" + response.cookies[key].value}

    async def post(self, path, body, env="rehearsal", headers=None, *, denied=False):
        auth = self.admin[env] if headers is None else headers
        response = await self.client.post(
            path, params={"env": env}, json=body,
            headers={"X-Gala": "1", "Origin": self.origin, **auth},
        )
        if denied:
            self.assertTrue(400 <= response.status < 500, response.status)
        else:
            self.assertEqual(response.status, 200, await response.text())
        return response

    async def state(self, env="rehearsal", headers=None):
        res = await self.client.get("/api/state", params={"env": env},
                                    headers=self.admin[env] if headers is None else headers)
        self.assertEqual(res.status, 200)
        return await res.json()

    async def control(self, op, *, env="rehearsal", denied=False, **args):
        rev = (await self.state(env))["rev"]
        return await self.post("/api/do", {"op": op, "rev": rev, **args}, env, denied=denied)

    async def join(self, name):
        url = (await self.state())["url"].removeprefix(self.origin)
        scan = await self.client.get(url, allow_redirects=False)
        form = {"Cookie": "form_rehearsal=" + scan.cookies["form_rehearsal"].value}
        joined = await self.post("/api/do", dict(op="join", name=name, wish="新年快乐"), headers=form)
        guest = {"Cookie": "guest_rehearsal=" + joined.cookies["guest_rehearsal"].value}
        return form, guest

    async def assert_phone_expired(self, form, guest):
        await self.post("/api/do", dict(op="join", name="旧表单"), headers=form, denied=True)
        await self.post("/api/do", dict(op="wish", text="旧手机"), headers=guest, denied=True)

    async def test_switch_keeps_control_and_display_but_isolates_phones_and_history(self):
        await self.control("save", key="landing", value="photos")
        original_phone = await self.join("原场来宾")
        await self.control("seed", count=2)
        await self.control("save", key="rain", value={"plan": [5000]}, confirm=True)
        await self.control("start", kind="rain")
        self.clock.return_value += 5100
        await self.control("bots")
        await self.control("end", confirm=True)
        original = await self.state()
        self.assertGreater(original["spent"], 0)
        self.assertEqual(original["testPack"], dict(active=False, people=124, wishes=17, photos=84))

        ticket = await (await self.post("/api/screen", {})).json()
        screen = {"X-Role": "screen", "X-Screen": ticket["token"]}
        tab = secrets.token_hex(16)

        async def acknowledge(seq):
            frame = (await self.state(headers=screen))["frame"]
            ack = await self.post("/api/projection", dict(tab=tab, seq=seq, frame=frame), headers=screen)
            self.assertTrue((await ack.json())["primary"])
            self.assertTrue((await self.state())["online"])

        await acknowledge(1)
        await self.control("useTestPack")
        await acknowledge(2)
        self.assertIsNone((await self.state("live"))["source"])
        await self.control("sync", env="live", source=original["config"], keys=["theme"],
                           confirm=True, denied=True)
        await self.assert_phone_expired(*original_phone)
        active = await self.state()
        self.assertTrue(active["testPack"]["active"])
        self.assertEqual(active["live"]["kind"], "wall")
        self.assertEqual((active["count"], active["rounds"], active["spent"]), (124, 0, 0))
        self.assertTrue(all(p["bot"] for p in active["people"]))
        self.assertEqual(len(active["posts"]), 101)
        for kind, count in (("wish", 17), ("photo", 84)):
            posts = [p for p in active["posts"] if p["kind"] == kind]
            self.assertEqual(len(posts), count)
            self.assertTrue(all(p["status"] == "approved" for p in posts))
        sample = next(p["body"] for p in active["posts"] if p["kind"] == "photo")
        asset = await self.client.get("/asset", params={"id": sample}, headers=screen)
        self.assertEqual(asset.status, 200)
        self.assertTrue(asset.content_type.startswith("image/") and await asset.read())
        demo_phone = await self.join("测试中加入")
        await self.control("save", key="landing", value="wall")
        await self.control("leaveTestPack", confirm=True)
        await acknowledge(3)
        await self.assert_phone_expired(*demo_phone)
        restored = await self.state()
        await self.assert_phone_expired(*demo_phone)
        await self.post("/api/do", dict(op="wish", text="回到原场"), headers=original_phone[1])
        self.assertFalse(restored["testPack"]["active"])
        for field in ("people", "posts", "config", "rounds", "spent", "rainBudget"):
            self.assertEqual(restored[field], original[field], field)
        self.assertGreaterEqual((await self.client.get("/asset", params={"id": sample})).status, 400)

    async def test_switch_requires_idle_rehearsal_admin_and_confirmation(self):
        await self.control("useTestPack", env="live", denied=True)
        _, guest = await self.join("模拟来宾")
        await self.post("/api/do", dict(op="useTestPack", rev=(await self.state())["rev"]),
                        headers=guest, denied=True)
        await self.control("start", kind="quiz")
        await self.control("useTestPack", denied=True)
        await self.control("end", confirm=True)
        await self.control("auto")
        await self.control("useTestPack", denied=True)
        await self.control("manual")
        await self.control("useTestPack", rev=-1, denied=True)
        await self.control("useTestPack")
        await self.control("reset", confirm=True, denied=True)
        await self.control("leaveTestPack", denied=True)
        await self.control("start", kind="quiz")
        await self.control("leaveTestPack", confirm=True, denied=True)
        await self.control("end", confirm=True)
        self.assertTrue((await self.state())["testPack"]["active"])

    async def test_partial_install_does_not_replace_existing_people_or_files(self):
        from gala.config import Rule
        from gala import rehearsal_pack
        await self.control("seed", count=3)
        original = await self.state()
        def fail(room, images):
            room.seed(1)
            raise Rule("测试中断")
        with patch.object(rehearsal_pack, "populate", fail):
            await self.control("useTestPack", denied=True)
        after = await self.state()
        for name in ("people", "posts", "config", "testPack", "rev"):
            self.assertEqual(after[name], original[name])
        await self.control("useTestPack")
        await self.control("leaveTestPack", confirm=True)
        self.assertEqual((await self.state())["people"], original["people"])

    async def test_restart_retains_one_pack_and_the_original_snapshot(self):
        await self.control("seed", count=4)
        before = await self.state()
        await self.control("useTestPack")
        # Double clicks may be rejected or treated as idempotent. Neither may
        # append another pack or overwrite the original rehearsal snapshot.
        again = await self.client.post("/api/do", headers={**self.admin["rehearsal"], "X-Gala": "1"},
                                       json=dict(op="useTestPack", rev=(await self.state())["rev"]))
        self.assertTrue(again.status == 200 or 400 <= again.status < 500)
        self.assertEqual((await self.state())["count"], 124)
        await self.client.close()
        await self.open_server()
        self.assertTrue((await self.state())["testPack"]["active"])
        await self.control("leaveTestPack", confirm=True)
        after = await self.state()
        self.assertEqual(after["people"], before["people"])
        self.assertEqual(after["posts"], before["posts"])

    async def test_factory_reset_discards_pack_and_saved_rehearsal(self):
        await self.control("seed", count=7)
        await self.control("save", key="landing", value="photos")
        await self.control("useTestPack")
        await self.post("/api/factory-reset", dict(
            confirm=True, phrase="完全重置", password=self.password, rev=(await self.state())["rev"],
        ))
        await self.client.close()
        await self.open_server()
        clean = await self.state()
        self.assertFalse(clean["testPack"]["active"])
        self.assertEqual((clean["people"], clean["posts"], clean["config"]), ([], [], DEFAULT))
        await self.control("leaveTestPack", confirm=True, denied=True)
        self.assertEqual((await self.state())["count"], 0)
