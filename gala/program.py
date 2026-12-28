"""The run sheet stores preparation data. Only explicit cues change the public scene."""

import re
from copy import deepcopy

from .config import DEFAULT, MODULES, check, ids, setting, word

SCENE_FIELDS = {
    "wall": {"slogan": 36, "title": 14},
    "opening": {"title": 10, "finale": 10},
    "photos": {},
}


def scene_spec(kind, value):
    check(isinstance(value, dict), "请检查场景预设")
    qr = value.get("qr", "inherit")
    check(qr in ("inherit", "on", "off"), "请检查签到码设置")
    spec = {"qr": qr}
    for field, limit in SCENE_FIELDS[kind].items():
        spec[field] = word(value.get(field, ""), limit, True)
    return spec


def apply_scene(scene, entry):
    """Snapshot only the on-air fields. Edits never alter a running scene."""
    spec = entry.get("spec", {})
    if spec.get("qr") in ("on", "off"):
        scene["qr"] = spec["qr"] == "on"
    for field in SCENE_FIELDS.get(scene["kind"], {}):
        if spec.get(field):
            scene[field] = spec[field]


def running_order(cfg):
    if cfg.get("lineup"):
        return cfg["lineup"]
    items = []
    left = len(cfg["rain"]["plan"])
    for kind in cfg["order"]:
        if kind == "rain" and not left:
            continue
        if kind == "draw":
            # Presets must never pick up a temporary award's guest filters or media.
            base = DEFAULT["draw"]
            for n, name in ((3, "三等奖"), (2, "二等奖"), (1, "一等奖")):
                spec = dict(base, name=name, count=n, batch=min(n, base["batch"]))
                items.append(
                    {"id": f"preset-draw-{n}", "kind": kind, "label": "", "spec": spec}
                )
            continue
        items.append(dict(id="base-" + kind, kind=kind, label=""))
        if kind == "rain":
            left -= 1
    for i in range(left):
        items.append(dict(id=f"rain-{i + 2}", kind="rain", label=""))
    return items + [dict(id="closing", kind="home", label="晚宴结束")]


def validate_lineup(room, value):
    check(isinstance(value, list) and value, "请至少保留 1 个环节")
    result = []
    used = set()
    for item in value:
        check(isinstance(item, dict), "请检查流程")
        kind, key = item.get("kind"), item.get("id")
        check(kind in MODULES + ["home"], "未知环节")
        check(
            isinstance(key, str)
            and re.fullmatch(r"[a-zA-Z0-9_-]{1,48}", key)
            and key not in used,
            "流程编号重复或无效",
        )
        used.add(key)
        entry = dict(id=key, kind=kind, label=word(item.get("label", ""), 32, True))
        if kind in ("draw", "quiz") and item.get("spec") is not None:
            entry["spec"] = setting(kind, item["spec"])
            media = entry["spec"].get("media")
            if media:
                check(
                    room.one("select 1 from assets where env=? and id=?", media),
                    "未找到奖品素材",
                )
        elif kind in SCENE_FIELDS and item.get("spec") is not None:
            entry["spec"] = scene_spec(kind, item["spec"])
        result.append(entry)
    # Editing an unrelated cue should also work with a long list of rain rounds.
    check(sum(row["kind"] != "rain" for row in result) <= 60, "其他环节最多 60 个")
    ensure_locked_cues(room, result)
    return result


def ensure_locked_cues(room, items):
    """Keep the cue for both a live round and any separate pending redraw."""
    locked = []
    if room.busy() or room.r["kind"] == "intro":
        kind = room.r["kind"]
        locked.append((room.r.get("step"), "draw" if kind == "intro" else kind))
    if room.s["redraw"]:
        locked.append((room.s["redraw"].get("step"), "draw"))
    for key, kind in locked:
        # Legacy default draws already on stage have a frozen snapshot but
        # their former generic cue is absent from the new default run sheet.
        if not key or (
            key == "base-draw"
            and kind == "draw"
            and not any(x["id"] == key for x in room.cfg.get("lineup", []))
        ):
            continue
        check(
            any(it["id"] == key and it["kind"] == kind for it in items),
            "请保留正在播出或待补抽的环节",
        )


def complete(room, step):
    if step and step not in room.s.setdefault("played", []):
        room.s["played"].append(step)


def cue(room, kind, key=None, *, replay=False):
    items = running_order(room.cfg)
    done = room.s.get("played", [])
    if key:
        selected = next((x for x in items if x["id"] == key), None)
        check(
            selected
            and selected["kind"] == kind
            and (key not in done or (replay and kind in SCENE_FIELDS)),
            "该流程已执行或已变动，请重新选择",
        )
        return selected
    return next(
        (
            x
            for x in items
            if x["kind"] == kind and x["id"] not in done and "spec" not in x
        ),
        {},
    )


