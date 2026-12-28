#!/usr/bin/env python3
"""Root-only, single-site release tool for the Ubuntu H5 rehearsal service.

The archive digest must come from the local build, independently of the upload.
Only application code is rolled back. The database is never silently rewound.
"""
import argparse
import contextlib
import hashlib
import http.client
import importlib.util
import io
import json
import os
import re
import secrets
import shutil
import socket
import sqlite3
import stat
import subprocess
import sys
import tarfile
import tempfile
import time
from pathlib import Path

BASE = Path("/opt/yinhui-rehearsal")
DATA = Path("/var/lib/yinhui-rehearsal")
ENV = Path("/etc/yinhui-rehearsal.env")
NAME = "yinhui-rehearsal.service"
UNIT = Path("/etc/systemd/system") / NAME
ACCOUNT = "yinhui-qa"
PORT = 18899
INTERNAL = "http://127.0.0.1:18899"
PACK = "yinhui-ecs-rehearsal/"
LAYOUT = "yinhui-h5-v1\n"
RELEASE = re.compile(r"[0-9]{8}T[0-9]{6}Z-[0-9a-f]{12}-[0-9a-f]{8}")
LIMIT = 256 * 1024**2
REQUIRED = {
    "deploy/aliyun/release.py", "deploy/aliyun/site.inc", "requirements.txt",
    "gala/server.py", "gala/engine.py", "gala/__init__.py", "gala/config.py",
    "tools/check_cloud.py", "web/index.html", "web/host.js", "web/core.js",
    "web/guest.js", "web/stage.js", "web/style.css", "web/worker.js",
}
# Own this unit independently of any legacy install.sh or unit in the bundle.
SYSTEMD = """[Unit]
Description=Yinhui banquet H5 rehearsal (versioned)
After=network.target
StartLimitIntervalSec=90
StartLimitBurst=5

[Service]
Type=simple
User=yinhui-qa
Group=yinhui-qa
WorkingDirectory=/opt/yinhui-rehearsal/current
EnvironmentFile=/etc/yinhui-rehearsal.env
Environment=PYTHONDONTWRITEBYTECODE=1
Environment=PYTHONUTF8=1
ExecStart=/opt/yinhui-rehearsal/current/venv/bin/python -u -m gala.server --rehearsal-only --bind 127.0.0.1 --port 18899 --data /var/lib/yinhui-rehearsal
Restart=on-failure
RestartSec=4
TimeoutStopSec=75
UMask=0077
LimitNOFILE=8192
PrivateTmp=yes
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/yinhui-rehearsal
ProtectKernelTunables=yes
ProtectControlGroups=yes
CapabilityBoundingSet=

[Install]
WantedBy=multi-user.target
"""


class Refused(Exception):
    pass


def require(ok, reason):
    if not ok:
        raise Refused(reason)


def valid_domain(domain):
    labels = domain.split(".")
    require(
        len(domain) <= 253 and len(labels) >= 3 and not labels[-1].isdigit()
        and all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", x) for x in labels),
        "请提供独立子域名，不含协议、路径、端口或大写字符。",
    )
    return "https://" + domain


def manifest(raw):
    entries = {}
    for line in raw.decode("ascii").splitlines():
        digest, sep, name = line.partition("  ")
        require(sep and re.fullmatch(r"[0-9a-f]{64}", digest)
                and re.fullmatch(
                    r"(?:requirements\.txt|(?:gala|web|tools|deploy/aliyun|wheels)/"
                    r"[a-zA-Z0-9_][a-zA-Z0-9_+.-]*)", name)
                and name not in entries, "文件清单异常或含重复路径。")
        entries[name] = digest
    require(REQUIRED <= entries.keys(), "缺少必要文件，请使用新版支持回退的彩排包。")
    return entries


