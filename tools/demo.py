"""Build the standalone phone rehearsal from the production guest UI."""
from base64 import b64encode
import json
from pathlib import Path
import re
import sys

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))
from gala.config import DEFAULT


from inline_styles import inline_styles, part

doc = re.sub(r'\s*<link rel="stylesheet"[^>]+>', "", part("index.html").split("<script")[0])
doc = doc.replace("</head>", inline_styles("style.css", "cinema.css", "cinema-guest.css") + "\n</head>")
doc += "<!-- Allura\n" + part("OFL-Allura.txt").replace("--", "- -") + "\n-->\n"
doc += "<script>\n" + "\n".join(part(name) for name in ("core.js", "stage.js", "souvenir.js", "guest.js"))
doc += "\nconst sample=" + json.dumps(DEFAULT, ensure_ascii=False) + ";\n"
doc += (root / "tools/local.js").read_text("utf8") + "</script></body></html>"
(root / "手机体验.html").write_text(doc, "utf8")

# A separate phone-only sandbox for testing the live game artwork without a session.
trial = re.sub(r'\s*<link rel="stylesheet"[^>]+>', "", part("packets-demo.html"))
trial = trial.replace("url(film.png)", "url(/ui/film.png)")
trial = re.sub(r'\.guest \.phone:has\(#sky\)::before\{.*?\}', "", trial)
trial = trial.replace("<style>", inline_styles("style.css", "cinema.css", "cinema-guest.css") + "\n<style>")
art = b64encode((root / "web" / "envelope.png").read_bytes()).decode()
trial = trial.replace('src="envelope.png"', 'src="data:image/png;base64,' + art + '"')
trial = re.sub(r'<script src="([-\w.]+)"></script>', lambda m: "<script>\n" + part(m[1]) + "\n</script>", trial)
trial += "\n<!-- Allura\n" + part("OFL-Allura.txt").replace("--", "- -") + "\n-->\n"
(root / "手机红包雨试玩.html").write_text(trial, "utf8")
