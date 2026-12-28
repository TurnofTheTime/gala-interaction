"""The draw pool, rotating display and published results have separate scopes."""

import unittest

from gala.engine import Room, database


class DrawRoster(unittest.TestCase):
    def setUp(self):
        self.db = database(":memory:")
        self.addCleanup(self.db.close)
        self.room = Room(self.db, "live")
        for i in range(1, 201):
            self.room.transaction(self.room.join, f"test-{i}", f"来宾{i}", ts=i)

    def cmd(self, at, op, **fields):
        r = self.room
        r.transaction(
            r.control, dict(op=op, rev=r.s["rev"], **fields), ts=at, control=True
        )

    def test_whole_pool_and_offscreen_winners(self):
        r = self.room
        # 81 unique winners guarantees at least one off the legacy 80-card
        # display without prescribing the outcome or mocking the sampler.
        spec = dict(r.cfg["draw"], count=81, batch=81, duration=2)
        self.cmd(300, "save", key="draw", value=spec)
        self.cmd(400, "start", kind="draw")
        expected = [dict(id=i, name=f"来宾{i}") for i in range(1, 201)]
        for role in ("screen", "admin"):
            view = r.feed(role)["live"]
            self.assertEqual(view["drawRoster"], expected)
            self.assertEqual(view["cards"], expected[:80])
            self.assertEqual(view["drawDuration"], 2000)
            self.assertEqual(view["drawTotal"], 81)
            self.assertEqual(view["winners"], [])
            self.assertNotIn("picks", view)
        for who in (0, 200):
            view = r.feed("guest", who)["live"]
            for key in ("drawRoster", "cards", "pool", "picks", "drawTotal", "drawDuration"):
                self.assertNotIn(key, view)
            self.assertEqual(view["shown"], [])
        self.assertTrue(r.feed("guest", 200)["live"]["eligible"])
        late = r.transaction(r.join, "late", "迟到来宾", ts=450)
        self.assertFalse(r.feed("guest", late)["live"]["eligible"])
        self.assertEqual(r.feed("screen")["live"]["drawRoster"], expected)
        r.tick(2400)
        result = r.feed("screen")["live"]
        shown = result["shown"]
        self.assertEqual(len(shown), 81)
        self.assertEqual(len(set(shown)), 81)
        self.assertNotIn(late, shown)
        self.assertEqual(result["winners"], [expected[i - 1] for i in shown])
        offscreen = next(i for i in shown if i > 80)
        self.assertEqual(r.feed("guest", offscreen)["live"]["shown"], shown)
        self.assertTrue(r.feed("guest", offscreen)["me"]["records"])

    def test_filtered_redraw_retains_published_winners_and_original_spec(self):
        r = self.room
        spec = dict(
            r.cfg["draw"], only="1,2,3,4,5,6,7,200", exclude="2,7",
            count=4, batch=2, duration=1, gap=3,
        )
        self.cmd(300, "save", key="draw", value=spec)
        self.cmd(350, "cut", kind="intro")
        self.assertNotIn("drawRoster", r.feed("screen")["live"])
        self.cmd(400, "start", kind="draw")
        eligible = [1, 3, 4, 5, 6, 200]
        self.assertEqual([p["id"] for p in r.feed("screen")["live"]["drawRoster"]], eligible)
        r.tick(1400)
        first = r.feed("screen")["live"]["shown"]
        self.assertEqual(len(first), 2)
        self.cmd(1500, "end", confirm=True)
        self.cmd(1550, "save", key="draw", value=dict(spec, duration=8, count=1))
        r.transaction(r.join, "late", "迟到来宾", ts=1600)
        self.cmd(1700, "start", kind="draw", redo=True)
        restored = Room(self.db, "live")
        for role in ("admin", "screen"):
            view = restored.feed(role)["live"]
            self.assertEqual(view["drawDuration"], 1000)
            self.assertEqual(view["drawTotal"], 4)
            self.assertEqual(view["shown"], first)
            self.assertEqual(
                [p["id"] for p in view["drawRoster"]],
                [i for i in eligible if i not in first],
            )
        restored.tick(2700)
        shown = restored.feed("screen")["live"]["shown"]
        self.assertEqual(shown[:2], first)
        self.assertEqual(len(set(shown)), 4)
        self.assertTrue(set(shown).issubset(eligible))
