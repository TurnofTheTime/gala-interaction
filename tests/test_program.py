"""Regression checks across stage, guest, host, persisted state and exported spreadsheets."""

from io import BytesIO
import unittest
from zipfile import ZipFile

from openpyxl import load_workbook

from gala.archive import archive
from gala.config import Rule
from gala.engine import Room, database


class Show(unittest.TestCase):
    def setUp(self):
        self.db = database(":memory:")
        self.addCleanup(self.db.close)
        self.r = Room(self.db, "rehearsal")
        self.r.transaction(self.r.seed, 6, ts=100)

    def cmd(self, ts, op, **options):
        r = self.r
        r.transaction(
            r.control, dict(op=op, rev=r.s["rev"], **options), ts=ts, control=True
        )

    def sheet(self, name):
        with ZipFile(BytesIO(archive(self.r))) as source:
            book = load_workbook(BytesIO(source.read(name + ".xlsx")), read_only=True)
            try:
                return list(book.active.values)[1:]
            finally:
                book.close()

    def test_repeated_interruption_recovers_the_original_award(self):
        r = self.r
        first = dict(r.cfg["draw"], name="三等奖", duration=1, gap=3)
        later = dict(first, name="一等奖", count=1)
        self.cmd(
            200,
            "save",
            key="lineup",
            value=[
                dict(id="one", kind="draw", spec=first),
                dict(id="two", kind="draw", spec=later),
            ],
        )
        self.cmd(300, "cut", kind="intro", step="one")
        self.cmd(400, "save", key="draw", value=later)
        self.assertEqual(r.feed("screen")["live"]["name"], "三等奖")
        self.assertNotIn("一等奖", str(r.feed("guest", 1)))
        self.cmd(500, "start", kind="draw")
        self.assertNotIn("picks", r.feed("admin")["live"])
        r.tick(1500)
        winner = r.r["shown"][0]
        self.cmd(1550, "end", confirm=True)
        late = r.transaction(r.join, "late", "晚到来宾", ts=1600)
        self.assertFalse(r.feed("guest", late)["live"]["eligible"])
        self.assertTrue(r.feed("guest", late)["live"]["late"])
        with self.assertRaises(Rule):
            self.cmd(1650, "cut", kind="intro", step="two")
        with self.assertRaises(Rule):
            self.cmd(1700, "skipCue", kind="draw", step="one", confirm=True)
        self.cmd(1800, "cut", kind="intro")
        self.assertEqual(r.r["name"], "三等奖")
        self.cmd(1900, "start", kind="draw", redo=True)
        self.assertNotIn(late, r.r["pool"])
        self.assertNotIn(winner, r.r["pool"])
        r.tick(2900)
        self.cmd(3000, "end", confirm=True)
        self.assertEqual(r.s["redraw"]["left"], 1)
        self.r = r = Room(self.db, "rehearsal")
        self.cmd(3100, "start", kind="draw", redo=True)
        r.tick(4100)
        shown = r.feed("screen")["live"]["shown"]
        self.assertEqual((shown[0], len(set(shown))), (winner, 3))
        host = r.feed("admin")
        self.assertEqual(host["played"], ["one"])
        self.assertEqual(host["prizeBook"][0]["shown"], shown)
        for who in shown:
            guest = r.feed("guest", who)
            self.assertEqual(guest["live"]["shown"], shown)
            self.assertEqual(guest["me"]["records"], ["抽奖中奖 · 三等奖"])
        self.cmd(4200, "recall", id=host["prizeBook"][0]["id"])
        self.assertEqual([x["id"] for x in r.feed("screen")["live"]["winners"]], shown)
        self.assertEqual(
            [(n, k, i) for n, k, i, *rest in self.sheet("03-抽奖")],
            [(1, "三等奖", who) for who in shown],
        )
        self.assertEqual(self.sheet("07-统计")[0][3], 1)
        self.cmd(4300, "cut", kind="intro", step="two")
        self.assertEqual(r.r["name"], "一等奖")

    def test_tied_third_place_and_zero_scores(self):
        r = self.r
        q = dict(
            r.cfg["quiz"],
            questions=r.cfg["quiz"]["questions"][:1],
            title="第一轮",
            places=3,
        )
        other = dict(q, questions=r.cfg["quiz"]["questions"][1:2], title="第二轮")
        self.cmd(
            200,
            "save",
            key="lineup",
            value=[
                dict(id="q1", kind="quiz", spec=q),
                dict(id="q2", kind="quiz", spec=other),
            ],
        )
        self.cmd(1000, "start", kind="quiz", step="q1")
        for who, ts in enumerate([1200, 1800, 2400, 2400], 1):
            r.transaction(r.answer, who, 0, q["questions"][0]["correct"], ts=ts)
        r.transaction(r.answer, 5, 0, 0, ts=2500)
        r.tick(16000)
        event = r.feed("admin")["prizeBook"][0]
        self.assertEqual(r.feed("screen")["live"]["awardCount"], 4)
        self.assertEqual(event["extra"], 1)
        self.assertEqual([x["rank"] for x in event["winners"]], [1, 2, 3, 3])
        sheet = self.sheet("05-答题")
        self.assertEqual([x[3] for x in sheet], [1, 2, 3, 3, "未上榜", "未上榜"])
        self.assertEqual(sum(bool(x[4]) for x in sheet), 4)
        self.assertIn("未上榜", r.feed("guest", 5)["me"]["records"][0])
        self.cmd(17000, "recall", id=event["id"])
        self.assertEqual(r.feed("screen")["live"]["extra"], 1)
        self.cmd(18000, "start", kind="quiz", step="q2")
        self.assertEqual(r.r["questions"], other["questions"])
        self.assertNotIn("correct", r.feed("guest", 2)["live"])

    def test_stale_step_and_failed_switch_preserve_running_round(self):
        r = self.r
        award = dict(id="draw1", kind="draw", spec=dict(r.cfg["draw"], count=7))
        quiz = dict(id="quiz1", kind="quiz")
        self.cmd(200, "save", key="lineup", value=[quiz, award])
        self.cmd(300, "start", kind="quiz", step="quiz1")
        run = r.r["id"]
        with self.assertRaises(Rule):
            self.cmd(400, "save", key="lineup", value=[award])
        with self.assertRaises(Rule):
            self.cmd(
                500,
                "transition",
                run=run,
                target="cut",
                kind="intro",
                step="draw1",
                confirm=True,
            )
        self.assertEqual(r.r["id"], run)
        self.assertTrue(r.busy())
        self.assertEqual(r.history("quiz"), [])
        self.cmd(600, "end", confirm=True)
        with self.assertRaises(Rule):
            self.cmd(700, "start", kind="quiz", step="quiz1")
        self.cmd(800, "skipCue", kind="draw", step="draw1", confirm=True)
        self.assertEqual(r.s["played"], ["quiz1", "draw1"])

    def test_supplemental_pool_and_release_remaining_spots(self):
        r = self.r
        self.cmd(1000, "start", kind="draw")
        r.tick(7000)
        winner = r.r["shown"][0]
        self.cmd(7100, "end", confirm=True)
        self.cmd(7200, "adjustPool", only=str(winner), exclude="", confirm=True)
        self.assertEqual(r.feed("admin")["drawCheck"]["eligible"], 0)
        with self.assertRaises(Rule):
            self.cmd(7300, "cut", kind="intro")
        self.cmd(7400, "adjustPool", only="", exclude="", confirm=True)
        self.assertEqual(r.feed("admin")["drawCheck"]["eligible"], 5)
        self.cmd(7500, "closeRedraw", confirm=True)
        self.assertIsNone(r.s["redraw"])
        self.assertEqual(r.feed("admin")["awards"][0]["shown"], [winner])
        self.assertEqual(r.cfg["draw"]["only"], "")
