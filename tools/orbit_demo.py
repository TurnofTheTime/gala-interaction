"""Generate a disconnected rehearsal using the same stage renderer as /screen."""
from pathlib import Path
from base64 import b64encode

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "web"
DEMO = ROOT / "tools" / "orbit-demo"
doc = (DEMO / "index.html").read_text("utf8")
font = b64encode((WEB / "allura.woff2").read_bytes()).decode()
doc = doc.replace("url(allura.woff2)", "url(data:font/woff2;base64," + font + ")")
for js in ("three.min.js","ticket.js","award.js","orbit.js","demo-orbit.js"):
    folder = DEMO if js in ("award.js","demo-orbit.js") else WEB
    code = (folder / js).read_text("utf8").replace("</script", "<\\/script")
    doc = doc.replace(f'<script src="{js}"></script>', "<script>\n"+code+"\n</script>")
for file in ("LICENSE-three.txt", "OFL-Allura.txt"):
    doc += "\n<!--\n" + (WEB / file).read_text("utf8").replace("--", "- -") + "\n-->"
assert '<script src="' not in doc
(ROOT / "四轨抽奖体验.html").write_text(doc,"utf8")

