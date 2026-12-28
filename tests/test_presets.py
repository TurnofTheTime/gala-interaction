"""Preset playback in a disposable room, including pre-upgrade draw snapshots."""

import unittest
from copy import deepcopy

from gala.config import Rule
from gala.engine import Room, database, pack
from gala.server import Projection


class Presets(unittest.TestCase):
    def setUp(self):
        self.db = database(":memory:")
        self.addCleanup(self.db.close)
        self.room = Room(self.db, "rehearsal")
        self.room.transaction(self.room.seed, 10, ts=0)
        self.time = 0

    def cmd(self, op, **options):
        self.time += 100
        room = self.room
        room.transaction(
            room.control,
            dict(op=op, rev=room.s["rev"], **options),
            ts=self.time,
            control=True,
        )

    def advance(self, ms):
        self.time += ms
        self.room.tick(self.time)

    def save(self, items):
        self.cmd("save", key="lineup", value=items)

    def configure_rain(self):
        self.cmd(
            "save",
            key="rain",
            value={"plan": [50_000] * 4, "cap": 200_000},
            confirm=True,
        )

    def test_standby_is_public_but_never_starts_a_round(self):
        r = self.room
        self.configure_rain()
        before = r.feed("admin")["rainBudget"]
        previous = r.r["id"]
        for module in ("quiz", "rain", "opening", "draw"):
            self.cmd("cut", kind=module)
            self.assertNotEqual(previous, r.r["id"])
            previous = r.r["id"]
            self.advance(120000)
            self.assertFalse(r.busy())
            self.assertFalse(r.s.get("played"))
            self.assertEqual(r.feed("admin")["rainBudget"], before)
            self.assertEqual(r.feed("admin")["rounds"], 0)
            for role in ("admin", "guest", "screen"):
                snapshot = r.feed(role, 1 if role == "guest" else 0)
                view = snapshot["live"]
                self.assertEqual(view["kind"], "standby")
                self.assertEqual(view["phase"], "idle")
                self.assertEqual(view["module"], module)
                self.assertEqual(view["due"], 0)
                self.assertEqual(view["id"], previous)
                if role != "admin":
                    self.assertEqual(
                        set(view), {"kind", "module", "phase", "id", "due"}
                    )
                    self.assertEqual(set(snapshot["config"]), {"theme"})
                    self.assertFalse({"top", "rain", "rainBudget"} & set(snapshot))
            with self.assertRaises(Rule):
                r.transaction(r.answer, 1, 0, 0, ts=self.time)
            with self.assertRaises(Rule):
                r.transaction(r.claim, 1, "packet", ts=self.time)
        self.assertEqual(r.one("select count(*) from results where env=?")[0], 0)
        self.room = r = Room(self.db, "rehearsal")
        self.assertEqual(r.r["module"], "draw")
        late = r.transaction(r.join, "late", "来宾", ts=self.time)
        self.cmd("start", kind="draw", step="preset-draw-2")
        self.assertEqual(r.r["name"], "二等奖")
        self.assertIn(late, r.r["pool"])

    def test_switch_to_standby_preserves_pending_draw_and_cancelled_rain(self):
        r = self.room
        self.configure_rain()
        self.cmd("start", kind="draw", step="preset-draw-3")
        self.advance(6000)
        winner = r.r["shown"][0]
        with self.assertRaises(Rule):
            self.cmd("cut", kind="quiz")
        self.cmd("transition", target="cut", kind="rain", run=r.r["id"], confirm=True)
        self.assertEqual(r.r["module"], "rain")
        pending = deepcopy(r.s["redraw"])
        self.assertEqual(pending["left"], 2)
        self.cmd("start", kind="rain")
        self.cmd("transition", target="cut", kind="quiz", run=r.r["id"], confirm=True)
        self.assertEqual(r.feed("admin")["rounds"], 0)
        self.assertEqual(r.feed("admin")["rainBudget"]["reserved"], 0)
        self.cmd("cut", kind="landing")
        self.cmd("cut", kind="draw")
        self.assertEqual(r.s["redraw"], pending)
        self.cmd("start", kind="draw", step="preset-draw-3", redo=True)
        self.assertNotIn(winner, r.r["pool"])
        self.advance(8500)
        self.assertEqual(len(set(r.feed("screen")["live"]["shown"])), 3)

    def test_landing_is_explicit_preserved_on_reset_and_distinct_from_home(self):
        r = self.room
        self.save(
            [{"id": "w", "kind": "wall", "spec": {"qr": "off", "slogan": "欢迎"}}]
        )
        self.cmd("start", kind="opening")
        run = r.r["id"]
        self.cmd("save", key="landing", value="wall")
        self.assertEqual(r.r["id"], run)
        self.cmd("transition", target="cut", kind="landing", run=run, confirm=True)
        self.assertEqual(r.r["kind"], "wall")
        self.assertEqual(r.r["slogan"], "欢迎")
        self.assertFalse(r.qr)
        self.assertFalse(r.s.get("played"))
        self.cmd("cut", kind="home")
        self.assertEqual(r.r["kind"], "home")
        self.assertTrue(r.qr)
        self.cmd("reset", confirm=True)
        self.assertEqual(r.cfg["landing"], "wall")
        self.assertFalse(r.qr)
        self.assertEqual(r.r["kind"], "wall")
        self.assertFalse(r.s.get("played"))
        self.cmd("save", key="landing", value="photos")
        self.cmd("cut", kind="landing")
        for role in ("guest", "admin", "screen"):
            self.assertEqual(r.feed(role)["live"]["kind"], "photos")
        for value in ("draw", "standby", "intro", "landing", 1, None):
            with self.assertRaises(Rule):
                self.cmd("save", key="landing", value=value)
        self.assertEqual(r.cfg["landing"], "photos")

    def test_legacy_rooms_and_backups_open_without_changing_live_scene(self):
        r = self.room
        self.cmd("cut", kind="photos")
        run = r.r["id"]
        del r.cfg["landing"]
        r.s["backup"] = deepcopy(r.cfg)
        with self.db:
            r.sql("insert or replace into room values(?,?)", pack(r.s))
        self.room = r = Room(self.db, "rehearsal")
        self.assertEqual(r.r["id"], run)
        self.assertEqual(r.cfg["landing"], "home")
        self.assertEqual(r.s["backup"]["landing"], "home")
        self.cmd("cut", kind="landing")
        self.assertEqual(r.r["kind"], "home")

    def test_three_defaults_are_separate_from_manual_draw(self):
        r = self.room
        manual = dict(r.cfg["draw"], name="加场", only="10", count=1, batch=8)
        self.cmd("save", key="draw", value=manual)
        r.s["played"] = ["base-draw"]
        host = r.feed("admin")
        rows = [x for x in host["lineup"] if x["kind"] == "draw"]
        ids = ["preset-draw-3", "preset-draw-2", "preset-draw-1"]
        self.assertEqual([x["id"] for x in rows], ids)
        self.assertEqual(
            [x["spec"]["name"] for x in rows], ["三等奖", "二等奖", "一等奖"]
        )
        self.assertEqual([x["spec"]["count"] for x in rows], [3, 2, 1])
        self.assertEqual([host["drawChecks"][k]["eligible"] for k in ids], [10] * 3)
        self.assertEqual(host["drawCheck"]["eligible"], 1)
        self.cmd("start", kind="draw")
        self.assertEqual(r.r["name"], "加场")
        self.advance(6000)
        self.assertEqual(r.s["played"], ["base-draw"])
        for item in rows:
            spec = item["spec"]
            self.assertLessEqual(spec["batch"], spec["count"])
            self.cmd("start", kind="draw", step=item["id"])
            self.assertEqual(r.r["name"], spec["name"])
            self.advance(12000)
            self.assertEqual(len(r.r["shown"]), spec["count"])
            with self.assertRaises(Rule):
                self.cmd("start", kind="draw", step=item["id"])
        self.assertEqual(r.s["played"], ["base-draw", *ids])
        self.assertEqual(len({n for h in r.history("draw") for n in h["shown"]}), 7)
        self.assertEqual(r.cfg["draw"], manual)

    def test_frozen_legacy_intro_and_redraw_survive_new_sheet(self):
        r = self.room
        self.cmd("cut", kind="intro")
        # Older databases used "base-draw" for the generic opening award.
        r.r["step"] = "base-draw"
        sheet = r.feed("admin")["lineup"]
        self.save(sheet)
        self.cmd("start", kind="draw", step="base-draw")
        self.advance(6000)
        first = r.r["shown"][0]
        self.cmd("end", confirm=True)
        self.room = r = Room(self.db, "rehearsal")
        with self.assertRaises(Rule):
            self.cmd("start", kind="draw", step="preset-draw-3", redo=True)
        self.save(sheet)
        self.cmd("start", kind="draw", redo=True)
        self.assertNotIn(first, r.r["pool"])
        self.advance(9000)
        self.assertEqual(len(set(r.feed("screen")["live"]["shown"])), 3)
        self.assertEqual(r.s["played"], ["base-draw"])
        self.assertEqual(r.r["name"], r.cfg["draw"]["name"])

    def test_custom_sheet_and_pending_redraw_protected(self):
        r = self.room
        self.save(
            [{"id": "old", "kind": "draw", "spec": dict(r.cfg["draw"], name="旧奖")}]
        )
        self.assertEqual(len(r.feed("admin")["lineup"]), 1)
        self.cmd("start", kind="draw", step="old")
        self.cmd("end", confirm=True)
        self.cmd("cut", kind="home")
        for items in ([], [{"id": "other", "kind": "draw"}]):
            with self.assertRaises(Rule):
                self.save(items)
        self.cmd("start", kind="draw", redo=True, step="old")
        self.assertEqual(r.r["name"], "旧奖")

    def test_scene_snapshot_qr_override_uploads_and_replay(self):
        r = self.room
        items = [
            {"id": "w", "kind": "wall", "spec": {"qr": "off", "slogan": "到场留念"}},
            {"id": "p", "kind": "photos", "spec": {"qr": "on", "uploads": True}},
            {
                "id": "o",
                "kind": "opening",
                "spec": {"qr": "inherit", "title": "一同启程", "finale": "新年快乐"},
            },
        ]
        self.save(items)
        self.cmd("cut", kind="wall")
        self.assertNotIn("slogan", r.r)
        self.assertNotIn("w", r.s.get("played", []))
        self.cmd("cut", kind="wall", step="w")
        items[0]["spec"]["slogan"] = "新的祝福"
        self.save(items)
        for role in ("admin", "screen", "guest"):
            view = r.feed(role)
            self.assertFalse(view["qr"])
            self.assertEqual(view["live"]["slogan"], "到场留念")
        monitor = Projection(r)
        frame = monitor.frame()
        self.cmd("toggle", key="qr")
        self.assertTrue(r.qr)
        self.assertNotEqual(frame, monitor.frame())
        self.cmd("toggle", key="qr")
        self.assertFalse(r.qr)
        self.assertTrue(r.s["qr"])
        self.cmd("cut", kind="wall", step="w")
        self.assertEqual(r.r["slogan"], "新的祝福")
        self.cmd("cut", kind="home")
        self.assertTrue(r.qr)
        self.cmd("toggle", key="qr")
        self.cmd("cut", kind="photos", step="p")
        self.assertTrue(r.qr)
        self.assertFalse(r.s["uploads"])
        self.cmd("toggle", key="uploads")
        self.cmd("cut", kind="photos", step="p")
        self.assertTrue(r.s["uploads"])
        self.cmd("start", kind="opening", step="o")
        self.assertFalse(r.qr)
        self.assertEqual(r.feed("screen")["live"]["title"], "一同启程")
        self.advance(7000)
        self.assertEqual(r.feed("screen")["live"]["finale"], "新年快乐")
        items[2]["spec"] = {"qr": "on", "title": "", "finale": " "}
        self.save(items)
        self.cmd("start", kind="opening", step="o")
        self.assertTrue(r.qr)
        self.assertNotIn("title", r.r)
        self.assertNotIn("finale", r.r)
        self.advance(7000)
        self.cmd("cut", kind="home")
        self.assertFalse(r.qr)
        self.assertEqual(r.s["played"], ["w", "p", "o"])
        with self.assertRaises(Rule):
            self.cmd("skipCue", kind="wall", step="w", confirm=True)

    def test_other_cues_remain_single_use(self):
        self.configure_rain()
        for kind in ("quiz", "rain", "home"):
            step = "closing" if kind == "home" else "base-" + kind
            self.cmd("skipCue", kind=kind, step=step, confirm=True)
            with self.assertRaises(Rule):
                self.cmd("cut" if kind == "home" else "start", kind=kind, step=step)

    def test_bad_presets_do_not_change_screen_or_settings(self):
        r = self.room
        before = deepcopy(r.s)
        for kind, spec in (
            ("photos", {"qr": False}),
            ("wall", {"slogan": "祝" * 37}),
            ("opening", {"title": "开" * 11}),
            ("opening", {"finale": "幕" * 11}),
            ("photos", "off"),
        ):
            with self.assertRaises(Rule):
                self.save([{"kind": kind, "id": "bad", "spec": spec}])
            self.assertEqual(r.s, before)
