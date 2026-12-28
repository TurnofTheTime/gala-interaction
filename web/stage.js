const held = () => !!(L.pause || L.resume);
const countdown = () => '<b data-time class="timer"></b>';
function curtain() {
  return L.pause
    ? '<div class="veil"><div>活动暂时暂停<small>请稍候，精彩继续</small></div></div>'
    : L.resume
      ? '<div class="veil"><div>准备继续' + countdown() + "</div></div>"
      : "";
}
const rankList = (rows, cash) =>
  `<div class="ranking">${rows
    .slice(0, 10)
    .map(
      (a, i) =>
        `<div class="${(a.rank || i + 1) <= 3 ? "podium" : ""}"><strong>${String(a.rank || i + 1).padStart(2, "0")}</strong><span class="${rows.filter((z) => z.name === a.name).length > 1 ? "duplicate" : ""}">${h(a.name)} <small>${pad(a.id)}</small></span><b>${cash ? "¥ " + money(a.amount) : a.score + " 分"}</b>${cash ? "" : `<small>${a.delta > 0 ? "↑ " + a.delta : a.delta < 0 ? "↓ " + -a.delta : "–"}</small>`}</div>`,
    )
    .join("")}</div>`;
// Fixed composition keeps the projection and the console in step across polls.
function rainOverture() {
  const trails = Array.from({length: 52}, (_, i) =>
    `<i style="--turn:${(i*137.508).toFixed(2)}deg;--dist:${21 + (i * 31 % 22)}cqw;--lead:${(i*59%600)}ms"></i>`
  ).join("");
  const packets = [[5,11,-23,6],[19,35,14,4],[10,68,16,8],[24,87,-14,4],[73,15,24,5],
    [88,30,-16,8],[76,67,17,5],[94,85,28,4],[26,9,18,2.8],[70,87,-21,3],[2,45,13,3],[89,3,7,3.4]]
    .map(([x,y,a,w],i) => `<i style="left:${x}%;top:${y}%;--tilt:${a}deg;--w:${w}cqw;--lag:${-i*.91}s"><b>福</b></i>`).join("");
  return `<div class="rain-packets" aria-hidden="true">${packets}</div>
    <div class="rain-dial rain-count">
      <div class="rain-sparks" aria-hidden="true">${trails}</div>
      <svg viewBox="0 0 300 300" aria-hidden="true">
        <circle cx="150" cy="150" r="148" stroke-width=".5" opacity=".7"/>
        <circle cx="150" cy="150" r="141" stroke-width="5" stroke-linecap="butt" pathLength="100" stroke-dasharray=".2 .8" opacity=".68"/>
        <circle cx="150" cy="150" r="133" stroke-width="1.2" opacity=".5"/>
        <circle class="rain-hand" cx="150" cy="150" r="133" stroke-width="3.2" pathLength="1" stroke-dasharray="1 1" transform="rotate(-90 150 150)"/>
        <circle cx="150" cy="150" r="128" stroke-width=".35" opacity=".6"/>
      </svg>
      <h2>红包雨</h2>
      <strong class="rain-seconds" role="timer"></strong>
      <div class="rain-unit">第 ${L.number} 轮</div>
    </div><p class="rain-cue">拿起手机　准备开抢</p>`;
}
// A holding page is deliberately independent of the award and question data.
const stageInvitations = {
  draw: ["幸运抽奖", "Lucky Draw", "请留意大屏上的昵称和编号"],
  quiz: ["竞速答题", "Quiz Time", "拿起手机，选出你心中的答案"],
  rain: ["红包雨", "Good Luck", "准备好手机，点一点落下的红包"],
  opening: ["开幕仪式", "Welcome", "请大家入座，晚宴即将开始"],
};
function invitationPage() {
  const [title, caption, hint] = stageInvitations[L.module] || stageInvitations.opening;
  return `<div class="stage-invitation"><span lang="en">${caption}</span><h1>${title}</h1><p>${hint}</p></div>`;
}
// The wall stays on air from the first arrival. Keep this line independent
// of the moving wishes so neither a check-in nor a title edit restarts them.
function welcomeArrivals() {
  const panel = $(".stage .wall-welcome");
  if (!panel) return;
  const title = L.title || S.config.theme.title;
  const heading = $(".welcome-title",panel);
  if (heading.textContent !== title) {
    heading.textContent = title;
    heading.style.setProperty("--title-size",Math.min(4.5,31/Array.from(title).length)+"cqw");
  }
  const list = $(".arrival-window",panel);
  const arrivals = S.arrivals;
  // Every snapshot is the full list in registration order. Show only the
  // latest guest on entry, then advance once per new ID, including bursts.
  const initial = list.cursor == null || list.cursor > arrivals.length;
  const time = now();
  if (initial) {
    list.cursor = arrivals.length;
    list.nextAt = 0;
  }
  if (held()) list.frozenAt ??= time;
  else if (list.frozenAt != null) {
    list.nextAt += Math.max(0,time-list.frozenAt);
    list.frozenAt = null;
  }
  const pending = arrivals.length - list.cursor;
  if (pending && !held() && time >= list.nextAt) {
    list.cursor++;
    list.nextAt = time + (pending > 8 ? 850 : 1650);
  }
  const person = arrivals[list.cursor-1];
  const key = person ? String(person.id) : S.qr ? "scan" : "welcome";
  if (list.dataset.current === key) return;
  list.dataset.current = key;
  const line = document.createElement("div");
  line.className = "arrival";
  if (person) {
    line.dataset.arrival = person.id;
    const name = document.createElement("strong");
    name.dir = "auto";
    name.textContent = person.name;
    line.append(name, " 加入了晚宴");
  } else line.textContent = S.qr ? "扫码签到，欢迎入席" : "欢迎各位来宾入席";
  if (list.children.length > 1) list.lastElementChild.remove();
  const previous = list.firstElementChild;
  if (previous && !initial && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    // Animate only the two lines of type, never rebuild the wish stream.
    previous.className = "arrival leaving";
    previous.setAttribute("aria-hidden","true");
    previous.onanimationend = () => previous.remove();
    line.classList.add("arriving");
    list.prepend(line);
  } else list.replaceChildren(line);
}
function sceneCenter() {
  const t = S.config.theme;
  switch (L.kind) {
    case "standby": return invitationPage();
    case "opening": {
      const text = L.phase === "done" ? L.finale || "盛会启幕" : L.title || "同 心 启 幕";
      return `<div class="opening" style="font-size:${Math.min(6, 44 / Array.from(text).length)}cqw">${h(text)}</div>`;
    }
    case "intro":
      return `<div class="mainprize">${L.media ? (L.media.startsWith("v") ? `<video muted autoplay playsinline src="${asset(L.media)}"></video>` : `<img src="${asset(L.media)}">`) : '<div class="gift">福</div>'}<h1>${h(L.name)}</h1></div>`;
    case "recap":
      return `<h2>${h(L.name)} · 领奖名单</h2><p>${L.prize ? h(L.prize) + "　·　" : ""}共 ${L.winners.length} 人</p><div class="prizes">${L.winners.map(a => `<b>${h(a.name)}<small>${pad(a.id)}</small></b>`).join("")}</div>`;
    case "draw": {
      if (L.phase === "done" && !L.winners.length)
        return `<h2>${h(L.name)}</h2><p>本轮已结束，暂无中奖来宾</p>`;
      let n = L.cards.length;
      let cards = L.cards
        .map((a, i) => {
          let y = 1 - (2 * (i + 0.5)) / n,
            theta = i * 2.4,
            rad = Math.sqrt(1 - y * y) * 15;
          return `<i style="transform:translate3d(${(Math.cos(theta) * rad).toFixed(2)}cqw,${(y * 15).toFixed(2)}cqw,${(Math.sin(theta) * rad).toFixed(2)}cqw) rotateY(${1.57 - theta}rad)">${h(a.name)}<br>${pad(a.id)}</i>`;
        })
        .join("");
      return `<h2>${h(L.name)} · ${L.phase === "done" ? "中奖名单" : "幸运抽奖"}</h2>${L.phase !== "done" ? `<div class="globe">${cards}</div>` : ""}<div class="prizes">${L.winners.map((a) => `<b>${h(a.name)}<small>${pad(a.id)}</small></b>`).join("")}</div>`;
    }
    case "rain": {
      if (L.phase === "done") {
        const top = S.top || [];
        if (top.length && window.rainAwardsMarkup) return window.rainAwardsMarkup(Math.min(top.length,10),L.number);
        return `<h2>本轮手气榜</h2>${top.length ? rankList(top.slice(0, 10), true) : "<p>本轮暂无领取记录</p>"}`;
      }
      if (L.phase === "count") return rainOverture();
      return `<div class="rain-dial">
        <svg viewBox="0 0 300 300" aria-hidden="true">
          <circle cx="150" cy="150" r="147" stroke-width=".65" opacity=".45"/>
          <circle cx="150" cy="150" r="136" stroke-width="7" stroke-dasharray=".45 1.55" pathLength="120" opacity=".63"/>
          <circle cx="150" cy="150" r="135" stroke-width="11" stroke-dasharray=".18 4.82" pathLength="60"/>
          <circle cx="150" cy="150" r="125" stroke-width="1" opacity=".32"/>
          <circle class="rain-hand" cx="150" cy="150" r="125" stroke-width="3.2" pathLength="1" stroke-dasharray="1 1" transform="rotate(-90 150 150)"/>
        </svg>
        <h2>红包雨</h2>
        <strong class="rain-seconds" role="timer">30</strong>
        <div class="rain-unit">剩余秒数</div>
      </div>
      <p class="rain-cue">第 ${L.number} 轮　·　点击手机上落下的红包</p>`;
    }
    case "quiz":
      if (L.aborted) return "<h1>本轮已结束</h1>";
      if (L.phase === "done") {
        const answer = `<div class="final-answer">末题答案　${"ABCD"[L.correct]}　${h(L.options[L.correct])}　·　${L.bins[L.correct]} 人答对</div>`;
        const awards = S.top.length
          ? rankList(S.top, false) + `<p>${L.awardCount} 人获奖　·　${h(L.prize)}</p>`
          : "<p>本轮暂无获奖来宾</p>";
        return `<h2>${h(L.title)} · 本轮排名</h2>${answer}${awards}`;
      }
      return `<h2>第 ${L.index + 1} / ${L.total} 题　${L.phase === "play" ? countdown() : "答题结果"}</h2><h3>${h(L.text)}</h3><div class="quizresults"><div class="options">${L.options.map((o, i) => `<div class="${L.correct === i ? "good" : ""}">${"ABCD"[i]}　${h(o)} ${L.bins ? " · " + L.bins[i] + " 人" : ""}</div>`).join("")}</div>${L.bins && S.top?.length ? rankList(S.top, false) : ""}</div>${L.rise?.length ? "<p>进步最快　" + L.rise.map(h).join("、") + "</p>" : ""}`;
    case "photos":
      return '<div id="rotation" class="photo-rotation"></div>';
    case "wall":
      if (S.arrivals) return `<section class="wall-welcome">
        <h1 class="welcome-title"></h1>
        <div class="arrival-window" aria-live="polite" aria-atomic="true"></div>
      </section><div id="rotation"></div>`;
      return '<div id="rotation"></div>';
    default:
      return `<div class="welcome"><span>${h(t.date)}</span><h1 style="--headline:${Math.min(8.6, 70 / Array.from(t.title).length)}cqw">${h(t.title)}</h1><p lang="en">Happy New Year</p></div>`;
  }
}
let stageKey = "",
  stagePage = -1;