def read_bundle(path, expected):
    """Verify both hashes and member types. Never call extractall on the host."""
    require(re.fullmatch("[0-9a-fA-F]{64}", expected), "必须提供本地生成的 SHA-256。")
    require(not path.is_symlink() and path.is_file() and path.stat().st_size <= LIMIT,
            "需指定小于 256 MiB 的常规部署包。")
    blob = path.read_bytes()
    require(hashlib.sha256(blob).hexdigest() == expected.lower(), "部署包 SHA-256 与本地不一致。")
    payload = {}
    total = 0
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as archive:
        for item in archive:
            name = item.name.removeprefix(PACK)
            total += item.size
            require(item.name.startswith(PACK) and item.isreg() and not item.issparse()
                    and name not in payload and len(payload) < 1024
                    and item.size >= 0 and total <= LIMIT, "压缩包结构或大小不合法。")
            with archive.extractfile(item) as stream:
                payload[name] = stream.read()
    sums = manifest(payload.get("SHA256SUMS", b""))
    require(sums.keys() | {"SHA256SUMS"} == payload.keys(), "部署包文件与清单不匹配。")
    for name, digest in sums.items():
        require(hashlib.sha256(payload[name]).hexdigest() == digest,
                f"包内文件校验失败 {name}")
    require(b"proxy_pass http://127.0.0.1:18899;" in payload["deploy/aliyun/site.inc"],
            "反向代理与彩排服务端口不符。")
    return payload


def owned(path, *, directory=False, uid=0, private=False):
    mode = path.lstat()
    require((stat.S_ISDIR(mode.st_mode) if directory else stat.S_ISREG(mode.st_mode))
            and mode.st_uid == uid and not (mode.st_mode & (0o077 if private else 0o022)),
            f"所有者、权限或文件类型异常 {path}")


def write_new(path, content, mode=0o644):
    with os.fdopen(os.open(path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, mode), "wb") as output:
        output.write(content)
        output.flush()
        os.fsync(output.fileno())


def run(*args, **kw):
    return subprocess.run(args, check=True, timeout=kw.pop("timeout", 100), **kw)


def ctl(*args):
    run("systemctl", *args, NAME)


def system_value(prop):
    return run("systemctl", "show", NAME, "-p", prop, "--value",
               capture_output=True, text=True).stdout.strip()


def check_machine():
    require(sys.platform.startswith("linux") and sys.version_info >= (3, 11)
            and os.geteuid() == 0, "需要 Linux、Python 3.11+ 和管理员权限。")
    require(Path("/run/systemd/system").is_dir(), "此主机未使用 systemd。")
    for exe in ("systemctl", "useradd", "nologin"):
        require(shutil.which(exe), f"缺少系统工具 {exe}")


def check_build(payload):
    require(importlib.util.find_spec("venv") and importlib.util.find_spec("ssl"),
            "系统 Python 缺少 venv 或 SSL，请先核对 python3-venv。")
    require(importlib.util.find_spec("ensurepip") or any(
        re.fullmatch(r"wheels/pip-[0-9.]+-py3-none-any\.whl", name) for name in payload),
        "系统缺少 ensurepip，请改用包含 pip 的完整离线包，或安装 python3-venv。")
    require(shutil.disk_usage(BASE.parent).free > 512 * 1024**2,
            "应用盘可用空间不足 512 MiB。")


def check_empty():
    import grp
    import pwd

    for path in (BASE, DATA, UNIT, ENV):
        require(not os.path.lexists(path), f"已有 {path}，不会覆盖旧版或半安装目录。")
    for lookup in (pwd.getpwnam, grp.getgrnam):
        try:
            lookup(ACCOUNT)
        except KeyError:
            continue
        raise Refused("彩排服务账号或组已存在，不接管。")
    require(system_value("LoadState") == "not-found", "已有同名 systemd 服务。")
    with socket.socket() as s:
        s.bind(("127.0.0.1", PORT))


def read_link(name):
    link = BASE / name
    if name == "previous" and not os.path.lexists(link):
        return None
    require(link.is_symlink(), f"版本链接损坏 {name}")
    target = os.readlink(link)
    require(target.startswith("releases/") and RELEASE.fullmatch(target[9:]),
            f"版本链接指向未知路径 {name}")
    result = BASE / target
    owned(result, directory=True)
    return result


def service_text(origin):
    return SYSTEMD.replace("--rehearsal-only", "--rehearsal-only --internal") if origin == INTERNAL else SYSTEMD


