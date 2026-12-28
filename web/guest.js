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
    let expired = !S.form;
    let wx = S.wx
      ? S.suggestion
        ? btn("使用微信昵称", "nickname", "link")
        : `<a href="/wx/begin?env=${env}">使用微信昵称</a>`
      : "";
    guestPanel(
      view,
      `<div class="invitation"><h1 class="${theme.title.length > 6 ? "long-title" : ""}">${h(theme.title)}</h1><p lang="en">Happy New Year</p></div>` +
        (expired
          ? '<div class="paper"><h2>请扫描大屏签到码</h2><p>签到码每分钟更新，请使用最新的二维码进入。</p></div>'
          : `<form class="paper" data-act="join">
              <h2>晚宴签到</h2>
              <label>来宾昵称 <i>必填</i>${wx}<input required maxlength="8" name="name" placeholder="请输入昵称，最多 8 字"></label>
              <label>新年祝福 <i>选填</i><textarea name="wish" rows="2" maxlength="20" placeholder="写给大家的一句话，最多 20 字"></textarea></label>
              <button class="gold">立即签到</button>
              <p>${!demo && !S.suggestion ? "正式签到需先验证微信身份" : "祝福通过审核后，将在现场大屏滚动展示"}</p>
            </form>`),
    );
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
        <p>新年晚宴　/　入场票</p><h1><i>№</i> ${pad(m.id)}</h1><h2>${h(m.name)}</h2>
      </div>
      <div class="paper lobby">
        <div class="split"><b>签到成功</b><small>${h(theme.date)}</small></div>
        <div class="current">晚宴现场　·　${onStage}</div>
        ${latest ? `<div class="last-wish"><div class="split"><b>我的祝福</b><small>${statuses[latest.status]}</small></div><p>${latest.status === "rejected" ? "暂时没能上墙，换个说法再试试吧" : h(latest.body)}</p></div>` : ""}
        ${btn(latest ? "再送一句祝福" : "送上祝福", "tab", "gold", "wish")}
        <div class="row">${S.uploads ? btn("分享照片", "tab", "", "photo") : ""}${btn("我的记录", "tab", "", "records")}</div>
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
  souvenir: () => showSouvenir(),
  nickname: () => {
    const input = $('#guestview [name="name"]');
    const nick = S.suggestion.trim();
    const parts = typeof Intl.Segmenter==="function"
      ? Array.from(new Intl.Segmenter("zh",{granularity:"grapheme"}).segment(nick), part=>part.segment)
      : Array.from(nick);
    let name = "";
    for (const part of parts) {
      if ((name + part).length > input.maxLength) break;
      name += part;
    }
    drafts.name = input.value = name.trim();
    if (name !== nick) {
      input.focus();
      toast("微信昵称较长，已帮你缩短，签到前可以修改");
    }
  },
  join: async (_, f) => {
    if (pending) return;
    pending = true;
    try {
      let d = Object.fromEntries(new FormData(f));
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
});
