"""A rehearsal can rewind just the red packets, without disrupting the event."""

import os
import secrets
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path
from unittest.mock import patch

from aiohttp import DummyCookieJar
from aiohttp.test_utils import TestClient, TestServer

from gala.config import Rule
from gala.engine import Room, database
from gala.server import create

TEST_CAP = 200_000


class ResetRain(unittest.TestCase):
    def setUp(self):
        self.db = database(":memory:")
        self.addCleanup(self.db.close)
        self.r = Room(self.db, "rehearsal")
        self.r.transaction(self.r.seed, 8, ts=1)
        self.clock = 100
        self.plan([50_000] * 4)

    def cmd(self, op, **values):
        self.clock += 100
        self.r.transaction(
            self.r.control,
            {"op": op, "rev": self.r.s["rev"], **values},
            ts=self.clock,
            control=True,
        )

    def advance(self, ms):
        self.clock += ms
        self.r.tick(self.clock)

    def begin(self, step=None):
        self.cmd("start", kind="rain", step=step)
        self.advance(5000)
        self.r.transaction(self.r.claim, 1, "test", ts=self.clock + 5)

    def reset(self):
        self.cmd("resetRain", confirm=True)

    def plan(self, amounts):
        self.cmd(
            "save", key="rain", value={"plan": amounts, "cap": TEST_CAP}, confirm=True
        )

    def assert_empty(self):
        r = self.r
        host = r.feed("admin")
        budget = host["rainBudget"]
        self.assertEqual((host["rounds"], host["spent"], budget["reserved"]), (0, 0, 0))
        self.assertEqual((budget["people"], budget["history"]), ({}, []))
        self.assertEqual(budget["planned"], sum(r.cfg["rain"]["plan"]))
        self.assertEqual(budget["cap"], TEST_CAP)
        self.assertEqual(budget["available"], TEST_CAP - budget["planned"])
        self.assertNotIn("top", r.feed("screen"))
        self.assertEqual(r.feed("guest", 1)["me"]["money"], 0)
        self.assertFalse(r.last_hit)
        for role in ("admin", "screen", "guest"):
            self.assertEqual(r.feed(role)["rainReset"], r.s["rev"])

    def test_guardrails_and_non_rain_rounds(self):
        self.begin()
        for data in (
            {},
            {"confirm": 1},
            {"confirm": False},
            {"confirm": True, "rev": 0},
        ):
            before = deepcopy(self.r.s)
            with self.assertRaises(Rule):
                self.cmd("resetRain", **data)
            self.assertEqual(self.r.s, before)
        self.cmd("end", confirm=True)
        for kind in ("opening", "quiz", "draw"):
            self.cmd("start", kind=kind)
            self.cmd("pause")
            before = deepcopy(self.r.s)
            with self.assertRaises(Rule):
                self.reset()
            self.assertEqual(self.r.s, before)
            self.assertGreater(self.r.feed("admin")["spent"], 0)
            self.cmd("end", confirm=True)
        self.r = Room(self.db, "live")
        with self.assertRaises(Rule):
            self.reset()

    def test_reset_during_count_play_pause_resume_and_results(self):
        previous = set()
        for phase in ("count", "play", "pause", "resume", "done"):
            with self.subTest(phase=phase):
                if phase == "count":
                    self.cmd("start", kind="rain")
                else:
                    self.begin()
                self.assertEqual(self.r.r["number"], 1)
                self.assertNotIn(self.r.r["id"], previous)
                previous.add(self.r.r["id"])
                if phase in ("pause", "resume"):
                    self.cmd("pause")
                if phase == "resume":
                    self.cmd("resume")
                if phase == "done":
                    self.advance(30000)
                    self.assertTrue(self.r.feed("screen")["top"])
                self.reset()
                self.assert_empty()
                self.assertEqual(
                    (self.r.r["kind"], self.r.r["module"]), ("standby", "rain")
                )
                self.assertNotIn(self.r.r["id"], previous)
                with self.assertRaises(Rule):
                    self.r.transaction(self.r.claim, 1, "test", ts=self.clock + 2)
                self.advance(90000)
                self.assertFalse(self.r.busy())
                self.assertFalse(self.r.s.get("played"))
                self.r = Room(self.db, "rehearsal")
                self.assert_empty()

    def test_reset_preserves_other_data_preset_progress_and_paused_wall(self):
        r = self.r
        self.cmd("toggle", key="uploads")
        with self.db:
            self.db.execute(
                "insert into assets values(?,?,?,?)",
                ("photo", r.env, "image/jpeg", b"photo"),
            )
            self.db.execute(
                "insert into ledger values(?,?,?,?,?,?)",
                ("live", "other", 8, "packet", 55, 1),
            )
            self.db.execute(
                "insert into results values(?,?,?,?,?)",
                ("live", "other", "rain", "{}", 2),
            )
        photo = r.transaction(r.post, 1, "photo", "photo", ts=self.clock)
        self.cmd("review", id=photo, status="approved")
        lineup = r.feed("admin")["lineup"]
        r1, r2, *_ = [item for item in lineup if item["kind"] == "rain"]
        r1["id"], r2["id"] = "custom-a", "custom-b"
        self.cmd("save", key="lineup", value=lineup)
        self.cmd("start", kind="draw", step="preset-draw-1")
        self.advance(7000)
        self.cmd(
            "save",
            key="quiz",
            value=dict(r.cfg["quiz"], questions=r.cfg["quiz"]["questions"][:1]),
        )
        self.cmd("start", kind="quiz")
        r.transaction(r.answer, 1, 0, r.r["questions"][0]["correct"], ts=self.clock + 5)
        self.advance(15000)
        self.cmd("start", kind="draw", step="preset-draw-3")
        self.advance(6000)
        self.cmd("end", confirm=True)
        self.assertTrue(r.s["redraw"])
        self.begin(step="custom-a")
        self.cmd("end", confirm=True)
        self.cmd("skipCue", kind="rain", step="custom-b", confirm=True)
        self.cmd("cut", kind="wall")
        self.cmd("pause")
        before = deepcopy(r.feed("admin"))
        answers = r.rows("select * from answers where env=?")
        self.reset()
        self.assert_empty()
        after = r.feed("admin")
        for key in (
            "count",
            "people",
            "posts",
            "live",
            "config",
            "uploads",
            "redraw",
            "awards",
            "prizeBook",
        ):
            self.assertEqual(before[key], after[key], key)
        self.assertEqual(
            after["played"],
            [key for key in before["played"] if key not in {"custom-a", "custom-b"}],
        )
        self.assertEqual(r.rows("select * from answers where env=?"), answers)
        self.assertEqual(r.one("select body from assets where env=?")[0], b"photo")
        self.assertFalse(
            any("红包" in row for row in r.feed("guest", 1)["me"]["records"])
        )
        self.assertEqual(
            self.db.execute("select amount from ledger where env='live'").fetchone()[0],
            55,
        )
        self.assertEqual(
            self.db.execute("select run from results where env='live'").fetchone()[0],
            "other",
        )
        self.begin(step="custom-a")
        self.assertEqual(r.r["number"], 1)

    def test_latest_standalone_plan_survives_pooled_spare_budget(self):
        self.plan([30000, 50000, 60000])
        self.begin()
        self.cmd("end", confirm=True)
        self.plan([30000, 95000, 95000])
        latest = [30000, 65000, 80000]
        self.plan(latest)
        self.plan([30000, 90000, 85000, 10000])
        self.r = Room(self.db, "rehearsal")
        self.assertEqual(self.r.rain_budget()["resetPlan"], latest)
        self.reset()
        self.assert_empty()
        self.assertNotIn("rainBase", self.r.s)
        self.assertEqual(self.r.cfg["rain"]["plan"], latest)
        self.begin()
        self.assertEqual(self.r.r["budget"], latest[0])
        self.cmd("end", confirm=True)
        revised = [30000, 60000, 30000, 20000]
        self.plan(revised)
        self.reset()
        self.assertEqual(self.r.cfg["rain"]["plan"], revised)
        self.assertEqual(len(self.r.members()), 8)
        self.cmd("reset", confirm=True)
        self.assertFalse(self.r.members())
        self.assertEqual(self.r.cfg["rain"]["plan"], revised)

    def test_auto_stays_stopped_and_never_restarts(self):
        self.cmd("auto")
        with self.assertRaises(Rule):
            self.reset()
        self.cmd("manual")
        self.cmd(
            "save",
            key="order",
            value=["rain", "wall", "photos", "opening", "draw", "quiz"],
        )
        self.cmd("auto")
        self.advance(5100)
        self.cmd("pause")
        self.reset()
        self.advance(180000)
        self.assert_empty()
        self.assertFalse(self.r.s["auto"])
        self.assertEqual(self.r.r["module"], "rain")


