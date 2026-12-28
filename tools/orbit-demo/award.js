(() => {
  "use strict";
  const storageKey = "banquet.preview.awardTitle";
  const countKey = "banquet.preview.awardCount";
  const validCount = n => Number.isInteger(n) && n >= 1 && n <= 200;
  const fallback = "恭喜获奖";
  const options = ["特等奖", "一等奖", "二等奖", "三等奖", fallback];
  const valid = s => s.length > 0 && Array.from(s).length <= 12;
  let current = fallback;
  let count = 3;
  try {
    const saved = (localStorage.getItem(storageKey) || "").trim();
    if (valid(saved)) current = saved;
    const n = Number(localStorage.getItem(countKey));
    if (validCount(n)) count = n;
  } catch { /* Private browsing may block local storage. */ }
  window.awardTitle = () => current;
  window.awardCount = () => count;

  function setup() {
    const openButton = document.getElementById("awards");
    if (!openButton) return;
    const style = document.createElement("style");
    style.textContent = `
      #award-settings {
        width:min(510px,94vw); max-height:92vh; max-height:92dvh;
        border:1px solid #c89152a3; border-radius:16px; padding:clamp(17px,4vw,30px);
        color:#f9dfba; background:linear-gradient(135deg,#421615,#230909);
        box-shadow:0 24px 80px #130205b0; font:15px/1.55 "Microsoft YaHei",sans-serif;
        overscroll-behavior:contain; text-align:left; color-scheme:dark;
      }
      #award-settings::backdrop { background:#140203b3; backdrop-filter:blur(8px) }
      #award-settings h2 { margin:0; font:700 23px/1.35 SimSun,serif; letter-spacing:.08em }
      #award-settings .sample {
        margin:20px 0; padding:15px 9px; text-align:center; border-radius:8px;
        background:radial-gradient(ellipse at bottom,#c85117,#750e08 54%,#380606);
        border:1px solid #e8b97842; overflow:hidden;
      }
      #award-settings .sample span { color:#ffdb90; font:28px/1.15 Allura,Georgia,serif }
      #award-settings output {
        display:block; font:700 35px/1.35 SimSun,serif; letter-spacing:.08em;
        color:#ffe7b1; text-shadow:0 2px 8px #530e03; white-space:nowrap;
      }
      #award-settings .choices { display:flex; flex-wrap:wrap; gap:7px; margin:0 0 20px }
      #award-settings button { margin:0; font-size:14px; padding:9px 15px; letter-spacing:0; border-radius:6px }
      #award-settings .choices button { flex:auto; padding:8px 10px }
      #award-settings button[aria-pressed=true] { background:#8a321b; border-color:#ffd88e; color:#ffe2aa }
      #award-settings button[type=submit] { background:linear-gradient(120deg,#f7dca6,#eeb968); color:#4a120c; font-weight:700 }
      #award-settings button:focus-visible { outline:2px solid #ffdb96; outline-offset:2px }
      #award-settings label { display:flex; align-items:center; justify-content:space-between; gap:12px }
      #award-settings small { font:13px/1.6 "Microsoft YaHei",sans-serif; color:#d5ac8e }
      #award-settings input {
        margin:7px 0 0; padding:11px 12px; display:block; width:100%; font-size:16px;
        color:#ffedc7; background:#250606ad; border:1px solid #db9d636b; border-radius:6px;
      }
      #award-settings input:focus { outline:1px solid #f6cf8f; border-color:#f6cf8f }
      #award-settings .note { min-height:23px; display:block; margin:6px 0 12px }
      #award-settings .note.invalid { color:#ffad93 }
      #award-settings .actions { display:flex; justify-content:flex-end; gap:10px }
      #award-settings .quantity { display:flex; gap:8px; margin-top:7px; flex-wrap:wrap }
      #award-settings #award-count { margin:0; width:auto; flex:1 1 80px; min-width:72px }
      #award-settings .shortcuts { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:6px; flex:3 1 190px }
      #award-settings .shortcuts button { padding:9px 0 }
      @media(max-width:420px),(max-height:720px) {
        #award-settings .sample { margin:10px 0; padding:7px }
        #award-settings .choices { margin-bottom:10px }
        #award-settings .note { margin-bottom:7px }
      }
    `;
    document.head.append(style);
    const modal = document.createElement("dialog");
    modal.id = "award-settings";
    modal.setAttribute("aria-labelledby", "award-heading");
    modal.innerHTML = `
      <form novalidate>
        <h2 id="award-heading">奖项设置</h2>
        <div class="sample"><span lang="en">Congratulations</span><output for="award-title"></output></div>
        <div class="choices" role="group" aria-label="常用标题"></div>
        <label for="award-title">揭晓标题 <small class="count"></small></label>
        <input id="award-title" name="awardTitle" type="text" autocomplete="off" placeholder="例如 最佳陪伴奖" aria-describedby="award-note">
        <small class="note" id="award-note"></small>
        <label for="award-count">每轮人数 <small>1 至 200 人</small></label>
        <div class="quantity">
          <input id="award-count" name="awardCount" type="number" inputmode="numeric" min="1" max="200" step="1" required aria-describedby="count-note">
          <div class="shortcuts" role="group" aria-label="常用人数"></div>
        </div>
        <small class="note" id="count-note" aria-live="polite"></small>
        <div class="actions"><button type="button" class="cancel">取消</button><button type="submit">保存设置</button></div>
      </form>`;
    document.body.append(modal);
    const get = s => modal.querySelector(s);
    const input = get("#award-title"), output = get("output"), note = get("#award-note");
    const quantity = get("#award-count"), countNote = get("#count-note");
    const shortcuts = [1, 3, 5, 10].map(n => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = n + " 人";
      button.onclick = () => { quantity.value = String(n); update(); };
      get(".shortcuts").append(button);
      return { n, button };
    });
    const choices = options.map(title => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = title;
      button.onclick = () => { input.value = title; update(); };
      get(".choices").append(button);
      return button;
    });
    function update() {
      const name = input.value.trim();
      const n = Array.from(name).length;
      const text = valid(name) ? name : current;
      output.textContent = text;
      output.style.fontSize = Math.min(35, Math.floor(output.clientWidth / (1.15 * Array.from(text).length))) + "px";
      get(".count").textContent = n + " / 12";
      note.textContent = valid(name) ? "仅修改中奖时的大屏标题" : "请输入 1 至 12 个字";
      note.classList.toggle("invalid", !valid(name));
      input.setAttribute("aria-invalid", String(!valid(name)));
      choices.forEach(btn => btn.setAttribute("aria-pressed", String(btn.textContent === name)));
      const selected = quantity.valueAsNumber;
      const ok = validCount(selected);
      countNote.textContent = !ok ? "请输入 1 至 200 的整数" :
        selected === count ? "更改人数后将重新开始本轮试抽" : "保存后将重新试抽 " + selected + " 人";
      countNote.classList.toggle("invalid", !ok);
      quantity.setAttribute("aria-invalid", String(!ok));
      shortcuts.forEach(({ n, button }) => button.setAttribute("aria-pressed", String(selected === n)));
    }
    openButton.addEventListener("click", () => {
      if (modal.open) return;
      input.value = current;
      quantity.value = String(count);
      modal.showModal();
      window.dispatchEvent(new Event("awardopen"));
      update();
    });
    input.addEventListener("input", update);
    quantity.addEventListener("input", update);
    window.addEventListener("resize", () => { if (modal.open) update(); });
    modal.addEventListener("keydown", e => e.stopPropagation());
    get(".cancel").onclick = () => modal.close();
    modal.addEventListener("close", () => window.dispatchEvent(new Event("awardclose")));
    get("form").onsubmit = e => {
      e.preventDefault();
      const name = input.value.trim();
      if (!valid(name)) { update(); input.focus(); return; }
      if (!validCount(quantity.valueAsNumber)) { update(); quantity.focus(); return; }
      current = name;
      count = quantity.valueAsNumber;
      try {
        localStorage.setItem(storageKey, current);
        localStorage.setItem(countKey, String(count));
      } catch { /* Keep the settings in memory if storage is unavailable. */ }
      window.dispatchEvent(new Event("awardchange"));
      modal.close();
    };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", setup, {once:true});
  else setup();
})();
