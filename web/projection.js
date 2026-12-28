// A page acknowledges a frame only after it can be painted, never just because
// it downloaded state. A background tab or a stale poll must not keep the light on.
let projectionTab = "", projectionSeq = Date.now(), paintRequest = 0, lastReport = 0;

function startProjection() {
  const key = "gala-projection-tab." + env;
  if (performance.getEntriesByType("navigation")[0]?.type === "reload") {
    projectionTab = sessionStorage.getItem(key) || "";
  }
  if (!projectionTab) {
    projectionTab = Array.from(crypto.getRandomValues(new Uint8Array(16)),
      x => x.toString(16).padStart(2, "0")).join("");
    sessionStorage.setItem(key, projectionTab);
  }
  window.addEventListener("pagehide", releaseProjection);
  window.addEventListener("offline", releaseProjection);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) releaseProjection();
  });
}

function releaseProjection() {
  cancelAnimationFrame(paintRequest);
  if (!projectionTab || !screenKey || !lastReport) return;
  lastReport = 0;
  fetch("/api/projection?env=" + env, {
    method: "POST", keepalive: true,
    headers: {"X-Role":"screen", "X-Screen":screenKey, "X-Gala":"1", "Content-Type":"application/json"},
    body: JSON.stringify({tab:projectionTab, seq:++projectionSeq, hidden:true}),
  }).catch(() => {});
}

function reportProjection() {
  const frame = S?.frame;
  if (!frame || !projectionTab || document.hidden) return;
  cancelAnimationFrame(paintRequest);
  paintRequest = requestAnimationFrame(() => {
    paintRequest = requestAnimationFrame(async () => {
      if (!online || document.hidden || S?.frame !== frame || !$(".stagehead")) return;
      const seq = ++projectionSeq;
      lastReport = seq;
      try {
        const info = await api("projection", {tab:projectionTab, seq, frame});
        const bar = $(".fullbar");
        if (!bar || lastReport !== seq) return;
        if (!$("#projection-id", bar)) {
          const label = document.createElement("span");
          label.id = "projection-id";
          bar.prepend(label);
        }
        $("#projection-id", bar).textContent = (info.primary ? "主屏 " : "备用屏 ") + screenCode(info.device);
      } catch {
        // The next successful state poll will retry with the current frame.
      }
    });
  });
}

const screenCode = id => id.slice(0, 6).toUpperCase();
function screenCondition(device) {
  if (!online) return {text:"服务断开", state:"bad"};
  if (!device) return {text:"未连接", state:"off"};
  if (!device.online || now() - device.at >= S.projection.timeout) return {text:"已离线", state:"bad"};
  if (!device.synced) return {text:"待同步", state:"wait"};
  return {text:"已同步", state:"ok"};
}

function primaryScreen() {
  const p = S?.projection;
  return p?.devices.find(x => x.device === p.primary);
}

function projectionStatus() {
  const result = screenCondition(primaryScreen());
  return btn('<i class="projection-dot"></i>主屏' + result.text, "projectionPanel",
    "projection-status projection-" + result.state);
}

function projectionMonitor() {
  const device = primaryScreen(), result = screenCondition(device);
  const status = result.state === "ok" ? "主屏已同步" : "主屏" + result.text;
  return btn('<span class="projection-caption">预览</span><i class="projection-dot"></i>' + status, "projectionPanel",
    "projection-monitor projection-" + result.state);
}

function deviceList() {
  const p = S.projection;
  if (!p?.devices.length) {
    return "<p>未收到投屏画面。点击「开启大屏」，第一块完成同步的屏幕会成为主屏。</p>";
  }
  return p.devices.map(device => {
    const main = device.device === p.primary, code = screenCode(device.device);
    const status = screenCondition(device);
    const scene = labels[device.kind] || "待连接";
    const state = states[device.phase] || "";
    const time = device.at ? new Date(device.at).toLocaleTimeString("zh-CN", {hour12:false}) : "暂无";
    const select = !main && status.state === "ok"
      ? btn("设为主屏", "selectProjection", "lit", device.device)
      : "";
    return '<div class="projection-row"><div><b>' + (main ? "主屏 " : "备用屏 ") +
      code + '</b>　<span class="projection-' + status.state + '">' + status.text +
      '</span><small>' + scene + ' ' + state + '　·　最近回执 ' + time + '</small></div>' + select + '</div>';
  }).join("");
}

function refreshProjection() {
  if (role !== "admin" || !S || !$("#monitor")) return;
  replace($("#hoststatus"), badge() + projectionStatus());
  replace($("#monitor-title"), projectionMonitor());
  const list = $("#projection-devices", dialog);
  if (dialog.open && list) replace(list, deviceList());
}

actions.projectionPanel = () => {
  modal("投屏状态",
    '<p>主屏负责确认现场画面。鼠标移到投屏页面左下角可查看屏号。</p>' +
    '<div id="projection-devices"></div><p>下方预览由管理台生成。同步状态仅反映投屏网页，仍需核对会场显示设备。</p>');
  refreshProjection();
};
// Native confirm() can block the opener and the projection window together,
// suspending visible-frame reports while the operator checks the screen code.
actions.selectProjection = (device) => {
  const previous = S.projection.primary;
  modal("确认切换主屏",
    "<p>将 " + h(screenCode(device)) + " 设为会场主屏？请先核对投屏页左下角的屏号。</p>" +
    '<div class="split">' + btn("返回", "projectionPanel") +
      btn("确认设为主屏", "confirmProjection", "primary", device) + "</div>");
  $('[data-act="confirmProjection"]', dialog).dataset.previous = previous;
};
actions.confirmProjection = async (device, button) => {
  const previous = button.dataset.previous;
  try {
    await api("projection", {device, previous});
    await refresh(true);
    if (dialog.open && button.isConnected) actions.projectionPanel();
    toast("已将 " + screenCode(device) + " 设为主屏");
  } catch (e) {
    if (dialog.open && button.isConnected) actions.projectionPanel();
    throw e;
  }
};

function guardProjection(target, kind) {
  if (!["start", "auto"].includes(target)) return true;
  const status = screenCondition(primaryScreen());
  if (status.state === "ok") return true;
  if (!online) {
    toast("管理台连接中断，请恢复后再启动");
    return false;
  }
  const title = target === "auto" ? "自动演示" : labels[kind] || "本环节";
  return confirm("主屏" + status.text + "，现场可能看不到「" + title + "」。\n\n" +
    "取消可等待主屏恢复。确定将立即启动，仅靠手机继续。");
}
