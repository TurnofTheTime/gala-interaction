// Run on the isolated test server with a fresh rehearsal database.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  assert(process.env.QA_PASS, "QA_PASS is required");
  const browser = await chromium.launch({ channel: process.env.CHANNEL || "msedge", headless: true });
  try {
    const host = await browser.newPage({ viewport: { width: 1536, height: 960 } });
    host.on("dialog", d => d.accept());
    const errors = [];
    host.on("pageerror", (error) => errors.push(error.message));
    host.setDefaultTimeout(15000);
    const phone = host.frameLocator("iframe#guest-preview");
    const end = host.locator("#current-controls button[data-act=end]");
    const dialog = host.locator("dialog[open]");
    const confirm = dialog.locator("button[data-act=confirmTransition]");
    const click = (op, value) => host.locator(`button[data-act="${op}"][data-v="${value}"]`).click();
    const quizResult = () => host.evaluate(() => ({
      id: L.id, phase: L.phase, index: L.index, bins: L.bins, correct: L.correct,
    }));
    const guests = () => host.evaluate(() => ({ count: S.count, ids: S.people.map((p) => p.id) }));

    await host.goto("http://127.0.0.1:18991/host?env=rehearsal");
    await host.fill("[name=password]", process.env.QA_PASS);
    await host.click("#login button.primary");
    await host.waitForSelector("#monitor");
    assert.equal(await host.evaluate(() => S.env), "rehearsal");
    assert.equal(await host.evaluate(() => S.count), 0);
    await phone.locator("input[name=name]").fill("切换测试");
    await phone.locator("form[data-act=join] button.gold").click();
    await host.waitForFunction(() => S.count === 1);
    const people = await guests();

    await click("choose", "quiz");
    await click("start", "quiz");
    await phone.locator('button[data-act="answer"][data-v="2"]').click();
    await host.waitForFunction(() => L.kind === "quiz" && L.index === 0 && L.phase === "result",
      null, { timeout: 25000 });
    const result = await quizResult();
    assert.equal(result.bins[2], 1);
    await end.click();
    await dialog.locator("button[data-act=close]").first().click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await quizResult(), result);

    await click("choose", "rain");
    if (process.env.QA_SCREENSHOT) {
      await host.screenshot({path:process.env.QA_SCREENSHOT});
      await host.setViewportSize({width:390,height:844});
      assert(await end.isVisible());
      assert(await host.evaluate(()=>document.body.scrollWidth<=innerWidth));
      await host.setViewportSize({width:1536,height:960});
    }
    await confirm.waitFor();
    assert.deepEqual(await quizResult(), result);
    await confirm.click();
    await dialog.waitFor({ state: "hidden" });
    await host.waitForFunction(() => L.kind === "standby" && L.module==="rain");
    assert.equal(await host.evaluate(()=>S.rounds),0);
    await click("start", "rain");
    await host.waitForFunction(() => L.kind === "rain" && L.phase === "play");
    await phone.locator("#sky").waitFor();
    assert.deepEqual(await guests(), people);

    await end.click();
    await confirm.click();
    await dialog.waitFor({ state: "hidden" });
    await host.waitForFunction(() => L.kind === "home");
    await phone.locator(".lobby").waitFor();
    assert.deepEqual(await guests(), people);
    assert.deepEqual(errors, []);
    console.log("PASS quiz result retained on cancel, confirmed switch to rain, end to home, guests preserved");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
