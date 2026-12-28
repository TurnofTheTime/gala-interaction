"""Allowlist the deliverables; exclude sessions, keys, uploads and local configuration."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import json

root = Path(__file__).resolve().parents[1]
paths = [
    "微信签到首屏试用.html",
    "gala/warmup.json", *[f"gala/warmup-{i}.pack" for i in range(1, 7)],
    "使用与开发说明.md", "先看这里.html", "启动伙伴彩排.cmd", "可选-补充照片墙样片.cmd",
    "一键打包公网彩排.cmd", "tools/ecs-wheels.lock", ".gitattributes",
    "签到祝福-60人动态试映.mp4", "签到祝福-60人离线试映.html", "签到祝福-祝福云.mp4", "自主测试反馈.html",
    "样片/照片墙图库来源.md", "样片/看见彼此-三端联动彩排.html", "样片/看见彼此-手机体验三步.jpg",
    "样片/看见彼此-手机彩排.mp4", "样片/看见彼此-高清联动彩排.mp4",
    "样片/暖场/01-同事合影.png", "样片/暖场/02-礼盒合影.png", "样片/暖场/03-晚宴碰杯.png",
    "样片/暖场/04-舞台演出.png", "样片/暖场/模拟照片与提示词.txt",
    "requirements.txt", "README.md", "微信红包接入说明.md", ".gitignore", "启动互动台.cmd", "启动互动台.command",
    "手机体验.html", "单人控场使用说明.html", "四轨抽奖体验.html", "红包雨大屏试映.html", "签到祝福-祝福云试映.html", "大屏声音清单.html", "签到迎宾-合屏试映.html", "签到迎宾-合屏预览.png",
    "deploy/aliyun/install.sh", "deploy/aliyun/site.inc", "deploy/aliyun/release.py",
    "一键打包内部彩排.cmd", "阿里云内部彩排操作说明.md",
    "deploy/aliyun/prepare_ip.py", "deploy/aliyun/ip.conf.template",
    "deploy/aliyun/enable_wechat.py",
    "deploy/aliyun/yinhui-rehearsal.service", "deploy/aliyun/README.md",
]
for directory in ("gala", "tests", "tools", "web", "mini"):
    for p in (root / directory).rglob("*"):
        if p.is_file() and not p.is_symlink() and "node_modules" not in p.parts and p.suffix in {".py", ".js", ".cjs", ".html", ".css", ".wxml", ".wxss"}:
            paths.append(p.relative_to(root).as_posix())
paths.extend(["web/wishes-sample.svg", "web/happy-dad.webp", "web/film.png", "web/lamp.png", "web/record.png", "web/allura.woff2", "web/OFL-Allura.txt"])
paths.extend(["web/LICENSE-three.txt", "web/pocket.png", "web/envelope.png", "mini/pages/gala/envelope.png", "手机红包雨试玩.html"])
paths.extend(["mini/app.json", "mini/project.config.json"])
for preview in ("手机红包雨-动态试映.mp4", "红包雨开场.png", "红包雨转场.png", "红包雨倒计时.png", "本轮手气榜.png", "手气榜倒序揭晓.png", "三维抽奖预览.png", "多人揭晓预览.png", "抽奖管理台预览.png", "大屏预览.png", "管理台预览.png", "来宾端预览.png", "来宾互动预览.png",
                "纪念票根样张.png", "签到祝福-平稳横移.mp4", "签到码控制预览.png", "看见彼此-手机与大屏联动实测.mp4"):
    if (root / preview).is_file():
        paths.append(preview)
assert json.loads((root / "mini/project.config.json").read_text("utf-8"))["appid"] == "touristappid"
outfile = root.parent / "看见彼此-合作伙伴交接.zip"
with ZipFile(outfile, "w", compression=ZIP_DEFLATED) as z:
    for path in paths:
        z.write(root / path, "看见彼此-年会互动台/" + path)
with ZipFile(outfile) as z:
    assert z.testzip() is None
    assert not any((".sqlite" in n or "password" in n or ".venv" in n) for n in z.namelist())
    print(len(paths), "files,", outfile.stat().st_size, "bytes")
