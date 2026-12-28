"""A second public HTTPS entrance to the same web rehearsal."""

import os
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer

from gala.server import INTERNAL_ORIGIN, create, qr


IP = "https://192.0.2.14"
DOMAIN = "https://party.example.org"


def headers(origin):
    return {"Host": origin[8:], "Origin": origin, "X-Gala": "1"}


class PublicOrigin(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.password = secrets.token_urlsafe(24)
        with patch.dict(os.environ, GALA_PUBLIC_ORIGIN=DOMAIN):
            app = create(self.root, self.password, IP, rehearsal_only=True)
        self.client = TestClient(TestServer(app))
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)

    async def login(self, origin):
        auth = {**headers(origin), "X-Role": "admin"}
        response = await self.client.post("/api/login", headers=auth, json={
            "user": "admin", "password": self.password,
        })
        self.assertEqual(response.status, 200)
        session = response.cookies["admin_rehearsal"]
        self.assertTrue(session["secure"] and not session["domain"])
        auth["Cookie"] = "admin_rehearsal=" + session.value
        return auth

    def test_invalid_configuration(self):
        for value in (
            "http://party.example.org", "https://localhost", IP, DOMAIN + ":443",
            DOMAIN + "/", DOMAIN + "?foo", DOMAIN + "#", DOMAIN + "\n",
            "https://name@example.org", "https://-party.example.org",
            "https://*.example.org", "https://party..example.org",
            "https://Party.Example.org", "https://" + "x" * 64 + ".example.org",
            "https://" + "foo." * 64 + "org", DOMAIN + "," + IP,
        ):
            with self.subTest(value=value), patch.dict(os.environ, GALA_PUBLIC_ORIGIN=value):
                with self.assertRaisesRegex(ValueError, "GALA_PUBLIC_ORIGIN"):
                    create(self.root, self.password, IP, rehearsal_only=True)

    async def test_health_and_isolation(self):
        for origin in (IP, DOMAIN):
            h = headers(origin)
            result = await self.client.get("/api/health", headers=h)
            self.assertEqual(await result.json(), dict(ok=True, rehearsalOnly=True, origin=origin))
            for path in ("/api/state?env=live", "/api/mini", "/wx/begin", "/api/generate"):
                self.assertEqual((await self.client.get(path, headers=h)).status, 403)
            async with self.client.ws_connect("/api/pulse", headers=h) as ws:
                self.assertTrue((await ws.receive_str(timeout=2)).isdecimal())
        local = await self.client.get("/api/health")
        self.assertEqual((await local.json())["origin"], IP)
        with patch.dict(os.environ, GALA_PUBLIC_ORIGIN="invalid"):
            for mode in ("local", "internal"):
                folder = self.root / mode
                folder.mkdir()
                internal = mode == "internal"
                app = create(folder, self.password, INTERNAL_ORIGIN,
                             rehearsal_only=internal, internal=internal)
                async with TestClient(TestServer(app)) as other:
                    self.assertNotEqual((await other.get("/api/health", headers=headers(DOMAIN))).status, 200)

    async def test_hosts_and_mismatched_origins(self):
        for bad in ("another.example.org", DOMAIN[8:] + ".other.org", DOMAIN[8:] + ":8443"):
            resp = await self.client.get("/api/health", headers={"Host": bad, "X-Forwarded-Host": DOMAIN[8:]})
            self.assertEqual(resp.status, 403)
        for origin, other in ((IP, DOMAIN), (DOMAIN, IP)):
            auth = await self.login(origin)
            bad = {**auth, "Origin": other}
            self.assertEqual((await self.client.get("/api/pulse", headers=bad)).status, 403)
            for path in ("/api/login", "/api/factory-reset", "/api/do"):
                self.assertEqual((await self.client.post(path, headers=bad, json={})).status, 403)
            spoof = {**auth, "X-Forwarded-Host": other[8:], "Forwarded": "host=other.example.org"}
            state = await (await self.client.get("/api/state", headers=spoof)).json()
            self.assertTrue(state["url"].startswith(origin + "/enter?"))

    async def test_qr_admission_and_reset(self):
        with patch("gala.server.now", return_value=120_000):
            tag = ""
            for origin in (DOMAIN, IP):
                auth = await self.login(origin)
                result = await self.client.get("/api/state", params={"tag": tag}, headers=auth)
                state = await result.json()
                tag = state["tag"]
                entry = state["url"]
                self.assertTrue(entry.startswith(origin + "/enter?env=rehearsal&t="))
                path = entry.removeprefix(origin)
                image = await self.client.get(path.replace("/enter?", "/api/qr?"), headers=headers(origin))
                self.assertEqual(await image.read(), qr(entry))
                scan = await self.client.get(path, headers=headers(origin), allow_redirects=False)
                form = scan.cookies["form_rehearsal"]
                guest = {**headers(origin), "Cookie": "form_rehearsal=" + form.value}
                joined = await self.client.post("/api/do", headers=guest, json={"op": "join", "name": "小满"})
                self.assertEqual(joined.status, 200)
                state = await (await self.client.get("/api/state", headers=auth)).json()
                self.assertEqual(state["count"], 1)
                reset = await self.client.post("/api/factory-reset", headers=auth, json={
                    "phrase": "完全重置", "password": self.password, "rev": state["rev"], "confirm": True,
                })
                self.assertEqual(reset.status, 200)
