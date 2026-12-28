"""Single writer. Each command runs in one synchronous SQLite transaction."""

from base64 import b64encode
from copy import deepcopy
from .config import LEGACY_RAIN_CAP, qr_layout, rain_cap, rain_setting, theme_layout
import json
import random
import secrets
import sqlite3
from .config import DEFAULT, Rule, check, word, uid, now, num, setting
from . import program, rehearsal_pack

RAIN_PREP_SECONDS = 5
RAIN_SECONDS = 30
TIMED_MODULES = ("rain", "draw", "quiz", "opening")


def pack(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"))


def database(path):
    db = sqlite3.connect(path)
    db.row_factory = sqlite3.Row
    db.executescript("""
    PRAGMA journal_mode=WAL;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS room(env TEXT PRIMARY KEY,value TEXT);
    CREATE TABLE IF NOT EXISTS people(env TEXT,id INTEGER,identity TEXT,name TEXT,joined INTEGER,bot INTEGER,ban INTEGER DEFAULT 0,avatar BLOB, PRIMARY KEY(env,id),UNIQUE(env,identity));
    CREATE TABLE IF NOT EXISTS posts(env TEXT,id TEXT PRIMARY KEY,who INTEGER,kind TEXT,body TEXT,status TEXT,created INTEGER);
    CREATE INDEX IF NOT EXISTS author ON posts(env,who,kind);
    CREATE TABLE IF NOT EXISTS ledger(env TEXT,run TEXT,who INTEGER,packet TEXT,amount INTEGER,created INTEGER,PRIMARY KEY(env,run,who,packet));
    CREATE INDEX IF NOT EXISTS money ON ledger(env,who);
    CREATE TABLE IF NOT EXISTS answers(env TEXT,run TEXT,idx INTEGER,who INTEGER,choice INTEGER,points INTEGER,created INTEGER,PRIMARY KEY(env,run,idx,who));
    CREATE TABLE IF NOT EXISTS results(env TEXT,run TEXT PRIMARY KEY,kind TEXT,detail TEXT,created INTEGER);
    CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,env TEXT,mime TEXT,body BLOB);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,env TEXT,role TEXT,identity TEXT,expires INTEGER);
    """)
    # A portrait belongs to the current attendance record, not the public photo wall.
    if "avatar" not in {col["name"] for col in db.execute("PRAGMA table_info(people)")}:
        db.execute("ALTER TABLE people ADD COLUMN avatar BLOB")
    return db


def idle(kind="home"):
    return {"id": uid(), "kind": kind, "phase": "idle", "due": 0}


def landing_scene(cfg):
    """Show the first matching wall preset without spending a cue."""
    kind = cfg["landing"]
    scene = idle(kind)
    if kind in ("wall", "photos"):
        entry = next((x for x in cfg["lineup"] if x["kind"] == kind), {})
        program.apply_scene(scene, entry)
    return scene


def newroom():
    return dict(
        rev=0,
        config=deepcopy(DEFAULT),
        live=idle(),
        qr=True,
        uploads=False,
        redraw=None,
        backup=None,
        auto=False,
    )


def ranks(scores):
    out = {}
    place = 0
    last = None
    for i, (who, score) in enumerate(
        sorted(scores.items(), key=lambda t: (-t[1], t[0])), 1
    ):
        if last != score:
            place = i
            last = score
        out[who] = place
    return out


class Room:
    def __init__(self, db, env):
        self.db = db
        self.env = env
        self.demo = env == "rehearsal"
        row = self.one("select value from room where env=?")
        self.s = json.loads(row[0]) if row else newroom()
        for cfg in (self.cfg, self.s.get("backup")):
            if cfg:
                cfg.setdefault("lineup", [])
                cfg.setdefault("landing", DEFAULT["landing"])
                cfg["rain"].setdefault("cap", LEGACY_RAIN_CAP)
                cfg["theme"].update(theme_layout(cfg["theme"]))
        if self.s.get("rainBase"):
            self.s["rainBase"].setdefault("cap", LEGACY_RAIN_CAP)
        if self.r["kind"] == "intro":
            self.r.setdefault("spec",deepcopy(self.cfg["draw"]))
        self.last_hit = {}
        if self.demo and self.r["kind"] == "rain" and self.r["phase"] == "play":
            # Preserve the per-guest tap interval when reopening an active round.
            self.last_hit.update(self.sql(
                "select who,max(created) from ledger where env=? and run=? group by who",
                self.r["id"],
            ))
        self.version = 0
        self.at = now()
        # A pre-timer rehearsal may have been saved mid-round with due=0.
        if self.r["kind"] == "rain" and self.r["phase"] == "play" and not self.r["due"]:
            base = self.r.get("pause") or self.r.get("resume") or self.at
            self.r["due"] = base + RAIN_SECONDS * 1000
            with self.db:
                self.sql("insert or replace into room values(?,?)", pack(self.s))
        self.cache = {}

    @property
    def r(self):
        return self.s["live"]

    @property
    def cfg(self):
        return self.s["config"]

    @property
    def qr(self):
        return self.r.get("qr", self.s["qr"])

    @property
    def prize_media(self):
        """Use the frozen on-air award, never a future preset or backstage draft."""
        if self.r["kind"] not in ("intro", "draw"):
            return ""
        return self.r.get("media", self.r.get("spec", self.cfg["draw"])["media"])

    def sql(self, q, *args):
        return self.db.execute(q, (self.env, *args))

    def one(self, q, *args):
        return self.sql(q, *args).fetchone()

    def rows(self, q, *args):
        return [dict(x) for x in self.sql(q, *args)]

    def members(self):
        if "names" not in self.cache:
            self.cache["names"] = {
                x[0]: x[1]
                for x in self.sql("select id,name from people where env=? order by id")
            }
        return self.cache["names"]

    def transaction(self, fn, *args, ts=None, control=False):
        self.at = ts if ts is not None else now()
        before = pack(self.s)
        try:
            with self.db:
                result = fn(*args)
                if control:
                    self.s["rev"] += 1
                value = pack(self.s)
                if before != value:
                    self.sql("insert or replace into room values(?,?)", value)
        except Exception:
            self.s = json.loads(before)
            self.cache.clear()
            raise
        self.version += 1
        self.cache.clear()
        return result

    def history(self, kind):
        if kind not in self.cache:
            self.cache[kind] = [
                json.loads(x[0])
                for x in self.sql(
                    "select detail from results where env=? and kind=? order by rowid",
                    kind,
                )
            ]
        return self.cache[kind]

    def person(self, identity):
        return self.one(
            "select id,name,ban from people where env=? and identity=?", identity
        )

    def join(self, identity, name, wish="", bot=0, avatar=None):
        check(identity, "请重新扫码")
        m = self.person(identity)
        if m:
            return m["id"]
        n = self.one("select coalesce(max(id),0)+1 from people where env=?")[0]
        self.sql(
            "insert into people(env,id,identity,name,joined,bot,avatar) values(?,?,?,?,?,?,?)",
            n,
            identity,
            word(name, 8),
            self.at,
            bot,
            avatar,
        )
        if wish:
            self.post(n, "wish", word(wish, 20))
        return n

    def seed(self, count):
        check(self.demo, "正式场不能生成模拟来宾")
        base = len(self.members())
        check(base + num(count, 1, 500) <= 500, "彩排总人数最多 500 人")
        names = "安然 陆知遥 明月 许星辰 周宁 小满 陈晨 唐笑 赵一帆 林溪 林晓南 叶秋 汤圆 星河 夏天 长风 芝麻 元宝 云朵 李可".split()
        words = [
            "新年快乐，万事胜意！",
            "愿每一份热爱都有回响",
            "祝大家平安喜乐，好运连连",
            "下次散步，换我牵你的手。",
            "今天的快乐，明年继续！",
            "愿每个孩子都有讲不完的故事。",
            "新的一年，事事顺心",
            "爸，今晚我给你拍张照片吧！",
        ]
        for i in range(count):
            j = base + i
            self.join(
                uid(),
                names[j % len(names)] + (str(j // 20 + 1) if j >= 20 else ""),
                words[i] if i < len(words) else "",
                1,
            )
        self.cache.clear()

    def post(self, who, k, body):
        check(who or k == "photo")
        status = "pending"
        if k == "wish":
            body = word(body, 20)
            if self.demo:
                status = (
                    "rejected"
                    if any(w in body for w in ("违规测试", "广告链接"))
                    else "approved"
                )
        else:
            if who:
                check(self.s["uploads"], "照片上传通道暂未开放")
                check(
                    not self.one("select ban from people where env=? and id=?", who)[0],
                    "本场已暂停您的上传权限",
                )
                n = self.one(
                    "select count(*) from posts where env=? and who=? and kind='photo' and status!='rejected'",
                    who,
                )[0]
                check(n < 5, "每位来宾最多上传 5 张照片")
        key = uid()
        self.sql(
            "insert into posts values(?,?,?,?,?,?,?)",
            key,
            who,
            k,
            body,
            status,
            self.at,
        )
        return key

    def review(self, key, status, kind="photo"):
        row = self.one(
            "select who,status,rowid from posts where env=? and id=? and kind=?", key, kind
        )
        check(
            row
            and (row[1], status)
            in [
                ("pending", "approved"),
                ("pending", "rejected"),
                ("approved", "removed"),
            ],
            "投稿已处理",
        )
        self.db.execute(
            "update posts set status=? where env=? and id=?", (status, self.env, key)
        )
        if self.r.get("focus") == key and status == "removed":
            self.r["rotate"] = 0
        if kind == "photo" and row[0] and status == "rejected":
            # Count only an uninterrupted run containing this photo in upload order.
            streak = 1
            for direction in ("rowid < ? order by rowid desc", "rowid > ? order by rowid asc"):
                for neighbor in self.sql(
                    "select status from posts where env=? and who=? and kind='photo' and "
                    + direction + " limit 2", row[0], row[2],
                ):
                    if neighbor[0] != "rejected":
                        break
                    streak += 1
            if streak >= 3:
                self.sql("update people set ban=1 where env=? and id=?", row[0])

    def settings(self, k, v):
        if k == "lineup":
            if v == []:
                program.ensure_locked_cues(self, program.running_order(dict(self.cfg, lineup=[])))
                self.cfg[k] = []
            else:
                self.cfg[k] = program.validate_lineup(self, v)
            return
        check(not (k == self.r["kind"] and self.busy()), "当前环节的规则已锁定")
        if k == "rain":
            spent = self.one("select coalesce(sum(amount),0) from ledger where env=?")[0]
            value = rain_setting(v, self.history("rain"), spent, current=self.cfg[k])
            # Erasing the plan retires the old amount presets. Their locked
            # history stays in the ledger, but must not return on sync or reset.
            if not v["plan"]:
                self.s["rainArchived"] = len(self.history("rain"))
            reusable = value["plan"][self.s.get("rainArchived", 0):]
            if sum(reusable) > rain_cap(value):
                self.s["rainBase"] = self.rain_reset_config()
            else:
                self.s.pop("rainBase", None)
            self.cfg[k] = value
            return
        value = setting(k, v, current=self.cfg.get(k))
        for field in ("media", "sound", "background"):
            if isinstance(value, dict) and value.get(field):
                check(
                    self.one(
                        "select id from assets where env=? and id=?", value[field]
                    ),
                    "该素材不可用",
                )
        self.cfg[k] = value

    def busy(self):
        return self.r["phase"] not in ("idle", "done", "intro")

    def start(self, k, redo=False, step=None):
        check(not self.busy(), "请先结束当前环节")
        check(k in TIMED_MODULES)
        r = idle(k)
        selected = program.cue(self, k, step, replay=True) if k != "draw" else {}
        r.update(phase="play", started=self.at, step=selected.get("id"))
        if k == "draw":
            pending = self.s["redraw"]
            check(bool(pending) == redo, "请先处理待补抽名额")
            step_id, c = program.draw_source(self, step)
            pool, stats = program.pool_for(self,c,pending)
            program.ensure_pool(stats)
            r.update(
                step=step_id, spec=c, name=c["name"], media=c["media"],
                series=(pending.get("series") if pending else None) or r["id"],
                pool=pool, picks=secrets.SystemRandom().sample(pool, stats["required"]),
                shown=[], prior=pending["shown"] if redo else [],
                batch=c["batch"], gap=c["gap"] * 1000,
                due=self.at + c["duration"] * 1000,
            )
            self.s["redraw"] = None
        if k == "rain":
            check(self.demo, "正式发放尚未接通，禁止启动")
            i = len(self.history("rain"))
            plan = self.cfg["rain"]["plan"]
            check(plan, "请先配置红包雨轮次和金额")
            check(i < len(plan), "已完成所有计划轮次")
            budget = plan[i]
            self.last_hit.clear()
            check(
                self.one("select coalesce(sum(amount),0) from ledger where env=?")[0]
                + budget
                <= rain_cap(self.cfg["rain"]),
                "全场余额不足",
            )
            r.update(
                phase="count",
                due=self.at + RAIN_PREP_SECONDS * 1000,
                budget=budget,
                left=budget,
                number=i + 1,
            )
        if k == "opening":
            program.apply_scene(r, selected)
            r["due"] = self.at + 7000
        if k == "quiz":
            r.update(index=0, due=self.at + 15000, prev={}, **deepcopy(selected.get("spec") or self.cfg[k]))
        self.s["live"] = r

    def rain_available(self):
        """Cumulative per-second release in fen. Pausing shifts the deadline."""
        r = self.r
        started = r["due"] - RAIN_SECONDS * 1000
        wave = (self.at - started) // 1000 + 1
        released = max(1, r["budget"] * wave // RAIN_SECONDS)
        return max(0, min(r["left"], released - (r["budget"] - r["left"])))

    def claim(self, who, packet, bot_slots=0):
        r = self.r
        check(who and r["kind"] == "rain" and self.demo, "仅供彩排")
        packet = word(packet, 48)
        prev = self.one(
            "select amount from ledger where env=? and run=? and who=? and packet=?",
            r["id"],
            who,
            packet,
        )
        if prev:
            return prev[0]
        check(
            r["phase"] == "play" and not self.frozen() and self.at < r["due"],
            "当前不能抢红包",
        )
        check(bot_slots or self.at - self.last_hit.get(who, -9999) >= 120, "点慢一点")
        available = self.rain_available()
        check(r["left"], "本轮红包已抢完")
        check(available, "这波红包已抢完，下一波马上来")
        if bot_slots:
            # One simulated wave shares the released amount. Leave at least a
            # cent for each remaining simulated guest when the budget permits.
            mean = available // bot_slots
            spread = min(mean // 2, max(0, available - mean - bot_slots + 1))
            amount = max(1, mean + secrets.randbelow(2 * spread + 1) - spread)
        else:
            people = self.one("select count(*) from people where env=?")[0]
            upper = max(1, r["budget"] // RAIN_SECONDS // max(1, people))
            amount = min(available, secrets.randbelow(upper) + 1)
        self.sql(
            "insert into ledger values(?,?,?,?,?,?)",
            r["id"],
            who,
            packet,
            amount,
            self.at,
        )
        self.last_hit[who] = self.at
        r["left"] -= amount
        return amount

    def answer(self, who, idx, choice, bot=False):
        r = self.r
        check(
            who
            and r["kind"] == "quiz"
            and idx == r["index"]
            and r["phase"] == "play"
            and not self.frozen()
            and self.at < r["due"],
            "本题已结束或已暂停",
        )
        q = r["questions"][idx]
        num(choice, 0, len(q["options"]) - 1)
        remaining = (
            random.randint(100, 14999) if bot else min(15000, r["due"] - self.at)
        )
        points = (
            800 + (200 * remaining + 7500) // 15000 if choice == q["correct"] else 0
        )
        inserted = self.sql(
            "insert or ignore into answers values(?,?,?,?,?,?,?)",
            r["id"],
            idx,
            who,
            choice,
            points,
            self.at,
        )
        check(inserted.rowcount, "已作答，以首次选择为准")

    def settle(self):
        r = self.r
        scores = {i: 0 for i in self.members()}
        bins = [0] * len(r["questions"][r["index"]]["options"])
        for who, choice, points, i in self.sql(
            "select who,choice,points,idx from answers where env=? and run=?", r["id"]
        ):
            scores[who] += points
            if i == r["index"]:
                bins[choice] += 1
        places = ranks(scores)
        r["board"] = [
            dict(id=i, score=scores[i], rank=p, delta=r["prev"].get(str(i), p) - p)
            for i, p in places.items()
        ]
        r["prev"] = {str(i): p for i, p in places.items()}
        r.update(phase="result", due=0, bins=bins, settled=self.at)
        if r["index"] + 1 == len(r["questions"]):
            self.finish(False)

    def finish(self, aborted):
        r = self.r
        k = r["kind"]
        if k == "draw":
            if aborted and len(r["shown"]) < len(r["picks"]):
                self.s["redraw"] = dict(
                    name=r["name"], step=r.get("step"), series=r.get("series",r["id"]),
                    spec=deepcopy(r.get("spec",self.cfg["draw"])), pool=r["pool"],
                    shown=r["prior"] + r["shown"],
                    left=len(r["picks"]) - len(r["shown"]),
                )
            r.pop("picks", None)
        if k == "rain" and aborted and r["phase"] == "count":
            # A countdown has no accepted claims or posted debits. Its cue stays ready.
            self.s["live"] = idle()
            return
        if not (k == "draw" and self.s["redraw"]):
            program.complete(self, r.get("step"))
        r.update(phase="done", due=0, aborted=aborted, finished=self.at)
        r.pop("pause", None)
        r.pop("resume", None)
        if k in ("rain", "draw", "quiz"):
            self.sql(
                "insert into results values(?,?,?,?,?)", r["id"], k, pack(r), self.at
            )
        if self.s["auto"]:
            self.s["next"] = self.at + (10000 if k == "rain" else 5000)

    def frozen(self):
        return bool(self.r.get("pause") or self.r.get("resume"))

    def pause(self):
        r = self.r
        check(not self.frozen() and (self.busy() or r["kind"] in ["photos", "wall"]))
        r["pause"] = self.at
        if self.s["auto"]:
            self.s["delay"] = max(0, self.s["next"] - self.at)

    def resume(self):
        r = self.r
        check(r.get("pause"))
        delay = 3000 if r["kind"] in ["rain", "quiz"] and r["phase"] == "play" else 0
        diff = self.at - r.pop("pause") + delay
        if r.get("due"):
            r["due"] += diff
        if delay:
            r["resume"] = self.at + delay
        if r.get("rotate"):
            r["rotate"] += diff
        if self.s["auto"]:
            self.s["next"] = self.at + self.s.get("delay", 0) + delay

    def bots(self):
        check(self.demo)
        r = self.r
        people = [
            row[0] for row in self.sql("select id from people where env=? and bot=1")
        ]
        check(people, "请先生成虚拟来宾")
        random.shuffle(people)
        for index, i in enumerate(people):
            if r["kind"] == "rain" and r["phase"] == "play":
                if not self.rain_available():
                    break
                self.claim(i, uid(), len(people) - index)
            elif r["kind"] == "quiz" and r["phase"] == "play":
                q = r["questions"][r["index"]]
                if not self.one(
                    "select 1 from answers where env=? and run=? and idx=? and who=?",
                    r["id"],
                    r["index"],
                    i,
                ):
                    self.answer(
                        i, r["index"], random.randrange(len(q["options"])), True
                    )

    def next_question(self):
        r = self.r
        check(r["kind"] == "quiz" and r["phase"] == "result")
        r.update(phase="play", index=r["index"] + 1, due=self.at + 15000)

    def rotate(self):
        r = self.r
        photos = r["kind"] == "photos"
        kind = "photo" if photos else "wish"
        keys = [
            x[0]
            for x in self.sql(
                "select id from posts where env=? and status='approved' and kind=?",
                kind,
            )
        ]
        if not keys:
            r.update(focus=None, rotate=self.at + 1000)
            return
        seen = set(r.get("seen", []))
        remaining = [i for i in keys if i not in seen]
        if not remaining:
            seen.clear()
            remaining = [i for i in keys if i != r.get("focus")] or keys
        selected = secrets.choice(remaining)
        seen.add(selected)
        r.update(
            focus=selected,
            seen=sorted(seen),
            rotate=self.at + (5700 if photos else 6500),
        )

    def tick(self, ts=None):
        t = ts if ts is not None else now()
        r = self.r
        if r.get("pause") or t < r.get("resume", 0):
            return
        if r["kind"] in ("wall", "photos") and t >= r.get("rotate", 0):
            self.transaction(self.rotate, ts=t)
        if (
            r.get("resume")
            or (r["due"] and t >= r["due"])
            or (self.s["auto"] and t >= self.s["next"])
        ):
            self.transaction(self.advance, ts=t, control=True)

    def advance(self):
        r = self.r
        r.pop("resume", None)
        while r["due"] and self.at >= r["due"]:
            k = r["kind"]
            if k == "rain":
                if r["phase"] == "count":
                    r.update(phase="play", due=r["due"] + RAIN_SECONDS * 1000)
                else:
                    self.finish(False)
            elif k == "draw":
                r["shown"] = r["picks"][: len(r["shown"]) + r["batch"]]
                if len(r["shown"]) == len(r["picks"]):
                    self.finish(False)
                else:
                    r["due"] += r["gap"]
            elif k == "quiz":
                self.settle()
            else:
                self.finish(False)
        if self.s["auto"] and self.at >= self.s["next"]:
            try:
                self.auto_step()
            except Rule as error:
                self.s.update(auto=False, autoError=str(error))

    def auto_step(self):
        s = self.s
        s["next"] = self.at + 4000
        if self.busy():
            if self.r["kind"] == "quiz" and self.r["phase"] == "result":
                self.next_question()
            elif self.r["kind"] in ["rain", "quiz"] and self.r["phase"] == "play":
                self.bots()
                # In a timed rehearsal let simulated guests reach the last wave.
                if self.r["kind"] == "rain" and self.at < self.r["due"] - 1000:
                    s["next"] = min(s["next"], self.r["due"] - 600)
            return
        if not s["queue"]:
            s["auto"] = False
            return
        k = s["queue"].pop(0)
        if k in ("wall", "photos", "home"):
            s["live"] = landing_scene(dict(self.cfg, landing=k))
            s["next"] = self.at + 8000
        elif k == "rain" and len(self.history("rain")) >= len(self.cfg["rain"]["plan"]):
            self.auto_step()
        else:
            self.start(k)

    def rain_reset_config(self):
        # A plan funded by spare cash from an earlier round can exceed the
        # cap if replayed from scratch. Keep the latest standalone pair.
        value = self.cfg["rain"]
        value = dict(value, plan=value["plan"][self.s.get("rainArchived", 0):])
        if sum(value["plan"]) > rain_cap(value):
            value = self.s.get("rainBase") or DEFAULT["rain"]
        return rain_setting(value)

    def sync_config(self):
        # A fresh room does not inherit any completed rounds or unspent funds.
        return dict(self.cfg, rain=self.rain_reset_config())

    def reset_rain(self, clear_plan=False):
        s = self.s
        check(self.demo, "仅彩排可重置红包雨")
        check(type(clear_plan) is bool, "请确认是否清空红包计划")
        on_rain = self.r["kind"] == "rain" or (
            self.r["kind"] == "standby" and self.r.get("module") == "rain"
        )
        check(on_rain or not (self.busy() or s["auto"]), "请先结束当前互动或自动演示")

        # Collect IDs before restoring the base plan, including any extra
        # rounds added after the first settlement and custom/retired cues.
        lineup = program.running_order(self.cfg)
        steps = {row["id"] for row in lineup if row["kind"] == "rain"}
        steps.update(row.get("step") for row in self.history("rain"))
        steps.difference_update(row["id"] for row in lineup if row["kind"] != "rain")
        if "played" in s:
            s["played"] = [key for key in s["played"] if key not in steps]
        self.cfg["rain"] = deepcopy(DEFAULT["rain"]) if clear_plan else self.rain_reset_config()
        s.pop("rainBase", None)
        s.pop("rainArchived", None)
        if on_rain:
            s.update(auto=False, live=dict(idle("standby"), module="rain"))
            for key in ("queue", "next", "delay", "autoError"):
                s.pop(key, None)

        # Keep other modules, guest sessions, the projection and uploads intact.
        self.sql("delete from ledger where env=?")
        self.sql("delete from results where env=? and kind='rain'")
        self.last_hit.clear()
        s["rainReset"] = s["rev"] + 1

    def control(self, d):
        s = self.s
        k = d["op"]
        check(
            type(d.get("rev")) is int and d["rev"] == s["rev"],
            "场上状态已变化，已刷新，请核对后重试",
        )
        if (
            k in ("end", "transition", "reset", "resetRain", "clear", "sync", "restore")
            or k == "save"
            and d["key"] == "rain"
        ):
            check(d.get("confirm") is True, "请二次确认")
        if k in ("transition", "start", "auto", "manual", "cut", "end"):
            s.pop("autoError", None)
        if k in ("useTestPack", "leaveTestPack"):
            check(k == "useTestPack" or d.get("confirm") is True, "请确认退出测试数据")
            return rehearsal_pack.switch(self, k == "useTestPack", newroom)
        if k == "transition":
            # Finish and switch in the same transaction. If the target is not
            # ready, roll back both the state and the archived results.
            target = d.get("target")
            check(self.busy() and d.get("run") == self.r["id"], "当前环节已变化，请重新选择")
            check(target in ("start", "cut", "auto"), "不支持的切换方式")
            check(target != "auto" or self.demo, "仅限彩排模式")
            s["auto"] = False
            self.finish(True)
            self.cache.clear()
            return self.control({
                "op": target, "kind": d.get("kind"), "rev": s["rev"], "step": d.get("step"),
                "redo": d.get("kind") == "draw" and bool(s["redraw"]),
            })
        if k == "save":
            self.settings(d["key"], d["value"])
        elif k == "qrLayout":
            layout = qr_layout(d.get("size"), d.get("x"), d.get("y"), d.get("layer"))
            self.cfg["theme"].update(layout)
        elif k == "cut":
            check(not self.busy(), "请先结束当前互动")
            s["auto"] = False
            if d["kind"] in TIMED_MODULES:
                # Preparing the audience never selects a round, reads its
                # private settings, starts the timer or reserves any funds.
                s["live"] = dict(idle("standby"), module=d["kind"])
                return
            if d["kind"] == "landing":
                s["live"] = landing_scene(self.cfg)
                return
            check(d["kind"] in ["home", "wall", "photos", "intro"])
            scene = idle(d["kind"])
            if d["kind"] == "intro":
                step_id, spec = program.draw_source(self,d.get("step"),introducing=True)
                program.ensure_pool(program.pool_for(self, spec, s["redraw"])[1])
                scene.update(step=step_id, spec=spec, name=spec["name"], media=spec["media"])
            else:
                selected = {}
                if d.get("step") or d["kind"] != "home":
                    selected = program.cue(self, d["kind"], d.get("step"), replay=True)
                scene["step"] = selected.get("id")
                program.apply_scene(scene, selected)
                program.complete(self,scene["step"])
            s["live"] = scene
        elif k == "skipCue":
            check(d.get("confirm") is True and d.get("step"), "请确认跳过")
            check(not (self.busy() and self.r.get("step")==d["step"]), "请先结束当前环节")
            check(not (s["redraw"] and s["redraw"].get("step")==d["step"]), "请先处理待补抽名额")
            selected = program.cue(self,d.get("kind"),d["step"])
            program.complete(self,selected["id"])
            if self.r["kind"]=="intro" and self.r.get("step")==selected["id"]:
                s["live"]=idle()
        elif k == "adjustPool":
            check(d.get("confirm") is True, "请确认补抽范围")
            program.change_pool(self,d)
        elif k == "closeRedraw":
            check(d.get("confirm") is True and s["redraw"] and not self.busy(), "请核对待补名额")
            program.complete(self,s["redraw"].get("step"))
            s["redraw"] = None
            if self.r["kind"] == "intro":
                s["live"]=idle()
        elif k == "recall":
            check(not self.busy(), "请先结束当前环节")
            event = next((x for x in program.prize_book(self) if x["id"]==d["id"]), None)
            check(event and event["winners"],"暂无领奖名单")
            s.update(auto=False,live={**idle("recap"),"event":event})
        elif k == "start":
            s["auto"] = False
            self.start(d["kind"], d.get("redo") is True, d.get("step"))
        elif k == "toggle":
            check(d["key"] in ["qr", "uploads"])
            target = self.r if d["key"] == "qr" and "qr" in self.r else s
            target[d["key"]] = not target[d["key"]]
        elif k == "pause":
            self.pause()
        elif k == "resume":
            self.resume()
        elif k == "next":
            check(not self.frozen())
            self.next_question()
        elif k == "end":
            check(self.busy())
            s["auto"] = False
            self.finish(True)
        elif k == "review":
            self.review(d["id"], d["status"])
        elif k == "unban":
            self.sql("update people set ban=0 where env=? and id=?", d["id"])
        elif k == "seed":
            self.seed(d["count"])
        elif k == "bots":
            check(not self.frozen())
            self.bots()
        elif k == "auto":
            check(
                self.demo and not self.busy() and not s["redraw"],
                "有待补抽的名额，请先选择「幸运抽奖」并重抽剩余名额" if s["redraw"] else "请先结束当前活动",
            )
            if not self.one("select id from people where env=? and bot=1"):
                self.seed(20)
            s.update(auto=True, queue=[item for item in self.cfg["order"] if item != "opening"] + ["home"], next=self.at)
            self.auto_step()
        elif k == "manual":
            s["auto"] = False
        elif k == "resetRain":
            self.reset_rain(d.get("clearPlan", False))
        elif k in ("clear", "reset"):
            check(not self.s.get("testPack"), "请先退出测试数据，恢复原彩排")
            check(
                (self.demo and k == "reset")
                or (
                    not self.demo
                    and k == "clear"
                    and d.get("phrase") == "清除正式数据"
                    and not self.busy()
                ),
                "不能清除",
            )
            for table in ("people", "answers", "posts", "ledger", "results"):
                self.sql(f"delete from {table} where env=?")
            self.sql("delete from sessions where env=? and role!='admin'")
            keep = [self.cfg["theme"]["sound"], self.cfg["theme"]["background"],self.cfg["draw"]["media"]]
            keep.extend(x["spec"]["media"] for x in self.cfg.get("lineup",[]) if x.get("spec") and x["kind"]=="draw")
            self.sql("delete from assets where env=? and id not in ("+",".join("?" for _ in keep)+")",*keep)
            self.cfg["rain"] = self.rain_reset_config()
            self.s = {**newroom(), "config": self.cfg, "rev": s["rev"]}
            self.s["live"] = landing_scene(self.cfg)
            self.last_hit.clear()
        elif k in ("sync", "restore"):
            check(
                not self.demo and not self.busy() and not s["redraw"],
                "仅正式场空闲时可导入",
            )
            if k == "restore":
                source = s["backup"]
            else:
                rehearsal = Room(self.db, "rehearsal")
                check(not rehearsal.s.get("testPack"), "测试数据不能同步至正式场")
                source = rehearsal.sync_config()
            check(source and d["source"] == source, "来源配置已更新，请重新比对")
            s["backup"] = deepcopy(self.cfg)
            keys = d["keys"]
            check(isinstance(keys, list) and keys, "请勾选要同步的配置")
            for key in keys:
                val = deepcopy(source[key])
                if k == "sync" and key=="lineup":
                    for item in val:
                        if item["kind"]=="draw" and "spec" in item:
                            spec=item["spec"]
                            spec.update(only="",exclude="")
                            if spec.get("media"):
                                new = ("v" if spec["media"].startswith("v") else "f") + uid()
                                self.db.execute(
                                    "insert into assets select ?,?,mime,body from assets where env='rehearsal' and id=?",
                                    (new,self.env,spec["media"]),
                                )
                                spec["media"]=new
                if k == "sync" and key in ("draw", "theme"):
                    for field in ("media", "sound", "background"):
                        if val.get(field):
                            new = ("v" if val[field].startswith("v") else "f") + uid()
                            self.db.execute(
                                "insert into assets select ?,?,mime,body from assets where env='rehearsal' and id=?",
                                (new, self.env, val[field]),
                            )
                            val[field] = new
                    if key == "draw":
                        val.update(only="", exclude="")
                self.settings(key, val)
        else:
            check(False, "未知指令")

    def rain_budget(self):
        """Admin-only breakdown; one aggregate query covers all rounds and guests."""
        rounds = self.history("rain")
        active = self.r["kind"] == "rain" and self.busy()
        current = [self.r] if active else []
        rows = rounds + current
        numbers = {r["id"]: r["number"] for r in rows}
        participants = {r["id"]: 0 for r in rows}
        people = {}
        spent = 0
        for run, who, amount in self.sql(
            "select run,who,sum(amount) from ledger where env=? group by run,who"
        ):
            spent += amount
            participants[run] += 1
            people.setdefault(who, {})[numbers[run]] = amount
        value = self.cfg["rain"]
        cap = rain_cap(value)
        reset = self.rain_reset_config()
        planned = sum(value["plan"][len(rows):])
        reserved = self.r["left"] if active else 0
        return dict(
            cap=cap, spent=spent, people=people, planned=planned, reserved=reserved,
            resetPlan=reset["plan"], resetCap=reset["cap"], archived=self.s.get("rainArchived", 0),
            available=cap - spent - reserved - planned,
            activeParticipants=participants[self.r["id"]] if active else 0,
            history=[
                dict(number=r["number"], budget=r["budget"], spent=r["budget"]-r["left"],
                     left=r["left"], aborted=r["aborted"], finished=r["finished"],
                     participants=participants[r["id"]])
                for r in rounds
            ],
        )

    def feed(self, role, who=0):
        admin = role == "admin"
        r = self.r
        k = r["kind"]
        members = self.members()
        live = {
            key: r[key]
            for key in (
                "kind",
                "module",
                "phase",
                "id",
                "due",
                "pause",
                "resume",
                "name",
                "shown",
                "title",
                "finale",
                "slogan",
                "number",
                "index",
                "aborted",
                "settled",
                "focus",
            )
            if key in r
        }
        out = dict(
            live=live,
            config={"theme": self.cfg["theme"]},
            rev=self.s["rev"],
            rainReset=self.s.get("rainReset", 0),
            count=len(members),
            uploads=self.s["uploads"],
            env=self.env,
            qr=self.qr,
            time=now(),
        )
        if role in ("admin", "screen") and k == "wall":
            # IDs are issued in registration order. Refreshing a guest session
            # cannot create a new arrival. Keep all other profile fields private.
            out["arrivals"] = [dict(id=i, name=name) for i, name in members.items()]
            if not live.get("title") and not any(item.get("spec", {}).get("title") for item in self.cfg.get("lineup", []) if item["kind"] == "wall"):
                opening = next((item for item in self.cfg.get("lineup", []) if item["kind"] == "opening"), {})
                title = opening.get("spec", {}).get("title")
                if title:
                    live["title"] = title
        if admin:
            live["step"] = r.get("step")
        if k == "recap" and role != "guest":
            live.update(name=r["event"]["name"], prize=r["event"].get("prize",""),
                        winners=r["event"]["winners"], extra=r["event"]["extra"])
        if k in ("draw", "intro"):
            spec = r.get("spec", self.cfg["draw"])
            shown = r.get("prior", []) + r.get("shown", [])
            live.update(media=self.prize_media, name=r.get("name", spec["name"]), shown=shown)
            live["winners"] = [dict(id=i, name=members[i]) for i in shown]
            if who and k == "draw":
                live["eligible"] = who in r["pool"] or who in shown
                live["late"] = bool(self.one("select 1 from people where env=? and id=? and joined>?",who,r["started"]))
            if role in ("screen", "admin"):
                # Always animate the frozen pool in registration order. Only
                # published winners may affect what the screen reveals.
                roster = [dict(id=i, name=members[i]) for i in r.get("pool", [])]
                live["cards"] = roster[:80]
                if k == "draw":
                    live.update(
                        drawRoster=roster,
                        drawDuration=spec["duration"] * 1000,
                        drawTotal=spec["count"],
                    )
        if k == "rain" and admin:
            out["rain"] = dict(budget=r["budget"], left=r["left"])
        if k == "rain" and role in ("screen", "admin") and r["phase"] == "done":
            live["finished"] = r.get("finished", 0)
        if k == "rain" and role == "screen":
            out["top"] = []
        if k == "rain" and (admin or (role == "screen" and r["phase"] == "done")):
            out["top"] = self.rows(
                "select who as id,sum(amount) as amount from ledger where env=? and run=? group by who order by amount desc,who limit 10",
                r["id"],
            )
            for x in out["top"]:
                x["name"] = members[x["id"]]
        if k == "quiz":
            q = r["questions"][r["index"]]
            live.update(text=q["text"], options=q["options"], total=len(r["questions"]))
            if r["phase"] != "play" and not r.get("aborted"):
                live.update(
                    correct=q["correct"],
                    note=q["note"],
                    bins=r["bins"],
                    prize=r["prize"],
                    places=r["places"],
                )
                if role != "guest":
                    out["top"] = [
                        dict(x, name=members[x["id"]])
                        for x in r["board"]
                        if x["score"] > 0 and x["rank"] <= max(10, r["places"])
                    ]
                if role != "guest" and r["phase"]=="done":
                    live["awardCount"] = sum(x["rank"]<=r["places"] for x in out["top"])
                best = max((x["delta"] for x in r["board"]), default=0)
                live["rise"] = [
                    members[x["id"]]
                    for x in r["board"]
                    if x["delta"] == best and best > 0
                ][:5]
            if who:
                a = self.one(
                    "select choice,points from answers where env=? and run=? and idx=? and who=?",
                    r["id"],
                    r["index"],
                    who,
                )
                if a:
                    live["choice"] = a[0]
                    if "correct" in live:
                        live["points"] = a[1]
                live["standing"] = next(
                    (x for x in r.get("board", []) if x["id"] == who), None
                )
        if role != "guest":
            out["posts"] = []
            if k in ("wall", "photos") or admin:
                cond = (
                    ""
                    if admin
                    else " and status='approved' and kind='"
                    + ("wish" if k == "wall" else "photo")
                    + "'"
                )
                for x in self.rows(
                    "select * from posts where env=?" + cond + " order by rowid desc"
                ):
                    out["posts"].append(dict(x, name=members.get(x["who"], "活动组")))
        if admin:
            budget = self.rain_budget()
            out.update(
                config=self.cfg,
                auto=self.s["auto"],
                autoError=self.s.get("autoError", ""),
                redraw=self.s["redraw"],
                backup=self.s["backup"],
                people=self.rows(
                    "select id,name,bot,ban from people where env=? order by id"
                ),
                rounds=len(self.history("rain")),
                spent=budget["spent"],
                rainBudget=budget,
                **program.host_data(self),
            )
        if who:
            mine = self.rows(
                "select kind,status,body,id from posts where env=? and who=? order by rowid desc",
                who,
            )
            amounts = {
                x[0]: x[1]
                for x in self.sql(
                    "select run,sum(amount) from ledger where env=? and who=? group by run",
                    who,
                )
            }
            records = []
            for h in self.history("draw"):
                if who in h["shown"]:
                    records.append("抽奖中奖 · " + h["name"])
            joined, avatar = self.one("select joined,avatar from people where env=? and id=?", who)
            for h in self.history("rain"):
                if joined > h["finished"] and h["id"] not in amounts:
                    continue
                records.append(
                    f"模拟红包 · 第 {h['number']} 轮 ¥{amounts.get(h['id'], 0) / 100:.2f}"
                )
            for h in self.history("quiz"):
                x = next((x for x in h.get("board", []) if x["id"] == who), None)
                if x:
                    prize = (
                        " · " + h["prize"]
                        if not h.get("aborted")
                        and x["rank"] <= h["places"]
                        and x["score"]
                        else ""
                    )
                    place = f"第 {x['rank']} 名" if x["score"] else "未上榜"
                    records.append(f"{h['title']} · {x['score']} 分 · {place}" + prize)
            out["me"] = dict(
                id=who,
                name=members[who],
                posts=mine,
                records=records,
                money=amounts.get(r["id"], 0),
            )
            if role == "guest" and avatar:
                out["me"]["avatar"] = "data:image/jpeg;base64," + b64encode(avatar).decode("ascii")
        return out