def draw_source(room, step=None, *, introducing=False):
    pending = room.s["redraw"]
    if pending:
        check(
            not step or step == pending.get("step"), "请先补完或关闭上一奖项的待补名额"
        )
        return pending.get("step"), deepcopy(
            pending.get("spec") or dict(room.cfg["draw"], name=pending["name"])
        )
    if room.r["kind"] == "intro" and not introducing:
        check(not step or room.r.get("step") == step, "请先展示新奖项，核对后再开抽")
        return room.r.get("step"), deepcopy(room.r.get("spec") or room.cfg["draw"])
    selected = cue(room, "draw", step)
    return selected.get("id"), deepcopy(selected.get("spec") or room.cfg["draw"])


def pool_for(room, cfg, pending=None):
    people = set(room.members())
    if pending:
        pool = set(pending["pool"]) & people
    else:
        pool = ids(cfg["only"]) & people if cfg["only"] else people.copy()
    outside = len(people) - len(pool)
    excluded = ids(cfg["exclude"])
    blocked = set(pending["shown"]) if pending else set()
    for prev in room.history("draw"):
        if not cfg["again" if prev["name"] == cfg["name"] else "repeat"]:
            blocked.update(prev["shown"])
    filtered = len(pool & excluded)
    pool -= excluded
    won = len(pool & blocked)
    pool -= blocked
    required = pending["left"] if pending else cfg["count"]
    return sorted(pool), dict(
        eligible=len(pool),
        required=required,
        outside=outside,
        excluded=filtered,
        won=won,
        ready=len(pool) >= required,
    )


def ensure_pool(stats):
    check(
        stats["ready"],
        f"符合条件的来宾仅 {stats['eligible']} 人，需要 {stats['required']} 人",
    )


def change_pool(room, data):
    pending = room.s["redraw"]
    check(pending and not room.busy(), "当前不能调整补抽名单")
    spec = draw_source(room)[1]
    override = word(data["only"], 4000, True)
    excluded = word(data["exclude"], 4000, True)
    ids(excluded)
    original = pending.setdefault("originalPool", pending["pool"][:])
    pending["pool"] = (
        sorted(ids(override) & set(room.members())) if override else original[:]
    )
    pending.update(override=override, spec=dict(spec, exclude=excluded))
    if room.r["kind"] == "intro":
        room.r["spec"] = deepcopy(pending["spec"])


def drawing_groups(room):
    groups = {}
    for result in room.history("draw"):
        group = result.get("series") or result["id"]
        # Pre-upgrade results stored prior winners, but not the parent run id.
        if not result.get("series") and result.get("prior"):
            group = next(
                (
                    key
                    for key, prior in reversed(list(groups.items()))
                    if prior["name"] == result["name"]
                    and prior["shown"] == result["prior"]
                ),
                group,
            )
        entry = groups.setdefault(
            group, dict(id=group, kind="draw", name=result["name"], shown=[])
        )
        entry["shown"].extend(result["shown"])
        entry["finished"] = result["finished"]
    return list(groups.values())


def prize_book(room):
    rows = []
    members = room.members()
    for event in drawing_groups(room):
        winners = [dict(id=i, name=members[i]) for i in event["shown"]]
        if winners:
            rows.append(dict(**event, winners=winners, extra=0))
    for result in room.history("quiz"):
        if result.get("aborted"):
            continue
        winners = [
            dict(x, name=members[x["id"]])
            for x in result.get("board", [])
            if x["score"] and x["rank"] <= result["places"]
        ]
        rows.append(
            dict(
                id=result["id"],
                kind="quiz",
                name=result["title"],
                prize=result["prize"],
                winners=winners,
                finished=result["finished"],
                places=result["places"],
                extra=max(0, len(winners) - result["places"]),
            )
        )
    return sorted(rows, key=lambda x: x["finished"], reverse=True)


def host_data(room):
    pending = room.s["redraw"]
    step, spec = draw_source(room)
    stats = pool_for(room, spec, pending)[1]
    lineup = running_order(room.cfg)
    custom = {
        x["id"]: pool_for(room, x["spec"])[1]
        for x in lineup
        if x["kind"] == "draw" and "spec" in x
    }
    return dict(
        played=room.s.get("played", []),
        lineup=lineup,
        drawChecks=custom,
        drawCheck=dict(
            stats,
            name=spec["name"],
            step=step,
            batch=spec["batch"],
            duration=spec["duration"],
        ),
        prizeBook=prize_book(room),
        awards=drawing_groups(room),
    )
