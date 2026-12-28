const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("fs");
const base = "http://127.0.0.1:18991",
  dir = ".qa/";
fs.mkdirSync(dir, { recursive: true });
(async () => {
  const b = await chromium.launch({ channel: process.env.CHANNEL || "msedge", headless: true });
  let host,
    g,
    screen,
    fail = [];
  const setup = async (p, w = 1400, h = 920) => {
    await p.setViewportSize({ width: w, height: h });
    p.setDefaultTimeout(13000);
    p.on("pageerror", (e) => {
      fail.push(e);
      console.error(e);
    });
    p.on("console", (m) => {
      if (m.type() === "error" && !m.text().includes("401")) console.error("console", m.text());
    });
    p.on("dialog", (d) => d.accept(d.type() === "prompt" ? "24" : undefined));
    return p;
  };
  const click = (p, key, v) =>
    p
      .locator('button[data-act="' + key + '"]' + (v != null ? '[data-v="' + v + '"]' : ""))
      .first()
      .click();
  const c = (k, v) => click(host, k, v),
    wait = (p, k, phase) =>
      p.waitForFunction(
        ([k, f]) => typeof L !== "undefined" && L?.kind === k && (!f || L.phase === f),
        [k, phase],
        { timeout: 18000 },
      );
  const shot = (p, name) => p.screenshot({ path: dir + name + ".png" });
  const login = async (p) => {
    await p.goto(base + "/host");
    await p.fill("[name=password]", process.env.QA_PASS);
    await p.click("form button.primary");
    await p.waitForSelector("#monitor");
  };
  try {
    host = await setup(await b.newPage());
    await login(host);
    await c("seed");
    await host.waitForFunction(() => S.count === 24);
    const open = host.waitForEvent("popup");
    await c("screen");
    screen = await setup(await open, 1280, 720);
    await screen.waitForSelector(".stage");
    g = await setup(await b.newPage(), 390, 844);
    await g.goto(await host.evaluate(() => S.url));
    await g.waitForSelector("form");
    await shot(g, "invite");
    await g.fill("[name=name]", "林晓");
    await g.fill("[name=wish]", "祝大家新年快乐！");
    await g.click(".gold");
    await g.waitForSelector(".lobby");
    await shot(g, "home");
    await c("cut", "wall");
    await wait(screen, "wall");
    await screen.waitForSelector(".wish, .wish-stream-item");
    await host.waitForFunction(() => S.count === 25 && S.online);
    await host.waitForTimeout(1700);
    await shot(screen, "stage");
    await shot(host, "host");
    console.log("PASS join, stage and wall");
    const twin = await setup(await b.newPage(), 390, 844);
    await login(twin);
    await shot(twin, "host-mobile");
    await c("choose", "draw");
    await host.click("#desk .extra-draw summary");
    await c("cut", "intro");
    await wait(screen, "intro");
    await wait(twin, "intro");
    let rev = await host.evaluate(() => S.rev);
    let results = await Promise.all(
      [host, twin].map((p) =>
        p.evaluate(async (rev) => {
          try {
            await api("do", { rev, op: "start", kind: "draw" });
            return true;
          } catch {
            return false;
          }
        }, rev),
      ),
    );
    assert.equal(results.filter(Boolean).length, 1);
    await wait(g, "draw", "play");
    await shot(screen, "drawing");
    await wait(screen, "draw", "done");
    assert.equal(await screen.evaluate(() => L.shown.length), 3);
    await screen.waitForTimeout(800);
    await shot(screen, "draw");
    console.log("PASS simultaneous admin start, draw");
    await c("choose", "rain");
    await c("start", "rain");
    await wait(g, "rain", "play");
    await g.waitForSelector(".packet");
    await g.waitForTimeout(1250);
    await shot(g, "rain");
    await g
      .locator(".packet")
      .first()
      .evaluate((b) => b.click());
    await g.waitForFunction(() => S.me.money > 0);
    await host.bringToFront();
    await c("simple", "pause");
    await g.waitForSelector(".veil");
    await shot(g, "pause");
    await c("simple", "resume");
    await g.waitForSelector(".veil", { state: "hidden", timeout: 6500 });
    await c("simple", "bots");
    await host.waitForFunction(() => S.spent > 2000);
    await c("end");
    await c("keepResult");
    await wait(screen, "rain", "done");
    await shot(screen, "top");
    console.log("PASS rain, pause and resume");
    await c("choose", "quiz");
    await c("start", "quiz");
    await wait(g, "quiz", "play");
    await shot(g, "quiz");
    await click(g, "answer", "2");
    await c("simple", "bots");
    await wait(screen, "quiz", "result");
    await g.waitForFunction(() => L.points >= 800);
    await shot(screen, "result");
    await c("end");
    await c("confirmTransition");
    await wait(screen, "home");
    console.log("PASS quiz");
    await c("choose", "photos");
    await c("toggle", "uploads");
    await wait(screen,"photos");
    await wait(g, "photos");
    await click(g, "tab", "photo");
    await g.setInputFiles("input[type=file]", dir + "stage.png");
    await host.waitForFunction(() => S.posts.some((x) => x.kind === "photo"));
    await c("people", "photo");
    await c("review");
    await screen.waitForSelector(".gallery");
    await shot(screen, "photo");
    await c("close");
    const size = await host.evaluate(async () => (await api("archive", undefined, true)).size);
    assert(size > 1000);
    console.log("PASS photo review, ZIP", size);
    assert.equal(await host.locator('#queue [data-v="opening"]').count(),0);
    await host.evaluate(()=>send("start",{kind:"opening"}));
    await wait(screen, "opening", "done");
    await wait(g, "opening", "done");
    await screen.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    await screen.route("**/api/state*", (rt) => rt.abort());
    await screen.waitForSelector(".standby");
    await screen.waitForTimeout(150);
    await screen.unroute("**/api/state*");
    await screen.waitForSelector(".stagehead");
    await screen.waitForSelector(".scan img");
    console.log("PASS projection reconnect");
    await c("reset");
    await host.waitForFunction(() => !S.count);
    console.log("PASS opening and reset");
    for (const p of [host, twin, g])
      assert(await p.evaluate(() => document.body.scrollWidth <= window.innerWidth));
    assert.equal(fail.length, 0);
  } catch (e) {
    for (let [n, p] of Object.entries({ host, g, screen })) {
      if (p) {
        console.log(n, (await p.locator("body").innerText()).slice(0, 450));
        await shot(p, n + "-fail");
      }
    }
    throw e;
  } finally {
    await Promise.all(b.contexts().map((x) => x.close()));
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