def inspect_site(domain):
    import pwd

    for p in (BASE, BASE / "releases"):
        owned(p, directory=True)
    owned(BASE / "backups", directory=True, private=True)
    for p in (BASE / ".layout", BASE / "site.inc", UNIT):
        owned(p)
    require((BASE / ".layout").read_text() == LAYOUT
            and system_value("FragmentPath") == str(UNIT) and not system_value("DropInPaths"),
            "不是本工具创建的独立彩排站，或服务配置已改变。")
    owned(ENV, private=True)
    keys = dict(line.split("=", 1) for line in ENV.read_text().splitlines() if line)
    origin = keys.get("GALA_ORIGIN", "")
    require(UNIT.read_text() == service_text(origin)
            and (origin == INTERNAL or origin == valid_domain(origin.removeprefix("https://")))
            and (not domain or origin == valid_domain(domain))
            and len(keys.get("GALA_PASSWORD", "")) >= 16, "彩排站域名或凭据不符。")
    uid = pwd.getpwnam(ACCOUNT).pw_uid
    owned(DATA, uid=uid, directory=True, private=True)
    owned(DATA / "event.sqlite3", uid=uid, private=True)
    return origin, read_link("current"), read_link("previous")


def check_release(release):
    """Guard both the code being activated and the automatic fallback."""
    owned(release / "SHA256SUMS")
    for name, digest in manifest((release / "SHA256SUMS").read_bytes()).items():
        path = release / name
        owned(path)
        require(path.resolve() == path and hashlib.sha256(path.read_bytes()).hexdigest() == digest,
                f"版本文件已变动 {name}")
    owned(release / "venv/bin/python")
    require((release / "deploy/aliyun/site.inc").read_bytes() == (BASE / "site.inc").read_bytes(),
            "站点代理配置已变更，请另行核对。")


def prepare(payload, digest):
    # Venv executables may embed absolute paths. Build at the final location,
    # never under 'current' and never by overwriting the running version.
    release = BASE / "releases" / (
        time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
        + "-" + digest[:12].lower() + "-" + secrets.token_hex(4)
    )
    release.mkdir()
    try:
        for name, data in payload.items():
            path = release / name
            path.parent.mkdir(parents=True, exist_ok=True)
            write_new(path, data)
        exe = release / "venv/bin/python"
        pip_wheels = list((release / "wheels").glob("pip-*-py3-none-any.whl"))
        if pip_wheels:
            require(len(pip_wheels) == 1, "离线包包含多个 pip 版本。")
            # Ubuntu can provide venv without ensurepip. The authenticated
            # pure-Python pip wheel installs only into this version's venv.
            run(sys.executable, "-I", "-m", "venv", "--copies", "--without-pip", str(release / "venv"))
            pip = [str(exe), "-I", "-c", ("import runpy,sys; sys.path.insert(0,sys.argv.pop(1)); "
                   "runpy.run_module('pip',run_name='__main__')"), str(pip_wheels[0])]
        else:
            run(sys.executable, "-I", "-m", "venv", "--copies", str(release / "venv"))
            pip = [str(exe), "-I", "-m", "pip"]
        pip.extend(["--isolated", "--disable-pip-version-check"])
        opts = ["--only-binary=:all:", "--no-input"]
        if (release / "wheels").is_dir():
            opts.extend(["--no-index", "--find-links", str(release / "wheels")])
        run(*pip, "install", *opts, "-r", str(release / "requirements.txt"), timeout=600)
        run(*pip, "check")
        # A preflight server on its own temporary data and random loopback port
        # catches missing assets or dependencies before the old version stops.
        run(str(exe), "-E", "-B", "-c", PREFLIGHT, cwd=release, timeout=60)
        return release
    except BaseException:
        # This path was allocated by mkdir above. No data or live links here.
        shutil.rmtree(release)
        raise


PREFLIGHT = """
from pathlib import Path
from tempfile import TemporaryDirectory
from aiohttp.test_utils import TestClient, TestServer
import asyncio, secrets
from gala.server import create
from tools.check_cloud import check_static
async def verify():
    with TemporaryDirectory() as folder:
        app = create(Path(folder), secrets.token_urlsafe(24), "https://check.example.org",
                     rehearsal_only=True)
        async with TestClient(TestServer(app)) as client:
            await check_static(client)
            health = await (await client.get("/api/health")).json()
            if not health.get("rehearsalOnly") or (await client.get("/host?env=live")).status != 403:
                raise RuntimeError("rehearsal isolation failed")
            async with client.ws_connect("/api/pulse") as ws:
                if not (await ws.receive_str(timeout=3)).isdecimal():
                    raise RuntimeError("WebSocket not ready")
asyncio.run(verify())
"""


