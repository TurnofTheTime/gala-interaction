#!/usr/bin/env bash
# First installation only. Does not edit Nginx, DNS, firewall, or existing sites.
set -euo pipefail
umask 022
mode=${1:-}
domain=${2:-}
if [[ "$mode" != --check && "$mode" != --install ]] || [[ -z "$domain" ]]; then
  echo '用法  bash deploy/aliyun/install.sh --check 或 --install 测试子域名' >&2
  exit 2
fi
die() { printf '检查未通过　%s\n' "$*" >&2; exit 1; }
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."
unit=yinhui-rehearsal.service
base=/opt/yinhui-rehearsal
data=/var/lib/yinhui-rehearsal
envfile=/etc/yinhui-rehearsal.env
service=/etc/systemd/system/$unit
py=${GALA_PYTHON:-python3.11}
for exe in "$py" systemctl getent useradd install sha256sum; do
  command -v "$exe" >/dev/null || die "找不到 $exe"
done
[[ -d /run/systemd/system ]] || die '需要使用 systemd 的 Linux 主机'
[[ -f SHA256SUMS ]] || die '请先解压完整的 ECS 彩排部署包'
sha256sum -c --quiet SHA256SUMS || die '安装包校验失败'
for name in "$base" "$data" "$envfile" "$service"; do
  [[ ! -e "$name" && ! -L "$name" ]] || die "已有 $name，不覆盖"
done
if getent passwd yinhui-qa >/dev/null || getent group yinhui-qa >/dev/null; then die '已有 yinhui-qa 用户或组'; fi
state=$(systemctl show "$unit" -p LoadState --value) || die '无法检查 systemd'
[[ "$state" == not-found ]] || die "已有 $unit"
"$py" -I - "$domain" <<'PY'
import re, socket, sys, os, venv, sqlite3, ssl, platform, ensurepip
if sys.version_info < (3, 11):
    raise SystemExit("请使用 Python 3.11 或以上版本")
host = sys.argv[1]
if (len(host) > 253 or len(host.split(".")) < 3 or host.split(".")[-1].isdigit()
        or any(not re.fullmatch("[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", x) for x in host.split("."))):
    raise SystemExit("请填写小写的独立子域名，不加协议和路径")
with socket.socket() as s:
    try:
        s.bind(("127.0.0.1", 18899))
    except OSError as e:
        raise SystemExit(f"回环端口 18899 不可用，未停止其他服务。{e}")
print("Python", platform.python_version(), platform.machine(), "SQLite", sqlite3.sqlite_version)
print("CPU", os.cpu_count(), "可用磁盘 MiB", os.statvfs("/var").f_bavail * os.statvfs("/var").f_frsize // 1048576)
PY
echo "预检通过　目标 https://$domain　仅监听 127.0.0.1:18899"
if [[ "$mode" == --check ]]; then exit 0; fi
[[ $EUID == 0 ]] || die '安装服务需要管理员权限'
# Build the environment outside the web root. Fail before starting any service on dependency errors.
mkdir -m 0755 "$base"
install -d -m 0755 "$base"/{web,gala,tools}
install -m 0644 gala/*.py "$base/gala/"
install -m 0644 web/*.js web/*.css web/index.html web/*.png web/*.webp web/*.woff2 web/*.txt "$base/web/"
install -m 0644 tools/check_cloud.py "$base/tools/"
install -m 0644 deploy/aliyun/site.inc "$base/site.inc"
"$py" -I -m venv --copies "$base/venv"
python="$base/venv/bin/python"
pip_args=(--only-binary=:all: --disable-pip-version-check)
if [[ -d wheels && "${GALA_ONLINE:-0}" != 1 ]]; then
  pip_args+=(--no-index --find-links="$PWD/wheels")
fi
"$python" -I -m pip install "${pip_args[@]}" -r requirements.txt || die "依赖安装失败，尚未启动。保留 $base 供核查。"
"$python" -I -m pip check
(cd "$base" && "$python" -B -c 'import gala.server, gala.engine, gala.archive')
useradd --system --user-group --no-create-home --home-dir "$data" --shell "$(command -v nologin)" yinhui-qa
install -d -o yinhui-qa -g yinhui-qa -m 0700 "$data"
# Never put the administrator password on a command line, in the package or in logs.
(umask 077; set -C
  "$python" -I - "$domain" > "$envfile" <<'PY'
import secrets, sys
print("GALA_ORIGIN=https://" + sys.argv[1])
print("GALA_USER=admin")
print("GALA_PASSWORD=" + secrets.token_urlsafe(24))
PY
)
install -m 0644 deploy/aliyun/yinhui-rehearsal.service "$service"
systemctl daemon-reload
systemctl start "$unit"
if ! "$python" -I - "$domain" <<'PY'
import json, sys, time, urllib.request
client = urllib.request.build_opener(urllib.request.ProxyHandler({}))
for _ in range(25):
    try:
        with client.open("http://127.0.0.1:18899/api/health", timeout=2) as r:
            result = json.load(r)
        if result == dict(ok=True, rehearsalOnly=True, origin="https://"+sys.argv[1]):
            sys.exit(0)
    except (OSError, ValueError):
        pass
    time.sleep(0.4)
sys.exit(1)
PY
then
  systemctl stop "$unit"
  die "应用健康检查失败，已停止新服务。请查看 journalctl -u $unit"
fi
systemctl enable "$unit"
printf '本机彩排服务已启动。请仅在新建的测试子站配置 HTTPS，并引入 %s/site.inc\n' "$base"
printf '管理员凭据仅存于 %s，由服务器管理员在私密终端查看。\n' "$envfile"
