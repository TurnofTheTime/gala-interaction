// Keep integer fen even when amounts approach JavaScript's safe-integer limit.
function rainMoney(n) {
  const digits = String(n).padStart(3,"0");
  return digits.slice(0,-2) + "." + digits.slice(-2);
}

function rainConfigurable() {
  return S.config.rain.cap !== undefined && S.rainBudget?.resetCap !== undefined;
}

function rainSummary() {
  const a = S.rainBudget;
  return `<dl class="rain-summary">
    <div><dt>全场预算</dt><dd>¥${rainMoney(a.cap)}</dd></div>
    <div><dt>累计已抢</dt><dd>¥${rainMoney(S.spent)}</dd></div>
    <div><dt>后续计划</dt><dd>¥${rainMoney(a.planned)}</dd></div>
    <div class="rain-free"><dt>未分配余款</dt><dd>¥${rainMoney(a.available)}</dd></div>
  </dl>`;
}

function rainDesk(begin) {
  const a = S.rainBudget, plan = S.config.rain.plan;
  const running = L.kind === "rain" && busy(), next = plan[S.rounds];
  const stat = running ? a.reserved : next;
  const subtitle = running ? "本轮剩余" : next ? "下轮预算" : "暂无待开轮次";
  const extra = running ? `　·　${a.activeParticipants} 人已抢` : "";
  const ops = running ? "" : rainConfigurable()
    ? btn("调整预算", "edit", "", "rain") + btn(next || S.rounds ? "追加一轮" : "添加第一轮", "rainExtra", "lit")
    : "<small>请先更新彩排服务，再调整预算</small>";
  return `<div class="rain-desk">
    <small>${running ? "第 " + L.number + " 轮" : "待开 " + (plan.length - S.rounds) + " 轮"}　·　${demo ? "模拟金额" : "发放未开通"}${extra}</small>
    <div class="rain-stat">${stat == null ? "" : "¥" + rainMoney(stat)} <span>${subtitle}</span></div>
    ${running || next || S.config.rain.cap != null ? rainSummary() :
      "<p>自行添加轮次和金额，或先设置全场上限。</p>"}
    <small>准备 5 秒　·　开抢 30 秒　·　结束后展示手气榜前 10 名</small>
    <div class="rain-ops">${ops}${btn("红包对账", "rainLedger")}</div>
    ${demo && Array.isArray(a.resetPlan) ? btn("重置红包雨","askResetRain","reset-rain") : ""}
    ${next && demo && !running ? begin("开始红包雨", "start", "primary", "rain") : ""}
  </div>`;
}

function rainField(i, amount) {
  return `<div class="rain-field">
    <label for="rain-r${i}">第 ${i + 1} 轮</label>
    <span class="rain-input"><input id="rain-r${i}" name="r${i}" inputmode="decimal" autocomplete="off"
      placeholder="输入金额" value="${amount == null ? "" : rainMoney(amount)}"></span>
    ${btn("移除", "rainRemove", "plain", i)}
  </div>`;
}

function rainSnapshot() {
  return JSON.stringify([S.config.rain, S.rounds, S.spent, S.rainReset]);
}

