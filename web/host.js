const glyphs = {
  wall: "M3 4h18v13H9l-5 4v-4H3z M7 9h10 M7 12h6",
  opening: "M5 3l15 9-15 9z",
  rain: "M5 2h14v20H5z M5 8q7 6 14 0 M10 11v3h4v-3",
  photos: "M3 4H21V20H3z M3 16l5-5 4 4 4-6 5 7 M8 8h1",
  draw: "M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8Q3 8 6 4T12 8Q21 8 18 4T12 8",
  quiz: "M4 21V12H8V21z M10 21V4H14V21z M16 21V9h4v12z",
  gear: "M4 6h16M4 12h16M4 18h16 M7 4v4M16 10v4M10 16v4",
  phone: "M6 2h12v20H6z M10 18h4 M10 5h4",
  screen: "M2 4h20v13H2z M12 17v4 M8 21h8",
  users: "M5 21v-2a7 6 0 0 1 14 0v2 M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  home: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
};
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphs[k]}" /></svg>`;
const brand = `<div class="brand"><svg viewBox="0 0 36 36" aria-hidden="true">
  <circle cx="17" cy="17" r="14"/><path d="M17 31H34"/>
  <circle cx="17" cy="10" r="3.1"/><circle cx="17" cy="24" r="3.1"/>
  <circle cx="10" cy="17" r="3.1"/><circle cx="24" cy="17" r="3.1"/>
  </svg><div><b>看见彼此</b><small>年会互动台</small></div></div>`;
let chosen = "",
  filter = "all",
  loginMode = env,
  quizDraft = [],
  openedKey,
  uploaded = {},
  picked = {},
  material = null;
