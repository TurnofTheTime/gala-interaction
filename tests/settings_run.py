"""Headless host configuration tests. All rooms and downloads are disposable."""

import asyncio
import json
import os
import secrets
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from aiohttp import web

from gala.archive import book
from gala.server import create


async def go():
    password = secrets.token_hex(18)
    port = 18993
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        (root / "zero.xlsx").write_bytes(
            book(
                [
                    ["题干", "A", "B", "C", "D", "答案", "解析"],
                    ["一减一", 0, 1, None, None, "A", ""],
                ]
            )
        )
        app = create(root, password, f"http://127.0.0.1:{port}")
        runner = web.AppRunner(app)
        await runner.setup()
        try:
            await web.TCPSite(runner, "127.0.0.1", port).start()
            node = await asyncio.create_subprocess_exec(
                "node",
                "tests/settings.cjs",
                env={**os.environ, "QA_PASS": password, "QA_DIR": folder},
            )
            result = await node.wait()
            if result and not (root / "archive.zip").exists():
                return result
            with ZipFile(root / "archive.zip") as z:
                assert z.testzip() is None
                cfg = json.loads(z.read("08-配置.json"))
                assert cfg["theme"]["title"] == "测试主题"
                assert cfg["rain"] == {"plan": [246809, 10000], "cap": 320000}
                assert cfg["quiz"]["questions"][1]["correct"] == 1
                print("PASS archive", z.namelist())
            return result
        finally:
            await runner.cleanup()


sys.exit(asyncio.run(go()))
