"""Build a silent, editable cue sheet. No access to the running event."""
from pathlib import Path
from html import escape

root = Path(__file__).resolve().parents[1]
# Scene | On-screen event | treatment | cue | priority
cues = """
入席与切场|主背景亮起、入席等候|音乐|用温暖、少人声的器乐作底。让同桌聊天的人不必抬高音量。签到和照片墙可共用一段。|先定
入席与切场|管理台切换项目，大屏翻页|音效|跟书页掀起放一声短纸响，约半秒。快速连切时只响一次。|可选
入席与切场|主持人拿起话筒，介绍玩法|收声|背景音乐平缓降低，留出第一句话。主持人明确发令后再起节奏。|先定
签到迎宾|首次进入，标题和欢迎语出现|音乐|延续入席音乐。若主持人想正式宣布开场，另设一次短开场音，不能因重复进页自动触发。|可选
签到迎宾|昵称亮相，某某加入了晚宴|音效|一声轻而短的玻璃碰响，跟名字落定。集中签到时合并为每批一声，至少间隔五秒。|先定
签到迎宾|已有来宾、祝福飘动、祝福审核通过|留白|只保留底乐。旧名字回放、每条新祝福和每次过屏都不单独响。|建议保留
签到迎宾|签到码显示、拖动或缩放|留白|管理员调版和二维码更新只改画面，来宾不需要听见控台操作。|建议保留
照片墙|进入照片墙、预热照片铺开|音乐|继承暖场音乐，适当放慢。和签到迎宾反复切换时保持原播放位置。|可选
照片墙|单格镜面翻转、新照片上墙|留白|不逐张配快门，几十分钟连续轮换也不会打断谈话。|建议保留
照片墙|整墙翻面并重新排版|音效|全墙翻转时可放一次柔和的纸浪声，约一秒。定时重排和极端比例触发共用，短时重复则省略。|可选
照片墙|扫码区和品牌图标轮换|留白|短暂露出品牌时保持底乐，不触发广告式提示。|建议保留
幸运抽奖|准备页、主持人介绍奖品|音乐|低音量铺底。奖品图可带一次轻亮音。奖品视频当前静音，今后若启用原声，底乐先让位。|可选
幸运抽奖|四轨启动，名牌开始转动|音乐|由慢到快的轻鼓与弦乐渐强，按管理员设置的滚动时长收尾。不要给每张票配声。|先定
幸运抽奖|未上屏的中奖票进入轨道|留白|与普通票同样处理。中奖尚未揭晓，不能用声音提前暗示哪张会中。|建议保留
幸运抽奖|中奖票脱轨飞近镜头|音效|一记由远及近的掠过声。票面定住前留很短的空隙，给观众一点悬念。|先定
幸运抽奖|姓名和编号定格，金色粒子展开|音效|明亮的落点，接两至三秒庆祝尾音。大奖可以更饱满，随后主动让出主持人念名字的时间。|先定
幸运抽奖|逐人揭晓、同批多人、补抽|音效|同批只响一次，逐人用短版，最后一批才有完整尾音。补抽只给新中奖者配声。|先定
幸运抽奖|中奖名单翻页、重新投屏|留白|保持低音量或安静。复看旧名单不重播开奖声。|建议保留
红包雨|准备页与 5、4、3、2、1|音效|准备页先等主持人发令，五个数字各落一拍，最后一拍稍重。避免语音倒数和台上抢拍。|先定
红包雨|红包雪遮满屏幕，切入开抢|音效|从上方落下的纸张声逐渐变密，遮满时落一个清楚的开抢信号，马上接入节奏。|先定
红包雨|30 秒开抢|音乐|轻快器乐延续整轮。先留出听口令的空间，中段保持稳定，最后五秒再加速推进。|先定
红包雨|右侧金针每秒跳动、小红包飘落|音效|建议最后五秒才突出机械咔哒声。可比较全程轻响版，零散红包和手机点击不经会场音箱播放。|先定
红包雨|计时归零，光波扩散|音效|鼓点整齐收住，一记短钟声示意停手。停半拍再揭榜，不能和开抢提示混淆。|先定
红包雨|手气榜第十名至第四名|音效|用一串短而轻的连续点音，跟每个名次出现。少于十人时跟实际名次走。|可选
红包雨|第三、第二、第一名|音效|第三名、第二名各一记渐强重音，第一名放最亮的庆祝尾音。播榜后立刻减弱，留给主持人。|先定
红包雨|提前结束、无人领取、取消开抢|收声|跟着动画停止，保留必要的结束提示。没有实际成绩不播庆祝，不把榜单声做成到账提示。|建议保留
竞速答题|准备页及每道题出现|音效|第一题用短启动音，后续题只留轻提示。主持人读题时不要铺强节奏。|可选
竞速答题|每题 15 秒，最后三秒|音乐|用轻快、有弹性的节拍，末三秒加清楚的提示。全场共用一条节奏，不播个人作答声。|先定
竞速答题|时间到，显示正确答案和分布|音效|用明快的确认音，再留白讲解。答错不响警报，避免让宾客尴尬。|先定
竞速答题|中途排名、进步最快、翻页|音效|榜单首次出现可用轻扫声，后续翻页和名次更新无声，主持人可以持续讲解。|可选
竞速答题|末题答案和最终排名同屏|音效|只放一次短庆祝，避免和末题提示叠加。没有获奖者或中止时直接收声。|先定
领奖与收尾|领奖名单上屏、来宾走上台|音乐|主持人按需点一次上台音乐，允许提前淡出。复看名单不自动起乐。|可选
领奖与收尾|切回主题背景、合影、散场|音乐|复用暖场音乐的轻松收尾版，最后一轮结束不自动散场，等主持人宣布。|可选
全场控制|暂停、紧急静音、切走当前项目|收声|取消还没响的提示并快速淡出，紧急静音立即生效。暂停不播报故障。|先定
全场控制|抢红包或答题中途恢复|音效|配合三秒恢复预备，各给一个轻提示，再从正确时间点接回底乐。其他环节恢复不重播开头。|先定
全场控制|断网、刷新、主备屏接管|留白|只允许选定的会场输出发声，管理预览与备用屏静音。重连接回当前进度，不补播错过的开奖。|先定
全场控制|后台审核、编辑、重置、今晚回顾|留白|这些操作留在后台，不能通过会场音箱播出。晚宴回顾也不自动切换大屏。|建议保留
""".strip().splitlines()
groups = {}
for line in cues:
    scene, when, kind, text, priority = line.split("|")
    groups.setdefault(scene, []).append((when, kind, text, priority))

