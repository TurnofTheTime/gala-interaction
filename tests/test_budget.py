"""Red packet budget invariants for one isolated room, in integer fen."""

import unittest

from gala.config import Rule
from gala.engine import Room, database

TEST_CAP = 200_000


class RainBudget(unittest.TestCase):
    def setUp(self):
        db = database(":memory:")
        self.addCleanup(db.close)
        self.room = Room(db, "rehearsal")
        self.room.transaction(self.room.seed, 8, ts=10)
        self.at = 1000
        self.save([50_000] * 4)

    def command(self, op, **fields):
        self.at += 50
        room = self.room
        room.transaction(
            room.control,
            dict(op=op, rev=room.s["rev"], **fields),
            ts=self.at,
            control=True,
        )

    def save(self, plan):
        self.command(
            "save", key="rain", value={"plan": plan, "cap": TEST_CAP}, confirm=True
        )

    def start(self):
        self.command("start", kind="rain")
        self.at += 5000
        self.room.tick(self.at)

    def check_balance(self):
        state = self.room.feed("admin")
        b = state["rainBudget"]
        self.assertEqual(b["cap"], TEST_CAP)
        self.assertEqual(state["spent"], b["spent"])
        self.assertEqual(
            sum(sum(x.values()) for x in b["people"].values()), state["spent"]
        )
        self.assertEqual(
            sum(b[k] for k in ("spent", "reserved", "planned", "available")), TEST_CAP
        )
        self.assertGreaterEqual(b["available"], 0)
        return b

    def test_cancel_countdown_preserves_cue_and_round(self):
        r = self.room
        self.command("start", kind="rain")
        step = r.r.get("step")
        self.command("pause")
        self.assertEqual(self.check_balance()["reserved"], 50000)
        self.command("end", confirm=True)
        self.assertFalse(r.busy())
        self.assertEqual(r.history("rain"), [])
        self.assertEqual(self.check_balance()["planned"], TEST_CAP)
        self.assertNotIn(step, r.s.get("played", []))
        self.command("start", kind="rain")
        self.assertEqual(r.r.get("step"), step)
        self.assertEqual(r.r["number"], 1)
        self.command(
            "transition", target="cut", kind="wall", run=r.r["id"], confirm=True
        )
        self.assertEqual(r.r["kind"], "wall")
        self.assertEqual(r.feed("admin")["rounds"], 0)
        self.assertFalse(r.feed("guest", 1)["me"]["records"])

    def test_timed_rain_cannot_exhaust_early_or_leak_budget_to_projection(self):
        r = self.room
        self.command("seed", count=192)
        self.command("start", kind="rain")
        start = self.at + 5000
        deadline = start + 30000
        self.assertEqual(r.r["due"], start)
        self.assertNotIn("rain", r.feed("screen"))
        self.assertEqual(r.feed("screen")["top"], [])
        for seconds in range(5, 0, -1):
            tick = start - seconds * 1000
            r.tick(tick)
            for role in ("screen", "guest", "admin"):
                live = r.feed(role)["live"]
                self.assertEqual(live["phase"], "count")
                self.assertEqual(live["due"] - tick, seconds * 1000)
        r.tick(start - 1)
        self.assertEqual(r.r["phase"], "count")
        with self.assertRaises(Rule):
            r.transaction(r.claim, 1, "early", ts=start - 1)
        r.tick(start)
        for role in ("guest", "screen", "admin"):
            self.assertEqual(r.feed(role)["live"]["due"], deadline)
        for i in range(30):
            at = start + i * 1000
            r.transaction(r.bots, ts=at)
            self.assertEqual(r.r["phase"], "play")
            self.assertEqual(r.r["left"], 50000 - 50000 * (i + 1) // 30)
            msg = "这波红包已抢完" if i < 29 else "本轮红包已抢完"
            with self.assertRaisesRegex(Rule, msg):
                r.transaction(r.claim, 1, "extra", ts=at + 999)
        screen = r.feed("screen")
        self.assertNotIn("rain", screen)
        self.assertEqual(screen["top"], [])
        self.assertGreater(r.feed("guest", 1)["me"]["money"], 0)
        self.assertEqual(r.feed("admin")["rain"], dict(budget=50000, left=0))
        r.tick(deadline)
        self.assertEqual(r.r["phase"], "done")
        self.assertFalse(r.r["aborted"])
        screen = r.feed("screen")
        self.assertNotIn("rain", screen)
        self.assertEqual(len(screen["top"]), 10)
        self.assertEqual(screen["top"], r.feed("admin")["top"])
        for row in screen["top"]:
            self.assertEqual(row["amount"], r.feed("guest", row["id"])["me"]["money"])
        self.assertEqual(self.check_balance()["spent"], 50000)

    def test_pause_reopen_resume_timeout_and_retries(self):
        self.start()
        r = self.room
        deadline = self.at + 30000
        self.at += 9000
        self.command("pause")
        paused = self.at
        r.tick(deadline + 1000)
        self.room = r = Room(r.db, "rehearsal")
        self.assertTrue(r.frozen())
        self.at = deadline + 2000
        self.command("resume")
        resume = self.at + 3000
        self.assertEqual(r.r["resume"], resume)
        deadline += resume - paused
        self.assertEqual(r.r["due"], deadline)
        with self.assertRaises(Rule):
            r.transaction(r.claim, 1, "wait", ts=resume - 1)
        r.tick(resume)
        self.room = r = Room(r.db, "rehearsal")
        self.assertEqual(r.r["due"], deadline)
        amount = r.transaction(r.claim, 1, "valid", ts=deadline - 1)
        with self.assertRaises(Rule):
            r.transaction(r.claim, 2, "late", ts=deadline)
        r.tick(deadline)
        self.assertEqual(r.transaction(r.claim, 1, "valid", ts=deadline + 1), amount)
        self.assertEqual(self.check_balance()["available"], 50000 - amount)
        self.assertEqual(len(r.history("rain")), 1)

    def test_late_timer_settles_once_even_if_both_deadlines_pass(self):
        self.command("start", kind="rain")
        r = self.room
        r.tick(self.at + 35001)
        r.tick(self.at + 36000)
        self.assertFalse(r.busy())
        self.assertEqual(len(r.history("rain")), 1)
        self.assertEqual(r.feed("screen")["top"], [])
        self.assertEqual(self.check_balance()["available"], 50000)

    def test_untimed_legacy_round_gets_only_one_deadline(self):
        self.start()
        self.command("pause")
        r = self.room
        r.transaction(r.r.update, {"due": 0}, ts=self.at)
        self.room = r = Room(r.db, "rehearsal")
        self.assertEqual(r.r["due"], self.at + 30000)
        self.assertEqual(Room(r.db, "rehearsal").r["due"], r.r["due"])
        self.command("resume")
        self.assertEqual(r.r["due"], self.at + 33000)
        r.tick(r.r["due"])
        self.assertEqual(self.check_balance()["available"], 50000)

    def test_reassign_spare_funds_and_append_after_last_round(self):
        self.start()
        r = self.room
        amount = r.transaction(r.claim, 2, "packet", ts=self.at + 5)
        self.assertEqual(self.check_balance()["reserved"], 50000 - amount)
        self.command("end", confirm=True)
        b = self.check_balance()
        self.assertEqual(b["available"], 50000 - amount)
        self.assertTrue(b["history"][0]["aborted"])
        self.assertEqual(b["history"][0]["participants"], 1)
        self.assertEqual(b["people"][2], {1: amount})
        self.assertNotIn("rainBudget", r.feed("screen"))
        self.assertNotIn("rainBudget", r.feed("guest", 2))
        with self.assertRaisesRegex(Rule, "总额|上限"):
            self.save([50000, 100001 - amount, 50000, 50000])
        with self.assertRaisesRegex(Rule, "不可修改"):
            self.save([49000, 50000, 50000, 50000])
        self.save([50000, 100000 - amount, 50000, 50000])
        self.assertEqual(self.check_balance()["available"], 0)
        for _ in range(3):
            self.start()
            self.command("end", confirm=True)
        self.assertEqual(self.check_balance()["available"], TEST_CAP - amount)
        self.save(r.cfg["rain"]["plan"] + [TEST_CAP - amount])
        self.room = Room(r.db, "rehearsal")
        self.start()
        self.assertEqual(self.room.r["number"], 5)
        self.assertEqual(self.room.r["budget"], TEST_CAP - amount)
        self.at += 29000
        self.command("bots")
        self.assertTrue(self.room.busy())
        self.at += 950
        self.room.tick(self.at)
        self.assertFalse(self.room.busy())
        end = self.check_balance()
        self.assertEqual(end["spent"], TEST_CAP)
        self.assertEqual(end["available"], 0)
        with self.assertRaisesRegex(Rule, "总额|上限"):
            self.save(self.room.cfg["rain"]["plan"] + [1])
        self.command("reset", confirm=True)
        self.assertEqual(self.room.cfg["rain"]["plan"], [50000] * 4)
        self.assertEqual(self.check_balance()["planned"], TEST_CAP)
        self.assertEqual(self.check_balance()["history"], [])

    def test_round_count_is_chosen_by_the_operator(self):
        for plan in ([], [1], [1, 2], [1] * 61):
            with self.subTest(rounds=len(plan)):
                self.save(plan)
                self.assertEqual(self.room.cfg["rain"], {"plan": plan, "cap": TEST_CAP})
                self.assertEqual(self.check_balance()["planned"], sum(plan))
                if not plan:
                    with self.assertRaises(Rule):
                        self.command("start", kind="rain")
                    self.assertFalse(self.room.busy())

    def test_invalid_edits_and_concurrent_save(self):
        r = self.room
        original = r.cfg["rain"]["plan"][:]
        for plan in (
            None,
            "100",
            [True, 1, 2],
            [1, 2, 0],
            [1000.5],
            [-1],
            [1, TEST_CAP],
        ):
            with self.subTest(plan=plan), self.assertRaises(Rule):
                self.save(plan)
            self.assertEqual(r.cfg["rain"], {"plan": original, "cap": TEST_CAP})
        with self.assertRaisesRegex(Rule, "二次确认"):
            self.command(
                "save", key="rain", value={"plan": [50000] * 3, "cap": TEST_CAP}
            )
        rev = r.s["rev"]
        self.save([50000] * 3)
        with self.assertRaisesRegex(Rule, "已变化"):
            r.transaction(
                r.control,
                dict(
                    op="save",
                    key="rain",
                    rev=rev,
                    value={"plan": [50000] * 4, "cap": TEST_CAP},
                    confirm=True,
                ),
                control=True,
            )
        self.start()
        with self.assertRaisesRegex(Rule, "锁定"):
            self.save([49000, 50000, 50000])
        self.assertEqual(self.check_balance()["available"], 50000)

    def test_late_join_and_mixed_round_ledger(self):
        self.save([1000, 2000, 3000, 4000, 5000])
        self.start()
        r = self.room
        first = r.transaction(r.claim, 1, "unique", ts=self.at + 3)
        again = r.transaction(r.claim, 1, "unique", ts=self.at + 5)
        self.assertEqual(first, again)
        self.command("end", confirm=True)
        newcomer = r.transaction(r.join, "late", "新朋友", ts=self.at + 15)
        self.assertFalse(r.feed("guest", newcomer)["me"]["records"])
        self.start()
        second = r.transaction(r.claim, 1, "unique", ts=self.at + 1)
        self.command("end", confirm=True)
        self.assertEqual(self.check_balance()["people"][1], {1: first, 2: second})
        self.assertEqual(
            self.check_balance()["available"], TEST_CAP - first - second - 12000
        )
        self.command("reset", confirm=True)
        self.assertEqual(self.check_balance()["planned"], 15000)
