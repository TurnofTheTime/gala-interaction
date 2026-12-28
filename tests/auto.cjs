// Full rehearsal driven only by the real clock.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  assert(process.env.QA_PASS);
  const browser = await chromium.launch({channel: process.env.CHANNEL || "msedge"});
  const started = Date.now();
  try {
    const page = await browser.newPage({viewport:{width:1600,height:970}});
    page.on("dialog", d => d.accept());
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto("http://127.0.0.1:18992/host?env=rehearsal");
    await page.fill("[name=password]",process.env.QA_PASS);
    await page.click("#login button.primary");
    await page.click('button[data-v="auto"]');
    for (const kind of ["wall","draw","rain","photos","quiz","home"]) {
      await page.waitForFunction(k => L.kind === k || !S.auto && S.autoError, kind, {timeout: 100000});
      const result = await page.evaluate(() => ({kind:L.kind, count:S.count, reason:S.autoError}));
      assert.equal(result.kind,kind,result.reason);
      assert.equal(result.count,20);
      console.log(kind, Math.round((Date.now()-started)/1000), "s");
    }
    await page.waitForFunction(() => !S.auto);
    assert.deepEqual(await page.evaluate(() => [S.rounds,S.spent,S.awards[0].shown.length]),[1,50000,3]);
    assert.deepEqual(errors,[]);
    console.log("PASS automatic rehearsal, combined welcome, draw, rain, photos, quiz and home");
    await page.close();
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
