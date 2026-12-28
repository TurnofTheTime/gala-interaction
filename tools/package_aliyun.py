"""Allowlisted versioned H5 release. Never bundle runtime data or secrets."""

import argparse
import hashlib
import io
from pathlib import Path
import tarfile
import gzip

ROOT = Path(__file__).resolve().parents[1]
NAME = "yinhui-ecs-rehearsal"
files = [
    "requirements.txt",
    "tools/check_cloud.py",
    "deploy/aliyun/install.sh",
    "deploy/aliyun/release.py",
    "deploy/aliyun/enable_wechat.py",
    "deploy/aliyun/site.inc",
    "deploy/aliyun/yinhui-rehearsal.service",
    "deploy/aliyun/README.md",
    "gala/__init__.py",
    "gala/rehearsal_pack.py", "gala/warmup.json",
    "gala/warmup-1.pack", "gala/warmup-2.pack", "gala/warmup-3.pack",
    "gala/warmup-4.pack", "gala/warmup-5.pack", "gala/warmup-6.pack",
    "gala/engine.py",
    "gala/program.py",
    "gala/photo_review.py",
    "gala/server.py",
    "gala/config.py",
    "gala/archive.py",
    "gala/wechat.py",
    "web/core.js",
    "web/host.js",
    "web/rundown.js", "web/rundown.css", "web/rain-admin.js", "web/rain-admin.css",
    "web/moderation.js", "web/moderation.css", "web/projection.js", "web/projection.css",
    "web/photo-wall.css", "web/photo-wall.js", "web/happy-dad.webp",
    "web/stage.js", "web/rain-curtain.js", "web/rain-needle.js", "web/rain-awards.js", "web/rain-awards.css",
    "web/guest.js",
    "web/checkin-preview.html", "web/checkin-preview.js",
    "web/wish-stream.css", "web/wish-stream.js", "web/scan.css", "web/scan-controls.js",
    "web/presets.js", "web/presets.css",
    "web/index.html",
    "web/style.css",
    "web/worker.js",
    "web/cinema.css", "web/cinema-guest.css", "web/cinema-stage.css", "web/cinema-host.css",
    "web/orbit-stage.css", "web/three.min.js", "web/LICENSE-three.txt", "web/ticket.js", "web/orbit.js",
    "web/souvenir.js", "web/film.png", "web/lamp.png", "web/record.png", "web/pocket.png",
    "web/allura.woff2", "web/OFL-Allura.txt",
]


def build(wheels, dest=ROOT.parent):
    parts = {path: (ROOT / path).read_bytes() for path in files}
    for path in parts:
        if path.endswith((".sh", ".inc", ".service", ".py")):
            parts[path] = parts[path].replace(b"\r\n", b"\n")
    suffix = "online"
    if wheels:
        packages = sorted(wheels.glob("*.whl"))
        if not packages:
            raise SystemExit("No wheel files found")
        abi = {tag for tag in ("cp311","cp312") if any(f"-{tag}-" in p.name for p in packages)}
        if len(abi) != 1:
            raise SystemExit("Use one Linux wheel set for CPython 3.11 or 3.12.")
        suffix = abi.pop() + "-x86_64"
        for item in packages:
            if item.name.startswith("colorama-"):
                continue  # Windows console support only
            parts["wheels/" + item.name] = item.read_bytes()
    parts["SHA256SUMS"] = "".join(
        f"{hashlib.sha256(data).hexdigest()}  {path}\n" for path, data in parts.items()
    ).encode()
    dest.mkdir(parents=True, exist_ok=True)
    output = dest / (NAME + "-" + suffix + ".tar.gz")
    with gzip.GzipFile(str(output), "wb", mtime=0) as stream, tarfile.open(fileobj=stream, mode="w") as archive:
        for path, data in parts.items():
            entry = tarfile.TarInfo(NAME + "/" + path)
            entry.mode = 0o755 if path.endswith(".sh") else 0o644
            entry.size = len(data)
            archive.addfile(entry, io.BytesIO(data))
    with tarfile.open(output) as archive:
        assert len(archive.getnames()) == len(parts)
        for path, data in parts.items():
            assert archive.extractfile(NAME + "/" + path).read() == data
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_name(output.name + ".sha256").write_bytes(
        f"{digest}  {output.name}\n".encode("ascii")
    )
    print(
        output.name,
        output.stat().st_size,
        "bytes",
        digest,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--wheels", type=Path, help="Trusted pip download for CPython 3.11/3.12 Linux x86-64"
    )
    parser.add_argument("--out", type=Path, default=ROOT.parent)
    args = parser.parse_args()
    build(args.wheels, args.out)
