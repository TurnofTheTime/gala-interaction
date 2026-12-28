"""Offline, anonymized warm-up material. Only the rehearsal room can use it."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from .config import Rule, check, uid

ROOT = Path(__file__).parent
SAVED = "rehearsal_saved"
TABLES = ("people", "posts", "assets", "answers", "ledger", "results", "room")
SAMPLE = json.loads((ROOT / "warmup.json").read_text("utf-8"))


def summary(active):
    return dict(active=active, people=len(SAMPLE["people"]), wishes=len(SAMPLE["wishes"]),
                photos=SAMPLE["photos"])


def pictures():
    found = {}
    try:
        for name, digest in SAMPLE["albums"].items():
            data = (ROOT / name).read_bytes()
            check(sha256(data).hexdigest() == digest, "测试图库校验失败，请重新部署完整版本")
            with ZipFile(BytesIO(data)) as album:
                for entry in album.infolist():
                    check(entry.filename not in found and entry.file_size < 9_000_000)
                    found[entry.filename] = album.read(entry)
    except (OSError, BadZipFile) as exc:
        raise Rule("测试图库不可用，请重新部署完整版本") from exc
    check(sorted(found) == [f"{i+1:03}.jpg" for i in range(SAMPLE["photos"])],
          "测试图库不完整")
    return [found[name] for name in sorted(found)]


def populate(room, images):
    # Use new IDs for every run. Never reuse guest sessions, prize history or media IDs.
    room.cfg["theme"].update(size=81, qrX=49, qrY=94, corner="left")
    room.cfg["order"] = ["opening", "wall", "draw", "rain", "photos", "quiz"]
    room.cfg["rain"] = dict(plan=[50000], cap=None)  # one simulated round only
    room.s.update(uploads=True, testPack=True)
    for name in SAMPLE["people"]:
        room.join(uid(), name, bot=1)
    for who, text in SAMPLE["wishes"]:
        room.post(who, "wish", text)
    for content in images:
        key = "f" + uid()
        room.db.execute("INSERT INTO assets VALUES(?,?,?,?)",
                        (key, room.env, "image/jpeg", content))
        room.review(room.post(0, "photo", key), "approved")
    room.control(dict(op="cut", kind="wall", rev=room.s["rev"]))


def switch(room, enter, fresh):
    """Run inside Room.transaction. The saved namespace is never an HTTP environment."""
    check(room.demo, "正式场不能使用测试数据")
    check(not room.s["auto"] and not room.busy() and not room.frozen(),
          "请先停止自动演示，结束活动或恢复暂停的画面")
    check(bool(room.s.get("testPack")) != enter, "测试数据状态已变化，请刷新")
    db = room.db
    rev = room.s["rev"]
    saved = db.execute("SELECT value FROM room WHERE env=?", (SAVED,)).fetchone()
    if enter:
        check(not saved and not any(db.execute(
            f"SELECT 1 FROM {table} WHERE env=? LIMIT 1", (SAVED,)
        ).fetchone() for table in TABLES), "已有暂存彩排，不能覆盖")
        images = pictures()
        # A room with only guest writes may not have a persisted config row yet.
        room.sql("INSERT OR REPLACE INTO room VALUES(?,?)",
                 json.dumps(room.s, ensure_ascii=False))
        for table in TABLES:
            db.execute(f"UPDATE {table} SET env=? WHERE env=?", (SAVED, room.env))
        db.execute("UPDATE sessions SET env=? WHERE env=? AND role='guest'", (SAVED, room.env))
        room.s = fresh()
        room.s["rev"] = rev
        room.cache.clear()
        populate(room, images)
    else:
        check(saved, "未找到原彩排，已保留当前数据")
        previous = json.loads(saved[0])
        check(not previous.get("testPack") and "live" in previous and "config" in previous,
              "原彩排状态异常，已停止切换")
        for table in TABLES:
            room.sql(f"DELETE FROM {table} WHERE env=?")
            db.execute(f"UPDATE {table} SET env=? WHERE env=?", (room.env, SAVED))
        room.s = previous
        room.s["rev"] = rev
    room.sql("DELETE FROM sessions WHERE env=? AND role IN ('guest','form')")
    if not enter:
        db.execute("UPDATE sessions SET env=? WHERE env=? AND role='guest'", (room.env, SAVED))
