"""Local-only moderator adapter. No calls to external services or shared event storage."""

import asyncio
import os
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

from aiohttp import ClientSession, web
from aiohttp.test_utils import TestServer

from gala.engine import Room, database
from gala.photo_review import configured_endpoint, moderate_photos, review_one


class PhotoReviewTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        db = database(":memory:")
        self.addCleanup(db.close)
        self.room = Room(db, "live")
        self.calls = []
        self.responses = {}
        self.waiting = asyncio.Event()
        self.ready = asyncio.Event()
        app = web.Application()
        app.router.add_post("/moderate", self.moderate)
        app.router.add_post("/redirect", self.moderate)
        self.server = TestServer(app, host="127.0.0.1")
        await self.server.start_server()
        self.addAsyncCleanup(self.server.close)
        self.url = str(self.server.make_url("/moderate"))
        self.client = ClientSession()
        self.addAsyncCleanup(self.client.close)

    async def moderate(self, req):
        name = (await req.read()).decode()
        self.calls.append((name, req.content_type))
        if name == "delayed":
            self.waiting.set()
            await self.ready.wait()
        return self.responses.get(name, web.json_response({"decision": "approved"}))

    def post(self, name):
        self.room.db.execute(
            "insert into assets values(?,?,?,?)",
            (name, self.room.env, "image/jpeg", name.encode()),
        )
        return self.room.transaction(self.room.post, 0, "photo", name)

    def state(self, key):
        return self.room.one("select status from posts where env=? and id=?", key)[0]

    async def test_strict_local_endpoint(self):
        for value in (
            "https://example.com/moderate",
            "http://127.0.0.1@host:81/moderate",
            "http://127.0.0.1:8080/moderate?next=external",
            "http://localhost:9000",
        ):
            with (
                patch.dict(os.environ, {"GALA_PHOTO_REVIEW_URL": value}),
                self.assertLogs(level="WARNING"),
            ):
                self.assertFalse(configured_endpoint())
        with patch.dict(os.environ, {"GALA_PHOTO_REVIEW_URL": self.url}):
            self.assertEqual(configured_endpoint(), self.url)

    async def test_only_explicit_reviews_apply(self):
        self.responses = {
            "rejected": web.json_response({"decision": "rejected"}),
            "ambiguous": web.json_response({"decision": "review"}),
            "bad": web.json_response({"decision": "approved", "error": "no result"}),
            "error": web.Response(status=500),
            "redirect": web.Response(status=307, headers={"Location": "/redirect"}),
        }
        for name in ("approved", *self.responses):
            key = self.post(name)
            await review_one(self.room, self.client, self.url, key)
            self.assertEqual(
                self.state(key), name if name in ("approved", "rejected") else "pending"
            )
        self.assertEqual(len(self.calls), 6)
        self.assertTrue(all(kind == "image/jpeg" for _, kind in self.calls))

    async def test_manual_review_wins_race(self):
        key = self.post("delayed")
        task = asyncio.create_task(review_one(self.room, self.client, self.url, key))
        try:
            await asyncio.wait_for(self.waiting.wait(), 2)
            self.room.transaction(self.room.review, key, "rejected")
        finally:
            self.ready.set()
            await task
        self.assertEqual(self.state(key), "rejected")

    async def test_manual_without_config_and_for_rehearsal(self):
        await moderate_photos(self.room, "")
        await moderate_photos(Room(self.room.db, "rehearsal"), self.url)
        self.assertFalse(self.calls)

    async def test_uncertain_photo_does_not_block_next(self):
        self.responses["unknown"] = web.json_response({"decision": "review"})
        a = self.post("unknown")
        b = self.post("clear")
        c = self.post("more")
        task = asyncio.create_task(moderate_photos(self.room, self.url))
        try:
            for _ in range(60):
                if self.state(c) == "approved":
                    break
                await asyncio.sleep(0.04)
            self.assertEqual(
                [self.state(k) for k in (a, b, c)], ["pending", "approved", "approved"]
            )
            self.assertEqual(self.calls.count(("unknown", "image/jpeg")), 1)
        finally:
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
