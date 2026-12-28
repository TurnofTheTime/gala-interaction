"""Configurable simulation budgets. All tests use isolated in-memory rooms."""

from copy import deepcopy
import unittest

from gala.config import MAX_SAFE_FEN, Rule, rain_setting
from gala.engine import Room, database, pack


class CustomRain(unittest.TestCase):
    def setUp(self):
        self.db = database(":memory:")
        self.addCleanup(self.db.close)
        self.room = Room(self.db, "rehearsal")
        self.clock = 10_000

    def command(self, op, *, room=None, **kwargs):
        room = room or self.room
        self.clock += 250
        room.transaction(
            room.control,
            dict(op=op, rev=room.s["rev"], **kwargs),
            ts=self.clock,
            control=True,
        )

    def save(self, plan, **extra):
        self.command("save", key="rain", value=dict(plan=plan, **extra), confirm=True)

    def settle(self):
        self.command("start", kind="rain")
        self.clock += 5000
        self.room.tick(self.clock)
        n = self.room.transaction(self.room.claim, 1, "a", ts=self.clock + 1)
        self.command("end", confirm=True)
        return n

    def budget(self):
        budget = self.room.feed("admin")["rainBudget"]
        self.assertEqual(
            sum(budget[k] for k in ("spent", "planned", "available", "reserved")),
            budget["cap"],
        )
        self.assertGreaterEqual(budget["available"], 0)
        return budget

    def test_no_preset_and_demo_skips_unconfigured_rain(self):
        r = self.room
        self.assertEqual(r.cfg["rain"], {"plan": [], "cap": None})
        self.assertEqual(self.budget()["cap"], 0)
        self.assertFalse(any(x["kind"] == "rain" for x in r.feed("admin")["lineup"]))
        with self.assertRaisesRegex(Rule, "配置"):
            self.command("start", kind="rain")
        self.command(
            "save",
            key="order",
            value=["rain", "photos", "draw", "opening", "wall", "quiz"],
        )
        self.command("auto")
        self.assertEqual(r.r["kind"], "photos")
        self.assertEqual(self.budget()["history"], [])
        self.command("manual")
        self.save([], cap=0)
        self.save([], cap=890000)
        self.assertEqual(self.budget()["available"], 890000)
        with self.assertRaises(Rule):
            self.command("start", kind="rain")
        self.save([], cap=None)
        self.assertEqual(self.budget()["cap"], 0)

    def test_one_or_many_rounds_and_auto_cap(self):
        self.save([9_876_543])
        self.assertEqual(self.budget()["cap"], 9_876_543)
        self.assertIsNone(self.budget()["resetCap"])
        self.command("start", kind="rain")
        self.assertEqual(self.budget()["reserved"], 9_876_543)
        with self.assertRaisesRegex(Rule, "锁定"):
            self.save([])
        self.command("end", confirm=True)
        self.save([19] * 101)
        r = self.room
        self.assertEqual(self.budget()["planned"], 1919)
        order = r.feed("admin")["lineup"]
        self.assertEqual(sum(x["kind"] == "rain" for x in order), 101)
        self.command("save", key="lineup", value=order)
        self.command("start", kind="rain", step="base-rain")
        self.assertEqual(r.r["budget"], 19)
        for role in ("screen", "guest"):
            self.assertNotIn("rainBudget", r.feed(role))
            self.assertNotIn("rain", r.feed(role)["config"])

    def test_only_integer_fen_and_safe_totals(self):
        for value in [
            {},
            {"plan": None},
            {"plan": [0]},
            {"plan": [-1]},
            {"plan": [1.0]},
            {"plan": [True]},
            {"plan": [MAX_SAFE_FEN, 1]},
            {"plan": [3], "cap": 2},
            {"plan": [], "cap": False},
            {"plan": [], "cap": -1},
            {"plan": [], "cap": 1.0},
            {"plan": [], "cap": MAX_SAFE_FEN + 1},
        ]:
            with self.subTest(value=value), self.assertRaises(Rule):
                rain_setting(value)
        self.save([1], cap=990000)
        self.save([300000])
        self.assertEqual(self.budget()["cap"], 990000)
        self.save([300000], cap=None)
        self.assertEqual(self.budget()["cap"], 300000)

    def test_four_settled_rounds_leave_no_obligation_to_schedule_more(self):
        r = self.room
        r.transaction(r.join, "demo:1", "小林", ts=self.clock)
        locked = [111, 222, 333, 444]
        self.save(locked, cap=2000)
        spent = sum(self.settle() for _ in range(4))
        history = self.budget()["history"]
        self.assertEqual(len(history), 4)
        self.save(locked + [900])
        self.save([])
        self.assertEqual(r.cfg["rain"]["plan"], locked)
        self.assertEqual(self.budget()["planned"], 0)
        self.assertEqual(self.budget()["history"], history)
        self.assertEqual(self.budget()["spent"], spent)
        with self.assertRaises(Rule):
            self.command("start", kind="rain")
        with self.assertRaisesRegex(Rule, "不可修改"):
            self.save([110] + locked[1:])
        with self.assertRaisesRegex(Rule, "总额"):
            self.save([], cap=spent - 1)
        self.save([], cap=spent)
        self.assertEqual(self.budget()["available"], 0)
        with self.assertRaisesRegex(Rule, "总额"):
            self.save(locked + [1])
        self.save(locked + [1], cap=spent + 1)
        self.assertEqual(self.budget()["available"], 0)
        self.command("start", kind="rain")
        self.assertEqual((r.r["number"], r.r["budget"]), (5, 1))
        with self.assertRaises(Rule):
            self.command("resetRain", confirm=True, clearPlan=1)
        self.command("resetRain", confirm=True, clearPlan=True)
        self.assertEqual(r.cfg["rain"], {"plan": [], "cap": None})
        self.assertEqual((self.budget()["history"], self.budget()["spent"]), ([], 0))
        self.assertEqual(r.feed("guest", 1)["me"]["records"], [])
        self.assertEqual(r.r["module"], "rain")
        self.command("reset", confirm=True)
        self.assertEqual(self.budget()["resetPlan"], [])

    def test_clear_plan_does_not_resurrect_old_amounts_on_rewind(self):
        r = self.room
        r.transaction(r.join, "demo:1", "小林", ts=self.clock)
        self.save([50000] * 4, cap=200000)
        spent = self.settle()
        self.save([], cap=None)
        self.assertEqual(r.sync_config()["rain"], {"plan": [], "cap": None})
        self.assertEqual(self.budget()["spent"], spent)
        self.save([50000, 300], cap=None)
        self.assertEqual(self.budget()["resetPlan"], [300])
        self.command("resetRain", confirm=True)
        self.assertEqual(r.cfg["rain"], {"plan": [300], "cap": None})
        self.assertEqual(self.budget()["resetPlan"], [300])

    def test_pooled_budget_rewind_sync_and_restore_preserve_cap_mode(self):
        self.room.transaction(self.room.join, "demo:1", "阿兰", ts=self.clock)
        self.save([3000], cap=3100)
        spent = self.settle()
        self.save([3000, 1300], cap=None)
        reusable = {"plan": [3000, 1300], "cap": None}
        self.save([3000, 4100 - spent], cap=4100)
        self.save([3000, 4300 - spent], cap=4300)
        self.room = Room(self.db, "rehearsal")
        self.assertEqual(self.budget()["resetPlan"], reusable["plan"])
        self.assertIsNone(self.budget()["resetCap"])
        live = Room(self.db, "live")
        self.command(
            "save",
            room=live,
            key="rain",
            value={"plan": [1234], "cap": 5000},
            confirm=True,
        )
        self.command(
            "sync",
            room=live,
            keys=["rain"],
            source=self.room.sync_config(),
            confirm=True,
        )
        self.assertEqual(live.cfg["rain"], reusable)
        with self.assertRaisesRegex(Rule, "正式"):
            self.command("start", room=live, kind="rain")
        self.command(
            "restore",
            room=live,
            keys=["rain"],
            source=deepcopy(live.s["backup"]),
            confirm=True,
        )
        self.assertEqual(live.cfg["rain"], {"plan": [1234], "cap": 5000})
        self.command("resetRain", confirm=True)
        self.assertEqual(self.room.cfg["rain"], reusable)
        self.save([3100, 2500], cap=9000)
        self.settle()
        self.save([3100, 5000], cap=6000)
        self.assertEqual(self.budget()["resetCap"], 9000)
        self.command("reset", confirm=True)
        self.assertEqual(self.room.cfg["rain"], {"plan": [3100, 2500], "cap": 9000})
        self.save([])
        self.command(
            "sync",
            room=live,
            keys=["rain"],
            source=self.room.sync_config(),
            confirm=True,
        )
        self.assertEqual(live.cfg["rain"], {"plan": [], "cap": 9000})

    def test_legacy_room_and_backup_keep_the_previous_limit(self):
        old = deepcopy(self.room.s)
        old["config"]["rain"] = {"plan": [8000, 9000, 10000]}
        old["backup"] = deepcopy(old["config"])
        with self.db:
            self.db.execute("insert into room values(?,?)", ("rehearsal", pack(old)))
        self.room = Room(self.db, "rehearsal")
        self.assertEqual(self.budget()["cap"], 200000)
        self.assertEqual(self.budget()["resetCap"], 200000)
        self.assertEqual(self.room.s["backup"]["rain"]["cap"], 200000)
        self.assertEqual(self.budget()["resetPlan"], [8000, 9000, 10000])
        self.save([8000])
        self.assertEqual(self.budget()["cap"], 200000)
        self.save([500000], cap=None)
        self.room = Room(self.db, "rehearsal")
        self.assertEqual(self.budget()["cap"], 500000)
        self.assertIsNone(self.budget()["resetCap"])
