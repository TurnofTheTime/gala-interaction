"""Test mini admission and simulated packet accounting with no WeChat traffic."""

import asyncio
import os
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch
from urllib.parse import parse_qs, urlsplit

from aiohttp import DummyCookieJar
from aiohttp.test_utils import TestClient, TestServer

from gala.server import create


class MiniSafety(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.password = secrets.token_urlsafe(24)
        self.enterContext(
            patch.dict(
                os.environ,
                {
                    "GALA_USER": "admin",
                    "GALA_ENTRY": "mini",
                    "GALA_MINI_APPID": "mock-app",
                    "GALA_MINI_SECRET": "mock-secret",
                    "BANQUET_WX_HOST": "",
                    "DEEPSEEK_API_KEY": "",
                    "GALA_PHOTO_REVIEW_URL": "",
                },
            )
        )
        self.server_time = self.enterContext(patch("gala.server.now", return_value=100_000))
        self.clock = self.enterContext(patch("gala.engine.now", return_value=100_000))
        wx = self.enterContext(patch("gala.server.ClientSession"))
        self.outbound = MagicMock()
        wx.return_value.__aenter__.return_value.get = self.outbound
        self.reply = MagicMock(status=200)
        self.reply.json = AsyncMock(
            return_value={"openid": "mock-member", "session_key": "private"}
        )
        self.outbound.return_value.__aenter__.return_value = self.reply
        await self.open_client()

    async def open_client(self, cloud=False):
        origin = "https://gala.example.org" if cloud else "http://127.0.0.1"
        app = create(self.folder, self.password, origin, rehearsal_only=cloud)
        self.client = TestClient(TestServer(app), cookie_jar=DummyCookieJar())
        self.addAsyncCleanup(self.client.close)
        await self.client.start_server()
        self.admin = {}
        for env in ["rehearsal"] if cloud else ["rehearsal", "live"]:
            login = await self.client.post(
                "/api/login?env=" + env,
                headers={"X-Gala": "1"},
                json={"user": "admin", "password": self.password, "confirm": True},
            )
            self.assertEqual(login.status, 200)
            key = "admin_" + env
            self.admin[env] = {
                "X-Role": "admin",
                "Cookie": key + "=" + login.cookies[key].value,
            }

    async def state(self, env, headers=None):
        res = await self.client.get(
            "/api/state?env=" + env,
            headers=self.admin[env] if headers is None else headers,
        )
        self.assertEqual(res.status, 200)
        return await res.json()

    async def post(self, env, path, headers, expected, **data):
        res = await self.client.post(
            path + "?env=" + env, headers={"X-Gala": "1", **headers}, json=data
        )
        self.assertEqual(res.status, expected, await res.text())
        return await res.json()

    async def control(self, env, op, expected=200, **data):
        rev = (await self.state(env))["rev"]
        return await self.post(
            env, "/api/do", self.admin[env], expected, op=op, rev=rev, **data
        )

    async def ticket(self, env):
        return parse_qs(urlsplit((await self.state(env))["url"]).query)["t"][0]

    async def signin(self, env, expected=200, ticket=None):
        result = await self.post(
            env,
            "/api/mini",
            {},
            expected,
            code="local-test",
            ticket=ticket or await self.ticket(env),
        )
        if expected != 200:
            self.assertEqual(set(result), {"error"})
            return
        self.assertEqual(set(result), {"session"})
        return {"X-Mini": result["session"]}

    async def register(self, env):
        form = await self.signin(env)
        self.assertTrue((await self.state(env, form))["form"])
        guest = await self.post(env, "/api/do", form, 200, op="join", name="小林")
        return {"X-Mini": guest["session"]}

    async def test_invalid_provider_responses_never_issue_session(self):
        for status, data in [
            (502, {"openid": "test"}),
            (200, {"openid": "test", "errcode": 40029}),
            (200, {"openid": "test", "errcode": False}),
            (200, {"openid": 42}),
            (200, {"openid": "  "}),
            (200, []),
        ]:
            with self.subTest(status=status, data=data):
                self.reply.status = status
                self.reply.json.return_value = data
                await self.signin("live", 400)
        self.reply.json.side_effect = TimeoutError()
        await self.signin("live", 400)
        self.assertFalse(self.outbound.call_args.kwargs["allow_redirects"])

    async def test_scan_cold_start_across_minute_with_reset_and_room_isolation(self):
        env = "rehearsal"
        self.server_time.return_value = 119_500
        ticket = await self.ticket(env)
        other = await self.ticket("live")
        self.server_time.return_value = 120_500
        await self.signin(env, ticket=ticket)
        await self.signin("live", 400, ticket)
        image = await self.client.get("/api/qr?env=rehearsal&t=" + ticket)
        self.assertEqual(image.status, 400)
        await self.control(env, "reset", confirm=True)
        await self.signin(env, 400, ticket)
        self.server_time.return_value = 129_999
        await self.signin("live", ticket=other)
        self.server_time.return_value = 130_000
        await self.signin("live", 400, other)
        await self.signin("live")
        self.assertEqual(self.outbound.call_count, 3)

    async def test_two_phones_private_changes_and_public_cues(self):
        env = "rehearsal"
        one = await self.register(env)
        again = await self.signin(env)
        self.reply.json.return_value = {"openid": "another-member"}
        two = await self.register(env)

        async def poll(headers, previous):
            response = await self.client.get(
                "/api/state", headers=headers, params={"env": env, "tag": previous["tag"]}
            )
            self.assertEqual(response.status, 200)
            return await response.json()

        await self.control(env, "save", key="rain", value={"plan": [5400]}, confirm=True)
        await self.control(env, "start", kind="rain")
        self.clock.return_value += 5100
        first = await self.state(env, one)
        second = await self.state(env, two)
        admin = await self.state(env)
        run = first["live"]["id"]
        receipt = await self.post(env, "/api/do", one, 200, op="claim", run=run, packet="a")
        self.assertEqual((await poll(again, first))["me"]["money"], receipt["amount"])
        self.assertEqual((await poll(self.admin[env], admin))["spent"], receipt["amount"])
        self.assertEqual(await poll(two, second), {"same": True, "time": 100_000})
        self.assertNotIn("same", await poll(two, first))

        # A failed private transaction must not hide the next host change.
        await self.post(env, "/api/do", one, 400, op="claim", run=run, packet="b")
        await self.control(env, "pause")
        self.assertTrue((await poll(two, second))["live"]["pause"])
        await self.control(env, "resetRain", confirm=True)
        self.assertEqual((await poll(one, first))["me"]["money"], 0)
        await self.control(env, "start", kind="quiz")
        first = await self.state(env, one)
        second = await self.state(env, two)
        await self.post(env, "/api/do", one, 200, op="answer",
                        run=first["live"]["id"], idx=0, choice=0)
        self.assertEqual((await poll(one, first))["live"]["choice"], 0)
        self.assertTrue((await poll(two, second))["same"])
        self.clock.return_value += 15_100
        self.assertIn("bins", (await poll(two, second))["live"])

    async def test_full_reset_invalidates_inflight_admission_in_its_room_only(self):
        env = "rehearsal"
        old, live = await self.ticket(env), await self.ticket("live")
        started, resume = asyncio.Event(), asyncio.Event()

        async def delayed(**kwargs):
            started.set()
            await resume.wait()
            return {"openid": "pre-reset"}

        self.reply.json.side_effect = delayed
        request = asyncio.create_task(self.signin(env, 400, old))
        try:
            await asyncio.wait_for(started.wait(), 2)
            await self.control(env, "reset", confirm=True)
        finally:
            resume.set()
        await request
        self.reply.json.side_effect = None
        self.assertNotEqual(old, await self.ticket(env))
        self.assertEqual(live, await self.ticket("live"))
        await self.signin(env, 400, old)
        self.assertEqual(self.outbound.call_count, 1)
        guest = await self.register(env)
        ticket = await self.ticket(env)
        await self.control(env, "resetRain", confirm=True)
        self.assertEqual(ticket, await self.ticket(env))
        self.assertEqual((await self.state(env, guest))["me"]["name"], "小林")

    async def test_rooms_and_providers_isolated_and_live_rain_disabled(self):
        rehearsal = await self.register("rehearsal")
        await self.signin("live", 400, await self.ticket("rehearsal"))
        self.assertFalse((await self.state("live", rehearsal)).get("me"))
        live = await self.register("live")
        wrong_channel = {"Cookie": "guest_live=" + live["X-Mini"]}
        self.assertFalse((await self.state("live", wrong_channel)).get("me"))
        await self.control(
            "live", "save", key="rain", value={"plan": [5400]}, confirm=True
        )
        await self.control("live", "start", 400, kind="rain")
        await self.control("live", "start", kind="opening")
        run = (await self.state("live"))["live"]["id"]
        await self.control(
            "live",
            "transition",
            400,
            kind="rain",
            target="start",
            run=run,
            confirm=True,
        )
        await self.post("live", "/api/do", live, 400, op="claim", run=run, packet="x")
        after = await self.state("live")
        self.assertEqual(
            (after["live"]["id"], after["rounds"], after["spent"]), (run, 0, 0)
        )
        await self.client.close()
        os.environ["GALA_ENTRY"] = "h5"
        await self.open_client()
        await self.signin("live", 400)
        self.assertFalse((await self.state("live", live)).get("me"))
        self.assertEqual((await self.state("live", live))["live"]["id"], "scan")
        await self.client.close()
        await self.open_client(cloud=True)
        await self.signin("rehearsal", 403)
        self.assertFalse((await self.state("rehearsal", rehearsal)).get("me"))

    async def test_concurrent_receipts_restart_and_settlement(self):
        env = "rehearsal"
        guest = await self.register(env)
        another = await self.signin(env)
        self.assertEqual(
            (await self.state(env, another))["me"]["id"],
            (await self.state(env, guest))["me"]["id"],
        )
        await self.control(
            env, "save", key="rain", value={"plan": [5400]}, confirm=True
        )
        await self.control(env, "start", kind="rain")
        self.clock.return_value += 5100
        run = (await self.state(env, guest))["live"]["id"]

        async def claim(headers, packet="a", status=200):
            return await self.post(
                env,
                "/api/do",
                headers,
                status,
                op="claim",
                run=run,
                packet=packet,
                amount=999999,
            )

        receipts = await asyncio.gather(*(claim(h) for h in (guest, another) * 4))
        receipt = receipts[0]
        self.assertTrue(all(value == receipt for value in receipts))
        amount = receipt["amount"]
        self.assertIs(type(amount), int)
        self.assertGreater(amount, 0)
        self.assertEqual(receipt["total"], amount)
        self.assertEqual((await self.state(env))["spent"], amount)
        await self.client.close()
        await self.open_client()
        self.assertEqual(await claim(guest), receipt)
        await claim(another, "b", 400)
        self.clock.return_value += 1200
        second = await claim(guest, "b")
        total = amount + second["amount"]
        self.assertEqual(second["total"], total)
        self.clock.return_value += 30000
        await claim(guest, "c", 400)
        self.assertEqual(await claim(another, "b"), second)
        state = await self.state(env)
        (record,) = state["rainBudget"]["history"]
        self.assertEqual(record["participants"], 1)
        self.assertLessEqual(amount, record["budget"] // 30)
        self.assertEqual(record["spent"], total)
        self.assertEqual(record["left"] + total, record["budget"])
        self.assertEqual(state["spent"], total)
        self.assertEqual((await self.state(env, guest))["me"]["money"], total)