def idle(db):
    row = db.execute("SELECT value FROM room WHERE env='rehearsal'").fetchone()
    if row:
        state = json.loads(row[0])
        require(not state.get("auto") and state["live"]["phase"] in ("idle", "done", "intro"),
                "有环节正在进行或自动彩排已开启，请在结束后再切换版本。")


def check_idle():
    db_path = DATA / "event.sqlite3"
    # Open immutable only if all changes have been checkpointed on shutdown.
    query = "?mode=ro" if Path(str(db_path) + "-wal").exists() else "?mode=ro&immutable=1"
    with contextlib.closing(sqlite3.connect(db_path.as_uri() + query, uri=True)) as db:
        idle(db)


def snapshot():
    """After stop: include any uncheckpointed WAL, and never write to DATA as root."""
    source = DATA / "event.sqlite3"
    store = BASE / "backups"
    files = [source]
    for ext in ("-wal", "-journal"):
        extra = DATA / (source.name + ext)
        if os.path.lexists(extra):
            files.append(extra)
    require(all(p.is_file() and not p.is_symlink() and p.stat().st_nlink == 1 for p in files),
            "数据库目录含异常文件，未备份。")
    size = sum(p.stat().st_size for p in files)
    require(shutil.disk_usage(store).free > size * 2 + 64 * 1024**2, "备份磁盘空间不足。")
    target = store / (time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
                      + "-" + secrets.token_hex(4) + ".sqlite3")
    with tempfile.TemporaryDirectory(dir=store) as folder:
        for p in files:
            shutil.copyfile(p, Path(folder) / p.name)
        temp = Path(folder) / "snapshot.sqlite3"
        with contextlib.closing(sqlite3.connect(Path(folder) / source.name)) as db:
            idle(db)  # A round could have started after the first check.
            with contextlib.closing(sqlite3.connect(temp)) as backup:
                db.backup(backup)
                backup.execute("pragma journal_mode=delete")
                require(backup.execute("pragma quick_check").fetchall() == [("ok",)],
                        "数据库备份完整性检查未通过。")
        temp.chmod(0o600)
        temp.rename(target)
    print("已备份", target, flush=True)
    return target


def point(name, release):
    link = BASE / name
    if release is None:
        link.unlink(missing_ok=True)
        return
    require(release.parent == BASE / "releases" and RELEASE.fullmatch(release.name),
            "无效版本路径。")
    temp = BASE / (".switch-" + secrets.token_hex(8))
    temp.symlink_to(release.relative_to(BASE), target_is_directory=True)
    try:
        os.replace(temp, link)
    finally:
        temp.unlink(missing_ok=True)


def healthy(origin):
    conn = http.client.HTTPConnection("127.0.0.1", PORT, timeout=2)
    try:
        conn.request("GET", "/api/health")
        resp = conn.getresponse()
        if resp.status != 200 or json.loads(resp.read(4096)) != {
            "ok": True, "rehearsalOnly": True, "origin": origin
        }:
            return False
        conn.request("GET", "/api/state?env=live")
        return conn.getresponse().status == 403
    except (ValueError, OSError, http.client.HTTPException):
        return False
    finally:
        conn.close()


def start_and_check(origin, release):
    if system_value("ActiveState") == "failed":
        ctl("reset-failed")
    ctl("start")
    for _ in range(45):
        if healthy(origin) and system_value("ActiveState") == "active":
            pid = system_value("MainPID")
            if pid.isdecimal() and int(pid) > 1 and Path("/proc", pid, "cwd").resolve() == release:
                return
        time.sleep(0.3)
    raise Refused("新服务本机健康检查失败。")


def switch(origin, current, previous, target):
    check_release(current)
    check_release(target)
    check_idle()
    ctl("stop")
    try:
        snapshot()
        point("previous", current)
        point("current", target)
        start_and_check(origin, target)
    except BaseException as error:
        try:
            ctl("stop")
            point("current", current)
            point("previous", previous)
            start_and_check(origin, current)
        except BaseException as recovery_error:
            raise Refused("切换和自动回退检查均失败。已保留应用、数据库与快照，请核对服务状态。") from recovery_error
        raise Refused(f"切换未生效，已恢复 {current.name}。原因 {error}") from error
    print("切换成功", target.name, "可回退到", current.name)