class ResetRainHTTP(unittest.IsolatedAsyncioTestCase):
    async def test_local_and_cloud_reset_preserve_screen_and_guest_sessions(self):
        with patch.dict(os.environ, {"GALA_USER": "admin"}):
            for cloud in (False, True):
                with (
                    self.subTest(cloud=cloud),
                    tempfile.TemporaryDirectory() as folder,
                    patch("gala.engine.now", return_value=100000) as clock,
                ):
                    origin = "https://gala.example.org" if cloud else "http://127.0.0.1"
                    password = secrets.token_urlsafe(20)
                    app = create(Path(folder), password, origin, rehearsal_only=cloud)
                    async with TestClient(
                        TestServer(app), cookie_jar=DummyCookieJar()
                    ) as client:
                        await self.run_case(client, clock, origin, password)

    async def run_case(self, client, clock, origin, password):
        admin = {"X-Gala": "1", "Origin": origin, "X-Role": "admin"}
        login = await client.post(
            "/api/login", headers=admin, json={"user": "admin", "password": password}
        )
        admin["Cookie"] = "admin_rehearsal=" + login.cookies["admin_rehearsal"].value

        async def state(headers):
            resp = await client.get("/api/state", headers=headers)
            self.assertEqual(resp.status, 200)
            return await resp.json()

        async def post(headers, op, expected=200, **values):
            payload = {"op": op, "rev": (await state(admin))["rev"], **values}
            res = await client.post("/api/do", headers=headers, json=payload)
            self.assertEqual(res.status, expected, await res.text())
            return res

        await post(
            admin,
            "save",
            key="rain",
            value={"plan": [50_000] * 4, "cap": TEST_CAP},
            confirm=True,
        )
        entry = (await state(admin))["url"].removeprefix(origin)
        form = await client.get(entry, allow_redirects=False)
        guest = {
            "X-Gala": "1",
            "Origin": origin,
            "Cookie": "form_rehearsal=" + form.cookies["form_rehearsal"].value,
        }
        joined = await post(guest, "join", name="小林")
        guest["Cookie"] = "guest_rehearsal=" + joined.cookies["guest_rehearsal"].value
        token = await (await client.post("/api/screen", headers=admin, json={})).json()
        screen = {
            "X-Gala": "1",
            "Origin": origin,
            "X-Role": "screen",
            "X-Screen": token["token"],
        }
        receipt = await client.post(
            "/api/projection",
            headers=screen,
            json={
                "tab": secrets.token_hex(16),
                "seq": 1,
                "frame": (await state(screen))["frame"],
            },
        )
        self.assertEqual(receipt.status, 200)
        primary = (await state(admin))["projection"]["primary"]
        self.assertTrue(primary)
        await post(admin, "start", kind="rain")
        clock.return_value += 5100
        run = (await state(guest))["live"]["id"]
        await post(guest, "claim", run=run, packet="old")
        for headers in (screen, guest):
            await post(headers, "resetRain", 400, run=run, confirm=True)
        self.assertGreater((await state(guest))["me"]["money"], 0)
        await post(admin, "resetRain", confirm=True)
        self.assertEqual((await state(admin))["projection"]["primary"], primary)
        self.assertEqual((await state(guest))["me"]["money"], 0)
        self.assertEqual((await state(guest))["me"]["name"], "小林")
        self.assertEqual((await state(screen))["live"]["module"], "rain")
        await post(admin, "start", kind="rain")
        clock.return_value += 5100
        await post(guest, "claim", 400, run=run, packet="old")
        new = (await state(guest))["live"]
        self.assertEqual(new["number"], 1)
        self.assertNotEqual(new["id"], run)
        self.assertEqual((await state(admin))["spent"], 0)
        await post(guest, "claim", run=new["id"], packet="new")
        self.assertGreater((await state(admin))["spent"], 0)
