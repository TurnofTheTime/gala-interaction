"""Pack only the mock wall and its presentation assets. No guest data."""
from pathlib import Path
from base64 import b64encode


root = Path(__file__).resolve().parents[1]
web = root / "web"


def url(name, mime):
    return "data:" + mime + ";base64," + b64encode((web / name).read_bytes()).decode("ascii")


page = (web / "wishes-demo.html").read_text("utf8")
css = (web / "wishes-demo.css").read_text("utf8")
css = css.replace("url(film.png)", "url(" + url("film.png", "image/png") + ")")
css = css.replace("url(allura.woff2)", "url(" + url("allura.woff2", "font/woff2") + ")")
js = (web / "wishes-demo.js").read_text("utf8")
page = page.replace('<link rel="stylesheet" href="wishes-demo.css">', "<style>" + css + "</style>")
page = page.replace('<script defer src="wishes-demo.js"></script>', "")
page = page.replace("wishes-sample.svg", url("wishes-sample.svg", "image/svg+xml"))
page = page.replace("</body>", "<script>" + js + "</script></body>")
(root / "签到祝福-祝福云试映.html").write_text(page, "utf8")
