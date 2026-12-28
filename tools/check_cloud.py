"""HTTPS smoke test for one rehearsal site. Never enters a guest or runs a round."""

import argparse
import asyncio
import getpass
import sys
import warnings
from urllib.parse import parse_qs, urlsplit

import aiohttp


class CheckError(Exception):
    """Only report fixed messages, never server bodies, URLs or session data."""


def require(ok, message):
    if not ok:
        raise CheckError(message)


def site_origin(value):
    u = urlsplit(value)
    require(
        u.scheme == "https"
        and u.hostname
        and u.username is None
        and u.path in ("", "/")
        and not u.query
        and not u.fragment
        and not any(c.isspace() or c == "\\" for c in value),
        "请输入彩排站 HTTPS 根地址，不含账号、路径或参数",
    )
    host = f"[{u.hostname}]" if ":" in u.hostname else u.hostname
    return f"https://{host}" + (f":{u.port}" if u.port not in (443, None) else "")


async def no_redirect(*_):
    raise CheckError("站点返回重定向，请核对 HTTPS 地址和反向代理")


async def read_json(client, path):
    async with client.get(path) as response:
        require(response.status == 200, f"{path} 返回 HTTP {response.status}")
        data = await response.json()
        require(isinstance(data, dict), f"{path} 未返回 JSON 对象")
        return data


async def check_static(client):
    async with client.get("/host") as response:
        require(
            response.status == 200 and response.content_type == "text/html",
            "管理页面不可用",
        )
        html = await response.text()
    for name in (
        "style.css", "core.js", "stage.js", "guest.js", "host.js", "souvenir.js",
        "cinema.css", "cinema-stage.css", "cinema-guest.css", "cinema-host.css",
        "orbit-stage.css", "three.min.js", "ticket.js", "orbit.js",
        "presets.css", "presets.js", "projection.css", "projection.js",
        "rain-admin.css", "rain-admin.js", "rain-curtain.js", "rain-needle.js",
        "rain-awards.css", "rain-awards.js", "moderation.css", "moderation.js",
        "rundown.js", "rundown.css", "photo-wall.js", "photo-wall.css",
        "scan-controls.js", "scan.css", "wish-stream.js", "wish-stream.css",
    ):
        path = "/ui/" + name
        require(path in html, f"管理页面缺少 {path}")
        mime = (
            ("text/css",)
            if name.endswith(".css")
            else ("text/javascript", "application/javascript")
        )
        async with client.get(path) as response:
            require(
                response.status == 200
                and response.content_type in mime
                and (await response.read()).strip(),
                f"{path} 无法读取或类型错误",
            )

    for path, mime in (
        ("/gala-worker.js", ("text/javascript","application/javascript")),
        ("/ui/film.png", ("image/png",)),
        ("/ui/lamp.png", ("image/png",)),
        ("/ui/record.png", ("image/png",)),
        ("/ui/pocket.png", ("image/png",)),
        ("/ui/happy-dad.webp", ("image/webp", "application/octet-stream")),
        ("/ui/allura.woff2", ("font/woff2", "application/font-woff2", "application/octet-stream")),
    ):
        async with client.get(path) as response:
            require(
                response.status == 200 and response.content_type in mime
                and await response.content.read(1),
                f"{path} 缺失或类型错误",
            )


async def check_admin(client, origin, user):
    require(sys.stdin.isatty(), "请在交互终端运行 --login")
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        password = getpass.getpass("彩排管理员密码（输入时不显示） ")
    require(password, "密码不能为空")
    client.headers["X-Role"] = "admin"
    async with client.post(
        "/api/login?env=rehearsal", json={"user": user, "password": password}
    ) as response:
        require(response.status == 200, f"彩排登录失败，HTTP {response.status}")
        cookie = response.cookies.get("admin_rehearsal")
    try:
        require(
            cookie
            and cookie["secure"]
            and cookie["httponly"]
            and cookie["samesite"].lower() in ("lax", "strict"),
            "管理员 Cookie 缺失或安全属性不完整",
        )
        state = await read_json(client, "/api/state?env=rehearsal")
        require(
            state.get("env") == "rehearsal" and isinstance(state.get("people"), list),
            "无法读取彩排管理员状态",
        )
        entry = urlsplit(state.get("url", ""))
        query = parse_qs(entry.query)
        require(
            site_origin(entry._replace(path="", query="").geturl()) == origin
            and entry.path == "/enter"
            and query.get("env") == ["rehearsal"]
            and query.get("t"),
            "签到码未指向本站彩排入口，或缺少签到票据",
        )
    finally:
        async with client.post("/api/logout?env=rehearsal") as response:
            require(response.status == 200, "本次验收会话未正常退出")


async def check(origin, login=False, user="admin"):
    origin = site_origin(origin)
    trace = aiohttp.TraceConfig()
    trace.on_request_redirect.append(no_redirect)
    async with aiohttp.ClientSession(
        base_url=origin,
        timeout=aiohttp.ClientTimeout(total=15),
        trace_configs=[trace],
        headers={"X-Gala": "1", "Origin": origin},
    ) as client:
        data = await read_json(client, "/api/health")
        require(
            data.get("ok") is True and data.get("rehearsalOnly") is True,
            "服务异常或未锁定彩排模式",
        )
        require(
            site_origin(data.get("origin", "")) == origin, "站点与 GALA_ORIGIN 不一致"
        )
        print("通过　HTTPS 与彩排健康检查")
        await check_static(client)
        print("通过　管理页面、交互脚本、离线缓存、背景和字体")
        async with client.get("/api/state?env=live") as response:
            require(response.status in (403, 404), "正式场未被明确拒绝")
        print("通过　正式场隔离")
        async with client.ws_connect("/api/pulse?env=rehearsal") as ws:
            message = await ws.receive(timeout=8)
            require(
                message.type == aiohttp.WSMsgType.TEXT
                and message.data.isascii()
                and message.data.isdecimal(),
                "WebSocket 未收到有效版本号",
            )
        print("通过　WebSocket 握手与初始版本号")
        if login:
            await check_admin(client, origin, user)
            print("通过　彩排登录、Cookie、管理状态、签到地址及退出")
        else:
            print("跳过　登录后检查，可在交互终端追加 --login")


def main():
    parser = argparse.ArgumentParser(
        description="检查年会 HTTPS 彩排站，保留活动数据和当前环节"
    )
    parser.add_argument("origin", help="HTTPS 根地址，如 https://gala.example.com")
    parser.add_argument(
        "--login", action="store_true", help="临时登录彩排并在检查结束时退出"
    )
    parser.add_argument("--user", default="admin", help="彩排管理账号")
    args = parser.parse_args()
    try:
        asyncio.run(check(args.origin, args.login, args.user))
        return 0
    except CheckError as exc:
        reason = str(exc)
    except aiohttp.ClientSSLError:
        reason = "HTTPS 证书或 TLS 握手失败"
    except aiohttp.WSServerHandshakeError:
        reason = "WebSocket 握手失败，请检查反向代理"
    except TimeoutError:
        reason = "连接或响应超时"
    except (KeyboardInterrupt, EOFError, getpass.GetPassWarning):
        reason = "已取消或终端无法隐藏密码"
    except (aiohttp.ClientError, OSError, ValueError, AttributeError, TypeError) as exc:
        reason = "请求失败或返回格式不符，错误类型为 " + type(exc).__name__
    print("未通过　" + reason, file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
