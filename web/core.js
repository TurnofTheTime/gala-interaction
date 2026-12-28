"use strict";
const $ = (s, p = document) => p.querySelector(s),
  all = (s, p = document) => [...p.querySelectorAll(s)];
const app = $("#app"),
  dialog = $("dialog"),
  params = new URLSearchParams(location.search);
let role = location.pathname === "/screen" ? "screen" : location.pathname === "/mobile" ? "guest" : "admin";
let env = params.get("env") === "live" ? "live" : "rehearsal",
  demo = env === "rehearsal",
  S,
  L,
  offset = 0,
  tag = "",
  pending = false,
  online = true,
  standbyTimer = 0,
  seq = 0,
  toastId,
  screenKey = "";
const h = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
const money = (n) => (n / 100).toFixed(2),
  pad = (n) => String(n).padStart(3, "0"),
  now = () => Date.now() + offset;
const labels = {
  home: "主题背景",
  standby: "准备中",
  landing: "暖场首页",
  recap: "领奖名单",
  wall: "签到迎宾",
  opening: "开幕仪式",
  draw: "幸运抽奖",
  intro: "奖品介绍",
  rain: "红包雨",
  quiz: "竞速答题",
  photos: "照片墙",
};
const states = { idle: "展示中", play: "进行中", count: "倒计时", result: "讲解中", done: "已结束" };
const statuses = { pending: "等待审核", approved: "已通过", removed: "已撤下", rejected: "未通过" };
const badge = () => (demo ? '<span class="badge">彩排</span>' : '<span class="badge real">正式</span>');
const asset = (id) => "/asset?env=" + env + "&id=" + encodeURIComponent(id);
function toast(t) {
  let el = $("#toast");
  (dialog.open ? dialog : document.body).appendChild(el);
  el.textContent = t;
  el.classList.add("on");
  clearTimeout(toastId);
  toastId = setTimeout(() => el.classList.remove("on"), 2500);
}
const btn = (text, op, c = "", v = "") =>
  `<button type="button" data-act="${op}" data-v="${h(v)}" class="${c}">${text}</button>`;
