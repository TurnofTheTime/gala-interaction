import io
import unittest
import zipfile
from gala.engine import Room, database, ranks
from gala.config import Rule
from gala.archive import archive, questions, book


class Flow(unittest.TestCase):
    def setUp(self):
        self.db = database(":memory:")
        self.addCleanup(self.db.close)
        self.room = Room(self.db, "rehearsal")
        self.room.transaction(self.room.seed, 10, ts=50000)

    def cmd(self, op, ts=60000, **d):
        r = self.room
        r.transaction(r.control, dict(op=op, rev=r.s["rev"], **d), ts=ts, control=True)

    def configure_rain(self, plan=None):
        self.cmd(
            "save",
            key="rain",
            confirm=True,
            value={"plan": [50_000] * 4 if plan is None else plan, "cap": 200_000},
        )

    def test_transition_from_quiz(self):
        r=self.room
        self.configure_rain()
        self.cmd("start",kind="quiz")
        run=r.r["id"]
        r.transaction(r.answer,1,0,2,ts=65000)
        r.tick(75000)
        self.assertEqual(r.r["phase"],"result")
        self.cmd("transition",76000,run=run,target="start",kind="rain",confirm=True)
        self.assertEqual(r.r["kind"],"rain")
        self.assertEqual(r.history("quiz")[0]["board"][0]["score"],933)
        self.assertEqual(len(r.members()),10)
        with self.assertRaises(Rule):
            self.cmd("transition",77000,run=run,target="cut",kind="home",confirm=True)
        self.cmd("pause",78000)
        self.cmd("transition",79000,run=r.r["id"],target="cut",kind="home",confirm=True)
        self.assertEqual(r.r["kind"],"home")
        self.assertEqual(len(r.history("rain")),0)
        self.assertFalse(r.frozen())

    def test_failed_transition_preserves_round(self):
        r=self.room
        self.cmd("save",key="draw",value={**r.cfg["draw"],"count":20})
        self.cmd("start",kind="quiz")
        run=r.r["id"]
        for confirm in [False,True]:
            with self.assertRaises(Rule):
                self.cmd("transition",run=run,target="start",kind="draw",confirm=confirm)
            self.assertEqual(r.r["id"],run)
            self.assertTrue(r.busy())
            self.assertEqual(len(r.history("quiz")),0)
        self.cmd("transition",run=run,target="auto",confirm=True)
        self.assertTrue(r.s["auto"])
        self.assertEqual(len(r.history("quiz")),1)

    def test_order(self):
        r = self.room
        self.assertEqual(11, r.transaction(r.join, "one", "小明"))
        self.assertEqual(11, r.transaction(r.join, "one", "另一个名字"))
        self.assertEqual(12, r.transaction(r.join, "two", "小明"))
        r.transaction(r.post, 11, "wish", "违规测试")
        r.transaction(r.post, 11, "wish", "万事如意")
        self.cmd("cut", kind="wall")
        rows = r.feed("screen")["posts"]
        self.assertIn("万事如意", [x["body"] for x in rows])
        self.assertNotIn("违规测试", str(rows))

    def test_unpublished(self):
        r = self.room
        self.cmd("start", kind="draw")
        r.tick(66000)
        kept = r.r["shown"][:]
        self.assertEqual(len(kept), 1)
        for role in ("guest", "screen", "admin"):
            self.assertNotIn("picks", str(r.feed(role)))
        self.cmd("end", 67000, confirm=True)
        self.assertEqual(r.s["redraw"]["left"], 2)
        self.cmd("start", 68000, kind="draw", redo=True)
        restored = Room(self.db, "rehearsal")
        self.assertFalse(set(kept) & set(restored.r["picks"]))
        restored.tick(80000)
        self.assertEqual(len(restored.r["shown"]), 2)
        self.assertEqual(2, len(restored.history("draw")))

    def test_clock_and_quiz(self):
        self.cmd("start", kind="quiz")
        r = self.room
        self.assertNotIn("correct", str(r.feed("guest", 1)))
        self.cmd("pause", 61000)
        with self.assertRaises(Rule):
            r.transaction(r.answer, 1, 0, 2, ts=62000)
        self.cmd("resume", 65000)
        self.assertEqual(82000, r.r["due"])
        r.tick(68000)
        r.transaction(r.answer, 1, 0, 2, ts=72000)
        with self.assertRaises(Rule):
            r.transaction(r.answer, 1, 0, 0, ts=72001)
        with self.assertRaises(Rule):
            r.transaction(r.answer, 2, 0, 2, ts=82000)
        r.tick(82000)
        self.assertEqual(r.feed("guest", 1)["live"]["points"], 933)
        self.assertEqual(
            ranks({1: 10, 2: 9, 3: 8, 4: 8, 5: 6}), {1: 1, 2: 2, 3: 3, 4: 3, 5: 5}
        )
        self.cmd("next", 84000)
        r.tick(100000)
        self.cmd("next", 101000)
        r.tick(117000)
        self.assertEqual(r.r["phase"], "done")
        self.assertEqual(len(r.history("quiz")), 1)

    def test_cash_guard_and_retries(self):
        for plan in ([1, 1, 199998], [50000] * 4):
            self.cmd("reset", confirm=True)
            r = self.room
            r.transaction(r.seed, 5)
            self.configure_rain(plan)
            for i, v in enumerate(plan):
                self.cmd("start", kind="rain")
                r.tick(65001)
                a = r.transaction(r.claim, 1, "first", ts=65201)
                self.assertEqual(a, r.transaction(r.claim, 1, "first", ts=65202))
                r.transaction(r.bots, ts=94999)
                self.assertTrue(r.busy())
                r.tick(95000)
                self.assertFalse(r.busy())
            self.assertEqual(
                200000, r.one("select sum(amount) from ledger where env=?")[0]
            )
            with self.assertRaises(Rule):
                self.cmd("start", kind="rain")
        with self.assertRaises(Rule):
            self.cmd(
                "save",
                key="rain",
                value={"plan": [50000, 50000, 50000, 50001], "cap": 200_000},
                confirm=True,
            )

    def test_photos(self):
        r = self.room
        self.cmd("toggle", key="uploads")
        keys = [r.transaction(r.post, 1, "photo", str(i)) for i in range(5)]
        with self.assertRaises(Rule):
            r.transaction(r.post, 1, "photo", "6")
        for k in keys[:3]:
            self.cmd("review", id=k, status="rejected")
        self.assertTrue(r.one("select ban from people where env=? and id=1")[0])
        self.cmd("unban", id=1)
        self.cmd("review", id=keys[4], status="approved")
        self.cmd("cut", kind="photos")
        self.assertEqual(len(r.feed("screen")["posts"]), 1)
        self.cmd("review", id=keys[4], status="removed")
        self.assertFalse(r.feed("screen")["posts"])

    def test_isolation_and_sync(self):
        r = self.room
        self.cmd("save", key="theme", value={**r.cfg["theme"], "title": "修改的主题"})
        self.room = Room(self.db, "live")
        self.assertFalse(self.room.members())
        self.configure_rain()
        for op in ["seed", "start", "reset", "auto"]:
            with self.assertRaises(Rule):
                self.cmd(op, kind="rain", count=5, confirm=True)
        self.cmd("sync", source=r.cfg, keys=["theme"], confirm=True)
        self.assertEqual(self.room.cfg["theme"]["title"], "修改的主题")
        self.assertFalse(self.room.members())
        self.cmd("restore", source=self.room.s["backup"], keys=["theme"], confirm=True)
        self.assertNotEqual(self.room.cfg["theme"]["title"], "修改的主题")

    def test_auto_play(self):
        self.configure_rain()
        self.cmd("auto")
        r = self.room
        board_start = None
        board_exit = None
        for t in range(60000, 260000, 500):
            r.tick(t)
            if r.r["kind"] == "rain" and r.r["phase"] == "done":
                if board_start is None:
                    board_start = t
                    self.assertEqual(r.feed("screen")["live"]["finished"], t)
                    self.assertEqual(r.r["left"], 0)
            elif board_start is not None and board_exit is None:
                board_exit = t
        self.assertEqual(board_exit - board_start, 10000)
        self.assertFalse(r.s["auto"])
        for k in ("draw", "rain", "quiz"):
            self.assertEqual(1, len(r.history(k)))
        with zipfile.ZipFile(io.BytesIO(archive(r))) as z:
            self.assertIsNone(z.testzip())
            self.assertEqual(9, len(z.namelist()))

    def test_sheet(self):
        self.assertEqual(
            questions(book([["题干"], ["1+1", "2", "3", None, None, "A", ""]]))[0][
                "correct"
            ],
            0,
        )