// The same view runs on the projector and in the operator's monitor. Keep the
// canvas outside .center so a new batch of winners never restarts the scene.
let orbitView = null;
function releaseOrbit(view = orbitView) {
  if (!view || view !== orbitView) return;
  orbitView = null;
  view.stage.classList.remove("orbit-ready");
  view.layer.remove();
  try { view.player?.destroy(); } catch { /* Never block a scene change. */ }
}
function updateOrbit(stage, safe) {
  const roster = L.drawRoster || L.cards;
  if (orbitView && (orbitView.stage !== stage || orbitView.run !== L.id ||
      L.kind !== "draw" || (L.phase === "done" && !L.winners.length))) releaseOrbit();
  if (L.kind !== "draw" || !roster?.length || (L.phase === "done" && !L.winners.length) ||
      stage.failedOrbit === L.id || typeof window.createGalaOrbit !== "function") return;
  let view = orbitView;
  try {
    if (!view) {
      const layer = document.createElement("div");
      layer.className = "orbit-layer";
      layer.innerHTML = '<canvas class="orbit-canvas" aria-hidden="true"></canvas>' +
        '<div class="orbit-titles" aria-hidden="true"><span lang="en"></span><h2></h2></div>' +
        '<div class="orbit-caption"><span></span><small></small></div>';
      stage.insertBefore(layer, $(".stagehead", stage));
      const canvas = $("canvas", layer);
      view = orbitView = { stage, layer, run: L.id };
      view.onError = () => {
        if (view !== orbitView) return;
        stage.failedOrbit = view.run;
        releaseOrbit(view);
      };
      view.onPage = (index, count) => {
        if (view === orbitView)
          $(".orbit-caption small", layer).textContent = count > 1 ? `第 ${index + 1} / ${count} 页` : "";
      };
      canvas.addEventListener("webglcontextlost", view.onError, {once:true});
      view.player = window.createGalaOrbit(canvas);
    }
    const { layer } = view;
    const published = L.winners.length;
    // On a redraw the previous winners are retained in the ledger, but
    // they are outside the new pool. Keep the tracks moving until a new pick.
    const pool = new Set(roster.map(person => person.id));
    const waitingForRedraw = L.phase !== "done" && published > 0 &&
      !L.winners.some(person => pool.has(person.id));
    const total = L.drawTotal;
    const title = $(".orbit-titles h2", layer);
    title.textContent = L.name;
    title.style.fontSize = Math.min(4.73, 61 / Math.max(1, Array.from(L.name).length)) + "cqw";
    $(".orbit-titles span", layer).textContent = L.phase === "done" ? "Congratulations" : "Lucky Draw";
    $(".orbit-caption span", layer).textContent = L.phase === "done"
      ? `已揭晓 ${published} 位　·　请上台领奖`
      : waitingForRedraw ? `已保留 ${published} 位　·　补抽 ${total - published} 位`
      : published ? `已揭晓 ${published}${total ? " / " + total : ""} 位`
      : total ? `${roster.length} 位候选　·　抽取 ${total} 位` : "正在抽取幸运来宾";
    const theme = S.config.theme;
    view.player.update({
      run: L.id, roster, winners: waitingForRedraw ? [] : L.winners, phase: L.phase, held: held(), aborted: !!L.aborted,
      drawDuration: L.drawDuration, drawTotal: total, due: L.due, now: now(), theme,
      safeLeft: S.qr && theme.corner === "left" ? safe / 100 : 0,
      safeRight: S.qr && theme.corner === "right" ? safe / 100 : 0,
      onPage: view.onPage, onError: view.onError,
    });
    if (view === orbitView) stage.classList.add("orbit-ready");
  } catch {
    stage.failedOrbit = L.id;
    releaseOrbit(view);
  }
}
// Keep the outgoing paper and its artwork only. Never copy a WebGL canvas,
// a video, or a live timer. A new cue interrupts the turn immediately.
function turnStagePage(stage, section) {
  const previous = stage.dataset.section;
  if (previous === section && stage.dataset.scene === L.kind && !held()) return;
  stage.querySelector(".stage-leaf")?.remove();
  if (!previous || previous === section || held() ||
      !["standby", "home", "wall", "photos"].includes(L.kind) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const leaf = document.createElement("div");
  leaf.className = "stage-leaf";
  leaf.setAttribute("aria-hidden","true");
  leaf.style.backgroundImage = getComputedStyle(stage, "::before").backgroundImage;
  const center = $(".center", stage);
  const art = center.querySelector(".stage-invitation, .welcome, .gallery, .wishPair");
  if (art) {
    const face = document.createElement("div");
    face.className = "leaf-content";
    const box = getComputedStyle(center);
    for (const key of ["left","top","width","height"]) face.style[key] = box[key];
    face.append(art);
    leaf.append(face);
    center._html = null;
  }
  const release = e => {
    if (e.animationName === "stage-page-turn") leaf.remove();
  };
  leaf.addEventListener("animationend", release);
  leaf.addEventListener("animationcancel", release);
  stage.append(leaf);
}
// x and y are fractions of the available travel, so a larger code still
// fits on screen. Keep projection and monitor geometry in stage units.
function scanLayout(theme) {
  return {size:theme.size, x:theme.qrX ?? (theme.corner==="left"?0:100),
    y:theme.qrY ?? 100, layer:theme.qrLayer || "front"};
}
function positionScan(stage, layout) {
  const {size,x,y,layer}=layout, code=$(".scan",stage);
  const w=size*.122, h=w*1.16, edge=1.65;
  const left=edge+(100-2*edge-w)*x/100;
  const top=edge+(56.25-2*edge-h)*y/100;
  const side=x<50 ? "left":"right";
  code.className="scan "+side;
  code.style.width=w+"%";
  stage.dataset.qrLayer=S.qr?layer:"off";
  stage.style.setProperty("--qr-w",w+"cqw");
  stage.style.setProperty("--qr-x",left+"%");
  stage.style.setProperty("--qr-y",`calc(${y}% + ${top-56.25*y/100}cqw)`);
  // Keep a clear column on the larger side of the code, only if the
  // code reaches the text. The poster itself never changes size.
  const welcome=stage.classList.contains("welcoming");
  const avoid=S.qr && (welcome ? layer!=="behind" && top<40.25 : layer==="avoid" && top<37.5);
  const reserve=avoid?(side==="left"?left+w+1.3:100-left+1.3):0;
  stage.style.setProperty("--wish-left",(side==="left"?reserve:0)+"%");
  stage.style.setProperty("--wish-right",(side==="right"?reserve:0)+"%");
  stage.style.setProperty("--pair-scale",Math.min(1,(100-reserve)/84));
  const head=S.qr && (welcome || layer==="avoid") && top<(welcome?12:7.7);
  if (welcome) {
    const space = !head ? 100 : side==="left" ? 100-left-w : left;
    stage.style.setProperty("--welcome-scale",Math.min(1,(space-3)/66));
    stage.classList.toggle("welcome-compact",space<84);
  }
  stage.style.setProperty("--head-left",head && side==="left"?left+w+1.6+"%":"");
  stage.style.setProperty("--head-right",head && side==="right"?100-left+1.6+"%":"");
  const safe=S.qr && layer!=="behind" && (x<=20 || x>=80);
  stage.classList.toggle("safeRight",safe && side==="right");
  stage.classList.toggle("safeLeft",safe && side==="left");
  const inset=Math.max(14,w+4);
  stage.style.setProperty("--safe",inset+"cqw");
  return safe?inset:0;
}
// A dropped image request must not leave the code broken until the next
// minute. Retry only the current element, never a retired or hidden code.
function retryScanImage() {
  const image = this;
  image.style.visibility = "hidden";
  const delay = Math.min(5000, (image.retryDelay || 500) * 2);
  image.retryDelay = delay;
  setTimeout(() => {
    if (!image.isConnected) return;
    if (online && !document.hidden) image.src = image.src;
    else retryScanImage.call(image);
  }, delay);
}
function paintStage() {
  let stage = $(".stage");
  if (!stage) return;
  const section = L.kind === "standby" ? L.module : L.kind === "intro" ? "draw" : L.kind;
  turnStagePage(stage, section);
  stage.dataset.section = section;
  let theme = S.config.theme;
  let bg = theme.background ? `url("${asset(theme.background)}")` : "";
  if(L.kind==="rain" && L.phase==="done" && !L.aborted && stage.dataset.phase==="play" &&
     stage.dataset.scene==="rain" && S.top?.length && !matchMedia("(prefers-reduced-motion: reduce)").matches){
    const clockFace=$(".rain-dial",stage);
    if(clockFace){
      const box=clockFace.getBoundingClientRect(), bounds=stage.getBoundingClientRect();
      const exit=clockFace.cloneNode(true);
      exit.classList.add("rain-out");
      exit.setAttribute("aria-hidden","true");
      $(".rain-seconds",exit).textContent="0";
      $(".rain-hand",exit).style.strokeDashoffset=1;
      exit.style.left=box.left-bounds.left+"px";exit.style.top=box.top-bounds.top+"px";
      exit.addEventListener("animationend",()=>exit.remove(),{once:true});
      stage.append(exit);
    }
  }
  stage.dataset.scene = L.kind;
  stage.dataset.phase = L.phase;
  stage.classList.toggle("customArt", !!bg);
  stage.style.setProperty("--back", bg || "none");
  stage.classList.toggle("hold", held());
  const welcoming = L.kind === "wall" && !!S.arrivals;
  stage.classList.toggle("welcoming",welcoming);
  const safe = positionScan(stage,scanLayout(theme));
  stage.classList.toggle("cloud-on",L.kind==="wall" && !!window.syncWishStream &&
    S.posts.filter(p=>p.kind==="wish" && p.status==="approved").length>=6);
  replace($(".center", stage), sceneCenter());
  updateOrbit(stage, safe);
  let heading = L.kind === "home" ? theme.slogan : theme.title;
  stage.style.setProperty("--wall-title", Math.min(3.45, 49 / Array.from(theme.title).length) + "cqw");
  if (welcoming) {
    heading = L.slogan || theme.slogan;
    if (heading === (L.title || theme.title)) heading = "";
  }
  let edition = !welcoming && L.kind === "wall" && (L.slogan || Array.from(theme.title).length <= 10)
    ? `<em>${h(/^\d{4}/.exec(theme.date)?.[0] || "")}</em><small>${h(L.slogan || theme.slogan)}</small>`
    : "";
  replace($(".stagehead", stage), `<b>${h(heading)}</b>${edition}${badge()}<span>${S.count} 位来宾已签到</span>`);
  let code = $(".scan", stage);
  if (L.kind !== "photos" || !S.qr) code.removeAttribute("data-brand");
  const reverse = L.kind === "photos"
    ? '<span class="photo-brand"><img alt="开心老爸" src="/ui/happy-dad.webp"></span>' : "";
  replace(
    code,
    !S.qr ? "" : `<img alt="签到码" src="${h((S.url || "").replace("/enter?", "/api/qr?"))}"><b>${L.kind === "photos" && S.uploads ? "扫码上传照片" : "扫码签到"}</b>${reverse}`,
  );
  const scanImage = code.firstElementChild;
  if (scanImage && S.url?.includes("/enter?") && !scanImage.onerror) {
    scanImage.onerror = retryScanImage;
    scanImage.onload = () => {
      scanImage.style.visibility = "";
      scanImage.retryDelay = 0;
    };
  }
  replace($(".overlay", stage), curtain());
  if (L.id !== stageKey) {
    stageKey = L.id;
    stagePage = -1;
  }
  if (role === "screen") {
    let media = $(".center video");
    if (media) {
      if (held()) media.pause();
      else if (media.paused && !media.ended) media.play().catch(() => {});
    }
  }
  stageTick();
}
function paintWishes(rot, posts) {
  // Both projections receive the same newest-first list. Prefer an older
  // neighbour so incoming wishes never restart the current pair's entrance.
  const first = Math.max(0, posts.findIndex(x => x.id === L.focus));
  const second = posts[first + 1] || posts[first - 1];
  replace(rot, '<div class="wishPair"><div></div><div></div></div>');
  [posts[first], second].forEach((post, i) => {
    const row = rot.firstElementChild.children[i];
    if (!post) return replace(row, "");
    const size = Math.min(3.95, 68 / Array.from(post.body).length);
    const number = post.who ? ` · <em>${h(pad(post.who))}</em>` : "";
    replace(row, `<div class="wish" data-post="${h(post.id)}"><h1 style="--line-size:${size}cqw">${h(post.body)}</h1><p>${h(post.name)}${number}</p></div>`);
  });
}
function rainTimeLeft() {
  const duration = L.phase === "count" ? 5000 : 30000;
  return Math.min(duration, Math.max(0, L.due - (L.pause || L.resume || L.previewAt || now())));
}
function syncRainDial() {
  const dial = $(".rain-dial"), mobile = $("[data-rain-clock]");
  if (!dial && !mobile) return;
  const duration = L.phase === "count" ? 5000 : 30000;
  const ms = rainTimeLeft();
  const label = String(Math.ceil(ms / 1000));
  if (mobile && mobile.textContent !== label) mobile.textContent = label;
  if (!dial) return;
  const number = $(".rain-seconds", dial);
  if (number.textContent !== label) {
    if (L.phase === "count") {
      const digit = document.createElement("span");
      digit.textContent = digit.dataset.digit = label;
      number.replaceChildren(digit);
    } else number.textContent = label;
  }
  $(".rain-hand", dial).style.strokeDashoffset = 1 - ms / duration;
  dial.classList.toggle("last-seconds", L.phase === "play" && ms <= 5000);
}
function stageTick() {
  if (orbitView && !orbitView.stage.isConnected) releaseOrbit();
  if (!L) return;
  if (L.kind === "rain" && L.phase !== "done") syncRainDial();
  if (role !== "guest") {
    window.syncRainCurtain?.();
    window.syncRainNeedle?.();
    window.syncRainAwards?.();
  }
  if (role === "guest") return;
  if (L.kind === "photos") {
    const root = $(".stage .photo-rotation");
    if (root) window.paintPhotoWall(root);
    return;
  }
  if (L.kind==="wall") {
    if (S.arrivals) welcomeArrivals();
    const rot=$("#rotation");
    if (!rot || (rot._snapshot===S.posts && rot._focus===L.focus && rot._paused===held())) return;
    rot._snapshot=S.posts;
    rot._focus=L.focus;
    rot._paused=held();
    const wishes=S.posts.filter(p=>p.kind==="wish" && p.status==="approved");
    if (rot.closest(".cloud-on")) return window.syncWishStream(rot,wishes);
    if ($(".wish-stream",rot)) rot._html=null;
    if (!wishes.length) return replace(rot,"<h1>新年好，老朋友</h1><p>写下今晚的第一句祝福吧</p>");
    return paintWishes(rot,wishes);
  }
  if (held()) return;
  if (L.kind === "quiz" && S.top?.length > 10 && $(".stage .ranking")) {
    let page = Math.floor(Math.max(0, now() - (L.settled || now())) / 5500) % Math.ceil(S.top.length / 10);
    let box = $(".stage .ranking");
    if (box.dataset.page !== String(page)) {
      let tmp = document.createElement("div");
      tmp.innerHTML = rankList(S.top.slice(page * 10, page * 10 + 10), false);
      box.innerHTML = tmp.firstElementChild.innerHTML;
      box.dataset.page = String(page);
    }
  }
  if (orbitView) return;
  // Even a projector without WebGL can cycle everyone in the frozen roster.
  const roster = L.drawRoster;
  if (L.kind === "draw" && roster?.length > L.cards.length && L.cards.length) {
    const globe = $(".stage .globe");
    const elapsed = (L.drawDuration || 6000) - Math.max(0, L.due - now());
    const page = Math.floor(Math.max(0, elapsed) / 1450);
    if (globe && globe.page !== page) {
      globe.page = page;
      [...globe.children].forEach((el, i) => {
        const guest = roster[(page * L.cards.length + i) % roster.length];
        el.innerHTML = `${h(guest.name)}<br>${pad(guest.id)}`;
      });
    }
  }
  let group = $(".stage .prizes");
  if (group && group.children.length > 12) {
    let idx = Math.floor(now() / 5000) % Math.ceil(group.children.length / 12);
    [...group.children].forEach((x, i) => (x.hidden = Math.floor(i / 12) !== idx));
  }
}
const stageHTML =
  '<div class="stage"><div class="ornament"></div><div class="stagehead"></div><div class="center"></div><div class="scan"></div><div class="overlay"></div></div>';
let cacheSignature = "",
  offlineURLs = [];
async function remember() {
  const t = S.config.theme,
    media = {
      title: t.title,
      slogan: t.slogan,
      background: t.background,
      sound: t.sound,
      prize: S.prizeAsset,
    };
  const text = JSON.stringify(media);
  if (cacheSignature === text || !window.caches) return;
  cacheSignature = text;
  try {
    const c = await caches.open("yh-media-" + env);
    const links = [media.background, media.sound, media.prize].filter(Boolean).map(asset);
    for (const url of links) if (!(await c.match(url))) await c.add(url);
    if (cacheSignature !== text) return;
    localStorage.setItem("yh-media-" + env, text);
    for (const old of await c.keys())
      if (!links.includes(new URL(old.url).pathname + new URL(old.url).search)) await c.delete(old);
  } catch {
    cacheSignature = "";
  }
}
function screenRender() {
  remember();
  offlineURLs.forEach((x) => URL.revokeObjectURL(x));
  offlineURLs = [];
  if (!$(".stagehead"))
    app.innerHTML =
      stageHTML +
      '<div class="fullbar">' +
      btn("全屏显示", "full") +
      btn("开启会场音频", "audio") +
      "</div><audio loop></audio>";
  paintStage();
  let audio = $("audio"),
    src = S.config.theme.sound;
  if (audio.dataset.id !== src) {
    audio.dataset.id = src;
    audio.src = src ? asset(src) : "";
  }
  if (held()) audio.pause();
  else if (audio.dataset.allow && src) audio.play().catch(() => {});
}
actions.audio = async () => {
  let audio = $("audio");
  if (!S.config.theme.sound) return toast("尚未设置音频");
  if (audio.paused) {
    await audio.play();
    audio.dataset.allow = "1";
  } else {
    audio.pause();
    delete audio.dataset.allow;
  }
};
async function fallback(expired = false) {
  const message = expired ? "投屏授权已过期，请从管理台重新开启大屏" : "正在重新连接…";
  const hint = $(".standby .fullbar span");
  if (hint && (!expired || hint.textContent === message)) {
    hint.textContent = message;
    return;
  }
  releaseOrbit();
  let t;
  if (expired) {
    cacheSignature = "";
    offlineURLs.forEach(x => URL.revokeObjectURL(x));
    offlineURLs = [];
  } else {
    t = S?.config.theme;
    try {
      t = JSON.parse(localStorage.getItem("yh-media-" + env)) || t;
    } catch {}
  }
  app.innerHTML = `<div class="stage standby"><div class="center"><h1>${h(t?.title || "看见彼此")}</h1><p>${h(t?.slogan || "开心老爸 · 喜乐娃教育")}</p></div><div class="fullbar"><span>${message}</span></div></div>`;
  if (!t || !window.caches) return;
  const stage = $(".standby");
  const c = await caches.open("yh-media-" + env).catch(() => null);
  if (!c || !stage?.isConnected) return;
  for (const key of ["background", "prize", "sound"]) {
    if (!t[key]) continue;
    const res = await c.match(asset(t[key])).catch(() => null);
    if (!res || !stage.isConnected) continue;
    const blob = await res.blob().catch(() => null);
    if (!blob || !stage.isConnected) continue;
    const src = URL.createObjectURL(blob);
    offlineURLs.push(src);
    if (key === "background") stage.style.setProperty("--back", 'url("' + src + '")');
    else {
      const button = document.createElement("button");
      button.textContent = key === "sound" ? "本地音频" : "本地奖品";
      button.onclick = () => {
        let media = document.createElement(
          key === "sound" ? "audio" : blob.type.startsWith("video") ? "video" : "img",
        );
        media.src = src;
        media.controls = true;
        media.style.maxWidth = "75%";
        media.style.maxHeight = "90%";
        $(".center", stage).replaceChildren(media);
        if (media.play) media.play().catch(() => {});
      };
      $(".fullbar", stage).append(button);
    }
  }
}