function modal(title, body) {
  if ($("#toast", dialog)) document.body.append($("#toast"));
  dialog.innerHTML = `<div class="split"><h2>${h(title)}</h2>${btn("×", "close", "close")}</div>${body}`;
  if (!dialog.open) dialog.showModal();
}
dialog.addEventListener("close", () => {
  if ($("#toast", dialog)) document.body.append($("#toast"));
});
function replace(el, html) {
  if (el && el._html !== html) {
    el.innerHTML = html;
    el._html = html;
  }
}
function busy() {
  return !["idle", "done"].includes(L.phase);
}
function left() {
  return Math.max(0, Math.ceil(((L.resume || L.due) - (L.pause || now())) / 1000));
}
async function api(path, data, raw = false) {
  let headers = { "X-Role": role, "X-Gala": "1" };
  if (role === "screen") headers["X-Screen"] = screenKey;
  const controller = new AbortController();
  const timeout = path === "projection" && role === "screen"
    ? 2200
    : path === "state" || path.startsWith("state&") ? 4500 : 45000;
  const options = { headers, signal: controller.signal };
  if (data !== undefined) {
    options.method = "POST";
    options.body = data instanceof Blob ? data : JSON.stringify(data);
    if (!(data instanceof Blob)) headers["Content-Type"] = "application/json";
  }
  let [endpoint, ...q] = path.split("&");
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const url = "/api/" + endpoint + "?env=" + env + (q.length ? "&" + q.join("&") : "");
    const res = await fetch(url, options);
    return await readResponse(res, raw);
  } finally {
    clearTimeout(timer);
  }
}
async function readResponse(res, raw) {
  if (res.ok && raw) return res.blob();
  if (res.status === 401) {
    let err = new Error("请重新登录");
    err.auth = true;
    throw err;
  }
  if (!res.headers.get("content-type")?.includes("application/json")) throw Error("服务暂时不可用");
  let obj = await res.json();
  if (!res.ok) throw Error(obj.error);
  return obj;
}
async function clearEventMedia(rooms = ["rehearsal", "live"]) {
  await Promise.all(rooms.map(async room => {
    const media = "yh-media-" + room;
    try { localStorage.removeItem(media); } catch {}
    try {
      sessionStorage.removeItem("screen." + room);
      sessionStorage.removeItem("gala-projection-tab." + room);
    } catch {}
    try { await window.caches?.delete(media); } catch {}
  }));
}
async function refresh(force = false) {
  let id = ++seq,
    t = Date.now();
  try {
    let data = await api("state" + (tag && !force ? "&tag=" + encodeURIComponent(tag) : ""));
    if (id !== seq) return;
    offset = data.time - Math.round((t + Date.now()) / 2);
    let restored = !online;
    online = true;
    clearTimeout(standbyTimer);
    standbyTimer = 0;
    document.body.classList.remove("lost");
    if (role === "guest" && params.has("preview") && window.parent !== window) {
      const snapshot = data.same ? S : data;
      window.parent.postMessage({
        type: "gala-guest", guest: snapshot.me?.id, form: snapshot.form,
        activity: snapshot.live.module || snapshot.live.kind, phase: snapshot.live.phase,
      }, location.origin);
    }
    if (role === "guest" && !data.same && (S?.me || S?.form) && !data.me && !data.form) {
      // Drop the previous visitor's typed drafts and any open souvenir.
      drafts = {};
      guestTab = "home";
      lastPost = closed = retainedResult = "";
      clearInterval(fallTimer);
      dialog.close();
      app.replaceChildren();
    }
    if (data.same) {
      if (role === "admin") {
        S.online = data.online;
        S.projection = data.projection;
        refreshProjection();
      }
      if (!restored) {
        if (role === "screen") reportProjection();
        return;
      }
    } else {
      S = data;
      // Older venues store the original starter theme in the event database.
      // Keep a custom title, date, background or slogan intact.
      const theme = S.config?.theme;
      if (theme?.title === "银汇年会晚宴" && theme.slogan === "同心同行，共赴新程" &&
          theme.date === "2027.01.01" && !theme.background) {
        S.config.theme = { ...theme, title: "看见彼此", slogan: "开心老爸 · 喜乐娃教育" };
      }
      L = S.live;
      tag = data.tag;
    }
    render();
    if (role === "screen") reportProjection();
    if (role === "admin") refreshProjection();
  } catch (e) {
    if (id !== seq) return;
    if (e.auth && role === "admin") {
      tag = "";
      S = L = null;
      // A reachable server asking us to sign in is no longer offline.
      online = true;
      document.body.classList.remove("lost");
      if (!$("#login")) login();
      return;
    }
    if (!e.auth && !(e instanceof TypeError) && e.name !== "TimeoutError" && e.name !== "AbortError") console.error(e);
    online = false;
    tag = "";
    document.body.classList.add("lost");
    if (role === "screen") {
      releaseProjection();
      if (e.auth && screenKey) {
        screenKey = "";
        S = L = null;
        clearEventMedia([env]);
      }
      // One dropped poll should not restart an entire wall of photos or
      // interrupt arrivals. Never let an active timer run without a server.
      if (e.auth || !L || busy() || !$(".stagehead")) {
        clearTimeout(standbyTimer);
        standbyTimer = 0;
        fallback(!!e.auth);
      } else if (!standbyTimer) {
        standbyTimer = setTimeout(() => {
          standbyTimer = 0;
          if (!online) fallback();
        }, 1500);
      }
    }
    else if (!app.firstElementChild) app.innerHTML = '<div class="loading">正在重新连接…</div>';
  }
}
async function send(op, extra = {}, msg = "") {
  const d = { op, rev: S.rev, run: L.id, ...extra };
  let result;
  try {
    result = await api("do", d);
    if (msg) toast(msg);
    return result;
  } finally {
    await refresh(true);
    // A simultaneous pulse or poll can supersede the first read. Do not reopen
    // an editor with a pre-save version of the run sheet or budget.
    if (role === "admin" && result?.rev != null) {
      for (let i = 0; i < 3 && S && S.rev < result.rev; i++) {
        await refresh(true);
      }
      if (!S || S.rev < result.rev) throw Error("已提交，正在等待最新状态，请核对后再操作");
    }
  }
}
function render() {
  if (role === "admin") hostRender();
  if (role === "guest") {
    if (typeof syncSouvenir === "function") syncSouvenir();
    guestRender();
  }
  if (role === "screen") screenRender();
  clock();
}
function clock() {
  if (!L) return;
  let rem = left();
  all("[data-time]").forEach((x) => (x.textContent = rem || "—"));
  all("[data-bar]").forEach(
    (x) => (x.style.width = Math.min(100, Math.max(0, (L.due - (L.pause || now())) / 150)) + "%"),
  );
  if (typeof stageTick === "function") stageTick();
}
const actions = {
  close: () => dialog.close(),
  reload: () => location.reload(),
  full: () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(),
};
async function act(e, el) {
  if (!el) return;
  e.preventDefault();
  if (el.disabled) return;
  let key = el.dataset.act;
  try {
    el.disabled = true;
    await actions[key](el.dataset.v, el);
  } catch (err) {
    toast(err.message || "请重试");
  } finally {
    el.disabled = false;
  }
}
document.addEventListener("click", (e) => act(e, e.target.closest("button[data-act]")));
document.addEventListener("submit", (e) => {
  e.preventDefault();
  act(e, e.target);
});
function boot() {
  document.body.className = role;
  if (role === "screen") {
    if (navigator.serviceWorker)
      navigator.serviceWorker.register("/gala-worker.js", { scope: "/screen", updateViaCache:"none" }).catch(() => {});
    screenKey = location.hash.slice(1) || sessionStorage.getItem("screen." + env) || "";
    sessionStorage.setItem("screen." + env, screenKey);
    history.replaceState(null, "", location.pathname + location.search);
    startProjection();
  }
  if (role === "admin") setInterval(refreshProjection, 500);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh(true);
  });
  window.addEventListener("online", () => refresh(true));
  async function poll() {
    await refresh();
    setTimeout(
      poll,
      role === "admin" && !S
        ? 3500
        : document.hidden
          ? 3500
          : role === "guest" && L?.kind === "rain"
            ? 1400
            : L?.kind === "rain" || L?.kind === "quiz"
              ? 420
              : 700,
    );
  }
  let pulseSocket, reconnect;
  function subscribe() {
    let ws;
    try {
      ws = pulseSocket = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/api/pulse?env=" + env,
      );
    } catch {
      reconnect = setTimeout(subscribe, 5000);
      return;
    }
    ws.onmessage = (e) => {
      if (e.data === "factory-reset") {
        clearEventMedia();
        if (role === "admin" && $("#factory-reset input:disabled")) return;
        refresh(true);
        return;
      }
      if (S && S.rev !== Number(e.data)) refresh(true);
    };
    ws.onclose = () => {
      if (ws === pulseSocket) reconnect = setTimeout(subscribe, 2500);
    };
  }
  window.addEventListener("pagehide", () => {
    clearTimeout(reconnect);
    const ws = pulseSocket;
    pulseSocket = null;
    ws?.close(1000);
  });
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && !pulseSocket) {
      subscribe();
      refresh(true);
    }
  });
  poll();
  subscribe();
  setInterval(clock, 100);
}
