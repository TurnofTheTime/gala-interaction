"""Optional local image moderation. Test events and unconfigured live events stay manual."""

import asyncio
import logging
import os
from urllib.parse import urlsplit

from aiohttp import ClientError, ClientSession, ClientTimeout

from .config import Rule

logger = logging.getLogger(__name__)


def configured_endpoint():
    value = os.getenv("GALA_PHOTO_REVIEW_URL", "").strip()
    if not value:
        return ""
    try:
        site = urlsplit(value)
        # Match the literal authority too. Reject alternate spellings and user info.
        if (
            site.scheme == "http"
            and site.port
            and site.netloc == f"127.0.0.1:{site.port}"
            and not site.query
            and not site.fragment
            and not any(ch.isspace() or ch == "\\" for ch in value)
        ):
            return value
    except ValueError:
        pass
    logger.warning("图片审核服务地址不符合要求，照片留待人工复核")
    return ""


async def review_one(room, client, endpoint, item):
    if room.demo or not endpoint:
        return
    row = room.one(
        "select a.body from posts p join assets a on p.env=a.env and p.body=a.id "
        "where p.env=? and p.id=? and p.kind='photo' and p.status='pending' "
        "and a.mime='image/jpeg'",
        item,
    )
    if not row:
        return
    try:
        async with client.post(
            endpoint,
            data=row[0],
            headers={"Content-Type": "image/jpeg"},
            allow_redirects=False,
        ) as response:
            if response.status != 200 or response.content_type != "application/json":
                return
            result = await response.json()
        if result not in ({"decision": "approved"}, {"decision": "rejected"}):
            return
        # A human may already have handled this exact post while we awaited the service.
        room.transaction(room.review, item, result["decision"])
    except Rule:
        # Removed or manually reviewed in the meantime.
        return
    except (ClientError, OSError, ValueError, LookupError, TimeoutError):
        logger.warning("图片自动审核暂不可用，照片留待人工复核")


async def moderate_photos(room, endpoint):
    if room.demo or not endpoint:
        return
    # Mark uncertain results as seen for this process so a bad image cannot block
    # the queue or cause repeated requests. Only pending posts survive in this set.
    attempted = set()
    async with ClientSession(timeout=ClientTimeout(total=8), trust_env=False) as client:
        while True:
            ids = [
                row[0]
                for row in room.sql(
                    "select id from posts where env=? and kind='photo' and status='pending' order by rowid"
                )
            ]
            attempted.intersection_update(ids)
            batch = [key for key in ids if key not in attempted][:2]
            if batch:
                attempted.update(batch)
                await asyncio.gather(
                    *(review_one(room, client, endpoint, key) for key in batch)
                )
            await asyncio.sleep(0.25 if batch else 1)
