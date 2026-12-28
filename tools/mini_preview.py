"""Build the offline registration walkthrough using the mini program's actual entry styles."""
from pathlib import Path
import re

root = Path(__file__).resolve().parents[1]
page = root / "mini" / "pages" / "gala"
wxss = (page / "index.wxss").read_text("utf8")
wxml = (page / "index.wxml").read_text("utf8")
css = wxss[wxss.index(".arrival{"):]
css = re.sub(r"(-?\d+)rpx", r"calc(\1 * var(--unit))", css)
form = wxml.split('bindsubmit="join">', 1)[1].split("</form>", 1)[0]
form = re.sub(r' wx:(if="[^"]*"|else)| (aria-label|open-type|bindchooseavatar|bindtap|disabled|loading|placeholder-class|cursor-spacing)="[^"]*"', "", form)
form = re.sub(r'<template is="portrait".*?/>', "<picture-slot></picture-slot>", form)
form = re.sub(r"<(/?)view\b", r"<\1div", form)
form = form.replace("{{env==='rehearsal'?'彩排签到':'晚宴签到'}}", "晚宴签到")
form = form.replace("{{s.config.theme.title || '欢迎入席'}}", "看见彼此")
form = form.replace("{{joining?'正在签到':'立即签到'}}", "立即签到")
form = form.replace('form-type="submit"', 'type="submit"')
form = form.replace('class="avatar-picker"', 'type="button" class="avatar-picker" aria-label="选择头像"')
form = form.replace('class="avatar-clear"', 'type="button" class="avatar-clear"')
form = form.replace('type="nickname"', 'type="text" aria-label="昵称" required autocomplete="off"')
form = form.replace('name="wish"', 'name="wish" aria-label="祝福"')
form = form.replace('<text>最多 8 字</text>', '<button class="example" type="button">试填微信昵称</button>')
form = form.replace("点选微信昵称，或自己填写", "点选示例或自填昵称，最多 8 字")
assert "{{" not in form
result = """<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none';base-uri 'none'">
<title>看见彼此 · 微信签到首屏试用</title>
<style>""" + css + """
:root{--unit:min(.133333333vw,.6px);color-scheme:light}
body{background:#250a0d;margin:0;font-family:system-ui,"PingFang SC","Microsoft YaHei",sans-serif;text-align:center}
main{max-width:450px;margin:auto}
.arrival{min-height:100svh;padding-top:max(4vh,env(safe-area-inset-top))}
button,input{font:inherit;box-sizing:border-box;cursor:pointer}
.ticket-row input{width:100%;background:none;outline:none;cursor:text}
.ticket-row input::placeholder{color:#906047;font-size:calc(28 * var(--unit))}
.ticket-row:focus-within .ticket-caption{color:#a13e14}
.example{border:0;padding:0;background:none;text-decoration:underline;text-underline-offset:4px;font-size:calc(24 * var(--unit));color:#88341b}
picture-slot{display:block}
.portrait-image{object-fit:cover}
.sim{border-top:1px solid #f9cf9040;margin:5vh auto 0;padding:15px 0 6px;font-size:12px;color:#f4c599;line-height:1.75}
#thanks{margin:28px 0;color:#7a1914;border-radius:16px;background:#fff5df;padding:26px;overflow-wrap:anywhere}
#wishText{font:20px/1.7 serif}
#message{font-size:14px;color:#fff4d6}
[hidden]{display:none!important}
</style></head><body><main class="page arrival">
<input id="file" type="file" hidden accept="image/png,image/jpeg,image/webp">
<form autocomplete="off">""" + form + """</form>
<section id="signed" hidden>
<div class="entry-label"><div class="entry-line"></div>签到成功<div class="entry-line right"></div></div>
<div class="entry-title">看见彼此</div>
<picture-slot></picture-slot><div class="guest-name"></div>
<div class="guest-number">来宾编号　<b id="number"></b></div>
<div id="thanks"><div id="wishText"></div><div>欢迎入席，期待今晚与你相见</div></div>
<button class="entry-submit" type="button" id="again">重新体验</button>
</section>
<p id="message" role="alert"></p>
<div class="sim">小程序首屏预览 · 不连接微信<br>头像从本机选择，昵称及编号为模拟数据</div>
</main>
<script>
const one=s=>document.querySelector(s), form=one('form'), file=one('#file'), nameField=form.elements.name;
const hints=document.querySelectorAll('.avatar-help'), warn=one('#message');
let imageUrl='',seq=0,number=0;
function show(url=''){
  if(imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl=url;
  for(const slot of document.querySelectorAll('picture-slot')){
    slot.innerHTML='<div class="portrait"><div class="silhouette-head"></div><div class="silhouette-body"></div></div>';
    if(url){const img=new Image();img.alt='我的头像';img.src=url;img.className='portrait-image';slot.firstChild.replaceChildren(img)}
  }
  hints[0].hidden=!!url;hints[1].hidden=!url;warn.textContent='';
}
show();
one('.avatar-picker').onclick=()=>file.click();
one('.avatar-clear').onclick=()=>{seq++;show()};
one('.example').onclick=()=>{nameField.value='小满';nameField.focus();nameField.select()};
file.onchange=async()=>{
  const f=file.files[0];file.value='';if(!f)return;
  const frame=++seq;
  if(f.size>2097152||!['image/jpeg','image/png','image/webp'].includes(f.type)){
    warn.textContent='请选用 2 MB 以内的 JPG、PNG 或 WebP 图片';return;
  }
  const url=URL.createObjectURL(f),img=new Image();img.src=url;
  try{await img.decode();if(frame===seq)return show(url)}
  catch{if(frame===seq)warn.textContent='图片未能读取，请重新选择'}
  URL.revokeObjectURL(url);
};
form.onsubmit=e=>{
  e.preventDefault();const nick=nameField.value.trim();
  if(!nick){warn.textContent='请选择或填写昵称';nameField.focus();return}
  seq++;one('.guest-name').textContent=nick;
  one('#number').textContent=String(++number).padStart(3,'0');
  one('#wishText').textContent=form.elements.wish.value.trim();
  warn.textContent='';form.hidden=true;one('#signed').hidden=false;window.scrollTo(0,0);
};
one('#again').onclick=()=>{seq++;show();form.reset();one('#signed').hidden=true;form.hidden=false;window.scrollTo(0,0)};
</script></body></html>"""
(root / "微信签到首屏试用.html").write_text(result, encoding="utf-8")

# Keep the web rehearsal's CSP intact. The repeatable demo never calls the guest API.
html, script = result.split("<script>", 1)
script, tail = script.split("</script>", 1)
html = html.replace("script-src 'unsafe-inline'", "script-src 'self'")
html = html.replace("试填微信昵称", "试填示例昵称")
html = html.replace("轻点选择微信头像", "轻点选择本机头像")
html = html.replace("晚宴签到", "签到预览").replace("立即签到", "模拟签到")
html = html.replace("小程序首屏预览 · 不连接微信", "小程序首屏预览 · 不提交签到")
html = html.replace('type="submit"', 'type="submit" disabled')
(root / "web/checkin-preview.html").write_text(
    html + '<script src="checkin-preview.js"></script>' + tail + "\n", encoding="utf-8")
(root / "web/checkin-preview.js").write_text(
    script.strip() + "\nform.querySelector('.entry-submit').disabled=false;\n", encoding="utf-8")