title = "大屏声音清单"
intro = "当前程序支持管理员上传一条会场音频，在投屏页手动开启后循环播放。暂停会停播，离线可手动选择本地音频。奖品视频默认静音。下列逐项配乐和音效均为讨论稿，尚未接入。"
html = """<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>看见彼此 · 大屏声音清单</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f6f1e8;color:#30271f;font:16px/1.62 system-ui,"Microsoft YaHei",sans-serif}
main,header>div{max-width:1100px;padding:0 5%;margin:auto}header{background:linear-gradient(119deg,#4e1719,#832920);color:#fff4df;padding:38px 0 30px}
h1,h2{font-family:"Noto Serif SC",SimSun,serif}h1{font-size:clamp(32px,5vw,56px);line-height:1.25;margin:10px 0}
header b{font-size:14px;color:#f4c689;letter-spacing:.14em}header p{margin:14px 0 0;max-width:740px;color:#f4d9c0}
h2{margin:35px 0 6px;font-size:25px;color:#782915}small{font:14px system-ui;color:#786c5e}
nav{display:flex;flex-wrap:wrap;gap:7px;margin:23px 0 12px}button,select,input{background:#fffbf4;color:inherit;font:inherit;font-size:14px;border:1px solid #d7c8b5;padding:9px 12px;border-radius:7px;min-width:0}
button{cursor:pointer}button.on,button:hover{background:#772119;color:#fff4db}
article{padding:18px 0 14px;border-top:1px solid #daccbd;display:grid;grid-template-columns:1fr 1.5fr;gap:10px 24px}article[hidden],section[hidden]{display:none}
h3{margin:5px 0 0;line-height:1.5;font-size:17px}article p{margin:0}
.tag{font-size:13px;color:#88421a;font-weight:bold;letter-spacing:.06em}
.dim{color:#737066}.choice{grid-column:1/-1;display:flex;gap:8px}.choice input{flex:1;width:0}
footer{padding:25px 0 48px}button:focus,select:focus,input:focus{outline:2px solid #d38b39}
@media(max-width:640px){article{grid-template-columns:1fr;gap:7px}.choice{margin:6px 0}select{max-width:100px}header{padding:22px 0}nav button{padding:7px 10px}}
@media print{body{background:white;font-size:11px}header{background:none;padding:0}header,header p,header b{color:black}h1{font-size:26px}nav,footer,small{display:none}article{padding:5px 0;break-inside:avoid;gap:3px 12px}h3{font-size:12px}h2{break-after:avoid;font-size:18px;margin:14px 0}input,select{padding:2px 6px;font-size:10px}}
</style></head><body><header><div><b>看见彼此　/　开心老爸 · 喜乐娃教育</b><h1>大屏声音清单</h1><p>"""
html += intro + '</p></div></header><main><nav>'
for f in ["全部","先定","音乐","音效","留白","收声","待讨论"]:
    html += f'<button data-filter="{f}">{f}</button>'
