"""Standalone sign-in simulator using the actual projection renderer; no guest API."""
from pathlib import Path
from base64 import b64encode
from inline_styles import part, inline_styles
root = Path(__file__).resolve().parents[1]
styles = ["style.css", "cinema.css", "cinema-stage.css", "wish-stream.css", "scan.css"]
scripts = ["core.js", "stage.js", "wish-stream.js"]
sample = part("wishes-demo.js").split("const names = ")[1].split("const pad=")[0]
head = """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>签到迎宾 · 合屏试映</title>
<link rel="icon" href="data:,">
"""
body = """<style>
#try{position:fixed;bottom:10px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:8px;
 background:#270c0bef;padding:7px;border:1px solid #ffdfa444;border-radius:24px;z-index:36;white-space:nowrap;transition:opacity .4s}
#try.sleep:not(:hover):not(:focus-within){opacity:0}
#try button{color:#ffe7bb;border-radius:19px;min-height:32px;margin:0;padding:6px 12px;font-size:13px;background:#ffffff0d;border:1px solid #f2c38238}
#try button:first-child{background:#f3d49e;color:#602215;font-weight:700}
@media(max-width:520px){#try{gap:4px}#try button{font-size:11px;padding:4px 7px}}
</style></head>
<body class="screen"><main id="app"></main><dialog></dialog><div id="toast"></div>
<nav id="try" aria-label="模拟签到"><button id="one">模拟签到</button><button id="rush">60 人同到</button><button id="empty">从空场看</button><button id="freeze">暂停</button><button id="wide">全屏</button></nav>
"""
code = """<script>
(() => {
const names = """ + sample + """
role="screen";
let serial=0,next=0,hide=0;
const bar=$("#try");
function showControls(){
  bar.classList.remove("sleep");clearTimeout(hide);
  hide=setTimeout(()=>bar.classList.add("sleep"),3100);
}
function add(withWish){
  const i=S.count++,id=i+1, person={id,name:names[i%names.length]};
  S.arrivals.push(person);
  if(withWish) S.posts=[{id:"wish"+id,who:id,name:person.name,kind:"wish",status:"approved",body:wishes[i%wishes.length]},...S.posts];
}
function display(){
  paintStage();
  const hint=$(".scan b");if(hint)hint.textContent="试映示意码";
}
function begin(count){
  app.innerHTML=stageHTML;
  S={count:0,arrivals:[],posts:[],qr:true,url:"wishes-sample.svg",
     config:{theme:{title:"看见彼此",slogan:"开心老爸 · 喜乐娃教育",date:"2027.01.01",size:100,qrX:100,qrY:100,qrLayer:"avoid"}}};
  L=S.live={kind:"wall",phase:"idle",id:"trial"+ ++serial};
  $("#freeze").textContent="暂停";
  for(let i=0;i<count;i++)add(i%5!==3);
  display();
  next=Date.now()+1900;
}
const arrive=()=>{add(S.count%5!==3);display();next=Date.now()+2450};
$("#one").onclick=()=>{if(!L.pause)arrive()};
$("#rush").onclick=()=>{
  begin(0);
  for(let i=0;i<60;i++)add(i%5!==3);
  display();next=Date.now()+70000;
};
$("#empty").onclick=()=>begin(0);
$("#freeze").onclick=()=>{
  L.pause=L.pause?0:Date.now();
  $(".stage").classList.toggle("hold",!!L.pause);
  stageTick();
  $("#freeze").textContent=L.pause?"继续":"暂停";
};
$("#wide").onclick=()=>{(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{});};
document.addEventListener("pointermove",showControls);
document.addEventListener("pointerdown",showControls);
document.addEventListener("keydown",e=>{
 if(e.key===" "){e.preventDefault();$("#freeze").click()}
 if(e.key==="1")$("#one").click();
 if(e.key==="2")$("#rush").click();
 if(e.key==="3")$("#empty").click();
 showControls();
});
bar.addEventListener("click",e=>{e.target.blur();showControls()});
begin(25);showControls();
setInterval(()=>{
 if(document.hidden || L.pause)return;
 if(Date.now()>=next){
  if(S.count>=120)begin(12);else arrive();
 }
 if(S.posts.length && !$(".cloud-on"))L.focus=S.posts[0].id;
 stageTick();
},100);
})();
</script></body></html>
"""
online = head + "".join('<link rel="stylesheet" href="'+f+'">' for f in styles)
(root / "web" / "welcome-demo.js").write_text(code.split("<script>")[1].split("</script>")[0], "utf8")
online += body + "".join('<script src="'+f+'"></script>' for f in scripts+["welcome-demo.js"]) + "</body></html>"
(root / "web" / "welcome-demo.html").write_text(online, "utf8")
qr = "data:image/svg+xml;base64,"+b64encode((root / "web" / "wishes-sample.svg").read_bytes()).decode()
offline = head + inline_styles(*styles) + body + "".join("<script>\n"+part(f)+"\n</script>" for f in scripts)
offline += code.replace("wishes-sample.svg",qr)
offline += "\n<!-- Allura\n"+part("OFL-Allura.txt").replace("--","- -")+"\n-->\n"
(root / "签到迎宾-合屏试映.html").write_text(offline, "utf8")
