// Per-module presets share the original storage format. There is no required running order.
let editingCue = null, lineupBaseline = "";
function cueName(cue) {
  const spec = cue.spec || S.config[cue.kind];
  if (cue.kind === "draw") return spec.name;
  if (cue.kind === "quiz") return spec.title;
  if (cue.kind === "rain") return "红包雨";
  return cue.label || labels[cue.kind];
}
function revealSummary(count, batch) {
  if (count === 1) return "单人揭晓";
  if (batch >= count) return count + " 人同时揭晓";
  if (batch === 1) return "逐人揭晓";
  return "分 " + Math.ceil(count / batch) + " 批，每批 " + batch + " 人" +
    (count % batch ? "，末批 " + (count % batch) + " 人" : "");
}
function cueDescription(cue) {
  const c = cue.spec || S.config[cue.kind];
  const label = cue.label && cue.label !== cueName(cue) ? " · " + cue.label : "";
  if (cue.kind==="draw") return (c.batch < c.count ? c.count + " 个名额 · " : "") + revealSummary(c.count,c.batch) + label;
  if (cue.kind==="quiz") return c.questions.length + " 题 · " + c.prize + label;
  return reusableScenes.includes(cue.kind) ? sceneSummary(cue.kind,cue.spec) : labels[cue.kind];
}
function readyPreset(kind) {
  return S.lineup.find(x=>x.kind===kind && !S.played.includes(x.id) && (!busy() || x.id!==L.step));
}
function drawDesk(begin) {
  const p=S.redraw, intro=L.kind==="intro";
  const slot = !p && !intro && readyPreset("draw");
  const d = slot?.spec ? {...slot.spec,...S.drawChecks[slot.id]} : S.drawCheck;
  if (busy() && L.kind==="draw") {
    return `<p>${h(L.name)}</p><div class="stat">${L.shown.length} <small>人已公布</small></div><p>补抽保留此前已公布的名单。</p>${btn("查看预设","showPresets")}`;
  }
  const text=`<p><b>${h(d.name)}</b>　·　${d.required} 个名额</p>
    <div class="pool-check ${d.ready?"ready":"short"}">可抽 ${d.eligible} 人 / 已签到 ${S.count} 人
    <small>范围外 ${d.outside} · 已排除 ${d.excluded} · 已中奖排除 ${d.won}</small>
    ${d.ready?"":`<b>还差 ${d.required-d.eligible} 人，请调整名单或等待签到。</b>`}</div>`;
  if (p) return text + `<p>已公布 ${p.shown.length} 人，待补 ${p.left} 人</p>` +
    btn("调整补抽范围","redrawPool")+btn("取消剩余名额","dropRedraw","danger")+
    begin("展示奖品","cut","","intro")+begin("重抽剩余名额","start","primary","draw");
  if (intro) return text+btn("返回抽奖准备页","choose","","draw")+begin("开始抽奖","start","primary","draw");
  const manual = btn("临时奖项设置","edit","","draw") + btn("展示临时奖品","cut","","intro") +
    begin("临时开抽","start","","draw");
  if (!slot) return "<p>预设已用完，可新增一轮或临时加抽。</p>"+btn("＋ 新增一轮","presetAdd","primary")+text+manual;
  return text + `<p>${d.duration} 秒后 · ${revealSummary(d.required,d.batch)}</p>` +
    btn("编辑奖项","presetEdit","",slot.id)+btn("展示奖品","presetIntro","",slot.id)+
    (d.ready ? btn("开始抽取"+h(d.name),"presetStart","primary",slot.id) : "") +
    `<details class="extra-draw"><summary>临时加抽 · ${h(S.config.draw.name)}（${S.config.draw.count} 人）</summary>${manual}</details>`;
}
function lockedEntry(x) {
  return (S.played.includes(x.id) && !reusableScenes.includes(x.kind)) ||
    (x.id===L.step && (busy() || L.kind==="intro")) || x.id===S.redraw?.step;
}
function manageRounds() {
  lineupBaseline=JSON.stringify(S.lineup);
  const items=S.lineup.filter(x=>x.kind===chosen);
  const rows=items.map((x,i)=>{
    const controls=lockedEntry(x) ? "<small>已锁定</small>" : [
      i>0 && !lockedEntry(items[i-1]) ? btn("上移","cueUp","",x.id):"",
      i+1<items.length && !lockedEntry(items[i+1]) ? btn("下移","cueDown","",x.id):"",
      items.length>1 ? btn("移除","cueRemove","plain",x.id):""
    ].join("");
    return `<div class="cue-item"><div class="cue-order">${i+1}</div><div><b>${h(cueName(x))}</b><p>${h(cueDescription(x))}</p></div><div class="cue-buttons">${controls}</div></div>`;
  }).join("");
  modal(labels[chosen]+" · 管理预设",`<div id="program-items">${rows}</div>`);
}
function currentEntry(id) {
  const x=S.lineup.find(x=>x.id===id);
  if (!x || (S.played.includes(id) && !reusableScenes.includes(x.kind))) throw Error("本轮已经执行或变动，请重新选择");
  return x;
}
async function storeLineup(list, organize=false) {
  if(lineupBaseline!==JSON.stringify(S.lineup)) throw Error("预设已被修改，请重新打开后再编辑");
  const scroll=$("#program-items",dialog)?.scrollTop || 0;
  await send("save",{key:"lineup",value:list},"预设已保存");
  if (!organize) return dialog.close();
  manageRounds();
  $("#program-items",dialog).scrollTop=scroll;
}
function moveCue(id,offset){
  const x=panelEntry(id), list=S.lineup.slice(), items=list.filter(item=>item.kind===x.kind);
  const other=items[items.indexOf(x)+offset];
  if (!other || lockedEntry(other)) return;
  const a=list.indexOf(x), b=list.indexOf(other);
  [list[a],list[b]]=[list[b],list[a]];
  return storeLineup(list,true);
}
function saveCueSpec(slot,spec,label) {
  const entry={id:slot.id,kind:slot.kind,label:label||"",spec};
  const list = S.lineup.slice();
  if (slot.fresh) list.push(entry);
  else {
    panelEntry(entry.id);
    list[list.findIndex(x=>x.id===slot.id)] = entry;
  }
  return storeLineup(list);
}
function newEntry(kind) {
  return {id:"cue-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,8),kind,label:"",fresh:true};
}
function prizeBook(){
  const rows=S.prizeBook.map(x=>`<section class="book-item"><div><b>${h(x.name)}</b><span>${x.winners.length} 人领奖</span></div>
    ${x.prize?`<p>${h(x.prize)} · 前 ${x.places} 名${x.extra?`<strong>　并列，多备 ${x.extra} 份</strong>`:""}</p>`:""}
    <div class="winner-tags">${x.winners.map(w=>`<span>${w.rank?"第 "+w.rank+" 名 · ":""}${pad(w.id)}　${h(w.name)}</span>`).join("")}</div>
    ${x.winners.length?btn("名单上屏","recallWinners","lit",x.id):"<small>本轮没有正分获奖者</small>"}</section>`).join("");
  modal("领奖名单",`<p>按结束时间倒序排列。补抽计入原奖项，回放名单不会重新开奖。</p>${rows||"<p>暂无已公布名单</p>"}`);
}
function eveningSummary(){
  const approved = kind => S.posts.filter(x=>x.kind===kind && x.status==="approved");
  const photos = approved("photo"), wishes = approved("wish");
  const winners = new Set(S.prizeBook.flatMap(x=>x.winners.map(w=>w.id)));
  const byGuests = photos.filter(x=>x.who);
  const stories = [];
  if (wishes.length) stories.push(`${new Set(wishes.map(x=>x.who)).size} 位来宾送来了 ${wishes.length} 条祝福`);
  if (photos.length) stories.push(`照片墙收到了 ${photos.length} 张照片，其中 ${byGuests.length} 张来自来宾`);
  if (winners.size) stories.push(`抽奖和答题共有 ${winners.size} 位来宾获奖`);
  if (S.rounds) stories.push(`红包雨完成了 ${S.rounds} 轮`);
  const follow = [];
  const pending = S.posts.filter(x=>x.status==="pending").length;
  if(pending) follow.push(pending+" 条投稿待审核");
  if(S.redraw) follow.push(h(S.redraw.name)+" 还有 "+S.redraw.left+" 人待补抽");
  modal("今晚的回顾",`<section class="evening-note">
    <h3>${S.count ? "今晚，"+S.count+" 位来宾相聚在这里" : "等待第一位来宾签到"}</h3>
    ${stories.length ? "<p>"+stories.join("。")+"。</p>" : ""}
    ${wishes.length ? `<blockquote>“${h(wishes[0].body)}”<small>来自 ${h(wishes[0].name)} 的祝福</small></blockquote>` : ""}
    ${follow.length ? "<p>"+follow.join("，")+"。</p>" : ""}
    <div class="row">${btn("领奖名单","prizeBook")}${btn("红包对账","openLedger")}</div>
    ${busy()?"<p>环节结束后可以下载完整档案。</p>":btn("下载完整档案","export","primary")}
    <small>仅管理员可见</small></section>`);
}
Object.assign(actions,{
  manageRounds,prizeBook,eveningSummary,openLedger:()=>rainLedger(),
  cueUp:id=>moveCue(id,-1),cueDown:id=>moveCue(id,1),
  cueRemove:id=>{
    const x=panelEntry(id);
    if(confirm("移除「"+cueName(x)+"」这份预设？"))return storeLineup(S.lineup.filter(x=>x.id!==id),true);
  },
  recallWinners:async id=>{
    if(busy())return toast("请先结束当前环节");
    if(!confirm("将这份已公布的领奖名单投到大屏？"))return;
    await send("recall",{id});dialog.close();
  },
  dropRedraw:async()=>{
    if(!S.redraw || !confirm("确认取消剩余 "+S.redraw.left+" 个未公布名额？已公布的中奖者仍然有效。"))return;
    await send("closeRedraw",{confirm:true},"剩余名额已取消");
  },
  redrawPool:()=>{
    const d=S.redraw;
    modal("调整补抽范围",`<form data-act="savePool"><p>奖项 ${h(d.name)} · 已公布 ${d.shown.length} 人 · 待补 ${d.left} 人</p>${field("only","指定编号，逗号分隔。留空沿用开轮名单",d.override||"")}${field("exclude","排除编号",d.spec?.exclude||"")}<p>已公布者不会再次入池。不会修改下一奖的配置。</p><button class="primary">确认调整</button></form>`);
  },
  savePool:async(_,form)=>{
    await send("adjustPool",{...Object.fromEntries(new FormData(form)),confirm:true},"补抽范围已更新");dialog.close();
  },
});
