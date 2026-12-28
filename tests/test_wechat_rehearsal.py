"""Opt-in H5 rehearsal using a simulated official-account OAuth provider."""

import base64
import io
import os
import secrets
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from aiohttp import DummyCookieJar
from aiohttp.test_utils import TestClient, TestServer
from PIL import Image

from gala.server import create
from gala.wechat import avatar_bytes


IP = "https://192.0.2.14"
SITE = "https://party.example.org"
HOST = SITE[8:]
HEADERS = {"Host": HOST, "Origin": SITE, "X-Gala": "1", "User-Agent": "MicroMessenger/8.0"}
OPENID = "mock-visitor-identifier"


class WechatRehearsal(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.secret = secrets.token_hex(16)
        self.appid = "wx" + secrets.token_hex(8)
        self.provider = self.enterContext(patch("gala.wechat.wechat_get", side_effect=self.wechat))

    def wechat(self, endpoint, **params):
        if endpoint == "oauth2/access_token":
            self.assertEqual(params["appid"], self.appid)
            self.assertEqual(params["secret"], self.secret)
            return dict(scope="snsapi_userinfo", access_token="mock-access-token", openid=OPENID)
        self.assertEqual(endpoint, "userinfo")
        self.assertEqual(params["openid"], OPENID)
        return dict(nickname="小满", openid=OPENID, headimgurl=getattr(self, "avatar_url", ""))

    async def start(self, enabled=True):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        password = secrets.token_urlsafe(24)
        with patch.dict(os.environ, GALA_PUBLIC_ORIGIN=SITE, BANQUET_WX_HOST=HOST,
                        BANQUET_WX_APPID=self.appid, BANQUET_WX_SECRET=self.secret):
            if enabled:
                os.environ["GALA_REHEARSAL_WX"] = "1"
            else:
                os.environ.pop("GALA_REHEARSAL_WX", None)
            app = create(Path(folder), password, IP, rehearsal_only=True)
        # Send cookies explicitly so every scan can model a different phone.
        self.client = TestClient(TestServer(app), cookie_jar=DummyCookieJar())
        await self.client.start_server()
        self.addAsyncCleanup(self.client.close)
        admin = {**HEADERS, "X-Role": "admin"}
        login = await self.client.post("/api/login", headers=admin,
                                       json={"user": "admin", "password": password})
        admin["Cookie"] = "admin_rehearsal=" + login.cookies["admin_rehearsal"].value
        self.entry = (await self.status(admin))["url"].removeprefix(SITE)

    async def status(self, headers):
        res = await self.client.get("/api/state", headers=headers)
        self.assertEqual(res.status, 200)
        for value in (OPENID, self.secret, "mock-access-token"):
            self.assertNotIn(value, await res.text())
        return await res.json()

    async def scan(self):
        res = await self.client.get(self.entry, headers=HEADERS, allow_redirects=False)
        return {**HEADERS, "Cookie": "form_rehearsal=" + res.cookies["form_rehearsal"].value}

    async def begin(self, phone, link=False):
        res = await self.client.get("/wx/begin?env=rehearsal" + ("&link=1" if link else ""),
                                    headers=phone, allow_redirects=False)
        self.assertEqual(res.status, 302)
        target = urlsplit(res.headers["Location"])
        self.assertEqual((target.scheme, target.netloc), ("https", "open.weixin.qq.com"))
        params = parse_qs(target.query)
        self.assertEqual(params["appid"], [self.appid])
        self.assertEqual(params["scope"], ["snsapi_userinfo"])
        self.assertEqual(params["redirect_uri"], [SITE + "/wx/callback?env=rehearsal"])
        self.assertNotIn(self.secret, target.query)
        return params["state"][0]

    async def callback(self, phone, state, code=""):
        args = {"state": state, "env": "rehearsal"}
        if code:
            args["code"] = code
        return await self.client.get("/wx/callback", params=args, headers=phone, allow_redirects=False)

    async def join(self, phone):
        data = await self.status(phone)
        res = await self.client.post("/api/do", headers=phone, json={"op": "join", "name": "自选昵称",
                                                                    "wxProof": data.get("wxProof")})
        self.assertEqual(res.status, 200)
        return await self.ticket(res)

    async def ticket(self, response):
        session = response.cookies["guest_rehearsal"]
        self.assertTrue(session["secure"] and session["httponly"])
        data = await self.status({**HEADERS, "Cookie": "guest_rehearsal=" + session.value})
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["me"]["name"], "自选昵称")
        return data["me"]["id"]

    async def test_credentials_alone_do_not_enable_oauth(self):
        await self.start(enabled=False)
        phone = await self.scan()
        self.assertFalse((await self.status(phone))["wx"])
        for path in ("/wx/begin", "/wx/callback"):
            res = await self.client.get(path, headers=phone, allow_redirects=False)
            self.assertEqual(res.status, 403)

    async def test_oauth_only_on_configured_rehearsal_domain(self):
        await self.start()
        phone = await self.scan()
        ip = {**phone, "Origin": IP, "Host": IP[8:]}
        self.assertFalse((await self.status(ip))["wx"])
        for path in ("/wx/begin", "/wx/callback"):
            self.assertEqual((await self.client.get(path, headers=ip, allow_redirects=False)).status, 403)
        for path in ("/api/state?env=live", "/wx/begin?env=live", "/api/mini"):
            self.assertEqual((await self.client.get(path, headers=phone, allow_redirects=False)).status, 403)

    async def test_state_is_single_use_and_same_openid_recovers_ticket(self):
        await self.start()
        first, other = await self.scan(), await self.scan()
        state = await self.begin(first)
        await self.callback(other, state, "wrong-phone")
        await self.callback(first, "invalid-state", "bad-code")
        self.provider.assert_not_called()
        await self.callback(first, state, "valid-code")
        self.assertEqual(self.provider.call_count, 2)
        await self.callback(first, state, "replay")
        self.assertEqual(self.provider.call_count, 2)
        data = await self.status(first)
        self.assertTrue(data["wx"])
        self.assertEqual(data["suggestion"], "小满")
        number = await self.join(first)
        restored = await self.callback(other, await self.begin(other), "new-code")
        self.assertEqual(await self.ticket(restored), number)

    async def test_cancelled_authorization_allows_manual_rehearsal_checkin(self):
        await self.start()
        phone = await self.scan()
        state = await self.begin(phone)
        await self.callback(phone, state)
        await self.callback(phone, state, "replayed-code")
        self.provider.assert_not_called()
        self.assertFalse((await self.status(phone))["suggestion"])
        self.assertEqual(await self.join(phone), 1)

    async def test_avatar_is_optional_scoped_and_not_an_external_image_link(self):
        await self.start()
        first, other = await self.scan(), await self.scan()
        draft = (await self.status(first))["wxDraftKey"]
        self.assertNotEqual(draft, (await self.status(other))["wxDraftKey"])
        self.avatar_url = "https://thirdwx.qlogo.cn/mmopen/example/132"
        image = io.BytesIO()
        Image.new("RGB", (300, 400), "#772211").save(image, "PNG")
        with patch("gala.wechat.avatar_bytes", return_value=image.getvalue()) as fetch:
            result = await self.callback(first, await self.begin(first), "yes")
        fetch.assert_called_once_with(self.avatar_url)
        self.assertIn("wx=ok", result.headers["Location"])
        state = await self.status(first)
        self.assertEqual(state["wxDraftKey"], draft)
        tag, data = state["wxAvatar"].split(",")
        self.assertEqual(tag, "data:image/jpeg;base64")
        with Image.open(io.BytesIO(base64.b64decode(data))) as avatar:
            self.assertEqual(avatar.size, (192, 192))
        self.assertNotIn("wxAvatar", await self.status(other))
        # Removing the preview before submission must not keep the picture.
        joined = await self.client.post("/api/do", headers=first,
                                        json={"op":"join","name":"春天","wxProof":state["wxProof"]})
        cookie = "guest_rehearsal=" + joined.cookies["guest_rehearsal"].value
        self.assertFalse((await self.status({**HEADERS, "Cookie":cookie}))["me"].get("avatar"))

    async def test_malformed_avatar_never_blocks_authorization(self):
        await self.start()
        phone = await self.scan()
        self.avatar_url = "https://thirdwx.qlogo.cn/mmopen/example/0"
        with patch("gala.wechat.avatar_bytes", return_value=b"not an image"):
            await self.callback(phone, await self.begin(phone), "valid-code")
        state = await self.status(phone)
        self.assertNotIn("wxAvatar", state)
        self.assertEqual(state["suggestion"], "小满")

    async def manual_guest(self):
        phone = await self.scan()
        res = await self.client.post("/api/do", headers=phone,
                                     json={"op":"join", "name":"自选昵称", "wish":"一起加油"})
        guest = {**HEADERS, "Cookie":"guest_rehearsal=" + res.cookies["guest_rehearsal"].value}
        self.assertTrue((await self.status(guest))["wxLink"])
        return guest

    async def test_expired_or_mismatched_profile_cannot_silently_join(self):
        await self.start()
        first, other = await self.scan(), await self.scan()
        await self.callback(first, await self.begin(first), "code")
        proof = (await self.status(first))["wxProof"]
        for phone, tag in ((other, proof), (first, "wrong"), (first, "")):
            res = await self.client.post("/api/do", headers=phone,
                                         json={"op":"join", "name":"错误", "wxProof":tag})
            self.assertEqual(res.status, 400)
        self.assertEqual((await self.status(first))["count"], 0)

    async def test_existing_guest_explicitly_confirms_and_keeps_number_and_history(self):
        await self.start()
        guest = await self.manual_guest()
        original = await self.status(guest)
        self.avatar_url = "https://thirdwx.qlogo.cn/mmopen/example/132"
        image = io.BytesIO()
        Image.new("RGB", (35, 55), "red").save(image, "PNG")
        with patch("gala.wechat.avatar_bytes", return_value=image.getvalue()):
            result = await self.callback(guest, await self.begin(guest, True), "link")
        self.assertIn("wx=link", result.headers["Location"])
        preview = await self.status(guest)
        self.assertEqual(preview["me"], original["me"])
        self.assertEqual(preview["suggestion"], "小满")
        body = {"op":"linkWechat", "name":"小满", "wxProof":preview["wxProof"]}
        result = await self.client.post("/api/do", headers=guest, json=body)
        self.assertEqual(result.status, 200)
        self.assertEqual((await self.client.post("/api/do", headers=guest, json=body)).status, 400)
        linked = {**HEADERS, "Cookie":"guest_rehearsal=" + result.cookies["guest_rehearsal"].value}
        data = await self.status(linked)
        self.assertNotIn("wxLink", data)
        self.assertEqual(data["count"], 1)
        self.assertEqual(data["me"]["name"], "小满")
        self.assertEqual(data["me"]["id"], original["me"]["id"])
        self.assertEqual(data["me"]["posts"], original["me"]["posts"])
        self.assertEqual(data["me"]["avatar"], preview["wxAvatar"])
        next_scan = await self.scan()
        restored = await self.callback(next_scan, await self.begin(next_scan), "same")
        restored_headers = {**HEADERS, "Cookie":"guest_rehearsal=" + restored.cookies["guest_rehearsal"].value}
        self.assertEqual((await self.status(restored_headers))["me"], data["me"])

    async def test_cancel_and_conflict_never_merge_tickets(self):
        await self.start()
        guest = await self.manual_guest()
        await self.callback(guest, await self.begin(guest, True), "maybe")
        proof = (await self.status(guest))["wxProof"]
        res = await self.client.post("/api/do", headers=guest, json={"op":"cancelWechat","wxProof":proof})
        self.assertEqual(res.status, 200)
        self.assertNotIn("wxProof", await self.status(guest))
        phone = await self.scan()
        await self.callback(phone, await self.begin(phone), "different")
        res = await self.client.post("/api/do", headers=phone,
                                     json={"op":"join","name":"另一个人","wxProof":(await self.status(phone))["wxProof"]})
        self.assertEqual(res.status, 200)
        result = await self.callback(guest, await self.begin(guest, True), "collision")
        self.assertIn("wx=used", result.headers["Location"])
        unchanged = await self.status(guest)
        self.assertEqual(unchanged["count"], 2)
        self.assertNotIn("wxProof", unchanged)
        self.assertEqual(unchanged["me"]["name"], "自选昵称")

    def test_avatar_source_is_restricted_to_wechat(self):
        with patch("gala.wechat.build_opener") as opener:
            for url in ("https://thirdwx.qlogo.cn.example.org/mmopen/x/0",
                        "file:///test", "http://other.example.org/mmopen/x/0", None):
                self.assertEqual(avatar_bytes(url), b"")
            opener.assert_not_called()