const rehearsalOnly = document.documentElement.hasAttribute("data-rehearsal-only");
const internalRehearsal = rehearsalOnly && location.origin === "http://127.0.0.1:18899";
function login() {
  dialog.close();
  const resetDone = history.state?.factoryReset === true;
  if (resetDone) history.replaceState(null, "", location.href);
  if (rehearsalOnly) loginMode = "rehearsal";
  app.innerHTML = `<section class="signin"><div class="host-entry">
    <div class="host-poster"><span>开心老爸 · 喜乐娃教育</span><strong>看见彼此</strong><em>New Year 2027</em></div>
    <form id="login" data-act="login"><h1>登录控制台</h1>
      <p>${internalRehearsal ? "服务器内部彩排 · 0.12" : "年会晚宴 · 管理员入口"}</p>
      ${resetDone ? '<p class="reset-done" role="status">已恢复初始设置。请重新登录并重新开启大屏，来宾需重新扫码签到。</p>' : ""}
      <div class="modes">${btn("彩排模式", "mode", "", "rehearsal")}${rehearsalOnly ? "<small>云端测试 · 仅模拟</small>" : btn("正式模式", "mode", "", "live")}</div>
      <label>管理员账号<input name="user" autocomplete="username" required value="admin"></label>
      <label>密码<input name="password" type="password" autocomplete="current-password" required placeholder="输入管理员密码"></label>
      <button class="primary">进入控制台　→</button><small>${internalRehearsal ? "公网未开放 · 来宾操作请用手机预览" : "登录有效期 12 小时　·　电脑与手机可同时登录"}</small>
    </form></div></section>`;
  selectLoginMode(loginMode);
}
function selectLoginMode(value) {
  loginMode = value;
  for (const button of all("#login .modes button")) {
    const selected = button.dataset.v === value;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
}
// Live controls follow the server's current round even when another item is selected.
let requestedSwitch = null;
function liveControls() {
  const bar = $("#current-controls");
  const active = busy();
  const visible = active || S.auto || !["home","standby"].includes(L.kind);
  bar.hidden = !visible;
  if (!visible) return;
  const status = L.pause ? "已暂停" : L.resume ? "即将恢复" :
    L.phase === "result" ? "本题已结束，等待下一题" : states[L.phase];
  const detail = L.kind === "quiz" ? " · 第 " + (L.index + 1) + " / " + L.total + " 题" :
    L.kind === "rain" ? " · 第 " + L.number + " 轮" : "";
  const extra = L.awardCount-L.places;
  const prizes = L.kind==="quiz" && L.phase==="done" && !L.aborted ?
    "　·　"+L.awardCount+" 人获奖"+(extra>0 ? "，并列需多备 "+extra+" 份" : "") : "";
  const canPause = active || ["photos","wall"].includes(L.kind);
  const pause = canPause && !L.resume ? btn(L.pause ? "恢复" : "暂停", "simple", "", L.pause ? "resume" : "pause") : "";
  const next = !held() && L.phase === "result" ? btn("下一题", "simple", "lit", "next") : "";
  const finish = active ? btn(L.kind==="rain" && L.phase==="count" ? "取消本次开抢" : "结束当前环节", "end", "finish-round") :
    btn(S.auto ? "结束演示" : "回到首页", "cut", "", "landing");
  replace(bar, `<div class="round-label"><strong>${S.auto?"自动演示 · ":"当前 · "}${labels[L.kind]}${detail}</strong>
    <span>${status}${prizes} ${L.due && !L.pause ? countdown() : ""}</span></div>
    <div class="round-actions">${pause}${next}${finish}</div>`);
}
function switchPage(kind) {
  const scene = ["wall","photos"].includes(kind) ? S.lineup.find(x=>x.kind===kind) : null;
  return routeActivity("cut",kind,scene?.id);
}
async function routeActivity(target, kind, step) {
  // Give the newly opened page a paint before warning about a missing screen.
  if (target==="start" && screenCondition(primaryScreen()).state==="wait") {
    const rev=S.rev;
    for (let n=0; n<5 && screenCondition(primaryScreen()).state==="wait"; n++) {
      await new Promise(resolve=>setTimeout(resolve,120));
      await refresh();
      if (!S || S.rev!==rev) return toast("现场状态已更新，请重新核对");
    }
  }
  if (!guardProjection(target, kind)) return;
  const redo = target==="start" && kind==="draw" && !!S.redraw;
  if (!busy()) {
    if (target==="start" && kind==="draw" && L.kind==="intro") {
      if (step && step!==L.step) return toast("请核对台上的奖项");
      step=L.step;
    }
    if (kind==="intro" && L.kind==="intro" && !step && !S.redraw &&
        !confirm("将台上的「"+L.name+"」切换为备用奖项「"+S.config.draw.name+"」？")) return;
    return send(target, {kind, redo, step});
  }
  const current = labels[L.kind];
  const destination = target==="auto" ? "自动演示" : labels[kind];
  const description = {
    quiz:"保留已完成题目的成绩，本轮不自动颁奖。",
    rain:L.phase==="count"?"仍在倒计时，取消后保留轮次和完整预算。":"本轮将按实际领取结算，余款计入未分配金额。",
    draw:"保留已公布的中奖者，未公布的名额留待重抽。",
    opening:"停止播放开幕画面。",
  }[L.kind];
  const home = target==="cut" && ["home","landing"].includes(kind);
  const action = home ? "结束并回到首页" : "结束并"+(target==="cut"?"切到":"开始")+destination;
  requestedSwitch = { target, kind, step, run:L.id, rev:S.rev, confirm:true };
  modal("结束「"+current+"」？",
    `<div class="switch-note"><p>${description} 签到和投稿不会清除。</p>
    <p>${S.auto?"当前自动演示会停止。":""}确认后${home?"大屏回到首页，手机保留已展示的个人结果。":"将直接进入「"+destination+"」。"}</p></div>
    <div class="switch-actions">${btn("取消","close")}${home && L.phase!=="count" && ["rain","draw"].includes(L.kind) ? btn("结束并展示结果","keepResult") : ""}${btn(action,"confirmTransition","primary")}</div>`);
}
async function finishAndSwitch(keepResult) {
  const request = requestedSwitch;
  if(!request || !busy() || L.id!==request.run || S.rev!==request.rev) {
    dialog.close();
    toast("场上状态已变化，请重新核对当前环节");
    return;
  }
  // Include the version visible when confirmation opened, never a newer round.
  try {
    await send(keepResult?"end":"transition",request);
    dialog.close();
    toast(keepResult?"已结束，保留结果画面":request.kind==="landing"?"已结束，回到首页":"已切换环节");
  } catch (error) {
    dialog.close();
    throw error;
  }
}

// The old seven-second opening remains readable in saved shows.
function operatorMenu() { return S.config.order.filter(k => k !== "opening"); }
function packBlocker() {
  if (!demo || !S?.testPack) return "仅彩排场可以切换测试数据";
  if (S.auto) return "请先点击「接管演示」，再结束当前环节";
  if (L.pause || L.resume) return "请先恢复暂停的画面";
  if (busy()) return "请先结束当前环节，再切换测试数据";
  return "";
}
function canSyncRehearsal() {
  return !demo && !!S?.source && !S.testPack?.active;
}
function hostTools() {
  const archive = btn("下载档案", "export");
  if (!demo) {
    const sync = canSyncRehearsal();
    return `<div><h3>正式场</h3><small>${sync ? "正式数据独立保存" : "彩排配置暂不可同步"}</small></div>
      <div class="row">${sync ? btn("同步彩排配置", "compare") : ""}${btn("恢复配置", "compare", "", "backup")}${archive}</div>`;
  }
  const pack = S.testPack;
  const hint = packBlocker();
  const summary = pack?.active
    ? "原彩排已暂存。退出后恢复原彩排，本次测试的更改会清除。"
    : pack ? `${h(pack.people)} 位模拟来宾 · ${h(pack.wishes)} 条祝福 · ${h(pack.photos)} 张照片。切入后播放签到祝福，原彩排会保留。` : "";
  return `<div><h3>彩排工具</h3><small>虚拟来宾与真机可同时参与</small></div>
    <div class="row">${btn("＋ 虚拟来宾", "seed")}${btn(S.auto ? "接管演示" : "自动演示", "simple", S.auto ? "lit" : "", S.auto ? "manual" : "auto")}
      ${busy() ? btn("模拟参与", "simple", "", "bots") : ""}${pack?.active ? "" : btn("重置彩排", "reset", "plain")}${archive}</div>
    ${pack ? `<section class="pack-controls" aria-label="测试数据">
      <div><b>${pack.active ? "测试数据使用中" : "独立测试"}</b><small>${summary}</small>
        ${hint ? `<small class="pack-hint">${hint}</small>` : ""}</div>
      ${pack.active ? btn("退出测试数据", "leaveTestPack") : btn("使用测试数据", "useTestPack")}
    </section>` : ""}`;
}
function leaveTestPack() {
  const hint = packBlocker();
  if (hint) return toast(hint);
  if (!S.testPack.active) return toast("已恢复原彩排");
  modal("退出测试数据", `
    <p>退出后将恢复进入测试前的彩排。本次测试中的签到、投稿、中奖记录、红包账本和设置变更都会清除。需要保留测试记录时，请先下载档案。</p>
    <div class="switch-actions">${btn("下载档案", "export")}${btn("取消", "close")}${btn("确认退出", "confirmLeaveTestPack", "danger", S.rev)}</div>`);
}
async function switchTestPack(leave, rev) {
  const hint = packBlocker();
  if (hint || leave !== S?.testPack?.active || (leave && String(S.rev) !== rev)) {
    if (leave) dialog.close();
    return toast(hint || "彩排状态已变化，请核对后重试");
  }
  if (leave) dialog.close();
  if (leave) await send("leaveTestPack", { confirm: true }, "已退出测试数据，原彩排已恢复");
  else await send("useTestPack", {}, "已切换到测试数据，原彩排已暂存");
}
function hostRender() {
  const onAir = L.module || (L.kind==="intro" ? "draw" : L.kind);
  if (S.config.order.includes(onAir)) chosen=onAir;
  else if (!chosen || L.kind==="recap") chosen="home";
  if (!$("#monitor")) {
    app.innerHTML = `<header>${brand}<div id="hoststatus"></div><nav>${btn(icon("gear") + " 设置", "settings")}${btn(icon("screen") + " 开启大屏 ↗", "screen", "primary")}${btn("退出", "logout", "plain")}</nav></header>
 <div class="console"><aside><h3>点击切换大屏</h3><div id="queue" role="group" aria-label="切换大屏项目"></div><div class="asidefoot">${btn(icon("users") + " 来宾与投稿", "people")}${btn(icon("gear") + " 活动配置", "settings")}${btn("↓　导出档案", "export")}</div></aside>
 <div class="workspace"><div class="split"><div><h1>现场总览</h1></div><div class="counts-row"><div id="counts"></div>${demo ? btn(icon("phone")+" 手机预览", "previewToggle", "preview-toggle") : ""}</div></div>
 <div id="auto-error" role="alert" hidden></div>
 <section id="current-controls" aria-label="当前环节控制" hidden></section>
 <div id="show-tools"></div>
 <div class="workrow"><article id="monitor"><div class="split"><h3 id="monitor-title"></h3><span id="nowshow"></span></div>${stageHTML}<div class="bar" id="bar"></div></article>
 <article class="desk"><div id="desk"></div></article></div>
 <article id="presets" aria-label="当前项目预设"></article>
 <article id="tools"></article><div id="recent"></div></div>${demo?previewMarkup():""}</div>`;
    if (demo) mountPreview();
  }
  const eventTitle = $("header .brand b");
  if (eventTitle.textContent !== S.config.theme.title) eventTitle.textContent = S.config.theme.title;
  replace(
    $("#hoststatus"), badge() + projectionStatus(),
  );
  replace($("#monitor-title"), projectionMonitor());
  replace(
    $("#counts"),
    `${demo && S.testPack?.active ? '<span class="badge pack-active">测试数据</span> ' : ""}<strong>${S.count}</strong> 人已签到　 <b>${S.posts.filter((x) => x.status === "approved" && x.kind === "wish").length}</b> 条祝福 ${moderationSummary()}`,
  );
  replace(
    $("#queue"),
    operatorMenu()
      .map(k =>
        btn(
          `${icon(k)}<span>${labels[k]}</span><small>${onAir === k ? "上屏" : S.config.landing===k ? "首页" : ""}</small>`,
          "choose",
          [chosen === k ? "selected" : "", onAir === k ? "on-air" : ""].join(" ").trim(),
          k,
        ),
      )
      .join(""),
  );
  const warning = $("#auto-error");
  warning.hidden = !S.autoError;
  if (S.autoError) replace(warning, "自动演示已停止　·　" + h(S.autoError) + "。请调整后重新启动，或手动选择环节。");
  replace($("#nowshow"), labels[onAir] + "　·　" + (L.kind==="standby" ? "准备中" : held() ? "已暂停" : states[L.phase]));
  paintStage();
  replace(
    $("#bar"),
    btn("主背景", "cut", "", "home") +
      btn(S.qr ? "隐藏签到码" : "显示签到码", "toggle", S.qr ? "lit" : "", "qr") +
      '<button type="button" id="qr-edit" aria-controls="qr-panel">调整签到码</button>' +
      btn(internalRehearsal ? "本机来宾 ↗" : "来宾入口 ↗", "enter") +
      btn("大屏链接", "link"),
  );
  window.refreshScanControls?.();
  liveControls();
  replace($("#show-tools"), `<div class="landing-picker">${icon("home")}<label>暖场首页
      <select id="landing" aria-label="选择暖场首页">${["home","photos","wall"].map(k=>`<option value="${k}" ${k===S.config.landing?"selected":""}>${labels[k]}</option>`).join("")}</select></label>
      ${btn("显示首页","cut","","landing")}</div>
    ${internalRehearsal ? "<small>仅限本机 · 扫码需开通外网，请用手机预览</small>" : ""}
    <div>${btn("领奖名单","prizeBook")}${btn("今晚回顾","eveningSummary")}</div>`);
  renderPresets();
  refreshPeople();
  refreshRainLedger();
  const sameRound = busy() && chosen === L.kind;
  const onWall = chosen === L.kind && ["wall", "photos"].includes(chosen);
  const begin = (...args) => sameRound ? "" : btn(...args);
  let prompt = "", guidance = "";
  switch (chosen) {
    case "wall": {
      const wishes = S.posts.filter(x => x.kind==="wish" && x.status==="approved");
      prompt = `<div class="stat">${wishes.length} <small>条祝福已上墙</small></div>
        <p>签到后，来宾昵称会在标题下方亮相。祝福通过审核后自动飘上大屏。</p>
        ${btn("查看祝福","people","","wish")}${btn("重新展示","choose","","wall")}`;
      break;
    }
    case "photos": {
      const photos = S.posts.filter(x=>x.kind==="photo");
      const shown = photos.filter(x=>x.status==="approved");
      prompt = `<div class="stat">${shown.length} <small>张照片正在轮换</small></div>
        <p>活动组 ${shown.filter(x=>!x.who).length} 张　来宾 ${shown.filter(x=>x.who).length} 张</p>
        <label class="pick warm-pick">＋ 上传暖场照片<input type="file" id="warm-photos" multiple accept="image/*"></label>
        ${btn("来宾上传　" + (S.uploads ? "已开放" : "已关闭"), "toggle", S.uploads ? "lit" : "", "uploads")}
        ${btn("照片审核", "people", "", "photo")}`;
      guidance = !S.uploads ? "可先上传活动组照片，准备好后再开放来宾上传。" :
        S.qr ? "来宾扫码签到后，点「分享照片」即可投稿。" : "来宾上传已开放。开启签到码，方便新来宾加入。";
      break;
    }
    case "draw":
      prompt = drawDesk(begin);
      break;
    case "rain":
      prompt = rainDesk(begin);
      break;
    case "quiz": {
      const slot = readyPreset("quiz"), spec = slot?.spec || S.config.quiz;
      if (sameRound) prompt = `<p>${h(L.title)}</p><div class="stat">${L.index+1} / ${L.total} <small>题</small></div>`;
      else if (slot) prompt = `<p>${h(spec.title)}</p><div class="stat">${spec.questions.length} <small>题　每题 15 秒</small></div>
        ${btn("编辑题目","presetEdit","",slot.id)}${btn("＋ 添加一题","addQuestion","",slot.id)}
        ${begin("开始答题","start","primary","quiz")}`;
      else prompt = btn("＋ 新建题库","presetAdd","primary");
      break;
    }
    case "opening": {
      const slot=S.lineup.find(x=>x.kind==="opening");
      prompt = `<p>${h(sceneSummary("opening",slot?.spec))}</p>` +
        (!sameRound && slot ? btn("修改开幕文字","presetEdit","",slot.id) : "") +
        begin("启动开幕", "start", "primary", "opening");
      break;
    }
    default:
      prompt = `<p>选左侧项目即可切换大屏。也可以先用照片和祝福欢迎来宾。</p>
        ${btn("签到迎宾","choose","","wall")}${btn("照片墙","cut","","photos")}${btn("设置主背景","edit","","theme")}`;
  }
  if (sameRound) guidance="可在顶部暂停或结束本轮。";
  else if (onWall && S.config.landing!==chosen) prompt+=btn("设为暖场首页","setLanding","",chosen);
  const status = sameRound || onWall ? "正在大屏展示" : L.kind==="standby" ? "准备中" : chosen==="home" ? "欢迎来宾" : "项目设置";
  replace($("#desk"), `<div class="kicker">${status}</div><h2>${icon(chosen)} ${labels[chosen]}</h2>
    <div class="optionset">${prompt}</div>${guidance ? `<small>${guidance}</small>` : ""}`);
  replace($("#tools"), hostTools());
  replace(
    $("#recent"),
    `<article><div class="split"><h3>最近投稿</h3>${btn("查看全部 →", "people", "plain")}</div>${
      S.posts
        .slice(0, 4)
        .map(
          (x) =>
            `<div class="post"><b>${h(x.name)}</b><span>${x.kind === "wish" ? h(x.body) : "上传了照片"}</span><small>${statuses[x.status]}</small></div>`,
        )
        .join("") || "<p>等待第一条来宾投稿</p>"
    }</article>`,
  );
}
function field(k, label, v, type = "text", extra = "") {
  return `<label>${label}<input type="${type}" name="${k}" value="${h(v)}" ${extra}></label>`;
}
const file = (k, label, accept) =>
  `<label class="pick">${label}<input data-upload="${k}" type="file" accept="${accept}"></label>`;
function drawOptions(c) {
  const people = 'required min="1" max="500" step="1"';
  return `<div id="draw-options">
    ${field("name","奖项名称（大屏揭晓标题）",c.name,"text",'required placeholder="可自定义，如 最佳陪伴奖"')}
    <div class="draw-picks" role="group" aria-label="常用奖项">${["特等奖","一等奖","二等奖","三等奖"].map(s=>btn(s,"drawTitle","",s)).join("")}</div>
    <div class="grid">
      ${field("count","本轮中奖人数",c.count,"number",people)}
      ${field("batch","每批揭晓人数",c.batch,"number",people)}
      <div class="draw-picks" role="group" aria-label="本轮人数快捷选择">${[1,3,5,10].map(n=>btn(n+" 人","drawCount","",n)).join("")}</div>
      <div class="draw-picks" role="group" aria-label="揭晓方式">${btn("同时揭晓","drawReveal","","all")}${btn("逐人揭晓","drawReveal","","one")}</div>
    </div>
    <p class="draw-plan"><b aria-live="polite"></b>设置本轮人数后点「同时揭晓」，或填写每批人数分批揭晓。</p>
    <div class="grid">
      ${field("duration","抽奖动画（秒）",c.duration,"number",'required min="1" max="120"')}
      ${field("gap","分批间隔（秒）",c.gap,"number",'required min="1" max="60"')}
    </div>
  </div>`;
}
function refreshDrawOptions(form, changed) {
  const { count, batch } = form.elements;
  const title = form.elements.namedItem("name").value.trim();
  // Keep a deliberate simultaneous choice linked, including while retyping count.
  if (changed === batch) form.dataset.together = "false";
  if (changed === count && form.dataset.together === "true") batch.value = count.value;
  const n = count.valueAsNumber, size = batch.valueAsNumber;
  const valid = count.validity.valid && batch.validity.valid;
  const together = valid && (size > n || (size === n && (n > 1 || form.dataset.together === "true")));
  for (const b of all(".draw-picks button",form)) {
    const active = b.dataset.act === "drawTitle" ? title === b.dataset.v :
      b.dataset.act === "drawCount" ? n === +b.dataset.v :
      b.dataset.v === "all" ? together : valid && size === 1 && !together;
    b.setAttribute("aria-pressed", String(active));
  }
  $(".draw-plan b", form).textContent = valid ? "本轮" + (size < n ? " " + n + " 人 · " : " ") + revealSummary(n,size) :
    "本轮人数和每批人数均需填写 1 至 500 的整数";
}
function edit(k, slot=null) {
  editingCue = slot;
  openedKey = k;
  if (k==="rain") return editRain();
  let c = slot?.spec || S.config[k] || {};
  uploaded = {};
  let body = "";
  if (reusableScenes.includes(k)) {
    body = sceneFields(k,c);
  } else if (k === "theme") {
    body =
      field("title", "年会主题", c.title) +
      field("slogan", "祝福标语", c.slogan) +
      field("date", "日期文字", c.date) +
      '<p>大小、位置和字幕层级可在大屏预览下方的「调整签到码」中设置。</p>' +
      file("background", "更换主背景", "image/*") +
      file("sound", "上传已授权会场音频", "audio/mpeg,audio/wav") +
      `<label><input type="checkbox" name="clean"> 清除自定义背景和音频</label>`;
  } else if (k === "draw") {
    body =
      drawOptions(c) + (slot ? '<details class="preset-more"><summary>参与范围、重复中奖和奖品素材</summary>' : "") +
      field("only", "指定编号，逗号分隔，空白表示全部", c.only) +
      field("exclude", "排除编号", c.exclude) +
      `<label><input type="checkbox" name="repeat" ${c.repeat ? "checked" : ""}> 允许其他奖项中奖者参加</label><label><input type="checkbox" name="again" ${c.again ? "checked" : ""}> 允许本奖项往轮中奖者参加</label>` +
      file("media", "上传奖品图片 / MP4", "image/*,video/mp4") +
      '<label><input type="checkbox" name="clean"> 移除展示素材</label>' + (slot ? "</details>" : "");
  } else if (k === "quiz") {
    quizDraft = slot?.fresh ? [{text:"",options:[],correct:0,note:""}] : structuredClone(c.questions);
    body =
      field("title", "本轮标题", c.title) +
      '<div class="grid">' + field("places", "获奖名次上限", c.places, "number", 'min="1" max="500" required') +
      field("prize", "本轮奖品（并列同奖）", c.prize) + "</div>" +
      `<div class="row quiz-tools">${btn("＋ 添加一题", "newQ")}${btn("下载模板", "template")}${file("questions", "Excel 导入", ".xlsx")}${S.ai ? btn("AI 草拟", "generate") : ""}</div><p class="bank-hint">点题目可修改。选中正确答案，至少填写 A、B 两项。</p><div id="bank"></div>`;
  }
  modal(
    slot ? (slot.fresh ? "新增" : "编辑") + labels[k] + "预设" :
      { theme: "大屏设置", rain: "红包预算", draw: "抽奖设置", quiz: "题库与颁奖" }[k] || labels[k]+"预设",
    `<form data-act="save">${slot?field("cueLabel",reusableScenes.includes(k)?"预设名称（仅管理员可见）":"管理员备注（选填）",slot.label,"text",'maxlength="32"'):""}${body}<button class="primary">${slot?"保存预设":"核对并保存"}</button></form>`,
  );
  if (k === "draw") {
    const f = $("form",dialog);
    f.dataset.together = String(c.count > 1 && c.count === c.batch);
    f.addEventListener("input",e=>refreshDrawOptions(f,e.target));
    refreshDrawOptions(f);
    dialog.scrollTop = 0;
  }
  if (k === "quiz") {bank(); dialog.scrollTop=0;}
}
function bank(focus = 0) {
  const el = $("#bank");
  el.innerHTML = quizDraft.map((q,i)=>`<details class="question" ${i===focus?"open":""}>
    <summary><b>第 ${i+1} 题</b><span>${h(q.text || "填写新题目")}</span></summary>
    ${field("t"+i,"题目",q.text,"text",'maxlength="120" required')}
    <div class="answers-edit">${[0,1,2,3].map(n=>{
      const key="ABCD"[n];
      return `<div class="answer-option">
        <label><input type="radio" aria-label="正确答案 ${key}" name="a${i}" value="${n}" ${q.correct===n?"checked":""}>${key}</label>
        <input name="o${i}_${n}" aria-label="选项 ${key}" placeholder="${n<2?"必填":"选填"}" maxlength="45" value="${h(q.options[n])}"></div>`;
    }).join("")}</div>
    ${field("n"+i,"答案解析（选填）",q.note)}
    <div class="row">${i?btn("上移","shiftQ","",i+":-1"):""}${i+1<quizDraft.length?btn("下移","shiftQ","",i+":1"):""}
      ${quizDraft.length>1?btn("移除本题","deleteQ","plain",i):""}</div></details>`).join("");
  all(".question",el).forEach((part,i)=>{
    $("input[name=t"+i+"]",part).addEventListener("input",e=>$("summary span",part).textContent=e.target.value||"填写新题目");
  });
}
function focusQuestion(i) {
  const q=all(".question",dialog)[i];
  q.open=true;
  q.scrollIntoView({block:"start"});
  $("input",q).focus({preventScroll:true});
}
function readBank() {
  let fd = new FormData($("form", dialog));
  return quizDraft.map((q, i) => ({
    text: fd.get("t" + i),
    options: [0, 1, 2, 3].map((n) => fd.get("o" + i + "_" + n).trim()),
    correct: Number(fd.get("a" + i)),
    note: fd.get("n" + i),
  }));
}
async function download(key, name) {
  let blob = await api(key, undefined, true);
  let a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function people(tab) { return openPeople(tab); }

function settings() {
  modal(
    "活动配置",
    `<div class="tiles">${Object.entries({
      theme: "大屏与音频",
      rain: "红包预算",
      draw: "临时加抽设置",
      quiz: "默认题库与奖品",
    })
      .map(([k, n]) => btn(n, "edit", "", k))
      .join(
        "",
      )}</div><h3>左侧菜单排序</h3>${operatorMenu().map((k, i) => `<div class="post"><span>${i + 1}.　${labels[k]}</span>${i ? btn("上移", "move", "", i) : ""}</div>`).join("")}
 <h3>外部服务</h3><p>微信网页授权　${S.wx ? "已配置，待验证" : "未配置"}<br>DeepSeek　${S.ai ? "已配置，待验证" : "未配置"}<br>祝福审核　${demo ? "模拟规则，输入“违规测试”可试退回" : "通过接口后自动上墙"}<br>图片　${S.photoAuto ? "本机审核服务已配置，存疑时人工复核" : "等待人工复核"}<br>现金转账　未启用</p>${!demo ? btn("清除正式场数据", "clear", "danger") : ""}
 <section class="reset-zone" aria-label="数据安全">
   <h3>数据安全</h3>
   <p>完全重置会清空${resetScope()}的全部活动数据及配置。${S.testPack?.active ? "暂存的原彩排也会清除。" : ""}请先按场次导出要保留的档案。</p>
   <div class="row">${btn("导出当前场档案", "export")}${btn("完全重置", "factoryReset", "danger")}</div>
 </section>`,
  );
}
function resetScope() {
  return rehearsalOnly ? "此服务的彩排场" : "此服务的正式场和彩排场";
}
function factoryReset() {
  modal("完全重置", `
    <form id="factory-reset" data-act="confirmFactoryReset" data-rev="${S.rev}" autocomplete="off">
      <div class="reset-warning">
        <strong>${resetScope()}将恢复初始状态，此操作无法撤销。</strong>
        <p>所有来宾身份、签到、祝福、照片、上传素材、中奖记录、答题成绩和红包账本都会清空。主题和活动预设将恢复默认值。</p>
        <p>完全重置也会清除测试期间暂存的原彩排，无法再通过退出测试恢复。</p>
        <p>所有登录和投屏授权都会失效。管理员账号和密码、部署设置、历史备份及已导出文件保留。</p>
      </div>
      <p>请先结束各场正在进行或暂停的环节，停止自动演示。</p>
      <label>请输入「完全重置」确认
        <input name="phrase" required autocomplete="off" spellcheck="false" placeholder="完全重置">
      </label>
      <label>当前管理员密码
        <input type="password" name="password" required autocomplete="off" placeholder="输入当前密码">
      </label>
      <p role="alert" hidden></p>
      <div class="switch-actions">${btn("取消", "close")}<button type="submit" class="danger" disabled>确认完全重置</button></div>
    </form>`);
  dialog.scrollTop = 0;
  const f = $("#factory-reset", dialog);
  f.addEventListener("input", () => {
    $("button[type=submit]", f).disabled = f.elements.phrase.value !== "完全重置" || !f.elements.password.value;
  });
  dialog.addEventListener("close", () => f.reset(), { once: true });
}
async function confirmFactoryReset(_, f) {
  const phrase = f.elements.phrase.value;
  const password = f.elements.password.value;
  if (phrase !== "完全重置" || !password || !dialog.open || !f.isConnected) return;
  const submit = $("button[type=submit]", f);
  const error = $("[role=alert]", f);
  const lock = e => e.preventDefault();
  const controls = all("button,input", dialog);
  dialog.addEventListener("cancel", lock);
  controls.forEach(el => el.disabled = true);
  submit.textContent = "正在重置…";
  f.elements.password.value = "";
  error.hidden = true;
  try {
    // Never silently apply confirmation to a different round after a poll.
    const rev = Number(f.dataset.rev);
    if (S?.rev !== rev) throw Error("活动状态已变化。请关闭此窗口，核对后再操作。");
    const result = await api("factory-reset", { confirm: true, phrase, password, rev });
    if (!result?.ok) throw Error("未能确认重置结果，请刷新管理台核对。");
  } catch (e) {
    controls.forEach(el => el.disabled = false);
    submit.disabled = true;
    submit.textContent = "确认完全重置";
    if (e.auth) {
      dialog.close();
      toast("请重新登录后核对活动状态");
    } else {
      error.textContent = e instanceof TypeError || e.name === "AbortError"
        ? "网络中断，重置结果尚未确认。请先刷新管理台核对。"
        : e.message || "重置失败，请核对后重试。";
      error.hidden = false;
      f.elements.password.focus();
    }
    await refresh(true);
    return;
  } finally {
    dialog.removeEventListener("cancel", lock);
  }
  ++seq;
  tag = "";
  S = L = null;
  dialog.close();
  app.innerHTML = '<div class="loading">已完全重置，正在返回登录页…</div>';
  try {
    await clearEventMedia();
  } finally {
    history.replaceState({ factoryReset: true }, "", "/host?env=rehearsal");
    location.reload();
  }
}
function compare(t) {
  if (t !== "backup" && !canSyncRehearsal()) return toast("彩排配置暂不可同步");
  picked = t === "backup" ? S.backup : S.source;
  if (!picked) return toast("尚无配置备份");
  modal(
    "配置差异",
    `<p>仅同步设置。名单、指定编号、照片、成绩与流水不会从彩排复制。导入前自动备份。</p><form data-act="sync" data-v="${t}">${Object.entries(
      { theme: "主题与音频", draw: "奖项", rain: "红包预算（分）", quiz: "题库", order: "快捷入口顺序", lineup:"各项目预设", landing:"暖场首页" },
    )
      .map(
        ([k, title]) =>
          `<label><input type="checkbox" name="keys" value="${k}" checked> ${title}　${JSON.stringify(S.config[k]) === JSON.stringify(picked[k]) ? "相同" : "有变化"}</label><details><summary>对照内容</summary><pre>当前　${h(JSON.stringify(S.config[k]))}\n导入　${h(JSON.stringify(picked[k]))}</pre></details>`,
      )
      .join("")}<button class="primary">确认选中项</button></form>`,
  );
}
Object.assign(actions, {
  drawTitle: (title,button) => {
    button.form.elements.namedItem("name").value = title;
    refreshDrawOptions(button.form);
  },
  drawCount: (n,button) => {
    const f = button.form;
    f.elements.count.value = n;
    refreshDrawOptions(f,f.elements.count);
  },
  drawReveal: (mode,button) => {
    const f = button.form;
    if (!f.elements.count.reportValidity()) return;
    f.dataset.together = String(mode === "all");
    f.elements.batch.value = mode === "all" ? f.elements.count.value : "1";
    refreshDrawOptions(f);
  },
  mode: selectLoginMode,
  login: async (_, f) => {
    let d = Object.fromEntries(new FormData(f));
    if (loginMode === "live" && !confirm("进入正式活动？本次操作将影响正式数据。")) return;
    const changed = env !== loginMode;
    env = loginMode;
    demo = env === "rehearsal";
    await api("login", { ...d, confirm: true });
    history.replaceState(null, "", "/host?env=" + env);
    if (changed) {
      location.reload();
      return;
    }
    await refresh(true);
  },
  logout: async () => {
    await api("logout", {});
    location.reload();
  },
  screen: async () => {
    // A background tab stops reporting visible frames. Keep projection
    // in its own window while the operator works on the console.
    const width = Math.min(1280, Math.round(window.screen.availWidth * .86));
    let w = window.open("about:blank", "_blank", `popup,width=${width},height=${Math.round(width * 9 / 16)}`);
    let { token } = await api("screen", {});
    if (w) w.location.replace("/screen?env=" + env + "#" + token);
    else toast("请允许打开新窗口");
  },
  link: async () => {
    let { token } = await api("screen", {});
    modal(
      "只读大屏链接",
      `<p>有效期 6 小时，请仅交给现场投屏人员。</p><textarea readonly>${location.origin}/screen?env=${env}#${token}</textarea>`,
    );
    $("textarea", dialog).select();
  },
  enter: () => window.open(S.url, "_blank", "noopener"),
  choose: async k => {
    if (busy() && L.kind===k) return;
    if (L.kind!=="standby" || L.module!==k) await switchPage(k);
    if (dialog.open) return;
    if (innerWidth<950) $("#monitor").scrollIntoView({block:"start"});
    else if (!$("#presets").hidden && $("#presets").getBoundingClientRect().bottom>innerHeight)
      $("#presets").scrollIntoView({block:"nearest"});
  },
  setLanding: k => send("save",{key:"landing",value:k},labels[k]+"已设为暖场首页"),
  cut: k => switchPage(k),
  toggle: (key) => send("toggle", { key }),
  simple: (k) => k==="auto" ? routeActivity("auto") : send(k),
  start: k => routeActivity("start", k, k==="quiz" ? readyPreset(k)?.id : k==="opening" ? S.lineup.find(x=>x.kind===k)?.id : undefined),
  end: () => routeActivity("cut","landing"),
  confirmTransition: () => finishAndSwitch(false),
  keepResult: () => finishAndSwitch(true),
  seed: () => {
    let n = prompt("增加多少位虚拟来宾？", "30");
    if (n) return send("seed", { count: Number(n) });
  },
  useTestPack: () => switchTestPack(false),
  leaveTestPack,
  confirmLeaveTestPack: rev => switchTestPack(true, rev),
  reset: () => {
    if (S.testPack?.active) return toast("请先退出测试数据");
    if (confirm("重置彩排？将清除模拟来宾、照片和所有彩排结果，保留配置。")) return send("reset", { confirm: true });
  },
  clear: async () => {
    if (
      confirm("请确认已导出并完成对账，清除后无法恢复。") &&
      prompt("输入「清除正式数据」确认") === "清除正式数据"
    ) {
      await send("clear", { confirm: true, phrase: "清除正式数据" });
      dialog.close();
    }
  },
  export: () => download("archive", "年会晚宴-" + env + "-" + Date.now() + ".zip"),
  template: () => download("template", "题库模板.xlsx"),
  people,
  edit: k => edit(k),
  settings,
  factoryReset,
  confirmFactoryReset,
  compare,
  sync: async (t, f) => {
    if (t !== "backup" && !canSyncRehearsal()) return toast("彩排配置暂不可同步");
    if (!confirm("确认覆盖选中配置？请再次核对预算。")) return;
    await send(
      t === "backup" ? "restore" : "sync",
      { confirm: true, source: picked, keys: new FormData(f).getAll("keys") },
      "配置已更新",
    );
    dialog.close();
  },
  move: async (i) => {
    const menu = operatorMenu();
    menu.splice(i - 1, 0, menu.splice(i, 1)[0]);
    const v = S.config.order.map(k => k === "opening" ? k : menu.shift());
    await send("save", { key: "order", value: v });
    settings();
  },
  unban: async (i) => {
    await send("unban", { id: +i });
    refreshPeople();
  },
  review: async (v) => {
    let [status, id] = v.split(":");
    await send("review", { status, id });
    refreshPeople();
  },
  addQuestion: id => {editPreset(panelEntry(id)); actions.newQ();},
  newQ: () => {
    if (quizDraft.length>=100) return toast("每套题最多 100 道");
    quizDraft = readBank();
    quizDraft.push({ text: "", options: [], correct: 0 });
    bank(quizDraft.length-1);
    focusQuestion(quizDraft.length-1);
  },
  shiftQ: pair => {
    const [i,by]=pair.split(":").map(Number);
    quizDraft=readBank();
    const [q]=quizDraft.splice(i,1);
    quizDraft.splice(i+by,0,q);
    bank(i+by);
    focusQuestion(i+by);
  },
  deleteQ: (i) => {
    quizDraft = readBank();
    quizDraft.splice(+i, 1);
    bank();
  },
  generate: async () => {
    let facts = prompt("请粘贴已获准发送给 DeepSeek 的资料，生成结果将替换当前草稿");
    if (facts) {
      quizDraft = (await api("generate", { facts })).questions;
      bank();
    }
  },
  save: async (_, f) => {
    if (openedKey==="rain") return saveRain(f);
    let d = Object.fromEntries(new FormData(f)),
      key = openedKey,
      v = { ...(editingCue?.spec || S.config[key]), ...d, ...uploaded };
    if (key === "draw") {
      for (let n of ["count", "batch", "duration", "gap"]) v[n] = +v[n];
      v.again = !!d.again;
      v.repeat = !!d.repeat;
      if (d.clean) v.media = "";
    }
    if (key === "quiz") {
      const questions = readBank();
      for (const [i, q] of questions.entries()) {
        while (q.options.length && !q.options.at(-1)) q.options.pop();
        if (q.options.length < 2 || q.options.some(x => !x) || !q.options[q.correct]) {
          focusQuestion(i);
          const gap = q.options.findIndex(x => !x);
          f.elements["o" + i + "_" + (gap >= 0 ? gap : Math.max(1, q.correct))].focus();
          throw Error("请检查第 " + (i + 1) + " 题，从 A 起连续填写至少两个选项，并选中有效答案");
        }
      }
      v = { title: d.title, questions, places: +d.places, prize: d.prize };
    }
    if (key === "theme") {
      v.size = +v.size;
      if (d.clean) v.sound = v.background = "";
    }
    if (editingCue) return saveCueSpec(editingCue, v, d.cueLabel);
    await send("save", { key, value: v, confirm: true }, "配置已保存");
    dialog.close();
  },
});
document.addEventListener("change", async (e) => {
  let el = e.target,
    k = el.dataset.upload,
    f = el.files?.[0];
  if (el.id==="landing") {
    try { await actions.setLanding(el.value); }
    catch(error) { el.value=S.config.landing; toast(error.message); }
    return;
  }
  if (el.id==="warm-photos" && f) {
    previewWarmPhotos(Array.from(el.files));
    el.value="";
    return;
  }
  if (!k || !f) return;
  let submit = el.closest("form")?.querySelector("button.primary");
  if (submit) submit.disabled = true;
  try {
    toast("正在上传…");
    if (k === "questions") {
      quizDraft = (await api("questions", f)).questions;
      bank();
      toast("已导入草稿，请核对后保存");
      return;
    }
    let res = await api("upload&kind=" + k, f);
    if (k === "photo") {
      await refresh(true);
      if (role === "admin") refreshPeople();
      toast("已提交，等待复核");
    } else {
      uploaded[k] = res.key;
      el.parentNode.firstChild.textContent = "已上传，保存后生效";
      toast("上传成功");
    }
  } catch (err) {
    toast(err.message);
  } finally {
    if (submit) submit.disabled = false;
    el.value = "";
  }
});

// The pane is mounted once per login. Ticks must not recreate it or lose the guest's drafts.
function previewMarkup() {
  return `<article class="mobile-preview">
    <div class="split"><h3>${icon("phone")} 来宾手机</h3>
    <div class="row">${btn("独立窗口 ↗","previewWindow","plain")}${btn("收起","previewToggle","plain")}</div></div>
    <div class="preview-info"><span id="phone-state">正在连接…</span>${btn("刷新","previewReload","plain")}</div>
    <div class="preview-space"><div class="phone-rim"><iframe title="彩排来宾手机" id="guest-preview" src="/preview?env=rehearsal"></iframe></div></div>
    <div id="phone-help">可以直接在这里签到和互动。</div>
  </article>`;
}

let phoneResize, phoneWatch, lastMessage=0, lastRefresh=0;
function mountPreview() {
  const layout = $(".console"), panel = $(".mobile-preview"), space = $(".preview-space");
  const frame = $("#guest-preview"), rim = $(".phone-rim");
  layout.classList.add("with-preview");
  layout.classList.toggle("show-phone", window.innerWidth >= 950);
  $(".preview-toggle").setAttribute("aria-expanded", String(layout.classList.contains("show-phone")));
  phoneResize?.disconnect();
  phoneResize = new ResizeObserver(() => {
    if(!space.clientWidth)return;
    const scale = Math.min((space.clientWidth-12)/375,(space.clientHeight-12)/780,1);
    rim.style.width = 375 * scale + "px";
    rim.style.height = 780 * scale + "px";
    frame.style.transform = "scale("+scale+")";
  });
  phoneResize.observe(space);
  lastMessage=Date.now();
  clearInterval(phoneWatch);
  phoneWatch=setInterval(()=>{
    if(!panel.isConnected){clearInterval(phoneWatch);phoneResize.disconnect();return;}
    if(Date.now()-lastMessage>7000)$("#phone-state").textContent="连接中断，正在重连";
  },2000);
}
window.addEventListener("message", ({origin,source,data})=>{
  const frame = $("#guest-preview");
  if(!frame || source!==frame.contentWindow || origin!==location.origin || data?.type!=="gala-guest")return;
  lastMessage=Date.now();
  const connected=!!data.guest;
  $("#phone-state").textContent=connected
    ? "已连接 · "+pad(data.guest)+" · "+labels[data.activity]
    : data.form?"已连接 · 等待签到":"正在更新签到入口";
  replace($("#phone-help"), connected
    ? "当前为彩排来宾，可直接点红包、答题。"
    : btn("一键签到体验","previewJoin","primary") + "<small>将加入一位彩排来宾</small>");
  if(!connected && !data.form && Date.now()-lastRefresh>4000)actions.previewReload();
});
Object.assign(actions,{
  previewToggle:()=>{
    const opened=$(".console").classList.toggle("show-phone");
    $(".preview-toggle").setAttribute("aria-expanded", String(opened));
    if(opened && innerWidth<950)$(".mobile-preview").scrollIntoView({block:"start"});
  },
  previewReload:()=>{
    lastRefresh=Date.now();
    $("#guest-preview").src="/preview?env=rehearsal";
  },
  previewWindow:()=>window.open("/preview?env=rehearsal","galaPhone","popup,width=390,height=800"),
  previewJoin:()=>{
    const form=$("#guest-preview").contentDocument?.querySelector('form[data-act="join"]');
    if(!form)return toast("手机端连接中，请稍后再试");
    const name=form.querySelector('[name="name"]');
    if(!name.value.trim())name.value="彩排来宾";
    form.requestSubmit();
  }
});

boot();
