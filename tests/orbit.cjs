// Run with tests/browser_run.py --orbit. Only the disposable server is used.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const origin = "http://127.0.0.1:18989";
const stage = ".stage.orbit-ready .orbit-canvas";
const prize = "三等奖";
const ids = text => (text || "").split(",").filter(Boolean).map(Number);
const sorted = numbers => [...numbers].sort((a, b) => a - b);

function validateCards(numbers) {
  assert(numbers.length > 0 && numbers.length <= 51, "expected 1–51 rotating tickets");
  assert.equal(new Set(numbers).size, numbers.length, "duplicated display slots");
  assert(numbers.every(id => Number.isInteger(id) && id >= 1 && id <= 200));
}

async function snapshot(page) {
  const data = await page.locator(stage).evaluate(canvas => ({
    visible: canvas.dataset.visibleIds,
    winners: canvas.dataset.winnerIds,
  }));
  return { visible: ids(data.visible), winners: ids(data.winners) };
}

(async () => {
  assert(process.env.QA_PASS, "Use the disposable browser runner");
  fs.mkdirSync(".qa", {recursive:true});
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || "msedge", headless: true,
    args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  });
  const errors = [];
  const watch = page => {
    page.setDefaultTimeout(14000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", r => {
      if (r.url().startsWith(origin + "/ui/") && r.status() >= 400)
        errors.push(r.url() + " " + r.status());
    });
    return page;
  };
  try {
    const host = watch(await browser.newPage({ viewport: {width:1680, height:1020} }));
    await host.goto(origin + "/host?env=rehearsal");
    await host.fill("#login [name=password]", process.env.QA_PASS);
    await host.click("#login button.primary");
    await host.waitForSelector("#monitor");
    await host.evaluate(async name => {
      if (!demo || S.count !== 0) throw Error("Expected an empty rehearsal");
      await send("seed", {count:200});
      await send("save", {key:"draw", value:{
        ...S.config.draw, name, count:10, batch:10, duration:10,
      }});
    }, prize);
    await host.waitForFunction(() => S.count === 200 && S.drawCheck.required === 10);
    const popup = host.waitForEvent("popup");
    await host.click('button[data-act="screen"]');
    const screen = watch(await popup);
    await screen.setViewportSize({width:1600,height:900});
    const both = fn => Promise.all([screen,host].map(fn));
    await screen.waitForSelector(".stage");
    await both(page => page.evaluate(() => document.fonts.ready));
    await host.waitForFunction(() => S.online);
    await host.click('button[data-act="choose"][data-v="draw"]');
    await host.click('#desk .extra-draw summary');
    await host.waitForFunction(()=>L.module==="draw" && screenCondition(primaryScreen()).state==="ok");
    await host.click('#desk button[data-act="start"][data-v="draw"]');

    // Capture the two actual rendered lists independently: a phase offset
    // between the projector and monitor must not look like rotation.
    const first = await both(async page => {
      await page.waitForSelector(stage);
      await page.waitForFunction(sel => document.querySelector(sel)?.dataset.visibleIds, stage);
      const data = await snapshot(page);
      validateCards(data.visible);
      assert.deepEqual(data.winners, []);
      assert.deepEqual(await page.evaluate(() => [
        L.phase, L.name, L.drawRoster.length, L.drawTotal, L.shown.length, "picks" in L,
      ]), ["play",prize,200,10,0,false]);
      return data.visible;
    });
    await both(async (page,i) => {
      await page.waitForFunction(({sel,original}) => {
        const csv = document.querySelector(sel)?.dataset.visibleIds || "";
        return L.phase === "play" && csv.split(",").some(n => n && !original.includes(+n));
      }, {sel:stage,original:first[i]}, {timeout:8500});
      const data = await snapshot(page);
      validateCards(data.visible);
      assert.deepEqual(data.winners, []);
    });
    await screen.screenshot({path:".qa/orbit-running.png"});
    console.log("PASS 200 eligible, up to 51 visible, changing IDs on both screens");

    const run = await host.evaluate(() => L.id);
    await host.click('#current-controls button[data-v="pause"]');
    await both(page => page.waitForFunction(() => !!L.pause));
    const paused = await snapshot(screen);
    await host.reload();
    await host.waitForSelector("#monitor " + stage);
    await host.waitForFunction(id => L.id === id && !!L.pause, run);
    assert.deepEqual((await snapshot(screen)).visible, paused.visible, "paused display moved");
    assert.deepEqual(await host.evaluate(() => L.shown), []);
    await host.click('button[data-act="choose"][data-v="draw"]');
    await host.click('#current-controls button[data-v="resume"]');
    await both(page => page.waitForFunction(id => L.id === id && !L.pause && L.phase === "done", run,
                                            {timeout:20000}));
    await screen.waitForTimeout(3000);
    const result = await host.evaluate(async () => (await api("state")).live);
    assert.equal(result.id, run);
    const actual = result.winners.map(p => p.id);
    assert.equal(actual.length, 10);
    assert.equal(new Set(actual).size, 10);
    assert.deepEqual(actual, result.shown);
    await both(async page => {
      const data = await snapshot(page);
      // Ticket placement may sort by visual position, not announcement order.
      assert.deepEqual(sorted(data.winners), sorted(actual));
      assert.deepEqual(await page.evaluate(() => L.winners), result.winners);
    });
    await screen.screenshot({path:".qa/orbit-winners.png"});
    await host.screenshot({path:".qa/orbit-host.png"});
    const offscreen = actual.filter(id => !first[0].includes(id));
    assert(offscreen.length, "No offscreen wins observed in this random draw");
    assert.deepEqual(errors, []);
    console.log("PASS pause, admin reload, resume, 10 server-confirmed winners, initially offscreen:", offscreen);
    // Retained winners must not obscure the spinning tracks during a redraw.
    await host.evaluate(async () => {
      await send("save",{key:"draw",value:{...S.config.draw,count:4,batch:2,duration:4,gap:4}});
      await send("start",{kind:"draw"});
    });
    await host.waitForFunction(() => L.phase === "play" && L.winners.length === 2);
    const retained = await host.evaluate(() => L.shown.slice());
    await host.evaluate(() => send("end",{confirm:true}));
    await host.waitForFunction(() => !!S.redraw);
    await host.evaluate(() => send("start",{kind:"draw",redo:true}));
    await both(async page => {
      await page.waitForFunction(() => document.querySelector(".orbit-caption span")?.textContent.includes("补抽"));
      const spinning = await snapshot(page);
      assert.deepEqual(spinning.winners, []);
      assert(!spinning.visible.some(id => retained.includes(id)));
      await page.waitForFunction(() => L.phase === "done" && L.winners.length === 4);
      await page.waitForFunction(sel => document.querySelector(sel)?.dataset.winnerIds.split(",").length === 4, stage);
      const shown = await page.evaluate(() => L.shown);
      assert.deepEqual(shown.slice(0,2),retained);
      assert.equal(new Set(shown).size,4);
      assert.deepEqual(sorted((await snapshot(page)).winners),sorted(shown));
    });
    assert.deepEqual(errors, []);
    console.log("PASS redraw, two retained and two new winners on both screens");
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1});
