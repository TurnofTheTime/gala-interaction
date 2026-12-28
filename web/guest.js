let guestTab = "home",
  closed = "",
  lastLive = "",
  retainedResult = "",
  lastRainReset = 0,
  drafts = {},
  lastPost = "",
  fallTimer = 0;
// Keep the same input nodes during other guests' sign-ins and moderation updates.
function guestPanel(view, html) {
  if (view._html === html) return;
  replace(view, html);
  for (const field of all("form input[name], form textarea[name]", view)) {
    field.value = drafts[field.name] ?? "";
  }
}
// H5 rehearsal accepts a local picture. WeChat's native picker only runs in the mini program.
function portraitOnTicket(value) {
  return typeof value === "string" && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(value)
    ? `<img class="pass-photo" src="${value}" alt="我的头像">` : "";
}
function showPortrait(form) {
  const slot = form.querySelector("[data-portrait-preview]");
  if (!slot) return;
  const uri = drafts.avatar || "";
  const restore = form.querySelector("[data-act=wxPortrait]");
  if (restore) restore.hidden = uri === S.wxAvatar;
  if (slot.dataset.ready === (uri ? "yes" : "no") &&
      (!uri || slot.querySelector("img")?.getAttribute("src") === uri)) return;
  slot.dataset.ready = uri ? "yes" : "no";
  slot.innerHTML = portraitOnTicket(uri) || '<svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="16" r="8"/><path d="M8 39c0-8 7-13 16-13s16 5 16 13"/></svg>';
  form.querySelector("[data-portrait-label]").textContent = uri ? "更换头像" : "选择头像";
  form.querySelector("[data-act=clearPortrait]").hidden = !uri;
}
async function readPortrait(input) {
  const form = input.form, file = input.files?.[0], state = drafts;
  if (!file || !form || pending) return;
  const submit = form.querySelector("button.gold");
  input.value = "";
  input.disabled = submit.disabled = true;
  const clear = form.querySelector("[data-act=clearPortrait]");
  clear.disabled = true;
  try {
    if (file.size > 9000000 || !/^image\/(jpeg|png|webp)$/.test(file.type))
      throw Error("请选择 9 MB 以内的 JPG、PNG 或 WebP 图片");
    const img = new Image();
    const source = URL.createObjectURL(file);
    try {
      img.src = source;
      await img.decode();
      if (state !== drafts || !form.isConnected || S.me || !S.form) return;
      const size = Math.min(img.naturalWidth, img.naturalHeight);
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff5e1";
      ctx.fillRect(0,0,256,256);
      ctx.drawImage(img, (img.naturalWidth-size)/2, (img.naturalHeight-size)/2, size,size,0,0,256,256);
      state.avatar = canvas.toDataURL("image/jpeg",0.88);
      showPortrait(form);
    } finally { URL.revokeObjectURL(source); }
  } catch (err) {
    if (form.isConnected) toast(err.name==="Error" ? err.message : "无法读取头像，请重新选择或跳过");
  } finally {
    input.disabled = submit.disabled = clear.disabled = false;
  }
}
document.addEventListener("change", e => {
  if (role === "guest" && e.target.matches("input[data-portrait]")) readPortrait(e.target);
});
// Retain only the visible draft for this tab and scan, never a login token.
const wxDraftSlot = "gala.wx.join";
let wxScan = "", manualEntry = false;
function saveWxDraft() {
  if (!wxScan || wxScan !== S?.wxDraftKey || S.me || !S.form) return;
  const { name, wish, avatar } = drafts;
  try {
    sessionStorage.setItem(wxDraftSlot, JSON.stringify({
      env, scan:wxScan, until:Date.now()+600000, name, wish, manualEntry,
      // The server already has the WeChat photo. An empty string means explicitly removed.
      avatar:avatar && avatar === S.wxAvatar ? undefined : avatar,
    }));
  } catch { /* Storage can be disabled in private browsing. */ }
}
window.addEventListener("pagehide", () => {
  if (role === "guest" && (S?.suggestion || manualEntry)) saveWxDraft();
});
document.addEventListener("click", e => {
  if (role !== "guest" || !e.target.closest("a[data-wx-begin]")) return;
  if (pending || $("input[data-portrait]")?.disabled) {
    e.preventDefault();
    return;
  }
  saveWxDraft();
});
function resumeWxJoin(view) {
  const scan = S.form && !S.me ? S.wxDraftKey : "";
  const firstView = scan && scan !== wxScan;
  if (wxScan !== scan) manualEntry = false;
  if (wxScan && wxScan !== scan) {
    drafts = {};
    view._html = null;
  }
  wxScan = scan || "";
  const result = params.get("wx");
  const callback = ["ok", "manual", "link", "used"].includes(result);
  if (!callback && !firstView) return false;
  if (callback) {
    params.delete("wx");
    history.replaceState(null, "", location.pathname + "?" + params);
    if (S.me && result === "used") toast("这个微信已有另一张入场票，当前票根未修改");
    if (S.me && result === "manual") toast("未完成微信授权，原有票根已保留");
  }
  try {
    const raw = sessionStorage.getItem(wxDraftSlot);
    sessionStorage.removeItem(wxDraftSlot);
    const d = JSON.parse(raw);
    if (scan && d?.env === env && d.scan === scan && d.until > Date.now()) {
      manualEntry = demo && d.manualEntry === true && !S.suggestion;
      if (typeof d.name === "string") drafts.name = d.name.slice(0,8);
      if (typeof d.wish === "string") drafts.wish = d.wish.slice(0,20);
      if (d.avatar === "" || portraitOnTicket(d.avatar)) drafts.avatar = d.avatar;
    }
  } catch { /* A missing or invalid draft must not block sign-in. */ }
  if (!S.form || S.me || !S.wx) return false;
  if (callback && (result !== "ok" || !S.suggestion)) {
    manualEntry = demo;
    toast(demo ? "未获取微信资料，仍可手填昵称签到" : "未完成微信授权，请重新授权后签到");
    return false;
  }
  if (!S.suggestion) return false;
  if (drafts.avatar === undefined && portraitOnTicket(S.wxAvatar)) drafts.avatar = S.wxAvatar;
  return drafts.name === undefined || (callback && !drafts.name.trim());
}
function wechatWelcome() {
  return `<section class="paper wx-welcome" aria-labelledby="wx-title">
    <h2 id="wx-title"><span>晚宴签到</span></h2>
    <p id="wx-hint">微信将提供头像和昵称，确认前可修改</p>
    <a data-wx-begin class="wx-primary" href="/wx/begin?env=${env}" aria-describedby="wx-hint">
      <svg viewBox="0 0 36 32" aria-hidden="true" fill="currentColor" fill-rule="evenodd">
        <path d="M14.4 2C7.1 2 1.3 6.6 1.3 12.6c0 3.5 2 6.4 5.2 8.4l-1.3 4.3 4.9-2.6c1.1.3 2.2.5 3.5.5a10 10 0 0 1-.4-2.8C13.2 14.6 18.7 10 25.3 10l1.7.1C25.6 5.4 20.5 2 14.4 2ZM8 9.6a1.65 1.65 0 1 1 3.3 0 1.65 1.65 0 1 1-3.3 0Zm9.3 0a1.65 1.65 0 1 1 3.3 0 1.65 1.65 0 1 1-3.3 0Z"/>
        <path d="M24.9 11.5c-5.7 0-10.3 3.9-10.3 8.8s4.6 8.8 10.3 8.8c1.1 0 2.2-.2 3.3-.5l3.9 2.1-1-3.5c2.5-1.6 4.1-4.1 4.1-6.9 0-4.9-4.6-8.8-10.3-8.8Zm-5.1 6.4a1.35 1.35 0 1 1 2.7 0 1.35 1.35 0 1 1-2.7 0Zm7.2 0a1.35 1.35 0 1 1 2.7 0 1.35 1.35 0 1 1-2.7 0Z"/>
      </svg>微信签到
    </a>
    ${demo ? btn('手动填写昵称', 'manualJoin', 'link wx-manual') : ""}
    <footer>签到后自动生成来宾编号</footer>
  </section>`;
}
function ticketNickname(nick, limit = 8) {
  const parts = typeof Intl.Segmenter === "function"
    ? Array.from(new Intl.Segmenter("zh", {granularity:"grapheme"}).segment(nick), part => part.segment)
    : Array.from(nick);
  let name = "";
  for (const part of parts) {
    if ((name + part).length > limit) break;
    name += part;
  }
  return name.trim();
}
function syncNicknameAction(input) {
  const restore = input.form.querySelector('[data-act="nickname"]');
  if (restore && S.wxProof) restore.hidden = input.value === ticketNickname(S.suggestion);
}
function wechatLinkPanel(m) {
  if (!S.wxLink || !/MicroMessenger/i.test(navigator.userAgent)) return "";
  if (!S.wxProof) return `<a class="wx-link" href="/wx/begin?env=${env}&amp;link=1">绑定微信资料</a>`;
  const nickname = ticketNickname(S.suggestion);
  return `<div class="wx-link-preview">
    <b>${portraitOnTicket(S.wxAvatar)}${h(nickname || m.name)}</b>
    <p>将微信关联到 ${pad(m.id)} 号票根，保留本人的互动记录。${S.wxAvatar ? "同时换用微信头像。" : "保留原头像。"}</p>
    ${nickname && nickname !== m.name ? btn("绑定并使用微信昵称", "bindWx", "gold", "wechat") : ""}
    ${btn("保留当前昵称并绑定", "bindWx", "", "keep")}
    ${btn("暂不绑定", "bindWx", "link", "cancel")}
  </div>`;
}
function guestRender() {
  const m = S.me,
    theme = S.config.theme;
  if (!$(".phone"))
    app.innerHTML = `<section class="phone"><div class="mobilehead"></div><div id="guestview"></div><div id="cover"></div></section>`;
  let header = $(".mobilehead");
  replace(
    header,
    `<b>${h(m ? theme.title : theme.slogan)}</b>${badge()}<span>${m ? pad(m.id) + " · " + h(m.name) : h(theme.date)}</span>`,
  );
  let view = $("#guestview");
  const fillNickname = !S.exampleProfile && resumeWxJoin(view);
  const canAuthorize = S.wx && !S.exampleProfile && /MicroMessenger/i.test(navigator.userAgent);
  const offerWechat = !m && S.form && canAuthorize && !S.suggestion && !(demo && manualEntry);
  view.classList.toggle("wx-intro", !!offerWechat);
  if(lastRainReset !== (S.rainReset || 0)){
    lastRainReset=S.rainReset || 0;
    if(view.dataset.scene==="rain"){
      retainedResult="";
      clearInterval(fallTimer);
      fallTimer=0;
      view.replaceChildren();
      view._html=null;
    }
  }
  if (!m) {
    view.dataset.scene = "join";
    if (lastLive) {
      clearInterval(fallTimer);
      fallTimer = 0;
      lastLive = closed = retainedResult = "";
      guestTab = "home";
      drafts = {};
      $(".phone").classList.remove("hold");
      replace($("#cover"), "");
    }
    const invitation = `<div class="invitation"><h1 class="${theme.title.length > 6 ? "long-title" : ""}">${h(theme.title)}</h1><p lang="en">Happy New Year</p></div>`;
    if (offerWechat) {
      guestPanel(view, invitation + wechatWelcome());
      return;
    }
    const expired = !S.form;
    const verified = !!S.wxProof && !!S.suggestion;
    const needsWx = !demo && !S.suggestion;
    let wx = S.wx
      ? S.suggestion
        ? btn(S.exampleProfile ? "试填微信昵称" : "使用微信昵称", "nickname", "link")
        : canAuthorize ? `<a data-wx-begin href="/wx/begin?env=${env}">改用微信签到</a>` : ""
      : demo ? btn("试填示例昵称", "nickname", "link") : "";
    guestPanel(
      view,
      invitation +
        (expired
          ? '<div class="paper"><h2>请扫描大屏签到码</h2><p>签到码每分钟更新，请使用最新的二维码进入。</p></div>'
          : `<form class="paper" data-act="join">
              <div class="admission-head">
                <label class="portrait-pick">
                  <input data-portrait type="file" accept="image/jpeg,image/png,image/webp" aria-label="选择签到头像">
                  <span data-portrait-preview></span><span class="portrait-edit" aria-hidden="true">＋</span>
                </label>
                <div>${verified
                  ? '<h2>确认签到信息</h2><small class="wx-ready">已授权微信资料</small>'
                  : '<h2>晚宴签到</h2><small>签到后自动生成来宾编号</small>'}</div>
              </div>
              <div class="portrait-ops" style="flex-wrap:wrap"><button type="button" data-act="pickPortrait" class="link" data-portrait-label>选择头像</button><button type="button" data-act="clearPortrait" class="link" hidden>移除</button>${portraitOnTicket(S.wxAvatar) ? btn("使用微信头像", "wxPortrait", "link") : ""}<small>选填，仅本人可见</small></div>
              <label>昵称 ${verified ? "<i>可修改</i>" : ""}${wx}<input required maxlength="8" name="name" placeholder="输入喜欢的昵称，最多 8 字"></label>
              <label>新年祝福 <i>选填</i><textarea name="wish" rows="2" maxlength="20" placeholder="写给大家的一句话，最多 20 字"></textarea></label>
              <button class="gold">${verified ? "确认签到" : "立即签到"}</button>
              <p>${needsWx ? (canAuthorize ? "请先使用微信资料验证身份，昵称可修改" : "请在微信内扫码并完成授权后签到") : "祝福通过审核后，将在现场大屏滚动展示"}</p>
            </form>`),
    );
    if (!expired) {
      showPortrait(view.querySelector("form"));
      if (fillNickname) actions.nickname();
      else if (verified) syncNicknameAction(view.querySelector('[name="name"]'));
    }
    return;
  }
  const interactive = ["opening", "draw", "rain", "quiz"].includes(L.kind);
  if (retainedResult && !interactive) {
    // A passive screen change must not dismiss a personal result.
    $(".phone").classList.remove("hold");
    replace($("#cover"), "");
    return;
  }
  if (interactive && retainedResult !== L.id) retainedResult = "";
  let active = interactive && closed !== L.id;
  view.dataset.scene = active ? L.kind : guestTab;
  if (lastLive !== L.id) {
    lastLive = L.id;
    clearInterval(fallTimer);
    if (active) guestTab = "home";
  }
  let win = L.shown?.includes(m.id),
    prize = L.standing?.score && L.standing.rank <= L.places;
  if (active && (win || (L.phase === "done" && (L.kind === "rain" || prize)))) retainedResult = L.id;
  if (active && L.phase === "done" && L.kind !== "rain" && !win && !prize) {
    let id = L.id;
    if (view.dataset.back !== id) {
      view.dataset.back = id;
      setTimeout(
        () => {
          if (L.id === id) actions.dismiss();
        },
        L.kind === "opening" ? 2400 : 4500,
      );
    }
  }
  if (active) {
    let body = "";
    if (L.kind === "rain") {
      let label = `<p class="eventtag">第 ${L.number} 轮　·　模拟红包，不产生转账</p>`;
      if (L.phase === "play") {
        if (!$("#sky")) {
          replace(
            view,
            label +
              '<div class="pot">已抢到 <strong id="amount"></strong><span class="rain-mobile-time">剩余 <b data-rain-clock>30</b> 秒</span></div><div id="sky"></div><p class="hint">点击下落的红包</p>',
          );
          drop();
          fallTimer = setInterval(drop, 340);
        }
        $("#amount").textContent = "¥ " + money(m.money);
      } else {
        clearInterval(fallTimer);
        body =
          label +
          (L.phase === "count"
            ? "<h2>准备开抢</h2>" + countdown()
            : `<div class="seal">福</div><h2>${L.aborted ? "本轮已停止" : "本轮收获"}</h2><h1>¥ ${money(m.money)}</h1>`);
      }
    } else if (L.kind === "quiz") {
      if (L.aborted) body = "<h2>本轮已结束</h2>";
      else {
        let answering = L.phase === "play",
          x = L.standing;
        body = `<p class="eventtag">${h(L.title)} · ${L.index + 1} / ${L.total}</p>${answering ? '<div class="track"><div data-bar></div></div>' + countdown() : ""}<h2>${h(L.text)}</h2><div class="answers">${L.options.map((v, i) => `<button data-act="answer" data-v="${i}" ${!answering || L.choice != null ? "disabled" : ""} class="${L.correct === i ? "good" : L.choice === i ? "chosen" : ""}"><b>${"ABCD"[i]}</b> ${h(v)}${L.choice === i ? "　✓" : ""}</button>`).join("")}</div>${answering ? (L.choice != null ? "<p>已提交，请等待揭晓</p>" : "") : `<p>${h(L.note)}</p><b>本题 +${L.points || 0}　累计 ${x?.score || 0} 分　排名 ${x?.score ? x.rank : "—"} ${x?.score && x?.delta ? (x.delta > 0 ? "↑" : "↓") + Math.abs(x.delta) : ""}</b>${L.phase === "done" && prize ? `<h2>赢得 ${h(L.prize)}，请上台领奖</h2>` : ""}`}`;
      }
    } else if (L.kind === "draw") {
      body = `<div class="seal">福</div><h1>${h(L.name)}</h1><p>${win ? "恭喜中奖！请上台领奖" : L.eligible === false ? (L.late ? "你签到时本轮已开始，欢迎参加下一轮" : "你未参与本轮抽奖，欢迎关注下一轮") : L.aborted ? "本轮已暂停抽取，请留意现场通知" : L.phase === "done" ? "本次未中奖，好运在下一轮" : "正在抽取幸运来宾…"}</p>`;
    } else {
      const headline=L.phase==="done" ? L.finale || "盛会启幕" : L.title || "同 心 启 幕";
      body=`<div class="seal">启</div><h1>${h(headline)}</h1><p>${h(theme.slogan)}</p>`;
    }
    if (body)
      replace(
        view,
        '<div class="event">' +
          (L.kind === "quiz" ? "" : `<div class="event-cover">${labels[L.kind]}</div>`) +
          body +
          (L.phase === "done" || win ? btn("返回主页", "dismiss", "gold") : "") +
          "</div>",
      );
  } else {
    let wishes = m.posts.filter((x) => x.kind === "wish");
    let photos = m.posts.filter((x) => x.kind === "photo");
    const ticket = btn("查看并保存纪念票根", "souvenir", "ticket-link");
    const latest = wishes[0];
    const onStage = L.kind === "home" ? "欢迎入席" : L.kind === "standby" ?
      labels[L.module] + "即将开始" : labels[L.kind] + (L.phase === "done" ? "已结束" : "");
    let panel = `<div class="arrival">
        <p>新年晚宴　/　入场票</p><h1><i>№</i> ${pad(m.id)}</h1><h2>${portraitOnTicket(m.avatar)}${h(m.name)}</h2>
      </div>
      <div class="paper lobby">
        <div class="split"><b>签到成功</b><small>${h(theme.date)}</small></div>
        <div class="current">晚宴现场　·　${onStage}</div>
        ${latest ? `<div class="last-wish"><div class="split"><b>我的祝福</b><small>${statuses[latest.status]}</small></div><p>${latest.status === "rejected" ? "暂时没能上墙，换个说法再试试吧" : h(latest.body)}</p></div>` : ""}
        ${btn(latest ? "再送一句祝福" : "送上祝福", "tab", "gold", "wish")}
        <div class="row">${S.uploads ? btn("分享照片", "tab", "", "photo") : ""}${btn("我的记录", "tab", "", "records")}</div>
        ${wechatLinkPanel(m)}
        ${ticket}
      </div><p class="issuer">${h(theme.slogan)}</p>`;
    if (guestTab !== "home") {
      let line = (x) =>
        `<li>${h(x.body)}<small>${x.status === "rejected" ? "暂时没能上墙，换个说法再试试吧" : statuses[x.status]}</small></li>`;
      panel = `<div class="paper sub">${btn("‹　返回主页", "tab", "link", "home")}<h2>${{ wish: "送上祝福", records: "我的记录", photo: "分享照片" }[guestTab]}</h2>`;
      if (guestTab === "wish") {
        panel += `<form data-act="wish"><textarea name="text" required maxlength="20" placeholder="最多 20 个字"></textarea><button class="gold">发送祝福</button></form><ul id="wish-history"></ul>`;
        guestPanel(view, panel + "</div>");
        replace($("#wish-history"), wishes.map(line).join(""));
      }
      if (guestTab === "photo")
        panel += `<p>已使用 ${photos.filter((x) => x.status !== "rejected").length} / 5 张</p>${S.uploads ? '<label class="pick">选择照片或拍摄<input type="file" data-upload="photo" accept="image/*"></label>' : "上传已关闭"}`;
      if (guestTab === "records")
        panel += `${ticket}<ul>${m.records.map((x) => "<li>" + h(x) + "</li>").join("") || "<li>暂无互动记录</li>"}</ul><h3>我的祝福</h3><ul>${wishes.map(line).join("") || "<li>还没有送出祝福</li>"}</ul>`;
      if (guestTab !== "wish")
        panel += photos.map((x, i) => `<p>照片 ${photos.length - i}　${statuses[x.status]}</p>`).join("");
      panel += "</div>";
    }
    if (guestTab !== "wish") replace(view, panel);
  }
  $(".phone").classList.toggle("hold", held());
  replace($("#cover"), curtain());
}
let packetNo = 0;
function drop() {
  let sky = $("#sky");
  if (!sky || held() || !online || (L.due && now() >= L.due)) return;
  let b = document.createElement("button");
  b.className = "packet";
  b.dataset.act = "packet";
  b.dataset.v = crypto.randomUUID?.() || Date.now() + "-" + Math.random();
  b.type = "button";
  b.setAttribute("aria-label","抢红包");
  b.append(document.createElement("span"));
  const lane=[2,0,3,1,4][packetNo++ % 5];
  const sign=Math.random()<.5?-1:1;
  b.style.left = (lane*19+2.3+Math.random()*2.5)+"%";
  b.style.setProperty("--r", (Math.random()*16-8)+"deg");
  b.style.setProperty("--sway", (sign*(3+Math.random()*4))+"px");
  b.style.setProperty("--tilt", sign*(4+Math.random()*4)+"deg");
  b.style.setProperty("--size", String(.88+Math.random()*.11));
  b.style.setProperty("--glint", (Math.random()*.36-.16)+"s");
  b.style.animationDuration = 2.8 + Math.random() * 1.4 + "s";
  sky.appendChild(b);
  b.onanimationend = e => {if(e.target===b)b.remove()};
}
// The burst acknowledges the touch. Only a confirmed claim shows an amount.
function openPacket(button) {
  const sky=button.closest("#sky");
  if(!sky)return ()=>{};
  const box=button.getBoundingClientRect(), stage=sky.getBoundingClientRect();
  const x=box.left+box.width/2-stage.left, y=box.top+box.height/2-stage.top;
  button.remove();
  function atPoint(className,left,top){
    const el=document.createElement("span");
    el.className=className;
    el.style.left=left+"px";el.style.top=top+"px";
    el.onanimationend=e=>{if(e.target===el)el.remove()};
    sky.append(el);
    return el;
  }
  if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
    const petals=atPoint("packet-hit",x,y);
    for(let i=0;i<10;i++){
      const flake=document.createElement("i");
      flake.style.setProperty("--angle",(i*36+12)+"deg");
      flake.style.setProperty("--ray",(i%2?32:45)+"px");
      petals.append(flake);
    }
  }
  return amount=>{
    if(!sky.isConnected)return;
    const label=atPoint("packet-value",Math.min(stage.width-53,Math.max(53,x)),Math.min(stage.height*.89,Math.max(72,y)));
    label.textContent="+ ¥"+money(amount);
  };
}
Object.assign(actions, {
  manualJoin: () => {
    if (!demo || S.me || !S.form || S.suggestion) return;
    manualEntry = true;
    guestRender();
    $('#guestview input[name="name"]')?.focus();
  },
  pickPortrait: (_, el) => el.form.querySelector("input[data-portrait]").click(),
  wxPortrait: (_, el) => {
    if (pending || el.form.querySelector("input[data-portrait]").disabled || !portraitOnTicket(S.wxAvatar)) return;
    drafts.avatar = S.wxAvatar;
    showPortrait(el.form);
  },
  clearPortrait: (_, el) => {
    drafts.avatar = "";
    showPortrait(el.form);
  },
  souvenir: () => showSouvenir(),
  nickname: () => {
    const input = $('#guestview [name="name"]');
    const nick = (S.suggestion || (demo ? "小满" : "")).trim();
    const name = ticketNickname(nick, input.maxLength);
    drafts.name = input.value = name;
    syncNicknameAction(input);
    if (name !== nick) {
      input.focus();
      toast("微信昵称较长，已帮你缩短，签到前可以修改");
    }
  },
  bindWx: async choice => {
    if (pending || !S.me || !S.wxLink || !S.wxProof) return;
    pending = true;
    try {
      const name = choice === "wechat" ? ticketNickname(S.suggestion) : S.me.name;
      const cancel = choice === "cancel";
      await send(cancel ? "cancelWechat" : "linkWechat", {wxProof:S.wxProof, name},
                 cancel ? "已保留当前资料" : "已绑定微信，编号不变");
    } finally {
      pending = false;
    }
  },
  join: async (_, f) => {
    if (pending || f.querySelector("[data-portrait]")?.disabled) return;
    if (!demo && !S.suggestion) return toast("请先在微信内完成授权");
    pending = true;
    try {
      let d = Object.fromEntries(new FormData(f));
      if (S.wxProof) d.wxProof = S.wxProof;
      if (drafts.avatar) d.avatar = drafts.avatar.split(",")[1];
      await send("join", d);
      drafts = {};
      if (d.wish && S.me?.posts[0]?.status === "rejected") {
        drafts.text = d.wish;
        actions.tab("wish");
      }
    } finally {
      pending = false;
    }
  },
  tab: (k) => {
    guestTab = k;
    guestRender();
  },
  dismiss: () => {
    closed = L.id;
    retainedResult = "";
    guestRender();
  },
  wish: async (_, f) => {
    let text = f.text.value;
    drafts.text = text;
    let x = await send("wish", { text });
    if (S.me.posts.find((y) => y.id === x.key)?.status !== "rejected") {
      drafts.text = "";
      if ($("textarea", app)) $("textarea", app).value = "";
      toast("祝福已提交");
    }
  },
  answer: (i) => send("answer", { idx: L.index, choice: +i }),
  packet: async (id, b) => {
    if (held()) return;
    const showValue=openPacket(b);
    let v = await api("do", { op: "claim", run: L.id, packet: id });
    if(S.live.id===v.run)showValue(v.amount);
    if ($("#amount") && S.live.id === v.run) {
      S.me.money = Math.max(S.me.money, v.total);
      $("#amount").textContent = "¥ " + money(S.me.money);
    }
  },
});
document.addEventListener("input", (e) => {
  if (role === "guest" && e.target.name) drafts[e.target.name] = e.target.value;
  if (role === "guest" && e.target.name === "name" && S?.wxProof) syncNicknameAction(e.target);
});
