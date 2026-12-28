"""Isolated release checks. No root, systemd, external network or live app needed."""
import contextlib
import hashlib
import io
import json
import os
import sqlite3
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from deploy.aliyun import release


class Release(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = Path(tmp.name)
        self.base = self.dir / "app"
        self.data = self.dir / "data"
        for sub in (self.base / "releases", self.base / "backups", self.data):
            sub.mkdir(parents=True)
        self.patch("BASE", self.base)
        self.patch("DATA", self.data)
        self.path = self.data / "event.sqlite3"

    def patch(self, name, *arg, **kwargs):
        p = patch.object(release, name, *arg, **kwargs)
        self.addCleanup(p.stop)
        return p.start()

    def archive(self, *, extra=None, modified=False, link=False, duplicate=False):
        path = self.dir / "build.tar.gz"
        content = dict.fromkeys(sorted(release.REQUIRED), b"test")
        content["deploy/aliyun/site.inc"] = b"proxy_pass http://127.0.0.1:18899;"
        if extra:
            content[extra] = b"outside"
        content["SHA256SUMS"] = "".join(
            f"{hashlib.sha256(value).hexdigest()}  {name}\n" for name, value in content.items()
        ).encode()
        if modified:
            content["web/host.js"] += b"tampered"
        with tarfile.open(path, "w:gz") as tf:
            for key, value in content.items():
                info = tarfile.TarInfo(release.PACK + key)
                info.size = len(value)
                if link and key == "web/host.js":
                    info.type = tarfile.SYMTYPE
                    info.size = 0
                    info.linkname = "../other"
                tf.addfile(info, io.BytesIO(value))
                if duplicate and key == "gala/server.py":
                    tf.addfile(info, io.BytesIO(value))
        return path, hashlib.sha256(path.read_bytes()).hexdigest()

    def test_verify_sha_and_manifest(self):
        path, sha = self.archive()
        self.assertEqual(release.read_bundle(path, sha)["web/host.js"], b"test")
        with self.assertRaises(release.Refused):
            release.read_bundle(path, "0" * 64)
        for args in ({"extra": "../outside"}, {"extra": "web/../secret"},
                     {"extra": "/arbitrary"}, {"link": True}, {"modified": True},
                     {"duplicate": True}):
            with self.subTest(args=args), self.assertRaises(release.Refused):
                release.read_bundle(*self.archive(**args))
        self.assertFalse((self.dir / "outside").exists())

    def test_domain_and_legacy_rejected(self):
        self.assertEqual(release.valid_domain("gala.test.example"), "https://gala.test.example")
        for domain in ("example.com", "gala.a.b/path", "127.0.0.1", "https://gala.a.b",
                       "gala.a.b\nX=bad", "a..example.org"):
            with self.subTest(domain=domain), self.assertRaises(release.Refused):
                release.valid_domain(domain)
        if os.name == "posix":
            with self.assertRaises(release.Refused):
                release.check_empty()

    def create_db(self, phase="idle"):
        with contextlib.closing(sqlite3.connect(self.path)) as db:
            db.execute("CREATE TABLE room(env TEXT, value TEXT)")
            db.execute("INSERT INTO room VALUES('rehearsal', ?)",
                       (json.dumps({"live": {"phase": phase}}),))
            db.execute("CREATE TABLE receipts(amount INTEGER)")
            db.execute("INSERT INTO receipts VALUES (17)")
            db.commit()

    def test_consistent_wal_backup(self):
        self.create_db()
        with contextlib.closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("pragma journal_mode=wal").fetchone(), ("wal",))
            db.execute("INSERT INTO receipts VALUES (3)")
            db.commit()
            with contextlib.redirect_stdout(io.StringIO()):
                save = release.snapshot()
            self.assertEqual(db.execute("SELECT sum(amount) FROM receipts").fetchone(), (20,))
            db.execute("INSERT INTO receipts VALUES (8)")
            db.commit()
        with contextlib.closing(sqlite3.connect(save)) as saved:
            self.assertEqual(saved.execute("SELECT sum(amount) FROM receipts").fetchone(), (20,))
        with contextlib.closing(sqlite3.connect(self.path)) as live:
            self.assertEqual(live.execute("SELECT sum(amount) FROM receipts").fetchone(), (28,))

    def test_active_round_keeps_running(self):
        self.create_db("play")
        service = self.patch("ctl")
        self.patch("check_release")
        with self.assertRaises(release.Refused):
            release.switch("https://demo.example.org", Path("a"), None, Path("b"))
        service.assert_not_called()

    @unittest.skipUnless(os.name == "posix", "Linux release symlinks")
    def test_replace_rollback_and_failed_check(self):
        self.create_db()
        current, target, third = [
            self.base / "releases" / ("20261227T180000Z-" + c * 12 + "-ffffffff")
            for c in ("a", "b", "c")
        ]
        for p in (current, target, third):
            p.mkdir()
        self.patch("ctl")
        self.patch("check_release")
        start = self.patch("start_and_check")
        origin = "https://test.example.org"
        release.point("current", current)
        with contextlib.redirect_stdout(io.StringIO()):
            release.switch(origin, current, None, target)
            self.assertEqual((self.base / "current").resolve(), target)
            self.assertEqual((self.base / "previous").resolve(), current)
            with contextlib.closing(sqlite3.connect(self.path)) as db:
                db.execute("INSERT INTO receipts VALUES(5)")
                db.commit()
            release.switch(origin, target, current, current)
            self.assertEqual((self.base / "current").resolve(), current)
            self.assertEqual((self.base / "previous").resolve(), target)
            start.side_effect = [release.Refused("health"), None]
            with self.assertRaisesRegex(release.Refused, "已恢复"):
                release.switch(origin, current, target, third)
        self.assertEqual((self.base / "current").resolve(), current)
        self.assertEqual((self.base / "previous").resolve(), target)
        start.assert_called_with(origin, current)
        self.assertEqual(len(list((self.base / "backups").glob("*.sqlite3"))), 3)
        with contextlib.closing(sqlite3.connect(self.path)) as db:
            self.assertEqual(db.execute("SELECT sum(amount) FROM receipts").fetchone(), (22,))
        (self.base / "previous").unlink()
        (self.base / "previous").symlink_to("../../outside")
        with self.assertRaises(release.Refused):
            release.read_link("previous")

    @unittest.skipUnless(os.name == "posix", "Linux release symlinks")
    def test_failed_first_upgrade_preserves_no_previous(self):
        self.create_db()
        current, target = [self.base / "releases" / ("20261227T180000Z-" + c * 12 + "-ffffffff")
                           for c in ("a", "b")]
        for p in (current, target):
            p.mkdir()
        self.patch("ctl")
        self.patch("check_release")
        self.patch("start_and_check", side_effect=[release.Refused("health"), None])
        release.point("current", current)
        with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(release.Refused):
            release.switch("https://test.example.org", current, None, target)
        self.assertEqual((self.base / "current").resolve(), current)
        self.assertFalse(os.path.lexists(self.base / "previous"))


if __name__ == "__main__":
    unittest.main()
