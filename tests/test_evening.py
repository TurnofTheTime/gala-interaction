"""Four-hour event timeline with a virtual clock. Not a duration or network soak test."""

import tempfile
import unittest
from pathlib import Path

from gala.config import Rule
from gala.engine import Room, database


class Evening(unittest.TestCase):
    def test_four_rounds_persist_across_reopen(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "evening.sqlite3"
            db = database(path)
            try:
                r = Room(db, "rehearsal")

                def operate(at, op, **details):
                    r.tick(at)
                    r.transaction(
                        r.control,
                        dict(op=op, rev=r.s["rev"], **details),
                        ts=at,
                        control=True,
                    )

                minute = 60000
                operate(
                    0,
                    "save",
                    key="rain",
                    value={"plan": [50_000] * 4, "cap": 200_000},
                    confirm=True,
                )
                operate(1, "cut", kind="wall")
                for index in range(10):
                    operate((index + 1) * minute, "seed", count=20)
                self.assertEqual(len(r.members()), 200)
                self.assertEqual(len(r.feed("screen")["posts"]), 80)
                operate(30 * minute, "start", kind="opening")
                for i, at in enumerate((45, 95, 150, 221), 1):
                    base = at * minute
                    operate(base, "start", kind="rain")
                    self.assertEqual(r.r["number"], i)
                    self.assertEqual(r.r["phase"], "count")
                    r.tick(base + 5000)
                    for second in range(6, 80):
                        if not r.busy():
                            break
                        operate(base + second * 1000, "bots")
                        if i == 2 and second == 6:
                            snapshot = r.feed("admin")
                            db.close()
                            db = database(path)
                            r = Room(db, "rehearsal")
                            self.assertEqual(r.r["id"], snapshot["live"]["id"])
                            self.assertEqual(r.feed("admin")["rain"], snapshot["rain"])
                            self.assertEqual(
                                r.feed("admin")["spent"], snapshot["spent"]
                            )
                    self.assertFalse(r.busy())
                    self.assertEqual(r.feed("admin")["spent"], i * 50000)
                    operate(base + 2 * minute, "start", kind="draw")
                    operate(base + 3 * minute, "cut", kind="wall")
                    if i == 3:
                        operate(170 * minute, "start", kind="quiz")
                        for question in range(3):
                            start = (170 + question) * minute
                            if question:
                                operate(start, "next")
                            operate(start + 1000, "bots")
                            r.tick(start + 15000)
                            self.assertEqual(sum(r.r["bins"]), 200)
                        self.assertEqual(r.r["phase"], "done")
                operate(240 * minute, "cut", kind="home")
                with self.assertRaises(Rule):
                    operate(240 * minute + 1, "start", kind="rain")
                winners = [n for result in r.history("draw") for n in result["shown"]]
                self.assertEqual(len(set(winners)), 12)
                self.assertEqual(len(winners), 12)
                self.assertEqual(len(r.history("rain")), 4)
                self.assertEqual(r.feed("admin")["count"], 200)
                self.assertEqual(r.feed("admin")["spent"], 200000)
                self.assertEqual(
                    r.one("select count(*) from answers where env=?")[0], 600
                )
                self.assertEqual(Room(db, "live").members(), {})
            finally:
                db.close()
