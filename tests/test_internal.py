"""ECS-side rehearsal uses no external DNS or forwarded client headers."""
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
import secrets

from aiohttp.test_utils import TestClient, TestServer
from gala.server import INTERNAL_ORIGIN, create


class PrivateRehearsal(IsolatedAsyncioTestCase):
    async def test_loopback(self):
        with TemporaryDirectory() as folder:
            pwd = secrets.token_urlsafe(24)
            site = create(Path(folder), pwd, INTERNAL_ORIGIN, rehearsal_only=True, internal=True)
            async with TestClient(TestServer(site)) as client:
                headers = {"Host": "127.0.0.1:18899", "Origin": INTERNAL_ORIGIN, "X-Gala": "1"}
                for edit in ({"Origin":"http://other.invalid"}, {"X-Forwarded-For":"127.0.0.1"},
                             {"Host":"other.invalid"}, {"Forwarded":"for=unknown"},
                             {"Sec-Fetch-Site":"cross-site"}, {"X-Real-IP":"127.0.0.1"}):
                    self.assertEqual((await client.get("/host",headers={**headers,**edit})).status,403)
                for uri in ("/host","/api/health","/ui/guest.js","/screen"):
                    self.assertEqual((await client.get(uri,headers=headers)).status,200)
                for uri in ("/host?env=live","/api/mini","/api/state?env=live"):
                    self.assertEqual((await client.get(uri,headers=headers)).status,403)
                res = await client.post("/api/login",headers=headers,json={"user":"admin","password":pwd})
                self.assertEqual(res.status,200)
                self.assertIn("admin_rehearsal",res.cookies)
                async with client.ws_connect("/api/pulse", headers=headers) as ws:
                    self.assertTrue((await ws.receive_str(timeout=3)).isdecimal())

    async def test_reject_external(self):
        for origin, only, internal in [(INTERNAL_ORIGIN,False,True),
                                       ("http://other.invalid",True,True),
                                       (INTERNAL_ORIGIN,True,False)]:
            with TemporaryDirectory() as folder, self.assertRaises(ValueError):
                create(Path(folder),secrets.token_urlsafe(20),origin,rehearsal_only=only,internal=internal)
