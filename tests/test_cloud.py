"""Public H5 rehearsal admission, isolated from the two-room local default."""

import hashlib
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from aiohttp.test_utils import TestClient, TestServer

from gala.server import INTERNAL_ORIGIN, create
from tools.check_cloud import check_static


class CloudRehearsal(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.url = "https://gala.example.org"
        self.password = secrets.token_urlsafe(24)
        with patch.dict(
            "os.environ", {"DEEPSEEK_API_KEY": "ignored", "GALA_MINI_APPID": "ignored"}
        ):
            self.client = TestClient(
                TestServer(
                    create(
                        Path(self.tmp.name),
                        self.password,
                        self.url,
                        rehearsal_only=True,
                    )
                )
            )
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        self.headers = {"Origin": self.url, "X-Role": "admin", "X-Gala": "1"}

    async def test_rehearsal_assets(self):
        await check_static(self.client)

    def test_reject_local_settings(self):
        for p, origin in [
            ("weak", self.url),
            (self.password, "http://example.org"),
            (self.password, self.url + "/gala/"),
        ]:
            with self.assertRaises(ValueError):
                create(Path(self.tmp.name), p, origin, rehearsal_only=True)

    async def test_cloud_only(self):
        res = await self.client.get("/api/health")
        self.assertEqual(
            await res.json(), {"ok": True, "origin": self.url, "rehearsalOnly": True}
        )
        self.assertIn(
            "data-rehearsal-only", await (await self.client.get("/host")).text()
        )
        for endpoint in (
            "/api/state",
            "/api/pulse",
            "/host",
            "/api/login",
            "/api/do",
            "/enter",
        ):
            self.assertEqual(
                (await self.client.get(endpoint + "?env=live")).status, 403
            )
        for endpoint in (
            "/api/login?env=live",
            "/api/mini",
            "/api/generate",
            "/wx/begin",
        ):
            res = await self.client.post(endpoint, headers=self.headers, json={})
            self.assertEqual(res.status, 403)
        async with self.client.ws_connect("/api/pulse", origin=self.url) as ws:
            self.assertEqual(await ws.receive_str(timeout=2), "0")
        res = await self.client.get(
            "/api/pulse", headers={"Origin": "https://other.example.org"}
        )
        self.assertEqual(res.status, 403)

    async def test_online_h5_scan_grace_and_private_guest_polling(self):
        with patch("gala.server.now", return_value=119_500) as clock:
            login = await self.client.post(
                "/api/login", headers=self.headers, json={"user": "admin", "password": self.password}
            )
            admin = {**self.headers, "Cookie": "admin_rehearsal=" + login.cookies["admin_rehearsal"].value}
            entry = (await (await self.client.get("/api/state", headers=admin)).json())["url"]
            path = entry.removeprefix(self.url)
            clock.return_value = 120_500
            headers = {"Origin": self.url, "X-Gala": "1"}
            phones = []
            for name in ("云", "峰"):
                scanned = await self.client.get(path, allow_redirects=False)
                token = scanned.cookies["form_rehearsal"].value
                joined = await self.client.post(
                    "/api/do", headers={**headers, "Cookie": "form_rehearsal=" + token},
                    json={"op": "join", "name": name},
                )
                self.assertEqual(joined.status, 200)
                phones.append({**headers, "Cookie": "guest_rehearsal=" + joined.cookies["guest_rehearsal"].value})
            clock.return_value = 130_000
            expired = await self.client.get(path, allow_redirects=False)
            self.assertIn("expired=1", expired.headers["Location"])
            self.assertFalse(expired.cookies)
            states = [await (await self.client.get("/api/state", headers=h)).json() for h in phones]
            result = await self.client.post(
                "/api/do", headers=phones[0], json={"op": "wish", "text": "年年欢喜"}
            )
            self.assertEqual(result.status, 200)
            updates = [
                await (await self.client.get("/api/state", headers=h, params={"tag": s["tag"]})).json()
                for h, s in zip(phones, states)
            ]
            self.assertEqual(updates[0]["me"]["posts"][0]["body"], "年年欢喜")
            self.assertEqual(updates[1], {"same": True, "time": 130_000})

    def invite_fixture(self):
        code = secrets.token_urlsafe(32)
        digest = hashlib.sha256(code.encode("ascii")).hexdigest()
        self.enterContext(patch("gala.server.now", return_value=1_800_000_000_000))
        self.enterContext(patch.dict("os.environ", {
            "GALA_TEST_INVITE_SHA256": digest,
            "GALA_TEST_INVITE_UNTIL": "1800000600",
        }))
        return code, digest

    async def test_invite_separate_guests_and_repeat_scan(self):
        code, digest = self.invite_fixture()
        path = "/enter?env=rehearsal&invite=" + code
        forms = set()
        for expected, name in enumerate(("阿青", "小岚"), start=1):
            scan = await self.client.get(path, allow_redirects=False)
            self.assertEqual(scan.status, 302)
            self.assertEqual(scan.headers["Location"], "/mobile?env=rehearsal")
            self.assertEqual(scan.headers["Referrer-Policy"], "no-referrer")
            self.assertEqual(scan.headers["Cache-Control"], "no-store")
            self.assertNotIn(code, str(scan.headers) + await scan.text())
            form = scan.cookies["form_rehearsal"]
            self.assertTrue(form["secure"] and form["httponly"])
            self.assertNotIn(form.value, forms)
            forms.add(form.value)
            joined = await self.client.post(
                "/api/do",
                headers={"X-Gala": "1", "Origin": self.url, "Cookie": "form_rehearsal=" + form.value},
                json={"op": "join", "name": name},
            )
            self.assertEqual(joined.status, 200)
            guest = {"Cookie": "guest_rehearsal=" + joined.cookies["guest_rehearsal"].value}
            revisit = await self.client.get(path, headers=guest, allow_redirects=False)
            self.assertEqual(revisit.headers["Location"], "/mobile?env=rehearsal")
            self.assertFalse(revisit.cookies)
            response = await self.client.get("/api/state", headers=guest)
            self.assertNotIn(code, await response.text())
            self.assertNotIn(digest, await response.text())
            me = (await response.json())["me"]
            self.assertEqual((me["id"], me["name"]), (expected, name))
        self.assertEqual(len(forms), 2)
        self.assertNotIn(code.encode("ascii"), (Path(self.tmp.name) / "event.sqlite3").read_bytes())

    async def test_invite_denies_bad_codes_settings_expiry_and_wrong_room(self):
        code, digest = self.invite_fixture()
        path = "/enter?env=rehearsal&invite=" + code

        async def denied(url, **kwargs):
            result = await self.client.get(url, allow_redirects=False, **kwargs)
            self.assertEqual(result.headers["Location"], "/mobile?env=rehearsal&expired=1")
            self.assertFalse(result.cookies)

        for query in (
            "/enter?invite=" + code, path + "&env=live", path + "&invite=" + code,
            path + "&t=abc", path[:-1], path + "x", path[:-1] + "!",
            "/enter?env=rehearsal&invite=" + secrets.token_urlsafe(32),
        ):
            await denied(query)
        await denied(path, headers={"X-Mini": "test"})
        live = await self.client.get(path.replace("rehearsal", "live"), allow_redirects=False)
        self.assertEqual(live.status, 403)
        self.assertFalse(live.cookies)
        for invalid in ("", digest.upper(), digest[:63], "z" * 64):
            with patch.dict("os.environ", {"GALA_TEST_INVITE_SHA256": invalid}):
                await denied(path)
        for invalid in ("", "1800000000", "1799999999", "1800000600000", "invalid"):
            with patch.dict("os.environ", {"GALA_TEST_INVITE_UNTIL": invalid}):
                await denied(path)
        for malformed in (code[:-1], code + "-", code[:-1] + "!", code[:-1] + "热"):
            with patch.dict("os.environ", {
                "GALA_TEST_INVITE_SHA256": hashlib.sha256(malformed.encode()).hexdigest()
            }):
                await denied("/enter?env=rehearsal&invite=" + malformed)
        with patch("gala.server.now", return_value=1_800_000_599_999):
            allowed = await self.client.get(path, allow_redirects=False)
            self.assertIn("form_rehearsal", allowed.cookies)
        with patch("gala.server.now", return_value=1_800_000_600_000):
            await denied(path)

    async def test_invite_never_opens_internal_or_full_server(self):
        code, _ = self.invite_fixture()
        for internal in (True, False):
            origin = INTERNAL_ORIGIN if internal else self.url
            with tempfile.TemporaryDirectory() as tmp:
                app = create(Path(tmp), self.password, origin, rehearsal_only=internal, internal=internal)
                async with TestClient(TestServer(app)) as client:
                    for env in (["rehearsal"] if internal else ["rehearsal", "live"]):
                        result = await client.get(
                            "/enter?env=" + env + "&invite=" + code,
                            headers={"Host": origin.split("//")[1]}, allow_redirects=False
                        )
                        self.assertEqual(result.headers["Location"], "/mobile?env=" + env + "&expired=1")
                        self.assertFalse(result.cookies)

    async def test_public_state_hidden_and_admin_https_cookie(self):
        public = await (await self.client.get("/api/state")).json()
        self.assertFalse(public["form"])
        self.assertEqual(public["live"]["kind"], "home")
        self.assertTrue({"posts", "count", "people", "url", "top"}.isdisjoint(public))
        payload = {"user": "admin", "password": self.password}
        for origin, status in (("https://unrelated.example.org", 403), (self.url, 200)):
            response = await self.client.post(
                "/api/login", headers={**self.headers, "Origin": origin}, json=payload
            )
            self.assertEqual(response.status, status)
        token = response.cookies["admin_rehearsal"]
        self.assertTrue(token["secure"] and token["httponly"])
        state = await (
            await self.client.get(
                "/api/state",
                headers={**self.headers, "Cookie": f"admin_rehearsal={token.value}"},
            )
        ).json()
        self.assertTrue(state["url"].startswith(self.url + "/enter?env=rehearsal&t="))
        self.assertFalse(state["ai"] or state["wx"])
        self.assertEqual(state["people"], [])
