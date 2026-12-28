"""Isolated local walkthrough. No production data, identities or service keys."""
import os
from pathlib import Path
import re
import subprocess
import sys

from gala.config import uid
from gala.engine import Room, database
from gala.server import photo

ROOT = Path(__file__).resolve().parents[1]
SAMPLES = ROOT / "样片"


def prepare(folder):
    folder.mkdir(parents=True, exist_ok=True)
    db = database(folder / "event.sqlite3")
    try:
        room = Room(db, "rehearsal")
        if db.execute("SELECT 1 FROM room LIMIT 1").fetchone() or (folder / ".initialized").exists():
            return
        photos = sorted((SAMPLES / "暖场").glob("0[1-4]-*.png"))
        for name in re.findall(r"^\| ([A-Za-z0-9_-]+\.jpg) \|", (SAMPLES / "照片墙图库来源.md").read_text("utf8"), re.M):
            local = ROOT / ".qa" / "sample-photos" / name
            if local.is_file():
                photos.append(local)

        def populate():
            room.seed(124)
            for i, text in enumerate((
                "新的一年，常常见面！", "愿我们继续一起向前", "今晚的笑声值得珍藏",
                "每一天都有小小的惊喜", "新的一年，多一些陪伴", "愿大家都有好收获",
                "谢谢这一年的每一次帮助", "愿每个家庭都平安喜乐", "一起奔向更好的明天",
            ), 9):
                room.post(i, "wish", text)
            room.cfg["theme"].update(size=81, qrX=49, qrY=94, corner="left")
            room.cfg["order"] = ["opening", "wall", "draw", "rain", "photos", "quiz"]
            room.s["uploads"] = True
            for file in photos:
                key = "f" + uid()
                db.execute("INSERT INTO assets VALUES (?,?,?,?)",
                           (key, room.env, "image/jpeg", photo(file.read_bytes())))
                room.review(room.post(0, "photo", key), "approved")
            room.control({"op": "cut", "kind": "wall", "rev": room.s["rev"]})

        room.transaction(populate, control=True)
        (folder / ".initialized").touch()
        print(f"已创建独立彩排场，124 位模拟来宾、17 条祝福、{len(photos)} 张暖场照片。", flush=True)
    finally:
        db.close()


if __name__ == "__main__":
    folder = ROOT / "data" / "partner-demo"
    prepare(folder)
    env = {k: v for k, v in os.environ.items()
           if not k.startswith(("GALA_", "BANQUET_WX_", "DEEPSEEK_"))}
    print("仅本机使用。请保留终端窗口，在浏览器中选择彩排模式。", flush=True)
    sys.exit(subprocess.call([sys.executable, "-B", "-u", "-m", "gala.server",
                              "--port", "8898", "--data", str(folder), "--open"], cwd=ROOT, env=env))
