// This panel is a view of the run sheet. Budget slots follow actual starts.
const reusableScenes = ["wall", "photos", "opening"];
const qrLabels = {inherit:"跟随全场", on:"显示签到码", off:"隐藏签到码"};

function sceneFields(kind, spec = {}) {
  let text = "";
  if (kind === "opening") {
    text = field("title", "开场文字", spec.title, "text", 'maxlength="10" placeholder="同 心 启 幕"') +
      field("finale", "结束文字", spec.finale, "text", 'maxlength="10" placeholder="盛会启幕"');
  } else if (kind === "wall") {
    text = field("title", "迎宾标题", spec.title, "text", `maxlength="14" placeholder="${h(S.config.theme.title)}"`) +
      field("slogan", "迎宾标语", spec.slogan, "text", `maxlength="36" placeholder="${h(S.config.theme.slogan)}"`);
  }
  return text + `<label>本场签到码<select name="qr">${Object.entries(qrLabels).map(([k,v]) =>
    `<option value="${k}" ${k===spec.qr ? "selected" : ""}>${v}</option>`).join("")}</select></label>
    <p>保存不会切换大屏。上场时应用本场设置，离场后恢复全场设置。</p>`;
}
function sceneSummary(k, spec = {}) {
  const qr = spec.qr && spec.qr !== "inherit" ? qrLabels[spec.qr] : "签到码跟随全场";
  if (k === "opening") return `${spec.title || "同心启幕"} → ${spec.finale || "盛会启幕"} · 7 秒 · ${qr}`;
  if (k === "wall") return [spec.title || S.config.theme.title, spec.slogan || S.config.theme.slogan, qr].filter(Boolean).join(" · ");
  return qr + " · " + (S.uploads ? "来宾可上传" : "上传已关闭");
}
function presetCard({index, title, detail, state, active, done, next, actions, note=""}) {
  const style = active ? "on" : done ? "done" : next ? "next" : "";
  return `<section class="preset-card ${style}">
    <div class="preset-meta"><span>第 ${index+1} 轮</span><span>${state}</span></div>
    <div class="preset-info"><strong>${h(title)}</strong><small>${h(detail)}</small>
      ${note ? `<small class="preset-note">${h(note)}</small>` : ""}</div>
    <div class="preset-actions">${actions}</div></section>`;
}
function rainPresets(rounds) {
  const playing = L.kind === "rain" && busy();
  const next = rounds.find(x=>!S.played.includes(x.id));
  return S.config.rain.plan.slice(S.rounds).map((amount, i) => {
    const index=S.rounds+i;
    const current = index === S.rounds, active = current && playing;
    const state = active ? "进行中" : !demo ? "未开放发放" : current ? "下一轮" : "按顺序开抢";
    const detail = (current && next?.label ? next.label + " · " : "") + "准备 5 秒 · 开抢 30 秒";
    const edit = !playing ? btn("改预算","presetEdit","",index) : "";
    const start = demo && current && !playing ? btn("开始本轮","presetStart","go",index) : "";
    return presetCard({index, title:"¥" + money(amount), detail, state, active, next:current,
      actions: edit+start});
  });
}
function lineupPresets(rounds) {
  const k = chosen, reusable = reusableScenes.includes(k);
  const fixed = k==="draw" && (S.redraw || L.kind==="intro");
  const first = fixed ? null : rounds.find(x=>!S.played.includes(x.id) && !(busy() && L.step===x.id));
  return rounds.map((x,index) => {
    const id = x.id, spec = x.spec || S.config[k];
    const used = S.played.includes(id), done = used && !reusable;
    const intro = k==="draw" && L.kind==="intro" && L.step===id;
    const pending = k==="draw" && S.redraw?.step===id;
    const active = !intro && L.step===id && (busy() || L.phase==="idle");
    const next = !active && !done && (intro || pending || x===first || (reusable && !first && index===0));
    const locked = lockedEntry(x);
    const check = k!=="draw" ? null : pending || intro ? S.drawCheck : S.drawChecks[id] || (!fixed ? S.drawCheck : null);
    const state = active ? (held() ? "已暂停" : busy() ? "进行中" : "展示中") :
      pending ? "待补抽" : intro ? "奖品已上屏" : done ? "已结束" :
      check && !check.ready ? "人数不足" : used ? "可重播" : "待开始";
    const title = intro ? L.name : pending ? S.redraw.name : cueName(x);
    let detail = cueDescription(x);
    let note = "";
    if (k==="draw") {
      const count = pending ? S.redraw.left : spec.count;
      const mode = count>1 && spec.batch>=count ? "同时揭晓" : revealSummary(count,spec.batch);
      detail = `${pending ? "待补 " : ""}${count} 人 · ${mode}`;
      if (check && !done && !active) detail += ` · 可抽 ${check.eligible} 人`;
      if (active) detail += ` · 已公布 ${L.shown.length} 人`;
      note = x.label;
    }
    let controls = locked ? "" : btn("编辑","presetEdit","",id);
    if (done) controls = btn("查看领奖名单","prizeBook","plain");
    else if (!active || (reusable && !busy())) {
      const blocked = k==="draw" && (
        (busy() && L.kind==="draw") || (S.redraw && !pending) ||
        (L.kind==="intro" && !intro) || (check && !check.ready)
      );
      if (check && !check.ready) {
        controls += `<small>还差 ${check.required - check.eligible} 人</small>`;
      } else if (!blocked) {
        if (k==="draw" && !intro && !pending) controls += btn("展示奖品","presetIntro","",id);
        const text = pending ? "补抽 "+S.redraw.left+" 人" : active ? "重新展示" : used ? "再次上场" :
          k==="draw" ? "开始本轮抽奖" : k==="quiz" ? "开始本轮答题" : "开始本轮";
        controls += btn(text,"presetStart",next?"go":"alternate",id);
      }
    }
    return presetCard({index, title, detail, state, active:active || intro, done, next, actions:controls, note});
  });
}
function renderPresets() {
  const k = chosen;
  $("#presets").hidden = !S.config.order.includes(k);
  if ($("#presets").hidden) return;
  const rounds = S.lineup.filter(x=>x.kind===k);
  const cards = k==="rain" ? rainPresets(rounds) : lineupPresets(rounds);
  const add = k==="rain" ? (busy() && L.kind==="rain" ? "" : btn(cards.length?"编辑预算":"＋ 配置金额","edit","","rain")) : btn("＋ 新增一轮","presetAdd");
  let notice = "";
  if (k==="draw") {
    if (S.redraw) notice = "先处理「"+S.redraw.name+"」的剩余名额，再开始下一奖。";
    else if (L.kind==="intro") notice = "正在展示「"+L.name+"」。如需换奖，请先返回抽奖准备页。";
    else if (busy() && L.kind==="draw") notice = "本轮结束后可继续开抽，其他轮次可提前编辑。";
  }
  replace($("#presets"), `<div class="preset-head">
    <h3>${icon(k)}${labels[k]}${k==="rain"?"计划":"预设"} <small>${k==="rain"?"未结算":"共"} ${cards.length} 轮</small></h3>
    <div>${k!=="rain" && cards.length>1 ? btn("管理预设","manageRounds","plain") : ""}${add}</div></div>
    ${notice ? `<p class="preset-notice">${h(notice)}</p>` : ""}
    <div class="preset-list" data-kind="${k}">${cards.join("") || (k==="rain" ? '<p style="grid-column:1/-1">还没有待开的红包。点「配置金额」，按需要添加轮次。</p>' : "<p>暂无预设，点「新增一轮」准备第一轮。</p>")}</div>`);
}
function panelEntry(id) {
  const entry = currentEntry(id);
  if (entry.kind!==chosen || lockedEntry(entry))
    throw Error("本轮状态已更新，请核对后再操作");
  return entry;
}
function editPreset(slot) {
  lineupBaseline = JSON.stringify(S.lineup);
  edit(slot.kind,slot);
}
Object.assign(actions, {
  showPresets:()=>$("#presets").scrollIntoView({block:"nearest"}),
  presetAdd:()=>editPreset(newEntry(chosen)),
  presetEdit:id=>{
    if (chosen!=="rain") return editPreset(panelEntry(id));
    editRain();
    $("#rain-form input[name=r"+Number(id)+"]")?.focus();
  },
  presetIntro:id=>routeActivity("cut","intro",panelEntry(id).id),
  presetStart:id=>{
    if (chosen==="rain") {
      if (!demo || +id!==S.rounds || (L.kind==="rain" && busy())) throw Error("请核对当前红包轮次");
      return routeActivity("start","rain",S.lineup.find(x=>x.kind==="rain" && !S.played.includes(x.id))?.id);
    }
    const x = currentEntry(id);
    if (x.kind!==chosen) throw Error("请选择当前环节");
    if (chosen==="draw" && ((S.redraw && S.redraw.step!==id) || (L.kind==="intro" && L.step!==id)))
      throw Error("请先处理当前奖项");
    return routeActivity(["wall","photos"].includes(x.kind)?"cut":"start",x.kind,x.id);
  },
});
