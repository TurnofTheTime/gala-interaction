"""Build one versioned rehearsal package. No uploads or credentials."""
import hashlib
import os
import re
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from tools import package_aliyun
from deploy.aliyun import release

OUT = ROOT.parent / "看见彼此-0.12-内部彩排"
IP_OUT = ROOT.parent / "看见彼此-0.12-公网彩排"
LOCK = ROOT / "tools" / "ecs-wheels.lock"
CACHE = ROOT / ".qa" / "ecs-py312"
SITE_HASH = "7171c8c5f0638e42259d97a9e6f1d8dd7571e4dba811ff1cb0c4ec397b4cca57"


def wheel_lock():
    entries = {}
    pinned = set()
    for line in LOCK.read_text("ascii").splitlines():
        if not line or line.startswith("#"):
            continue
        match = re.fullmatch(r"([\w.]+)==([\w.]+) --hash=sha256:([a-f0-9]{64})  # ([\w.-]+\.whl)", line)
        if not match:
            raise SystemExit("依赖锁文件格式有误。")
        name, version, digest, filename = match.groups()
        if not filename.startswith(f"{name}-{version}-") or filename in entries:
            raise SystemExit("依赖锁文件中含有重复或不匹配的文件名。")
        entries[filename] = digest
        pinned.add(f"{name}=={version}")
    requirements = set((ROOT / "requirements.txt").read_text("utf8").splitlines())
    if not requirements or not requirements <= pinned:
        raise SystemExit("依赖清单已变更，请先验证并更新 tools/ecs-wheels.lock。")
    return entries


def prepare_wheels(dest, cache=CACHE):
    """Copy only the locked wheels to a clean directory, validating each byte source."""
    expected = wheel_lock()
    cache.mkdir(parents=True, exist_ok=True)
    for name, digest in expected.items():
        src = cache / name
        if src.is_symlink() or (src.exists() and not src.is_file()):
            raise SystemExit(f"缓存文件异常，请检查 {name}")
        if src.is_file() and hashlib.sha256(src.read_bytes()).hexdigest() != digest:
            raise SystemExit(f"缓存校验失败，请移除 {name} 后重新下载。")
    if any(not (cache / name).is_file() for name in expected):
        print("首次准备 Linux 离线依赖，正在从 PyPI 下载并校验…", flush=True)
        subprocess.run([
            sys.executable, "-I", "-m", "pip", "--isolated", "--disable-pip-version-check",
            "download", "--no-input", "--index-url", "https://pypi.org/simple",
            "--require-hashes", "--only-binary=:all:", "--no-deps",
            "--python-version", "3.12", "--implementation", "cp", "--abi", "cp312",
            "--platform", "manylinux_2_28_x86_64", "--platform", "manylinux2014_x86_64",
            "--platform", "manylinux_2_17_x86_64", "--dest", str(cache), "-r", str(LOCK),
        ], check=True, env=dict(os.environ, PIP_CONFIG_FILE=os.devnull))
    dest.mkdir()
    for name, digest in expected.items():
        src = cache / name
        if src.is_symlink() or not src.is_file():
            raise SystemExit(f"缺少已锁定的 Linux 依赖 {name}")
        data = src.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise SystemExit(f"Linux 依赖校验失败 {name}")
        (dest / name).write_bytes(data)


def build(*, public_ip=False):
    if sys.version_info < (3, 11):
        raise SystemExit("需要 Python 3.11 或以上版本")
    out, prefix = (IP_OUT, "yh-ip") if public_ip else (OUT, "yh-update")
    if hashlib.sha256((ROOT / "deploy/aliyun/site.inc").read_text("utf8").encode()).hexdigest() != SITE_HASH:
        raise SystemExit("代理配置有改动，请单独核对。应用更新不能更改公网设置。")
    subprocess.run(
        [sys.executable, "-B", "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py", "-q"],
        cwd=ROOT, check=True,
    )
    subprocess.run([sys.executable, "-B", "-c", release.PREFLIGHT], cwd=ROOT, check=True)
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out) as work:
        temp = Path(work)
        wheels = temp / "wheels"
        prepare_wheels(wheels)
        package_aliyun.build(wheels, temp)
        candidate = temp / "yinhui-ecs-rehearsal-cp312-x86_64.tar.gz"
        digest = hashlib.sha256(candidate.read_bytes()).hexdigest()
        release.read_bundle(candidate, digest)
        target = out / f"{prefix}-{digest}.tar.gz"
        if target.exists() or target.is_symlink():
            if target.is_symlink() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
                raise SystemExit("已有同名文件但校验失败，已停止。")
        else:
            candidate.rename(target)
        print("更新包已通过校验，尚未上传。请保留原文件名。")
        print(target)
        if os.name == "nt" and "--select" in sys.argv:
            subprocess.Popen(["explorer.exe", "/select,", str(target)])


if __name__ == "__main__":
    build(public_ip="--public-ip" in sys.argv)
