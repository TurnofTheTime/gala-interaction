"""Round transitions using a deterministic clock and an isolated SQLite database."""

import unittest

from gala.config import Rule
from gala.engine import Room, database


class RoundEdges(unittest.TestCase):
    def setUp(self):
        db = database(":memory:")
        self.addCleanup(db.close)
        self.room = Room(db, "rehearsal")
        self.room.transaction(self.room.seed, 10, ts=50000)

    def cmd(self, ts, op, **fields):
        room = self.room
        payload = dict(op=op, rev=room.s["rev"], **fields)
        room.transaction(room.control, payload, ts=ts, control=True)

    def test_no_zero_score_winners(self):
        r = self.room
        quiz = dict(r.cfg["quiz"], questions=r.cfg["quiz"]["questions"][:1])
        self.cmd(56000, "save", key="quiz", value=quiz)
        self.cmd(57000, "start", kind="quiz")
        r.transaction(r.answer, 1, 0, 0, ts=58000)
        r.tick(72000)
        self.assertEqual(r.feed("screen")["top"], [])
        self.assertEqual(r.feed("screen")["live"]["correct"], 2)
        self.assertIn("未上榜", r.feed("guest", 1)["me"]["records"][-1])
        self.cmd(74000, "start", kind="quiz")
        r.transaction(r.answer, 1, 0, 2, ts=75000)
        r.tick(89000)
        self.assertEqual([x["id"] for x in r.feed("screen")["top"]], [1])

    def test_automatic_stop_explains_insufficient_guests(self):
        r = self.room
        self.cmd(51000, "save", key="draw", value=dict(r.cfg["draw"], count=11))
        self.cmd(52000, "auto")
        for ts in range(53000, 78000, 1000):
            r.tick(ts)
        self.assertFalse(r.s["auto"])
        self.assertIn("需要 11 人", r.feed("admin")["autoError"])
        self.assertNotIn("autoError", r.feed("screen"))
        self.cmd(79000, "cut", kind="home")
        self.assertFalse(r.feed("admin")["autoError"])

    def test_redraw_pool_is_temporary(self):
        r = self.room
        self.cmd(60000, "start", kind="draw")
        r.tick(66000)
        first = r.r["shown"][0]
        self.cmd(67000, "end", confirm=True)
        late = r.transaction(r.join, "late", "新来宾", ts=67500)
        self.cmd(68000, "start", kind="draw", redo=True)
        self.assertNotIn(first, r.r["pool"])
        self.assertNotIn(late, r.r["pool"])
        r.tick(76000)
        self.assertEqual(len(r.r["shown"]), 2)
        self.assertIsNone(r.s["redraw"])
        self.cmd(78000, "start", kind="draw")
        self.assertIn(late, r.r["pool"])
        self.assertNotIn(first, r.r["pool"])
        self.assertEqual(r.cfg["draw"]["only"], "")

    def test_cash_during_abort_and_transition(self):
        r = self.room
        self.cmd(
            55000,
            "save",
            key="rain",
            value={"plan": [50_000] * 4, "cap": 200_000},
            confirm=True,
        )
        self.cmd(60000, "start", kind="rain")
        self.cmd(61000, "end", confirm=True)
        self.assertEqual(r.feed("admin")["spent"], 0)
        self.cmd(62000, "start", kind="rain")
        r.tick(67000)
        amount = r.transaction(r.claim, 1, "packet", ts=67100)
        self.cmd(68000, "pause")
        self.assertEqual(r.transaction(r.claim, 1, "packet", ts=68100), amount)
        with self.assertRaises(Rule):
            r.transaction(r.claim, 2, "packet", ts=68200)
        self.cmd(69000, "resume")
        self.assertTrue(r.frozen())
        self.cmd(
            70000,
            "transition",
            run=r.r["id"],
            target="start",
            kind="rain",
            confirm=True,
        )
        self.assertEqual(r.r["number"], 2)
        self.assertEqual(r.feed("guest", 1)["me"]["money"], 0)
        self.assertFalse(r.frozen())
        r.tick(75000)
        second = r.transaction(r.claim, 1, "packet", ts=75100)
        self.cmd(76000, "end", confirm=True)
        self.assertEqual(r.feed("admin")["spent"], amount + second)
        self.assertEqual(len(r.history("rain")), 2)
        self.assertEqual(
            sum(x["budget"] - x["left"] for x in r.history("rain")), amount + second
        )

    def test_takeover_during_paused_opening(self):
        r = self.room
        self.cmd(60000, "auto")
        self.assertNotIn("opening", r.s["queue"])
        # Simulate taking over a queue saved by the previous release.
        r.s["queue"].insert(0, "opening")
        r.tick(68000)
        self.assertEqual(r.r["kind"], "opening")
        self.cmd(69000, "pause")
        self.cmd(70000, "manual")
        r.tick(85000)
        self.assertTrue(r.frozen())
        self.cmd(86000, "resume")
        r.tick(92000)
        r.tick(120000)
        self.assertFalse(r.s["auto"])
        self.assertEqual((r.r["kind"], r.r["phase"]), ("opening", "done"))
        self.assertFalse(r.history("draw"))
