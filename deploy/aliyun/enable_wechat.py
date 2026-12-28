"""Run python3 -I -B enable_wechat.py in a private root terminal on the IP rehearsal host."""
import getpass
import http.client
import importlib.util
import os
from pathlib import Path
import re
import stat
import sys
import tempfile
import warnings


BASE = Path("/opt/yinhui-ip-rehearsal")


class Refused(Exception):
    pass


def manager():
    # Only the IP installer creates this standalone, root-owned manager.
    path = BASE / "release.py"
    for item, valid in ((BASE, stat.S_ISDIR), (path, stat.S_ISREG)):
        info = item.lstat()
        if info.st_uid or info.st_mode & 0o022 or not valid(info.st_mode):
            raise Refused("公网彩排管理器权限或类型异常。")
    spec = importlib.util.spec_from_file_location("ip_release", path)
    site = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(site)
    if site.BASE != BASE or site.PORT != 18900 or site.NAME != "yinhui-ip-rehearsal.service":
        raise Refused("仅支持独立公网 IP 彩排站。")
    return site


def public_host(content):
    origins = [line.partition("=")[2] for line in content.decode().splitlines()
               if line.partition("=")[0].strip() == "GALA_PUBLIC_ORIGIN"]
    if len(origins) != 1 or len(origins[0]) > 261 or not re.fullmatch(
        r"https://(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}", origins[0]
    ) or origins[0].endswith(".localhost"):
        raise Refused("请先为公网彩排站设置唯一的 HTTPS 域名 GALA_PUBLIC_ORIGIN。")
    return origins[0][8:]


def prompt(content, host):
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)  # Never fall back to echoed stdin.
        try:
            appid = getpass.getpass("公众号 AppID（隐藏输入）> ")
            if not re.fullmatch(r"wx[a-zA-Z0-9]{16}", appid):
                raise Refused("公众号 AppID 格式不正确。")
            secret = getpass.getpass("请粘贴刚重置的【新】公众号 AppSecret（隐藏输入）> ")
        except getpass.GetPassWarning:
            raise Refused("无法隐藏输入，已取消。") from None
    if not re.fullmatch(r"[a-zA-Z0-9]{32}", secret):
        raise Refused("AppSecret 应为 32 位英文字母或数字。")
    fields = {"GALA_REHEARSAL_WX": "1", "BANQUET_WX_HOST": host,
              "BANQUET_WX_APPID": appid, "BANQUET_WX_SECRET": secret}
    kept = [line for line in content.decode().splitlines() if line.partition("=")[0].strip() not in fields]
    return ("\n".join(kept + [f"{k}={v}" for k, v in fields.items()]) + "\n").encode()


def replace(path, data):
    temp = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    try:
        with temp:
            temp.write(data)
            temp.flush()
            os.fsync(temp.fileno())
        os.replace(temp.name, path)
    finally:
        Path(temp.name).unlink(missing_ok=True)


def check_entry(port, host):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
    try:
        conn.request("GET", "/wx/begin?env=rehearsal", headers={"Host": host})
        response = conn.getresponse()
        if response.status != 302 or response.getheader("Location") != "/mobile?env=rehearsal":
            raise Refused("微信入口未生效。")
    finally:
        conn.close()


def enable(site):
    origin, current, _ = site.inspect_site(None)
    site.check_release(current)
    old = site.ENV.read_bytes()
    host = public_host(old)
    if site.system_value("ActiveState") != "active" or not site.healthy(origin):
        raise Refused("公网彩排站未正常运行。")
    site.check_idle()
    print(f"将在 {host} 启用公众号昵称和头像，重启会短暂中断彩排。")
    if input("请确认网页授权域名已配置，输入 YES 继续 > ") != "YES":
        raise Refused("已取消，未更改配置。")
    new = prompt(old, host)
    if site.ENV.read_bytes() != old:
        raise Refused("配置已被其他操作修改，请重新运行。")
    site.check_idle()
    try:
        site.ctl("stop")
        site.check_idle()  # A round may have started just before shutdown.
        replace(site.ENV, new)
        site.start_and_check(origin, current)
        check_entry(site.PORT, host)
    except BaseException:
        try:
            if site.ENV.read_bytes() != old:
                replace(site.ENV, old)
                site.ctl("stop")
            site.start_and_check(origin, current)
        except BaseException:
            raise Refused("自动恢复未通过，请立即核对公网彩排服务和配置。") from None
        raise Refused("未启用，已恢复原配置和服务。请核对站点版本及彩排状态。") from None
    print("本机微信入口检查通过。请用微信扫码实测昵称和头像，确认凭据有效。")


def main():
    if len(sys.argv) != 1 or not all(s.isatty() for s in (sys.stdin, sys.stdout, sys.stderr)):
        raise Refused("请本人在服务器终端运行，不接受参数或重定向。")
    if sys.platform != "linux" or os.geteuid() != 0:
        raise Refused("需要 Linux 服务器 root 权限。")
    import fcntl
    os.umask(0o077)
    os.environ["PATH"] = "/usr/sbin:/usr/bin:/sbin:/bin"
    site = manager()
    flags = os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW
    with os.fdopen(os.open("/run/yinhui-ip-rehearsal-release.lock", flags, 0o600), "r+b") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise Refused("已有彩排发布操作正在进行。") from None
        try:
            enable(site)
        except site.Refused:
            raise Refused("站点检查未通过，请确认彩排空闲、自动彩排关闭，且部署完整。") from None


if __name__ == "__main__":
    try:
        main()
    except Refused as error:
        sys.exit(str(error))
    except (Exception, KeyboardInterrupt):
        sys.exit("未完成，请检查终端和公网彩排站状态。")
