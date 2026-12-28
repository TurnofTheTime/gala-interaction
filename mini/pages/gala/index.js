const config = getApp().globalData;
function notify(title) {
  wx.showToast({ title: String(title), icon: "none", duration: 2200 });
}
const AVATAR_LIMIT = 2 * 1024 * 1024;
function readAvatar(filePath) {
  return new Promise((resolve, reject) => {
    const fs = wx.getFileSystemManager();
    const fail = () => reject(Error("头像读取失败，请换一张或跳过"));
    const tooLarge = () => reject(Error("头像超过 2 MB，请换一张或跳过"));
    const read = () => fs.readFile({
      filePath,
      encoding: "base64",
      success: ({ data }) => {
        if (typeof data !== "string" || !data.length || data.length % 4) return fail();
        const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
        if (data.length / 4 * 3 - padding > AVATAR_LIMIT) return tooLarge();
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return fail();
        resolve(data);
      },
      fail,
    });
    if (typeof fs.getFileInfo === "function") {
      fs.getFileInfo({ filePath, success: ({ size }) => size > AVATAR_LIMIT ? tooLarge() : read(), fail });
    } else read();
  });
}
Page({
  data: {
    env: config.env,
    draft: "",
    avatarPath: "",
    joining: false,
    status: "正在连接…",
    letters: ["A", "B", "C", "D"],
    packets: [],
    closed: "",
    clock: 0,
  },
  async onLoad(options) {
    this.ready = false;
    this.unloaded = this.hidden = this.waiting = this.refreshAgain = false;
    clearTimeout(this.timer);
    this.stopRain();
    this.tag = "";
    this.setData({
      status: "正在连接…", avatarPath: "", joining: false, draft: "", m: null, s: null, r: null,
      closed: "", active: false, no: "", amount: "0.00", clock: 0, won: false,
    });
    this.slot = "guest-" + config.env + "-" + config.origin;
    this.lane = 0;
    this.serial = 0;
    // A rescan can replace the registration even when the cached session is unchanged.
    const scan = this.pending = new Set();
    this.session = wx.getStorageSync(this.slot);
    if (!config.origin) return this.setData({ status: "请先配置活动服务地址" });
    try {
      const url = decodeURIComponent(options.q || "");
      if (url && !url.startsWith(config.origin + "/enter?")) throw Error("请扫描本次晚宴的签到码");
      const room = url.match(/[?&]env=([^&]*)/);
      if (room && room[1] !== config.env) throw Error("场次不同，请核对当前签到码");
      const match = url.match(/[?&]t=([a-f0-9]{30})(?:&|$)/);
      const ticket = options.t || (match && match[1]);
      if (ticket) {
        if (!/^[a-f0-9]{30}$/.test(ticket)) throw Error("签到码无效，请重新扫码");
        const { code } = await new Promise((resolve, reject) => wx.login({ success: resolve, fail: reject }));
        if (this.unloaded || scan !== this.pending) return;
        const result = await this.request("mini", { code, ticket });
        if (this.unloaded || scan !== this.pending) return;
        this.save(result.session);
      }
      if (this.unloaded) return;
      if (!this.session) throw Error("请扫描大屏签到码");
      this.ready = true;
      this.poll();
    } catch (e) {
      if (!this.unloaded && scan === this.pending)
        this.setData({ status: e.message || "连接失败，请重新扫码" });
    }
  },
  save(key) {
    this.tag = "";
    this.session = key;
    wx.setStorageSync(this.slot, key);
  },
  request(path, body, binary = false, suffix = "") {
    return new Promise((resolve, reject) =>
      wx.request({
        url: config.origin + "/api/" + path + "?env=" + config.env + suffix,
        method: body ? "POST" : "GET",
        data: body,
        timeout: 8000,
        header: {
          "X-Mini": this.session || "",
          "X-Gala": "1",
          "content-type": binary ? "image/jpeg" : "application/json",
        },
        success: (r) => (r.statusCode === 200 ? resolve(r.data) : reject(Error(r.data.error || "请求失败"))),
        fail: () => reject(Error("网络连接失败")),
      }),
    );
  },
  onHide() {
    this.hidden = true;
    clearTimeout(this.timer);
    this.stopRain();
  },
  onUnload() {
    this.unloaded = true;
    this.onHide();
    this.ready = false;
  },
  onShow() {
    this.hidden = false;
    if (this.ready) this.poll(true);
  },
  stopRain() {
    clearInterval(this.rain);
    this.falling = "";
    if (this.data.packets.length) this.setData({ packets: [] });
  },
  updateRain(r, member) {
    const falling = member && r.kind === "rain" && r.phase === "play" && !r.pause && !r.resume;
    if (!falling || this.hidden || this.data.status) return this.stopRain();
    if (this.falling === r.id) return;
    this.stopRain();
    this.falling = r.id;
    const drop = () => {
      if (this.hidden || this.falling !== r.id || Date.now() >= this.deadline) return;
      const packets = this.data.packets.slice(-8);
      const lane = [2, 0, 3, 1, 4][this.lane++ % 5];
      packets.push({ id: Date.now() + "-" + ++this.serial, reverse: this.serial % 2 === 0, pos: lane * 19 + 2 + Math.random() * 2 });
      this.setData({ packets });
    };
    drop();
    this.rain = setInterval(drop, 390);
  },
  clockAt(r, time) {
    const left = (r.resume || r.due || 0) - (r.pause || time);
    this.deadline = Date.now() + left;
    return Math.max(0, Math.ceil(left / 1000));
  },
  async poll(force = false) {
    clearTimeout(this.timer);
    if (force) this.tag = "";
    if (this.hidden || !this.ready) return;
    if (this.waiting) {
      if (force) this.refreshAgain = true;
      return;
    }
    const scan = this.pending;
    this.waiting = true;
    try {
      const session = this.session;
      const s = await this.request("state", undefined, false, this.tag ? "&tag=" + encodeURIComponent(this.tag) : "");
      if (scan !== this.pending || this.hidden || this.unloaded || session !== this.session || this.refreshAgain) return;
      if (s.same) {
        const clock = this.clockAt(this.data.r, s.time);
        if (clock !== this.data.clock) this.setData({ clock });
        return;
      }
      this.tag = s.tag || "";
      const m = s.me, previous = this.data.r;
      if (!m && !s.form) {
        this.ready = false;
        this.stopRain();
        this.save("");
        this.setData({
          m: null, s: null, r: null, draft: "", avatarPath: "", joining: false, closed: "", active: false,
          no: "", amount: "0.00", clock: 0, won: false, status: "请重新扫描大屏二维码",
        });
        return;
      }
      if (m && m.avatar && !/^data:image\/jpeg;base64,/.test(m.avatar)) delete m.avatar;
      const interactive = ["draw", "opening", "quiz", "rain"].includes(s.live.kind);
      const keep = !interactive && m && this.data.m && m.id === this.data.m.id && previous &&
        (previous.kind!=="rain" || (s.rainReset||0)===(this.data.s.rainReset||0)) &&
        previous.id !== this.data.closed && (this.data.won || (previous.phase === "done" &&
          (previous.kind === "rain" || (previous.kind === "quiz" && !previous.aborted &&
           previous.standing && previous.standing.score > 0 && previous.standing.rank <= previous.places))));
      const r = keep ? Object.assign({}, previous, { pause: false, resume: 0, phase: "done" }) : s.live;
      const active = m && (keep || interactive) && this.data.closed !== r.id;
      const clock = this.clockAt(r, s.time);
      // A claim may finish before an older snapshot reaches this device.
      if (m && previous && r.kind === "rain" && previous.id === r.id && this.data.m && m.id === this.data.m.id)
        m.money = Math.max(m.money, this.data.m.money);
      this.setData({
        s: { config: { theme: { title: s.config.theme.title } }, uploads: s.uploads, rainReset: s.rainReset || 0 },
        r,
        m: m || null,
        ...(m && (this.data.joining || this.data.avatarPath) ? { joining: false, avatarPath: "" } : {}),
        active: !!active,
        status: !m && !s.form ? "请重新扫描大屏二维码" : "",
        won: m && r.kind === "draw" && r.shown ? r.shown.includes(m.id) : false,
        amount: keep ? this.data.amount : m ? (m.money / 100).toFixed(2) : "0.00",
        no: m ? String(m.id).padStart(3, "0") : "",
        clock,
      });
      this.updateRain(r, m);
    } catch (e) {
      if (scan !== this.pending) return;
      this.tag = "";
      if (!this.unloaded) {
        this.stopRain();
        this.setData({ status: e.message });
      }
    } finally {
      if (scan !== this.pending) return;
      this.waiting = false;
      const retry = this.refreshAgain;
      this.refreshAgain = false;
      // Poll faster during timed games. Small jitter avoids a synchronized burst.
      const delay = this.data.status ? 1600 : this.data.active ? 460 : 900;
      if (!this.hidden && this.ready)
        this.timer = setTimeout(() => this.poll(), retry ? 0 : delay + Math.random() * 80);
    }
  },
  async action(data) {
    if (!this.ready || !this.data.r) return;
    const session = this.session;
    const run = this.data.r.id;
    const key = run + "/" + data.op + "/" + (data.packet || "");
    const scan = this.pending;
    if (scan.has(key)) return;
    scan.add(key);
    try {
      const result = await this.request("do", Object.assign({ run }, data));
      if (this.unloaded || scan !== this.pending || session !== this.session) return;
      if (result.session) this.save(result.session);
      if (data.op === "claim") {
        const { r, m } = this.data;
        if (!m || !r || this.hidden || r.id !== run || result.run !== run || r.phase !== "play") return;
        const total = Math.max(m.money, result.total);
        this.setData({ "m.money": total, amount: (total / 100).toFixed(2) });
        return;
      }
      if (data.op === "wish") {
        this.setData({ draft: "" });
        notify("祝福已提交");
      }
      this.poll(true);
    } catch (e) {
      if (!this.unloaded && !this.hidden && scan === this.pending && session === this.session && (data.op !== "claim" || run === this.data.r?.id))
        notify(e.message);
    } finally {
      scan.delete(key);
    }
  },
  chooseAvatar(e) {
    if (!this.ready || this.unloaded || this.data.m || this.data.joining) return;
    const path = e.detail && e.detail.avatarUrl;
    if (!path) return;
    // WeChat provides a local temp path. DevTools represents it as http://tmp/…
    if (typeof path !== "string" || !/^(?:wxfile:\/\/|https?:\/\/tmp\/|\/tmp\/)/.test(path))
      return notify("请选择微信头像或跳过");
    this.setData({ avatarPath: path });
  },
  clearAvatar() {
    if (!this.unloaded && !this.data.joining) this.setData({ avatarPath: "" });
  },
  async join(e) {
    if (!this.ready || this.hidden || this.unloaded || !this.data.r || this.data.joining || this.data.m) return;
    // The nickname control can clear a rejected value. Only trust the current form submission.
    const values = e.detail.value;
    const name = (values.name || "").trim();
    if (!name || Array.from(name).length > 8) return notify("请选择或填写 1 至 8 字昵称");
    const payload = { op: "join", name, wish: (values.wish || "").trim() };
    const scan = this.pending, session = this.session, path = this.data.avatarPath;
    const current = () => !this.unloaded && scan === this.pending && session === this.session && !this.data.m;
    this.setData({ joining: true });
    try {
      if (path) payload.avatar = await readAvatar(path);
      if (current() && !this.hidden && path === this.data.avatarPath) await this.action(payload);
    } catch (err) {
      if (current() && !this.hidden) notify(err.message || "请重新选择头像或跳过");
    } finally {
      // Successful registration changes the session. Wait for its first profile before unlocking.
      if (current()) this.setData({ joining: false });
    }
  },
  type(e) {
    this.setData({ draft: e.detail.value });
  },
  wish() {
    this.action({ op: "wish", text: this.data.draft });
  },
  close() {
    this.setData({ closed: this.data.r.id, active: false });
  },
  hit(e) {
    const id = e.currentTarget.dataset.id;
    const { r, packets } = this.data;
    if (this.hidden || !r || this.falling !== r.id || Date.now() >= this.deadline ||
        !packets.some(item => item.id === id)) return;
    this.setData({ packets: packets.filter(item => item.id !== id) });
    return this.action({ op: "claim", packet: id });
  },
  answer(e) {
    this.action({ op: "answer", idx: this.data.r.index, choice: Number(e.currentTarget.dataset.i) });
  },
  upload() {
    wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      sizeType: ["compressed"],
      success: (res) => {
        wx.getFileSystemManager().readFile({
          filePath: res.tempFiles[0].tempFilePath,
          success: async (f) => {
            try {
              await this.request("upload", f.data, true);
              notify("已上传，等待复核");
              this.poll(true);
            } catch (e) {
              notify(e.message);
            }
          },
          fail: () => notify("暂时无法读取照片"),
        });
      },
    });
  },
});
