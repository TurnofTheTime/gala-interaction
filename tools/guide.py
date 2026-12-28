"""Assemble the offline guide using screenshots from the disposable browser runs."""

from base64 import b64encode
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def shot(name, caption):
    raw = (ROOT / ".qa" / (name + ".png")).read_bytes()
    image = b64encode(raw).decode("ascii")
    return f'<figure><img src="data:image/png;base64,{image}" alt="{caption}"><figcaption>{caption}</figcaption></figure>'


page = """<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>看见彼此 · 单人控场使用说明</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#faf6ee;color:#30221f;font:16px/1.75 system-ui,'Microsoft YaHei',sans-serif}
main{max-width:890px;margin:auto;padding:0 20px 40px}
header{padding:42px 0 12px;border-bottom:1px solid #dbcfc2}
sup,header b,h2 span{color:#a33122;font-size:13px;letter-spacing:.12em}
h1,h2{line-height:1.4;margin:10px 0}h1{font-size:clamp(30px,6vw,45px);font-family:Georgia,'Songti SC',serif}
h2{font-size:23px}h2 span{display:block;font-weight:500}p{margin:.5em 0 1em}
article{padding:20px 0 8px;border-bottom:1px solid #dbcfc2}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}
a{color:#86321d;text-decoration:none;padding:4px 12px;border:1px solid #ccafa0;border-radius:8px;font-size:14px}
figure{margin:12px 0 16px}img{display:block;width:100%;border-radius:12px}
figcaption,footer{font-size:13px;color:#716058;line-height:1.65;margin-top:9px}footer{padding-top:14px}
details{border:1px solid #e2d6c9;padding:12px 15px;border-radius:12px;margin:14px 0;background:#fffdf9}
summary{font-weight:600;color:#8e3123;cursor:pointer}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;max-width:620px;margin:auto}
.duo{display:grid;grid-template-columns:1fr 2.3fr;align-items:center;gap:18px}
.note{padding:14px 18px;border-left:3px solid #bc5b38;background:#f5e9dc;border-radius:0 10px 10px 0}
@media(max-width:550px){.duo{display:block}.duo figure:first-child{max-width:245px;margin:18px auto}main{padding-inline:16px}
header{padding-top:28px}h2{font-size:21px}nav{gap:6px}a{padding:4px 9px}}
</style></head><body><main>
<header><b>看见彼此　/　年会晚宴　·　彩排版 0.11</b>
<h1>单人控场使用说明</h1>
<p>先确认主屏，再按主持人口令启动。需要中断时，到「当前环节」操作，签到和已公布的中奖记录会保留。</p>
<nav><a href="#prepare">备场</a><a href="#scan">签到码</a><a href="#draw">抽奖与补抽</a><a href="#rain">主屏与红包</a><a href="#finish">散场核对</a></nav>
</header>
<article id="prepare"><h2><span>开场前</span>选好暖场首页，确认来宾画面</h2>
<p>进入彩排模式，点「开启大屏」。把独立窗口放到会场屏幕，保持可见。核对投屏页左下角的屏号，点管理台顶部状态查看主屏回执。只读链接有效期为 6 小时，请在开场前重新打开。若旧主屏离线，新窗口显示为备用屏，先核对屏号再点「设为主屏」。看到活动背景仍需确认管理台显示「主屏已同步」。点「手机预览」后，在右侧填写昵称，或用「一键签到体验」。</p>
""" + shot("presets-1536", "电脑管理台 · 中间是大屏预览，右侧是可实际操作的来宾手机。") + """
<h2>签到迎宾</h2>
<p>点「签到迎宾」就能开始接待。标题下方按先后显示来宾昵称。每人首次签到时出现一次，无需提交祝福。审核通过的祝福在下方横移。迎宾预设里的标题可自填。</p>
""" + shot("opening-welcome","迎宾页合并了开幕标题、签到动态和祝福墙。") + """
<p><a href="签到迎宾-合屏试映.html">离线试映</a>　按 1 模拟一人、按 2 模拟 60 人。空格暂停。</p>
<h2 id="scan"><span>各环节通用</span>随时调出签到码</h2>
<p>点大屏预览下方的「显示签到码」或「隐藏签到码」。直接在预览里拖动码，松手同步到投屏。点「调整签到码」打开九宫格，快速选定位置，拖动滑块可缩放到 70% 至 160%。「恢复右下角」会同时恢复默认大小和置顶。</p>
""" + shot("scan-controller", "九宫格、大小滑块和字幕选项。拖动过程中只有管理员能看到预览。") + """
<p>集中签到时用「签到码置顶」。希望祝福完整经过时选「祝福避让」。选择「字幕在前」后，文字可能盖住码。照片墙的码停在底角、照片数量足够时可与品牌图标交替。拖到其他位置，码会常驻前景。</p>
<p>位置、大小和图层跨场景保存。若某个预设里单独选了开关，切到该预设时优先使用它的设置。切场后仍可以手动显示或隐藏。</p>
<details><summary>查看来宾签到、祝福云和票根</summary>
""" + shot("scan-wall","少于六条祝福时用大字轮播，六条起自动横向飘过。画面只展示审核通过的祝福。") + """
<div class="pair">
""" + shot("invite","扫码后的签到页。") + shot("souvenir","来宾可以在手机上保存票根。") + """
</div></details>
<p>点击左侧项目，大屏会翻到对应画面。照片墙和签到迎宾直接展示。抽奖、红包雨、竞速答题先显示准备页，点开始后才启动。活动进行中切换会要求确认。</p>
<p>在顶部「暖场首页」选择主题背景、照片墙或签到迎宾，点「显示首页」即可切回。休息时让照片或祝福继续轮换。活动组可以在照片墙点「上传暖场照片」，多选后核对缩略图，点「确认并上墙」。开放来宾上传和签到码后，来宾扫码签到、点「分享照片」即可投稿。</p>
<p>在「竞速答题」点「添加一题」，输入题干、至少两个选项，勾选正确答案。改题时点「编辑题目」，展开相应题号即可修改、移动或移除。题库也可以从 Excel 导入。点「保存预设」后生效。</p>
<details><summary>查看抽奖预设管理</summary>
""" + shot("rundown", "可调整每个奖项在本项目中的位置。其他项目不会跟着变化。") + """
</details>
<p>点「待审照片」查看新投稿。待审数自动更新，审核窗口内也能暂停、恢复和结束。未配置照片审核服务时，由管理员确认照片。</p></article>
<article id="draw"><h2><span>抽奖时</span>已公布的人保留，只补剩余名额</h2>
<p>在「幸运抽奖」下方的三轮预设里，点「编辑」填写奖名和人数。可直接点「开始本轮抽奖」，也可以先展示奖品。一起公布时点「同时揭晓」，也可以逐人或按批公布。</p>
<p>开抽时锁定本轮全部合资格来宾。屏上最多轮换 51 张票，没看到自己的票也有机会中奖。中奖票从轨道飞到中央。超过 12 人时每 5 秒换页，请等名单轮播一遍再切走。补抽会先滚动新候选票，揭晓后合并显示前后两批中奖者。</p>
<details><summary>查看三维抽奖和十人同时揭晓的彩排效果</summary>
""" + shot("orbit-running","200 位模拟来宾，四条轨道轮换名单。") + shot("orbit-winners","十人同时揭晓，核对姓名和编号。") + """
</details>
<p>先确认可抽人数和排除人数。人数不足时，原画面会继续显示。开抽后才签到的来宾会收到参与下一轮的提示。</p>
<div class="note">中途喊停时，点「结束当前环节」再选「结束并展示结果」。回到「幸运抽奖」，核对原奖名称和剩余人数后点「重抽剩余名额」。只想让名单再次上屏时，点「领奖名单」里的「名单上屏」。</div>
<div class="duo">
""" + shot("retained-winner", "第一位中奖者在补抽后仍收到领奖提示。") + shot("recap", "同一轮补抽两人后，大屏列出全部三人。") + """
</div>
<p>切回主背景后，来宾已看到的中奖提示会保留到本人点「返回主页」或下一场强互动开始。个人记录仍可查询。</p><p>来宾可以在主页或「我的记录」里保存纪念票根。票根带有编号、昵称和本人第一条通过审核的祝福。没有通过审核的祝福时会用晚宴寄语。保存图片前，来宾可以自主勾选是否附上模拟红包和抽奖结果。票根不能用于兑奖。</p></article>
<article id="rain"><h2><span>听到开抢口令</span>先看主屏状态，再启动倒计时</h2>
<p>主屏离线时，选「取消」等待恢复，或确认仅靠手机继续。备用屏正常也不会把主屏显示成在线。网页回执无法核实场地投影仪或 LED 屏是否实际亮起。</p>
<div class="pair">
""" + shot("operator-phone", "手机管理页 · 主屏已同步") + shot("projection-status", "主屏离线时，顶部与预览区均提示异常。") + """
</div><p><b>还在倒数</b>　点「取消本次开抢」并确认，轮次和预算都保留。</p>
<p><b>已经开抢</b>　临时停顿用「暂停」。若确认结束，按实际领取金额结算。未分配余款由管理员决定是否追加，默认保留。新场次的金额和轮数都留空。</p>
<p>点「调整预算」添加每轮金额，可以只设一轮。全场上限由管理员填写，留空则自动合计。「清空待开轮次」不会清除已经结算的历史对账。</p>
<p>反复测试可点「重置红包雨」，选择是否同时清空金额和轮次。确认后模拟领取和手气榜会被删除，其他项目保留。若复用了余款，核对重置窗口里的可重用计划后再确认。</p>
<div class="pair">
""" + shot("rain-free","空计划可自行添加轮次。") + shot("rain-reset","单独重置红包雨，保留其他活动。") + """
</div><p><a href="手机红包雨试玩.html">试试手机红包雨</a>　<a href="大屏声音清单.html">查看大屏声音清单</a></p>
<p>主持人发令后，点「开始红包雨」。大屏和手机先倒数 5 秒，接着开放 30 秒。模拟额度逐秒释放，开始后可暂停，恢复时的 3 秒不计入开抢时间。结束后，大屏只显示本轮手气榜前十名及其个人金额。总额与余额留在管理台。等第四名亮相后，再请主持人依次公布第三、第二和第一名。人数不足十位时从实际末位开始。</p>
<details><summary>查看倒计时与本轮手气榜</summary>
""" + shot("rain-ready", "开抢前先倒数 5 秒。") + shot("rain-mid", "开抢期间显示剩余秒数，金色指针每秒跳一格，30 秒走一圈。") + shot("rain-top10", "结束后仅展示前十名个人金额。") + """
</details>
<details><summary>查看红包对账示例</summary><div style="max-width:340px;margin:auto">
""" + shot("rain-ledger", "在另一场 20 人彩排中，按编号查看一名来宾的领取记录。") + """
</div></details></article>
<article id="finish"><h2><span>散场前</span>先核对，再导出</h2>
<p>答题前三名若有两人并列第三，实际发四份奖品。后台会提示多备一份，零分来宾的导出名次显示「未上榜」。</p>
<p>点「今晚回顾」查看来宾互动和待处理事项，回顾仅在后台显示。点「领奖名单」核对获奖人。在「红包对账」里检查每轮领取和余款。互动结束后下载完整档案，确认已保存再重置。</p>
<details><summary>查看晚宴总结</summary>
""" + shot("evening", "三人彩排场的后台回顾。") + """
</details></article>
<footer>以上均为隔离测试场截图。截图中的签到码已失效。仅供本机彩排，红包不产生真实转账。真实微信登录、场地设备和外网链路仍需联调。<p><a href="#">回到开头 ↑</a></p></footer>
</main></body></html>"""
(ROOT / "单人控场使用说明.html").write_text(page, encoding="utf-8")