html += """</nav><small id="counter"></small><p>先听主持人的需求，再定三个关键落点。抽奖时哪一刻最响？红包指针要不要全程响？签到高峰多久提示一次？</p>"""
for scene, group in groups.items():
    html += f'<section><h2>{scene}</h2>'
    for when, kind, text, priority in group:
        html += f'<article data-kind="{kind}" data-priority="{priority}"><div><div class="tag {"dim" if kind=="留白" else ""}">{kind}　·　{priority}</div><h3>{escape(when)}</h3></div><p>{escape(text)}</p>'
        html += f'<div class="choice"><select aria-label="{escape(when)}的决定"><option>待讨论</option><option>按建议</option><option>改方案</option><option>不加声音</option></select><input maxlength="300" aria-label="{escape(when)}的备注" placeholder="记下现场想法"></div></article>'
    html += '</section>'
html += """<footer><button id="save">导出讨论记录</button> <button onclick="window.print()">打印当前筛选</button><p id="note">选择和备注只保存在此浏览器。更换设备前可导出记录。这里的选择不会改变会场程序。</p></footer></main>
<script>
const cards=[...document.querySelectorAll("article")],key="gala-audio-notes-1";
let picks={},filter="全部";
try{picks=JSON.parse(localStorage.getItem(key)||"{}")}catch(e){}
const get=(el,tag)=>el.querySelector(tag),title=el=>get(el,"h3").textContent;
function refresh(){
 document.querySelectorAll("[data-filter]").forEach(b=>b.classList.toggle("on",b.dataset.filter===filter));
 cards.forEach(el=>el.hidden=![el.dataset.kind,el.dataset.priority,get(el,"select").value,"全部"].includes(filter));
 document.querySelectorAll("section").forEach(s=>s.hidden=!s.querySelector("article:not([hidden])"));
 document.querySelector("#counter").textContent="当前显示 "+cards.filter(x=>!x.hidden).length+" 项，共 "+cards.length+" 项　·　已讨论 "+cards.filter(x=>get(x,"select").value!=="待讨论").length+" 项";
}
cards.forEach(el=>{
 const name=title(el),sel=get(el,"select"),input=get(el,"input");
 if(picks[name]) [sel.value,input.value]=picks[name];
 el.addEventListener("input",()=>{
 picks[name]=[sel.value,input.value];
 try{localStorage.setItem(key,JSON.stringify(picks))}catch(e){document.querySelector("#note").textContent="浏览器没有保存权限，请在关闭页面前导出记录。"}
 refresh();
 });
});
document.querySelectorAll("[data-filter]").forEach(b=>b.onclick=()=>{filter=b.dataset.filter;refresh()});
document.querySelector("#save").onclick=()=>{
 const lines=cards.map(el=>get(el.closest("section"),"h2").textContent+" · "+title(el)+"\\n"+get(el,"p").textContent+"\\n"+get(el,"select").value+"　"+get(el,"input").value);
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([lines.join("\\n\\n")],{type:"text/plain;charset=utf-8"}));
 a.download="大屏声音讨论记录.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
};refresh();
</script></body></html>"""
(root/"大屏声音清单.html").write_text(html,encoding="utf8")
(root/"web"/"sound-notes.html").write_text(html.split("<script>")[0].replace('onclick="window.print()"','id="print"') + '<script src="sound-notes.js"></script></body></html>',encoding="utf8")
(root/"web"/"sound-notes.js").write_text(html.split("<script>")[1].split("</script>")[0]+'\ndocument.querySelector("#print").onclick=()=>window.print();\n',encoding="utf8")
print(len(cues), "cues",len(groups), "sections")
