"""Short local rehearsal only. Binds a random loopback port, never connects to production."""

import asyncio, secrets, tempfile, sys, time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aiohttp import ClientSession, TCPConnector, DummyCookieJar
from aiohttp.test_utils import TestServer
from gala.server import create
from urllib.parse import urlsplit


async def run(folder):
    pw = secrets.token_hex()
    app = create(folder, pw, "http://127.0.0.1")
    async with (
        TestServer(app) as server,
        ClientSession(
            cookie_jar=DummyCookieJar(), connector=TCPConnector(limit=850)
        ) as c,
    ):

        def addr(route):
            return server.make_url(route)

        async def call(route, data=None, admin=False, cookie=""):
            async with c.request(
                "GET" if data is None else "POST",
                addr(route),
                headers={
                    "X-Gala": "1",
                    "X-Role": "admin" if admin else "guest",
                    "Cookie": cookie,
                },
                json=data,
                allow_redirects=False,
            ) as resp:
                result = await resp.json() if resp.status != 302 else {}
                assert resp.status in (200, 302), (route, result)
                return result, "; ".join(
                    k + "=" + v.value for k, v in resp.cookies.items()
                )

        _, host = await call("/api/login", dict(user="admin", password=pw), True)

        async def info():
            return (await call("/api/state", admin=True, cookie=host))[0]

        async def action(op, **kw):
            start = await info()
            await call("/api/do", dict(op=op, rev=start["rev"], **kw), True, host)
            return await info()

        sockets = []

        async def expect_revision(state):
            revisions = await asyncio.gather(
                *(ws.receive_str(timeout=6) for ws in sockets)
            )
            assert all(x == str(state["rev"]) for x in revisions)

        try:
            for _ in range(10):
                sockets.extend(
                    await asyncio.gather(
                        *(c.ws_connect(addr("/api/pulse")) for i in range(50))
                    )
                )
            await expect_revision(await info())
            print("WebSockets:", len(sockets), flush=True)
            configured = await action(
                "save",
                key="rain",
                value={"plan": [50_000] * 4, "cap": 200_000},
                confirm=True,
            )
            await expect_revision(configured)
            if time.time() % 60 > 56:
                await asyncio.sleep(4)
            url = urlsplit((await info())["url"])

            async def form():
                return (await call(url.path + "?" + url.query))[1]

            forms = await asyncio.gather(*(form() for _ in range(200)))

            async def timed(coroutines):
                async def t(coro):
                    at = time.perf_counter()
                    data = await coro
                    return data, (time.perf_counter() - at) * 1000

                results = await asyncio.gather(*(t(x) for x in coroutines))
                print(
                    "requests:",
                    len(results),
                    "p95 ms:",
                    round(sorted(x[1] for x in results)[189]),
                    flush=True,
                )
                return [x[0] for x in results]

            print("Join")
            joined = await timed(
                call("/api/do", dict(op="join", name=f"Guest{i}"), cookie=f)
                for i, f in enumerate(forms)
            )
            assert (await info())["count"] == 200
            r = await action("start", kind="rain")
            await expect_revision(r)
            await asyncio.sleep(5.3)
            print("Claim")

            async def hit(i, user):
                return await call(
                    "/api/do",
                    dict(op="claim", run=r["live"]["id"], packet=str(i)),
                    cookie=user,
                )

            hits = await timed(hit(i, user) for i, (_, user) in enumerate(joined))
            await asyncio.gather(*(hit(i, user) for i, (_, user) in enumerate(joined)))
            total = sum(x[0]["amount"] for x in hits)
            assert total == (await info())["spent"] <= 50000
            await action("end", confirm=True)
            quiz = await action("start", kind="quiz")
            print("Answer")
            await timed(
                call(
                    "/api/do",
                    dict(op="answer", run=quiz["live"]["id"], idx=0, choice=i % 4),
                    cookie=user,
                )
                for i, (_, user) in enumerate(joined)
            )
            print(
                "PASS 200 unique, no duplicate charges, control received on all sockets"
            )
        finally:
            await asyncio.gather(*(ws.close() for ws in sockets))


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        asyncio.run(run(Path(folder)))
