// Run with node tests/mini_avatar.cjs. No WeChat SDK, personal files or network.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("mini/pages/gala/index.js", "utf8");
const markup = fs.readFileSync("mini/pages/gala/index.wxml", "utf8");
const registration = markup.match(/<form\b[^>]*bindsubmit="join"[\s\S]*?<\/form>/)[0];
assert.match(registration, /open-type="chooseAvatar"/);
assert.match(registration, /bindchooseavatar="chooseAvatar"/);
assert.match(registration, /bindtap="clearAvatar"/);
const nicknames = registration.match(/<input\b[^>]*type="nickname"[^>]*>/g) || [];
assert.equal(nicknames.length, 1);
assert.match(nicknames[0], /name="name"/);
const config = { env: "rehearsal", origin: "https://example.invalid" };
const localPath = "wxfile://tmp/avatar.png";
const encoded = "aW1hZ2U=";
const jpeg = "data:image/jpeg;base64," + encoded;
const tick = () => new Promise(resolve => setImmediate(resolve));
const submit = (name = "  小雨  ") => ({
  detail: { value: { name, nickname: "忽略旧昵称", wish: "  晚宴快乐  ", id: 42 } },
});

async function fixture() {
  let page, saved = "form-A";
  const files = [], joins = [], notices = [];
  const state = { config: { theme: { title: "晚宴" } }, form: true,
    live: { id: "welcome", kind: "wall", phase: "idle", due: 0 }, me: null };
  const manager = {
    getFileInfo: ({ success }) => success({ size: 5 }),
    readFile: options => files.push(options),
  };
  const wx = {
    getFileSystemManager: () => manager,
    getStorageSync: () => saved,
    setStorageSync: (_, value) => { saved = value; },
    showToast: ({ title }) => notices.push(title),
    request: req => {
      if (req.url.startsWith(config.origin + "/api/state?")) {
        req.success({ statusCode: 200, data: { ...structuredClone(state), time: Date.now() } });
      } else joins.push(req);
    },
  };
  vm.runInNewContext(source, {
    Page: p => { page = p; }, getApp: () => ({ globalData: config }), wx,
    clearInterval() {}, clearTimeout() {}, setTimeout: () => 1,
  });
  page.setData = patch => Object.assign(page.data, patch);
  const rescan = async (session = saved) => {
    saved = session;
    await page.onLoad({});
    await tick();
    assert.equal(page.ready, true);
  };
  await rescan();
  return {
    page, joins, files, notices, state, manager, rescan,
    choose: (avatarUrl = localPath) => page.chooseAvatar({ detail: { avatarUrl } }),
    storage: () => saved,
  };
}

async function chooseAndJoin() {
  const { page, choose, joins, files, state, storage } = await fixture();
  choose();
  assert.equal(page.data.avatarPath, localPath);
  assert.equal(files.length, 0, "selection alone must not upload");
  const first = page.join(submit());
  await page.join(submit());
  assert.equal(files.length, 1);
  assert.equal(files[0].filePath, localPath);
  assert.equal(files[0].encoding, "base64");
  files[0].success({ data: encoded });
  await tick();
  await page.join(submit());
  assert.equal(joins.length, 1);
  const req = joins[0];
  assert.equal(req.url, config.origin + "/api/do?env=rehearsal");
  assert.equal(req.header["X-Mini"], "form-A");
  assert.deepEqual({ ...req.data }, {
    op: "join", run: "welcome", name: "小雨", wish: "晚宴快乐", avatar: encoded,
  });
  state.me = { id: 7, name: "小雨", avatar: jpeg, money: 0 };
  req.success({ statusCode: 200, data: { session: "guest-A" } });
  await first;
  await tick();
  assert.equal(storage(), "guest-A");
  assert.equal(page.data.m.avatar, jpeg);
  assert.equal(page.data.no, "007");
  assert.equal(page.data.avatarPath, "");
  assert.equal(page.data.joining, false);
  await page.join(submit());
  assert.equal(joins.length, 1);
  state.me.avatar = "https://example.invalid/remote.jpg";
  await page.poll(true);
  assert.equal(page.data.m.avatar, undefined);
}

async function optionalAvatar() {
  for (const clear of [false, true]) {
    const { page, choose, joins, files } = await fixture();
    choose("https://example.invalid/portrait.png");
    assert.equal(page.data.avatarPath, "");
    if (clear) {
      choose("http://tmp/local.jpg");
      assert.equal(page.data.avatarPath, "http://tmp/local.jpg");
      page.clearAvatar();
    }
    assert.equal(page.data.avatarPath, "");
    await page.join(submit("  "));
    await page.join(submit("超过八个字的无效昵称"));
    assert.equal(joins.length, 0);
    const joining = page.join(submit("自己填"));
    assert.equal(files.length, 0);
    assert.equal(joins.length, 1);
    assert.equal(joins[0].data.name, "自己填");
    assert(!("avatar" in joins[0].data));
    joins[0].fail();
    await joining;
    assert.equal(page.data.joining, false);
  }
  const { page, manager, joins, choose, files, notices } = await fixture();
  manager.getFileInfo = ({ success }) => success({ size: 2 * 1024 * 1024 + 1 });
  choose();
  await page.join(submit());
  assert.equal(files.length, 0);
  assert.equal(joins.length, 0);
  assert.equal(page.data.joining, false);
  assert(notices.length > 0);
}

async function staleRegistration() {
  for (const mode of ["expired", "another", "same-session", "unloaded"]) {
    const { page, choose, files, joins, state, rescan } = await fixture();
    choose();
    const reading = page.join(submit());
    if (mode === "expired") {
      state.form = false;
      await page.poll(true);
      assert.equal(page.ready, false);
      assert.equal(page.data.avatarPath, "");
    } else if (mode === "unloaded") page.onUnload();
    else await rescan(mode === "another" ? "form-B" : "form-A");
    files[0].success({ data: encoded });
    await reading;
    assert.equal(joins.length, 0, mode);
  }

  const { page, joins, rescan, storage } = await fixture();
  const pending = page.join(submit());
  await rescan("form-B");
  joins[0].success({ statusCode: 200, data: { session: "old-guest" } });
  await pending;
  assert.equal(storage(), "form-B");
  assert.equal(page.session, "form-B");
  assert.equal(page.data.m, null);
}

(async () => {
  await chooseAndJoin();
  await optionalAvatar();
  await staleRegistration();
  console.log("PASS mini avatar: optional photo, single nickname, double taps, expiry and rescans");
})().catch(error => { console.error(error); process.exitCode = 1; });
