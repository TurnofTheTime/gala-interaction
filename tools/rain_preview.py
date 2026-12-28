"""Make an isolated projection preview from the current rain scene. No live API."""
from pathlib import Path
import base64, re, io, json, sys
import qrcode
root = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(root))
from gala.config import DEFAULT
from inline_styles import inline_styles
web = root/'web'
def uri(data, kind="image/png"):
    return "data:"+kind+";base64,"+base64.b64encode(data).decode("ascii")
qr=io.BytesIO()
qrcode.make("红包雨美术预览 · 模拟签到码，不参与活动").save(qr,format="PNG")
html=(web/'index.html').read_text('utf8').split('    <script')[0]
html=html.replace("看见彼此 · 年会互动台","红包雨 · 大屏美术试映")
html=re.sub(r'\s*<link rel="stylesheet"[^>]+>', "", html)
html=html.replace("</head>",inline_styles("style.css","cinema.css","cinema-stage.css","rain-awards.css","scan.css")+"</head>")
html+="<!-- Allura\\n"+(web/'OFL-Allura.txt').read_text("utf8").replace("--", "- -")+"\\n-->\\n"
for name in ["core","stage","rain-curtain","rain-needle","rain-awards"]:
    html+="<script>"+(web/(name+".js")).read_text('utf8').replace("</script","<\\/script")+"</script>"
html+="<script>role='screen';document.body.className='screen';S="+json.dumps(dict(config=dict(theme=DEFAULT['theme']),count=200,qr=True,url=uri(qr.getvalue()),rain={}),ensure_ascii=False)+";\n"
html+="""S.top='周宁 林晓 木子 可可 沈星 乔木 汤圆 小满 晓雪 陈晨'.split(' ').map((name,i)=>({name,id:11+i*17,amount:[1266,1120,1010,969,922,890,876,861,821,802][i]}));
app.innerHTML=stageHTML;
let ms=0, t=performance.now(), paused=false, repeatCut=false, repeatEnd=false, last='';
function show(){
 const phase=ms<5000?'count':ms<35000?'play':'done';
 const at=now();
 L=S.live={id:1,kind:'rain',phase,number:1,previewAt:at,revealElapsed:ms-35000,due:at+Math.max(0,(phase==="count"?5000:35000)-ms)};
 const key=phase;
 if(key!==last){
   paintStage();last=key;
 }
 document.querySelector(".stage").classList.toggle("hold",paused);
 clock();
}
function tick(ts){if(!paused&&!document.hidden)ms=(ms+Math.max(0,ts-t));if(repeatEnd && ms>=43800)ms=32400;ms%=45000;if(repeatCut && ms>=8000)ms=2350;t=ts;show();requestAnimationFrame(tick)}
function jump(n){repeatCut=n===3;repeatEnd=n===4;ms=[0,5000,35000,2350,32400][n];if(n===2)document.querySelector('.center')._html=null;paused=false;last='';t=performance.now();show()}
addEventListener('keydown',e=>{
 if(e.repeat)return;
 if(e.code==='Space'){e.preventDefault();paused=!paused;t=performance.now()}
 if(e.key==='Enter')jump(0);
 if(['1','2','3','4','5'].includes(e.key))jump(Number(e.key)-1);
 const current=ms<5000?0:ms<35000?1:2;
 if(e.key==='ArrowRight')jump((current+1)%3);
 if(e.key==='ArrowLeft')jump((current+2)%3);
});
document.addEventListener('dblclick',()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen());
document.addEventListener('visibilitychange',()=>{t=performance.now()});
show();requestAnimationFrame(tick);
</script></body></html>"""
(root/'红包雨大屏试映.html').write_text(html,'utf8')