function editRain(extra = false) {
  if (!rainConfigurable()) return toast("请先更新服务并刷新管理台，再调整红包预算");
  if (L.kind === "rain" && busy()) return toast("本轮正在进行，结束后可调整后续预算");
  openedKey = "rain";
  const {plan, cap} = S.config.rain;
  const future = plan.slice(S.rounds);
  if (extra || !future.length) future.push(null);
  modal("红包雨预算", `<form data-act="save" id="rain-form" novalidate>
    <div class="rain-limit">
      <label for="rain-cap">全场上限（元）<small>留空按全部轮次金额合计</small></label>
      <span class="rain-input"><input id="rain-cap" name="cap" inputmode="decimal" autocomplete="off"
        placeholder="自动合计" value="${cap == null ? "" : rainMoney(cap)}"></span>
    </div>
    <div class="rain-edit-head"><strong>待开轮次（元）</strong>${btn("清空待开轮次", "rainClear", "plain")}</div>
    <div class="rain-fields">${future.map((x,i) => rainField(i + S.rounds, x)).join("")}</div>
    ${btn("＋ 添加一轮", "rainRow")}
    ${S.rounds ? "<small>已结算的轮次保留在红包对账中，修改计划不会清除记录。</small>" : ""}
    <div class="rain-check" role="status"></div>
    <button class="primary">核对并保存</button>
  </form>`);
  const form = $("#rain-form");
  form.dataset.snapshot = rainSnapshot();
  form.dataset.rounds = S.rounds;
  form.addEventListener("input", () => updateRainCheck(form));
  updateRainCheck(form);
  if (extra) $(".rain-fields .rain-field:last-child input", form)?.focus();
}

function readRainAmount(raw, label, minimum) {
  raw = raw.trim();
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(raw)) throw Error(`请检查${label}，金额最多两位小数`);
  const [yuan, fen = ""] = raw.split(".");
  const amount = Number(yuan + fen.padEnd(2, "0"));
  if (!Number.isSafeInteger(amount)) throw Error(`${label}过大，请核对金额`);
  if (amount < minimum) throw Error(`${label}不能少于 0.01 元`);
  return amount;
}

function rainRead(form) {
  if (!rainConfigurable() || form.dataset.snapshot !== rainSnapshot() || (L.kind === "rain" && busy()))
    throw Error("红包进度或预算已变化，请刷新后重新核对");
  const plan = S.config.rain.plan.slice(0, S.rounds);
  const raw = form.elements.cap.value.trim();
  const cap = raw ? readRainAmount(raw, "全场上限", 0) : null;
  let future = 0;
  const fields = all(".rain-fields input", form);
  for (const input of fields) {
    if (!input.value.trim() && fields.length === 1 && S.config.rain.plan.length === S.rounds) continue;
    const amount = readRainAmount(input.value, `第 ${plan.length + 1} 轮金额`, 1);
    future += amount;
    plan.push(amount);
  }
  const sum = plan.reduce((total, x) => total + x, 0), limit = cap ?? sum;
  if (!Number.isSafeInteger(limit) || !Number.isSafeInteger(future + S.spent))
    throw Error("金额合计过大，请核对后再保存");
  const free = limit - S.spent - future;
  if (free < 0) throw Error(`超出全场上限 ¥${rainMoney(-free)}，请调整轮次金额或修改上限`);
  const replay = plan.slice(S.rainBudget.archived || 0).reduce((acc,x)=>acc+x,0);
  return {plan, cap, limit, replay, future, free};
}

function updateRainCheck(form) {
  const check = $(".rain-check", form);
  $(".rain-edit-head button", form).hidden = !$(".rain-fields input", form);
  try {
    const {future, limit, cap, free} = rainRead(form);
    check.classList.remove("invalid");
    check.innerHTML = `<strong>${cap == null ? "自动合计" : "全场上限"}　¥${rainMoney(limit)}</strong>
      <span>已抢 ¥${rainMoney(S.spent)}　待开 ¥${rainMoney(future)}　未分配 ¥${rainMoney(free)}</span>`;
  } catch (e) {
    check.classList.add("invalid");
    check.textContent = e.message;
  }
}

