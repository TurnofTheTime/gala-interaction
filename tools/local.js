// UI rehearsal adapter. No credentials or network access.
role = "guest";
env = "rehearsal";
demo = true;
document.body.className = "guest";
document.head.insertAdjacentHTML(
  "beforeend",
  `<style>
.phone{padding-bottom:110px}.offline{position:fixed;left:50%;transform:translateX(-50%);bottom:0;max-width:560px;width:100%;z-index:30;background:#250711f5;padding:8px 12px calc(10px + env(safe-area-inset-bottom));font-size:12px;text-align:center;color:#ffdbac;border-top:1px solid #e9935755;backdrop-filter:blur(12px)}
.offline .row{flex-wrap:nowrap;margin-top:5px;justify-content:center;gap:4px}.offline select{width:auto;flex:1;min-width:0;margin:0;background:#541221;border-color:#925230;padding:6px;font-size:14px}
.offline button{font-size:13px;padding:4px 9px;min-height:37px}.offline .gold{width:auto;font-size:14px;min-height:36px;padding:4px 12px;border-radius:8px}#toast{z-index:40}#sky{bottom:90px}.hint{display:none}
.offphoto{max-width:100%;max-height:38vh;object-fit:contain}
</style>`,
);
const chapters = [
  "签到入场",
  "送上祝福",
  "开幕仪式",
  "幸运抽奖",
  "模拟红包雨",
  "竞速答题",
  "上传照片",
  "我的记录",
];
document.body.insertAdjacentHTML(
  "beforeend",
  `<div class="offline">本机体验　·　不联网，不转账，不保存个人信息<div class="row">${btn("‹ 上一步", "prev")}<select id="step">${chapters.map((x, i) => `<option value="${i}">${i + 1}　${x}</option>`).join("")}</select>${btn("下一步 ›", "forward", "gold")}</div></div>`,
);
let partIndex = 0,
  photo = "",
  stamp = 0;
S = { config: sample, env: "rehearsal", form: true, uploads: true, me: null,
  exampleProfile: true, wx: true, suggestion: "小满" };
function instant(k, p, ms = 0) {
  L = S.live = { kind: k, phase: p, id: String(++stamp), due: ms ? Date.now() + ms : 0 };
  return L;
}
function visitor(n) {
  return { name: n, id: 25, posts: [], records: [], money: 0 };
}
function redraw() {
  render();
}
function delay(fn, ms) {
  let v = stamp;
  setTimeout(() => {
    if (v === stamp) fn();
  }, ms);
}
function enter(i) {
  retainedResult = "";
  partIndex = i;
  $("#step").value = i;
  guestTab = "home";
  window.scrollTo(0, 0);
  if (i === 0) {
    drafts = {};
    S.me = null;
    instant("home", "idle");
  } else {
    if (!S.me) S.me = visitor("体验来宾");
    instant("wall", "idle");
    if (i === 1) guestTab = "wish";
    if (i === 2) {
      instant("opening", "play", 4000);
      delay(() => {
        L.phase = "done";
        redraw();
      }, 4000);
    }
    if (i === 3) {
      Object.assign(instant("draw", "play", 4000), { name: "幸运福袋", shown: [] });
      delay(() => {
        L.shown = [25];
        L.phase = "done";
        S.me.records.push("抽奖中奖 · 幸运福袋（模拟）");
        redraw();
      }, 4000);
    }
    if (i === 4) {
      S.me.money = 0;
      instant("rain", "count", 5000);
      L.number = 1;
      delay(() => {
        L.phase = "play";
        L.due = now() + 30000;
        redraw();
        delay(() => {
          L.phase = "done";
          L.due = 0;
          S.me.records.push("模拟红包 · ¥ " + money(S.me.money));
          redraw();
        }, 30000);
      }, 5000);
    }
    if (i === 5) {
      let q = sample.quiz.questions[0];
      Object.assign(instant("quiz", "play", 15000), {
        index: 0,
        total: 1,
        title: "友好竞速",
        text: q.text,
        options: q.options,
      });
      delay(() => finishQuiz(), 15000);
    }
    if (i === 6) guestTab = "photo";
    if (i === 7) guestTab = "records";
  }
  redraw();
}
function finishQuiz() {
  if (L.phase === "done") return;
  let points = L.choice === 2 ? 800 + Math.round((200 * Math.max(0, L.due - now())) / 15000) : 0;
  Object.assign(L, {
    phase: "done",
    correct: 2,
    note: "一小时等于 3,600 秒。",
    points,
    standing: { score: points, rank: points ? 1 : 6 },
    places: 3,
    prize: "模拟礼物",
  });
  S.me.records.push("答题 · " + points + " 分");
  redraw();
}
function addWish(text) {
  if (!text) return;
  S.me.posts.unshift({
    kind: "wish",
    body: text,
    status: text.includes("违规测试") ? "rejected" : "approved",
  });
}
Object.assign(actions, {
  prev: () => enter(Math.max(0, partIndex - 1)),
  forward: () => enter((partIndex + 1) % chapters.length),
  join: (_, f) => {
    if (f.querySelector("[data-portrait]")?.disabled) return;
    let fd = new FormData(f);
    if (!fd.get("name").trim()) return toast("请填写昵称");
    S.me = visitor(fd.get("name"));
    if (drafts.avatar) S.me.avatar = drafts.avatar;
    drafts = {};
    addWish(fd.get("wish"));
    instant("wall", "idle");
    redraw();
  },
  wish: (_, f) => {
    addWish(f.text.value);
    f.text.value = drafts.text = "";
    redraw();
    toast("本地模拟提交");
  },
  packet: (_, el) => {
    if (L.phase !== "play") return;
    const showValue=openPacket(el);
    let v = Math.floor(1 + Math.random() * 260);
    S.me.money += v;
    $("#amount").textContent = "¥ " + money(S.me.money);
    showValue(v);
  },
  answer: (i) => {
    L.choice = +i;
    finishQuiz();
  },
});
$("#step").onchange = (e) => enter(+e.target.value);
document.addEventListener("change", (e) => {
  if (e.target.dataset.upload === "photo" && e.target.files[0]) {
    if (photo) URL.revokeObjectURL(photo);
    photo = URL.createObjectURL(e.target.files[0]);
    if (S.me.posts.filter((x) => x.kind === "photo").length >= 5) return toast("最多 5 张");
    S.me.posts.unshift({ kind: "photo", status: "pending" });
    redraw();
    $(".sub").insertAdjacentHTML("beforeend", `<img class="offphoto" src="${photo}">`);
    toast("仅本机预览，未上传");
  }
});
enter(0);
setInterval(clock, 150);
