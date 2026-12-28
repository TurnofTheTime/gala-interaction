"""Optional, local-only sample gallery for the partner demo."""
from concurrent.futures import ThreadPoolExecutor
import io
from pathlib import Path
import re
import urllib.request

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / ".qa" / "sample-photos"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def fetch(item):
    name, url = item
    path = DEST / name
    if path.is_file():
        return True
    try:
        op = urllib.request.build_opener(NoRedirect)
        with op.open(url, timeout=12) as res:
            raw = res.read(5_000_001)
        if len(raw) > 5_000_000:
            raise ValueError("oversize")
        with Image.open(io.BytesIO(raw)) as img:
            if img.format != "JPEG" or img.width * img.height > 26_000_000:
                raise ValueError("invalid")
            img.verify()
        temp = path.with_suffix(".part")
        temp.write_bytes(raw)
        temp.replace(path)
        return True
    except Exception:
        print("未下载", name, flush=True)
        return False


if __name__ == "__main__":
    entries = re.findall(r"^\| ([a-zA-Z0-9_-]+\.jpg) \| \[图片\]\((https://images\.unsplash\.com/photo-[a-zA-Z0-9_-]+\?[^\s)]+)\)",
                         (ROOT / "样片" / "照片墙图库来源.md").read_text("utf8"), re.M)
    if len(entries) != 80:
        raise SystemExit("请核对图库来源清单")
    DEST.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        print(f"本地可用样片 {sum(pool.map(fetch, entries))} / {len(entries)} 张。")
    print("首次启动伙伴彩排时自动导入。已有彩排可在照片墙批量选择", DEST)
