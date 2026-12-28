"""Global QR placement, using private in-memory rehearsal and live rooms."""

import unittest
from copy import deepcopy

from gala.config import Rule
from gala.engine import Room, database, pack
from gala.server import Projection


def layout(theme):
    return tuple(theme[key] for key in ("size", "qrX", "qrY", "qrLayer", "corner"))


class QrLayout(unittest.TestCase):
    def setUp(self):
        self.db = database(":memory:")
        self.addCleanup(self.db.close)
        self.room = Room(self.db, "rehearsal")
        self.clock = 0

    def command(self, op, **fields):
        self.clock += 100
        r = self.room
        r.transaction(
            r.control,
            {"rev": r.s["rev"], "op": op, **fields},
            ts=self.clock,
            control=True,
        )

    def test_bounds_corner_and_persistence(self):
        r = self.room
        self.assertEqual(layout(r.cfg["theme"]), (100, 100, 100, "front", "right"))
        for size, x, y, layer, corner in (
            (70, 0, 0, "front", "left"),
            (160, 100, 100, "behind", "right"),
            (100, 50, 77, "avoid", "right"),
            (122, 49, 35, "front", "left"),
        ):
            self.command("qrLayout", size=size, x=x, y=y, layer=layer)
            for role in ("admin", "screen", "guest"):
                self.assertEqual(
                    layout(r.feed(role)["config"]["theme"]), (size, x, y, layer, corner)
                )
        self.assertEqual(Room(self.db, "rehearsal").cfg, r.cfg)
        self.command("reset", confirm=True)
        self.assertEqual(layout(r.cfg["theme"]), (122, 49, 35, "front", "left"))

    def test_invalid_and_stale_writes_are_atomic(self):
        good = {"x": 5, "y": 20, "size": 145, "layer": "behind"}
        self.command("qrLayout", **good)
        before = deepcopy(self.room.s)
        for key, values in (
            ("x", (-1, 101, 0.0, True, None)),
            ("y", (-1, 101, 34.7, False, "5")),
            ("size", (69, 161, 120.0, None)),
            ("layer", ("auto", "", True, None)),
            ("rev", (0,)),
        ):
            for v in values:
                with self.subTest(key=key, value=v), self.assertRaises(Rule):
                    self.command("qrLayout", **{**good, key: v})
        with self.assertRaises(Rule):
            self.command("qrLayout", x=20, y=50, size=100)
        self.assertEqual(self.room.s, before)

    def test_active_and_paused_rounds_are_untouched(self):
        r = self.room
        self.command("seed", count=5)
        self.command(
            "save",
            key="rain",
            value={"plan": [50_000] * 4, "cap": 200_000},
            confirm=True,
        )
        self.command("start", kind="rain")
        self.clock += 5000
        r.tick(self.clock)
        r.transaction(r.claim, 1, "a", ts=self.clock + 50)
        for layer in ("front", "avoid"):
            if layer == "avoid":
                self.command("pause")
            before = deepcopy(r.r)
            budget = r.feed("admin")["rainBudget"]
            self.command("qrLayout", x=17, y=33, size=85, layer=layer)
            self.assertEqual(r.r, before)
            self.assertEqual(r.feed("admin")["rainBudget"], budget)
            self.assertEqual(
                layout(r.feed("screen")["config"]["theme"]), (85, 17, 33, layer, "left")
            )
        self.command(
            "transition", target="start", kind="draw", run=r.r["id"], confirm=True
        )
        frozen = deepcopy(r.r)
        self.command("qrLayout", x=75, y=50, size=140, layer="behind")
        self.assertEqual(r.r, frozen)
        self.assertEqual(len(r.history("rain")), 1)

    def test_hidden_code_and_local_toggle_stay_independent(self):
        r = self.room
        self.command(
            "save",
            key="lineup",
            value=[{"kind": "wall", "id": "w", "spec": {"qr": "off"}}],
        )
        self.command("cut", kind="wall", step="w")
        monitor = Projection(r)
        hidden = monitor.frame()
        self.command("qrLayout", x=48, y=52, size=100, layer="front")
        self.assertFalse(r.qr)
        self.assertEqual(monitor.frame(), hidden)
        self.command("toggle", key="qr")
        shown = monitor.frame()
        self.assertTrue(r.qr)
        self.assertNotEqual(shown, hidden)
        self.command("qrLayout", x=48, y=52, size=100, layer="avoid")
        self.assertNotEqual(shown, monitor.frame())
        self.command("toggle", key="qr")
        self.command("cut", kind="home")
        self.assertTrue(r.qr)
        self.assertEqual(layout(r.cfg["theme"]), (100, 48, 52, "avoid", "left"))

    def test_legacy_storage_and_old_editors(self):
        r = self.room
        for key in ("qrX", "qrY", "qrLayer"):
            del r.cfg["theme"][key]
        r.s["backup"] = deepcopy(r.cfg)
        r.cfg["theme"]["corner"] = "left"
        with self.db:
            r.sql("insert or replace into room values(?,?)", pack(r.s))
        self.room = r = Room(self.db, "rehearsal")
        self.assertEqual(layout(r.cfg["theme"]), (100, 0, 100, "front", "left"))
        self.assertEqual(
            layout(r.s["backup"]["theme"]), (100, 100, 100, "front", "right")
        )
        self.command("qrLayout", x=12, y=34, size=95, layer="behind")
        older = {k: v for k, v in r.cfg["theme"].items() if not k.startswith("qr")}
        self.command("save", key="theme", value={**older, "title": "新主题"})
        self.assertEqual(layout(r.cfg["theme"]), (95, 12, 34, "behind", "left"))
        self.command("save", key="theme", value={**r.cfg["theme"], "corner": "right"})
        self.assertEqual(layout(r.cfg["theme"]), (95, 100, 100, "behind", "right"))
        self.command("save", key="theme", value={**older, "size": 135})
        self.assertEqual(layout(r.cfg["theme"]), (135, 0, 100, "behind", "left"))

    def test_sync_and_restore_keep_their_own_layout(self):
        self.command("qrLayout", x=27, y=36, size=120, layer="avoid")
        source = deepcopy(self.room.cfg)
        self.room = r = Room(self.db, "live")
        self.command("qrLayout", x=75, y=60, size=101, layer="behind")
        previous = deepcopy(r.cfg)
        self.command("sync", source=source, keys=["theme"], confirm=True)
        self.assertEqual(layout(r.cfg["theme"]), (120, 27, 36, "avoid", "left"))
        self.assertEqual(r.s["backup"], previous)
        self.command("restore", source=previous, keys=["theme"], confirm=True)
        self.assertEqual(layout(r.cfg["theme"]), (101, 75, 60, "behind", "right"))