def install(origin, payload, digest):
    # Never assume ownership of a pre-existing directory or account.
    BASE.mkdir()
    try:
        (BASE / "releases").mkdir()
        (BASE / "backups").mkdir(mode=0o700)
        release = prepare(payload, digest)
    except BaseException:
        for path in (BASE / "backups", BASE / "releases", BASE):
            with contextlib.suppress(OSError):
                path.rmdir()
        raise
    write_new(BASE / ".layout", LAYOUT.encode())
    write_new(BASE / "site.inc", payload["deploy/aliyun/site.inc"])
    point("current", release)
    (BASE / "release.py").symlink_to("current/deploy/aliyun/release.py")
    run("useradd", "--system", "--user-group", "--no-create-home",
        "--home-dir", str(DATA), "--shell", shutil.which("nologin"), ACCOUNT)
    DATA.mkdir(mode=0o700)
    shutil.chown(DATA, user=ACCOUNT, group=ACCOUNT)
    config = f"GALA_ORIGIN={origin}\nGALA_USER=admin\nGALA_PASSWORD={secrets.token_urlsafe(24)}\n"
    write_new(ENV, config.encode(), 0o600)
    write_new(UNIT, service_text(origin).encode())
    run("systemctl", "daemon-reload")
    try:
        start_and_check(origin, release)
        ctl("enable")
    except BaseException:
        ctl("stop")
        raise
    print("本机彩排服务就绪", origin, release.name, "管理员凭据仅保存在", ENV)


def execute(args):
    if args.action in ("check", "install", "update"):
        payload = read_bundle(args.package, args.sha256)
        check_build(payload)
    if args.action == "install" or (args.action == "check" and not os.path.lexists(BASE)):
        origin = INTERNAL if args.internal else valid_domain(args.domain or "")
        check_empty()
        if args.action == "install":
            install(origin, payload, args.sha256)
        else:
            print("首次部署预检通过", origin)
        return
    origin, current, previous = inspect_site(args.domain)
    require(not args.internal or origin == INTERNAL, "目标并非仅本机彩排站。")
    if args.action == "status":
        print("彩排站", origin, "当前版本", current.name, "上一版本", previous.name if previous else "无")
        require(system_value("ActiveState") == "active" and healthy(origin), "服务健康检查未通过。")
        print("本机服务正常，正式场已拒绝。")
        return
    if args.action == "rollback":
        require(previous and current != previous, "没有可回退的上一版本。")
        target = previous
    else:
        check_release(current)
        require(payload["deploy/aliyun/site.inc"] == (BASE / "site.inc").read_bytes(),
                "新版反向代理配置不同，需要单独核对。")
        check_idle()
        if args.action == "check":
            print("更新预检通过", origin)
            return
        target = prepare(payload, args.sha256)
    switch(origin, current, previous, target)


def main():
    parser = argparse.ArgumentParser(description="独立 H5 彩排服务，更新和回退均保留已有数据")
    actions = parser.add_subparsers(dest="action", required=True)
    for action in ("check", "install", "update", "rollback", "status"):
        cmd = actions.add_parser(action)
        dest = cmd.add_mutually_exclusive_group(required=action == "install")
        dest.add_argument("--domain")
        dest.add_argument("--internal", action="store_true")
        if action in ("check", "install", "update"):
            cmd.add_argument("package", type=Path)
            cmd.add_argument("--sha256", required=True)
    args = parser.parse_args()
    os.umask(0o022)
    os.environ["PATH"] = "/usr/sbin:/usr/bin:/sbin:/bin"
    check_machine()
    import fcntl

    # One lock outside the installation tree, including first install.
    flags = os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW
    with os.fdopen(os.open("/run/yinhui-rehearsal-release.lock", flags, 0o600), "r+b") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Refused("另一项彩排发布操作正在进行，请稍后再试。") from None
        execute(args)


if __name__ == "__main__":
    try:
        main()
    except (Refused, OSError, ValueError, RuntimeError, sqlite3.Error, tarfile.TarError,
            subprocess.SubprocessError, KeyError) as error:
        print("未完成", error, file=sys.stderr)
        sys.exit(1)
