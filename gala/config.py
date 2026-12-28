"""Shared validation. Monetary amounts are integer fen throughout."""

import re
import secrets
import time

# Only persisted rooms created before configurable budgets used this fixed cap.
LEGACY_RAIN_CAP = 200_000
MAX_SAFE_FEN = (1 << 53) - 1  # Integer precision shared by JS clients and SQLite.
MODULES = ["wall", "opening", "draw", "rain", "photos", "quiz"]
DEFAULT = dict(
    landing="home",
    theme={
        "title": "看见彼此",
        "slogan": "开心老爸 · 喜乐娃教育",
        "date": "2027.01.01",
        "size": 100,
        "corner": "right",
        "qrX": 100,
        "qrY": 100,
        "qrLayer": "front",
        "background": "",
        "sound": "",
    },
    order=MODULES,
    lineup=[],
    draw={
        "name": "幸运福袋",
        "count": 3,
        "batch": 1,
        "duration": 6,
        "gap": 2,
        "repeat": False,
        "again": False,
        "only": "",
        "exclude": "",
        "media": "",
    },
    rain={"plan": [], "cap": None},
    quiz={
        "title": "新年知识赛",
        "places": 3,
        "prize": "新年好礼",
        "questions": [
            dict(
                text="一小时有多少秒？",
                options=["600", "1,200", "3,600", "6,000"],
                correct=2,
                note="60 分钟 × 60 秒。",
            ),
            dict(
                text="十二生肖中，排在龙之后的是？",
                options=["羊", "蛇", "马", "兔"],
                correct=1,
                note="辰龙之后是巳蛇。",
            ),
            dict(
                text="哪一项是中国传统节日？",
                options=["端午节", "劳动节", "教师节", "儿童节"],
                correct=0,
                note="端午节在农历五月初五。",
            ),
        ],
    },
)


def now():
    return time.time_ns() // 1_000_000


def uid():
    return secrets.token_hex(12)


class Rule(ValueError):
    pass


def check(ok, msg="操作不适用于当前环节"):
    if not ok:
        raise Rule(msg)


def word(v, limit, optional=False):
    check(isinstance(v, str), "请输入文字")
    s = " ".join(v.split())
    check(
        (s or optional)
        and len(s) <= limit
        and not re.search(r"[\x00-\x1f\ud800-\udfff]", s),
        f"请检查输入，最多 {limit} 字",
    )
    return s


def num(v, a, b):
    check(type(v) is int and a <= v <= b, f"请输入 {a} 至 {b} 的整数")
    return v


def ids(v):
    return (
        {int(i) for i in re.split(r"[,，、\s]+", v) if i}
        if re.fullmatch(r"[\d,，、\s]*", v)
        else check(False, "请用逗号分隔来宾编号")
    )


def rain_cap(value):
    return sum(value["plan"]) if value["cap"] is None else value["cap"]


def rain_setting(v, completed=(), spent=0, *, current=None):
    """Settled round budgets remain historical. Only actual debits reduce the cap."""
    check(isinstance(v, dict), "请检查红包预算")
    plan = v.get("plan")
    check(isinstance(plan, list), "请检查红包轮次")
    plan = [num(n, 1, MAX_SAFE_FEN) for n in plan]
    # A legacy editor sends only a plan. Omit cap to retain the current mode,
    # or send an explicit null to switch to the sum of all planned amounts.
    cap = v.get("cap", (current or {}).get("cap"))
    if cap is not None:
        cap = num(cap, 0, MAX_SAFE_FEN)
    locked = [r["budget"] for r in completed]
    if not plan:
        plan = locked
    check(plan[:len(locked)] == locked, "已结束的轮次金额不可修改")
    value = dict(plan=plan, cap=cap)
    limit = rain_cap(value)
    check(limit <= MAX_SAFE_FEN, "红包总额超出可精确表示的范围")
    check(spent + sum(plan[len(locked):]) <= limit, "已抢金额加待开轮次不能超过红包总额上限")
    return value


def qr_layout(size, x, y, layer):
    """Position as a percentage of the space left after sizing the code."""
    size = num(size, 70, 160)
    x = num(x, 0, 100)
    y = num(y, 0, 100)
    check(layer in ("front", "behind", "avoid"), "请选择签到码与字幕的显示方式")
    return {
        "size": size,
        "qrX": x,
        "qrY": y,
        "qrLayer": layer,
        "corner": "left" if x < 50 else "right",
    }


def theme_layout(theme, current=None):
    """Read a legacy theme or preserve precision when an old editor saves it."""
    previous = current or {}
    corner = theme.get("corner", previous.get("corner", "right"))
    check(corner in ("left", "right"), "请检查签到码位置")
    edge = 0 if corner == "left" else 100
    layout = qr_layout(
        theme.get("size", previous.get("size", 100)),
        theme.get("qrX", previous.get("qrX", edge)),
        theme.get("qrY", previous.get("qrY", 100)),
        theme.get("qrLayer", previous.get("qrLayer", "front")),
    )
    # Old clients can copy unknown fields verbatim and only change "corner".
    if (
        previous
        and corner != previous["corner"]
        and layout["qrX"] == previous["qrX"]
        and layout["qrY"] == previous["qrY"]
    ):
        layout.update(qrX=edge, qrY=100, corner=corner)
    return layout


def setting(k, v, *, current=None):
    check(k in DEFAULT and type(v) is type(DEFAULT[k]), "配置格式错误")
    if k == "landing":
        check(v in ("home", "wall", "photos"), "首页可选主题背景、签到迎宾或照片墙")
        return v
    if k == "order":
        check(len(v) == len(MODULES) and all(x in v for x in MODULES), "流程不完整")
        return v
    if k == "theme":
        return dict(
            title=word(v["title"], 22),
            slogan=word(v["slogan"], 36, True),
            date=word(v["date"], 25, True),
            background=word(v.get("background", ""), 32, True),
            sound=word(v.get("sound", ""), 32, True),
            **theme_layout(v, current),
        )
    if k == "draw":
        ids(word(v["only"], 4000, True))
        ids(word(v["exclude"], 4000, True))
        return dict(
            name=word(v["name"], 30),
            count=num(v["count"], 1, 500),
            batch=num(v["batch"], 1, 500),
            duration=num(v["duration"], 1, 120),
            gap=num(v["gap"], 1, 60),
            repeat=v["repeat"] is True,
            again=v["again"] is True,
            only=v["only"],
            exclude=v["exclude"],
            media=word(v.get("media", ""), 32, True),
        )
    if k == "rain":
        return rain_setting(v, current=current)
    qs = v["questions"]
    check(isinstance(qs, list) and 1 <= len(qs) <= 100, "每套题目为 1 至 100 道")
    out = []
    for q in qs:
        check(
            isinstance(q, dict)
            and isinstance(q.get("options"), list)
            and 2 <= len(q["options"]) <= 4,
            "每题需 2 至 4 个选项",
        )
        opts = [word(x, 45) for x in q["options"]]
        check(len(set(opts)) == len(opts), "同一题内选项不能重复")
        out.append(
            dict(
                text=word(q["text"], 120),
                options=opts,
                correct=num(q["correct"], 0, len(opts) - 1),
                note=word(q.get("note", ""), 160, True),
            )
        )
    return dict(
        title=word(v["title"], 30),
        places=num(v["places"], 1, 500),
        prize=word(v["prize"], 32),
        questions=out,
    )
