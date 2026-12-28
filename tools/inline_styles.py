"""Bundle production stylesheets into offline rehearsal pages."""
from base64 import b64encode
import json
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]


def part(name):
    return (root / "web" / name).read_text("utf8")


def inline_styles(*names):
    # Each repeated poster is stored once. Short blob URLs also work in CSS variables.
    css = "\n".join(part(name) for name in names)
    css = css.replace("url(pocket.png)", "url(/ui/pocket.png)")
    assets = {}
    for filename in set(re.findall(r"/ui/([-\w.]+\.(?:woff2|png))", css)):
        data = b64encode((root / "web" / filename).read_bytes()).decode()
        mime = "font/woff2" if filename.endswith(".woff2") else "image/png"
        assets["/ui/" + filename] = [mime, data]
    return """<script>
(() => {
  const assets = %s;
  let css = %s;
  for (const [name, [type, data]] of Object.entries(assets)) {
    const bytes = Uint8Array.from(atob(data), v => v.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], {type}));
    css = css.split(name).join(url);
  }
  const sheet = document.createElement("style");
  sheet.textContent = css;
  document.head.append(sheet);
})();
</script>""" % (json.dumps(assets, sort_keys=True), json.dumps(css, ensure_ascii=False))