async function saveRain(form) {
  const {plan, cap, limit, replay, future, free} = rainRead(form);
  const change = plan.slice(S.rounds).map((amount, i) => {
    const index = i + S.rounds;
    return S.config.rain.plan[index] === amount ? "" : `第 ${index + 1} 轮 ¥${rainMoney(amount)}`;
  }).filter(Boolean);
  const count = plan.length - S.rounds;
  const removed = S.config.rain.plan.length - plan.length;
  const prompt = [
    "确认保存红包计划？",
    change.length > 8 ? `新增或调整了 ${change.length} 轮` : change.join("、"),
    removed > 0 ? `移除 ${removed} 个待开轮次` : "",
    `已抢 ¥${rainMoney(S.spent)}　待开 ${count} 轮 ¥${rainMoney(future)}`,
    `${cap == null ? "自动合计" : "全场上限"} ¥${rainMoney(limit)}　未分配 ¥${rainMoney(free)}`,
    count && replay > limit ? "本次复用已结算余款。重置时将恢复最近可独立使用的计划。" : "",
  ].filter(Boolean).join("\n");
  if (!confirm(prompt)) return;
  await send("save", {key: "rain", value: {plan: count ? plan : [], cap}, confirm: true}, "红包计划已保存");
  if (form.isConnected) dialog.close();
}

function rainLedger() {
  modal("红包对账", `<div id="rain-ledger">
    <div id="rain-breakdown"></div>
    <h3>来宾累计</h3>
    <div class="rain-filters"><input type="search" placeholder="搜索昵称或编号" aria-label="搜索昵称或编号">
      <select aria-label="查看轮次"></select></div>
    <div class="rain-scroll"><table>
      <thead><tr><th>来宾</th><th>本轮（元）</th><th>累计（元）</th></tr></thead>
      <tbody id="rain-people"></tbody></table></div>
    <small>${demo ? "彩排仅含模拟金额，没有真实出款。" : "正式发放未开通。"} 未抢到的来宾显示 0.00。</small>
  </div>`);
  $("#rain-ledger input").addEventListener("input", refreshRainLedger);
  $("#rain-ledger select").addEventListener("change", refreshRainLedger);
  refreshRainLedger();
}

function refreshRainLedger() {
  const panel = $("#rain-ledger");
  if (!dialog.open || !panel || !S?.rainBudget) return;
  const a = S.rainBudget, rows = [...a.history];
  const running = L.kind === "rain" && busy();
  if (running) rows.push({ number:L.number, budget:S.rain.budget, spent:S.rain.budget-a.reserved,
    left:a.reserved, participants:a.activeParticipants, live:true });
  const tr = rows.map(r => `<tr><th>第 ${r.number} 轮<small>${r.live ? states[L.phase] : r.aborted ? "提前结束" : "已抢完"}</small></th>
    <td>${r.participants}</td><td>${rainMoney(r.budget)}</td><td>${rainMoney(r.spent)}</td><td>${rainMoney(r.left)}</td></tr>`).join("");
  replace($("#rain-breakdown"), `${rainSummary()}
    <p>${running ? "本轮仍在锁定 ¥" + rainMoney(a.reserved) + "。" : ""}提前结束后的余款可重新分配。各轮原预算包含已重新分配的金额，请按已抢金额对账。</p>
    ${tr ? `<div class="rain-scroll"><table>
      <thead><tr><th>轮次</th><th>人数</th><th>预算</th><th>已抢</th><th>余款</th></tr></thead>
      <tbody>${tr}</tbody></table></div>` : "<p>暂无已开轮次</p>"}`);
  const chooser = $("select", panel);
  replace(chooser, rows.length ? rainOptions(rows.slice().reverse())
    : '<option value="0">暂无轮次</option>');
  const term = $("input", panel).value.trim().toLowerCase();
  const people = S.people.filter(p => (pad(p.id) + " " + p.name).toLowerCase().includes(term))
    .map(p => {
      const amounts = a.people[p.id] || {};
      return {...p, round:amounts[chooser.value] || 0, total:Object.values(amounts).reduce((sum,x)=>sum+x,0)};
    })
    .sort((a,b) => b.total - a.total || a.id - b.id);
  replace($("#rain-people"), people.map(p => `<tr><th><small>${pad(p.id)}</small>${h(p.name)}</th>
    <td>${rainMoney(p.round)}</td><td>${rainMoney(p.total)}</td></tr>`).join("") || '<tr><td colspan="3">暂无匹配来宾</td></tr>');
}

function rainOptions(rows) {
  return rows.map(x => `<option value="${x.number}">第 ${x.number} 轮</option>`).join("");
}

