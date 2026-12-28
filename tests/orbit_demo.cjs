// Run with node tests/orbit_demo.cjs after python tools/orbit_demo.py.
const { chromium } = require("playwright");
const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const assert = require("node:assert/strict");
(async () => {
  const browser = await chromium.launch({channel: process.env.CHANNEL || "msedge",headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720},offline:true});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    page.on("request", r => { if (/^https?:/.test(r.url())) errors.push("external request"); });
    await page.goto(pathToFileURL(resolve("四轨抽奖体验.html")).href);
    await page.waitForFunction(() => document.querySelector("#world").dataset.visibleIds);
    await page.click("#awards");
    await page.fill("#award-title","一等奖");
    await page.fill("#award-count","15");
    await page.click("dialog button[type=submit]");
    await page.evaluate(() => {
      const world = document.querySelector("#world");
      window.seen = new Set();
      window.invalid = false;
      function observe() {
        const ids = world.dataset.visibleIds.split(",");
        if (new Set(ids).size !== 51 || ids.length !== 51) window.invalid = true;
        if (!world.dataset.winnerIds) for (const id of ids) window.seen.add(id);
      }
      new MutationObserver(observe).observe(world,{attributes:true,attributeFilter:["data-visible-ids"]});
      observe();
    });
    const waitTickets = async n => {
      await page.waitForFunction(n => document.querySelector("#world").dataset.winnerIds.split(",").length === n,n,{timeout:45000});
      return page.evaluate(() => document.querySelector("#world").dataset.winnerIds.split(","));
    };
    const first = await waitTickets(12);
    assert.equal(await page.textContent("#headline"),"一等奖");
    assert.match(await page.textContent("#hint"), /1 \/ 2/);
    const seen = await page.evaluate(() => window.seen.size);
    assert(seen > 51);
    const last = await waitTickets(3);
    assert.match(await page.textContent("#hint"), /2 \/ 2/);
    assert.equal(new Set(first.concat(last)).size,15);
    assert.equal(await page.evaluate(() => window.invalid),false);
    await page.reload();
    await page.click("#awards");
    assert.equal(await page.inputValue("#award-count"),"15");
    assert.equal(await page.inputValue("#award-title"),"一等奖");
    assert.deepEqual(errors,[]);
    console.log("PASS standalone offline draw, seen:",seen,"of 200, 12 + 3 winners, persistent settings");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
