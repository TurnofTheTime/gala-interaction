"""Ephemeral browser integration test. Run with Python from project root."""

from pathlib import Path
from contextlib import ExitStack
import asyncio, tempfile, sys, os, secrets

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aiohttp import ClientSession, web
from gala.server import create


def mock_wechat(stack):
    """Exercise real OAuth state and callbacks without leaving the local test server."""
    from unittest.mock import patch
    from urllib.parse import parse_qs, urlsplit
    from gala.wechat import WechatNames

    def provider(endpoint, **params):
        if endpoint == "oauth2/access_token":
            return dict(scope="snsapi_userinfo", access_token="mock", openid=params["code"])
        assert endpoint == "userinfo"
        return dict(openid=params["openid"], nickname="微信来宾", headimgurl="mock")

    stack.enter_context(patch.object(WechatNames, "configured", return_value=WechatNames("mock.invalid", "app", "test")))
    stack.enter_context(patch("gala.wechat.wechat_get", provider))
    stack.enter_context(patch("gala.wechat.avatar_bytes", return_value=Path("web/happy-dad.webp").read_bytes()))

    @web.middleware
    async def redirect(req, handler):
        response = await handler(req)
        if req.path == "/wx/begin" and response.status == 302:
            state = parse_qs(urlsplit(response.headers["Location"]).query)["state"][0]
            code = "authdeny" if req.headers.get("X-Test-Deny") else secrets.token_hex(8)
            response.headers["Location"] = f"/wx/callback?env=rehearsal&state={state}&code={code}"
        return response

    return redirect


async def go():
    password = secrets.token_hex(18)
    test = next(
        (
            key
            for key in ("opening", "scan", "rain_time", "orbit", "cinema", "switch", "preview", "auto", "guest_flow", "wx_join", "moderation", "projection", "budget", "rundown", "presets", "warmup")
            if "--" + key in sys.argv
        ),
        "browser",
    )
    port = {"opening": 18981, "scan": 18983, "rain_time": 18990, "budget": 18995, "orbit": 18989, "cinema": 18998, "auto": 18992, "guest_flow": 18994, "moderation": 18996, "rundown": 18997, "presets": 18985}.get(test, 18991)
    with tempfile.TemporaryDirectory() as folder, ExitStack() as stack:
        if test == "wx_join":
            port = 18987
            redirect = mock_wechat(stack)
        # Only legacy game tests need a preconfigured, four-round fixture.
        # Budget, onboarding and settings tests start on a true empty plan.
        if test in {"browser","scan","rain_time","cinema","switch","preview","auto","guest_flow","moderation","projection","presets"}:
            from gala.engine import Room, database
            db = database(Path(folder) / "event.sqlite3")
            try:
                room = Room(db, "rehearsal")
                room.transaction(room.settings, "rain", {"plan": [50000]*4, "cap": 200000})
            finally:
                db.close()
        app = create(Path(folder), password, f"http://127.0.0.1:{port}")
        if test == "wx_join":
            app.middlewares.append(redirect)
        runner = web.AppRunner(app)
        await runner.setup()
        try:
            await web.TCPSite(runner, "127.0.0.1", port).start()
            node = await asyncio.create_subprocess_exec(
                "node", f"tests/{test}.cjs", env={**os.environ, "QA_PASS": password, "QA_BUDGET_PORT": str(port)}
            )
            code = await node.wait()
            if code == 0:
                # Confirm the HTTP server is still usable after all browser sockets close.
                async with ClientSession() as client:
                    async with client.get(f"http://127.0.0.1:{port}/host") as response:
                        assert response.status == 200 and await response.read()
                print("PASS service responds after browser exit")
            return code
        finally:
            await runner.cleanup()


sys.exit(asyncio.run(go()))