Object.assign(actions, {
  rainLedger,
  askResetRain: () => {
    if (!demo) return;
    const running = L.kind === "rain" && busy();
    const {resetPlan: plan, resetCap} = S.rainBudget;
    if (!Array.isArray(plan)) return toast("请先更新彩排服务，再重置红包雨");
    const pooled = S.config.rain.plan.slice(S.rainBudget.archived || 0).reduce((sum,x) => sum+x,0) > S.rainBudget.cap;
    const budget = plan.reduce((sum,x) => sum+x,0);
    const detail = !plan.length && resetCap == null ? "重置后没有预设金额，请自行设置。" : `保留 ${plan.length} 轮计划，${resetCap == null ? "计划合计" : "全场上限"} ¥${rainMoney(resetCap ?? budget)}。${plan.length ? "第 1 轮 ¥" + rainMoney(plan[0]) + "。" : ""}`;
    modal("只重置红包雨？", `<div class="switch-note" id="rain-reset">
      <p>${running ? "本轮会立即停止。" : ""}清空彩排红包领取记录、手气榜和已结算轮次，保留签到、祝福、照片、抽奖和答题记录。</p>
      ${rainConfigurable() ? `<label class="rain-reset-option"><input type="checkbox" name="clearPlan">
        <span>同时清空金额和轮次<small>勾选后会删除全场上限和所有轮次预算，可重新设计计划。</small></span></label>` : ""}
      <p class="rain-reset-detail" role="status"></p>
    </div><div class="switch-actions">${btn("取消","close")}${btn("确认重置红包雨","confirmResetRain","danger")}</div>`);
    const box = $("#rain-reset [name=clearPlan]");
    const preview = () => {
      $(".rain-reset-detail").textContent = box?.checked
        ? "重置后计划为空，需先配置金额再开抢。"
        : (pooled ? "已复用余款，将恢复最近可独立使用的计划。" : "") + detail;
    };
    box?.addEventListener("change", preview);
    preview();
    dialog.rainResetTarget = {rev:S.rev, run:L.id, confirm:true};
  },
  confirmResetRain: async () => {
    const target = dialog.rainResetTarget;
    if (!demo || !target || target.rev !== S.rev || target.run !== L.id) {
      dialog.close();
      return toast("现场状态已变化，请重新核对红包雨");
    }
    const clear = $("#rain-reset [name=clearPlan]")?.checked;
    if (clear && !rainConfigurable()) return toast("请更新服务后再清空红包计划");
    try {
      await send("resetRain", clear ? {...target,clearPlan:true} : target);
    } catch(error) {
      if (dialog.rainResetTarget !== target) return;
      dialog.close();
      if (error.message === "未知指令") return toast("彩排服务版本较旧，请先重启服务并刷新后台");
      throw error;
    }
    if (dialog.rainResetTarget !== target) return;
    dialog.close();
    toast(clear ? "红包雨和预算计划已清空" : "红包雨已重置");
  },
  rainExtra: () => editRain(true),
  rainRow: () => {
    const form = $("#rain-form"), fields = $(".rain-fields", form);
    const index = Number(form.dataset.rounds) + fields.children.length;
    fields.insertAdjacentHTML("beforeend", rainField(index, null));
    form.elements["r"+index].focus();
    updateRainCheck(form);
  },
  rainRemove: (_, button) => {
    const form = button.form;
    button.closest(".rain-field").remove();
    all(".rain-field", form).forEach((row,i) => {
      const index = Number(form.dataset.rounds)+i;
      const input = $("input", row), label = $("label", row);
      input.name = "r"+index;
      input.id = label.htmlFor = "rain-r"+index;
      label.textContent = `第 ${index + 1} 轮`;
      $("button", row).dataset.v = index;
    });
    updateRainCheck(form);
  },
  rainClear: (_, button) => {
    const form = button.form;
    $(".rain-fields", form).replaceChildren();
    updateRainCheck(form);
  }
});
