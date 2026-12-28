from pathlib import Path
import tempfile, unittest
from aiohttp.test_utils import TestClient, TestServer
from gala.server import create
import secrets


class Access(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.folder = tempfile.TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.pw = secrets.token_hex(16)
        self.client = TestClient(
            TestServer(create(Path(self.folder.name), self.pw, "http://127.0.0.1"))
        )
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.h = {"X-Gala": "1", "X-Role": "admin"}

    async def login(self):
        resp = await self.client.post(
            "/api/login", headers=self.h, json={"user": "admin", "password": self.pw}
        )
        self.assertEqual(resp.status, 200)

    async def test_rehearsal_preview(self):
        self.assertEqual((await self.client.get("/preview")).status, 400)
        await self.login()
        self.assertEqual((await self.client.get("/preview?env=live")).status, 400)
        self.assertEqual((await self.client.get("/preview?env=rehearsal")).status, 200)
        snapshot = await (await self.client.get("/api/state")).json()
        self.assertTrue(snapshot["form"])
        self.assertEqual(snapshot["count"], 0)
        self.assertNotIn("people", snapshot)

    async def test_role(self):
        self.assertEqual(
            (await self.client.get("/api/state", headers=self.h)).status, 401
        )
        await self.login()
        data = await (
            await self.client.post("/api/screen", headers=self.h, json={})
        ).json()
        read = {"X-Role": "screen", "X-Gala": "1", "X-Screen": data["token"]}
        self.assertEqual(
            (await self.client.get("/api/state", headers=read)).status, 200
        )
        self.assertEqual(
            (await self.client.get("/api/state?env=live", headers=read)).status, 401
        )
        self.assertEqual(
            (
                await self.client.post(
                    "/api/do", headers=read, json={"op": "seed", "count": 2, "rev": 0}
                )
            ).status,
            400,
        )
        guest = await (await self.client.get("/api/state")).json()
        self.assertNotIn("people", guest)
        self.assertNotIn("quiz", guest["config"])
        self.assertNotIn("url", guest)

    async def test_scan(self):
        await self.login()
        guest = {"X-Gala": "1"}

        async def join():
            return await self.client.post(
                "/api/do", json={"op": "join", "name": "云"}, headers=guest
            )

        await self.client.get("/enter?env=rehearsal&t=invalid")
        self.assertEqual((await join()).status, 400)
        data = await (await self.client.get("/api/state", headers=self.h)).json()
        await self.client.get(data["url"].replace("http://127.0.0.1", ""))
        self.assertEqual((await join()).status, 200)
        self.assertEqual((await join()).status, 200)
        self.assertEqual(
            (await (await self.client.get("/api/state")).json())["count"], 1
        )

    async def test_live(self):
        creds = {"user": "admin", "password": self.pw}
        r = await self.client.post("/api/login?env=live", json=creds, headers=self.h)
        self.assertEqual(r.status, 400)
        await self.client.post(
            "/api/login?env=live", json={**creds, "confirm": True}, headers=self.h
        )
        # A complete plan still cannot authorize real payouts.
        configured = await self.client.post(
            "/api/do?env=live",
            headers=self.h,
            json={
                "op": "save",
                "key": "rain",
                "confirm": True,
                "rev": 0,
                "value": {"plan": [50_000] * 4, "cap": 200_000},
            },
        )
        self.assertEqual(configured.status, 200)
        r = await self.client.post(
            "/api/do?env=live",
            headers=self.h,
            json={
                "op": "start",
                "kind": "rain",
                "rev": (await configured.json())["rev"],
            },
        )
        self.assertEqual(r.status, 400)
        self.assertIn("正式发放", (await r.json())["error"])
        self.assertEqual(
            (await self.client.get("/api/state", headers=self.h)).status, 401
        )
