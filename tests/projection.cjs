// Run on a clean rehearsal database only. Exercises two copies of the same display URL.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  const base = process.env.PROJECTION_TEST_ORIGIN || "http://127.0.0.1:18991";
  assert(process.env.QA_PASS && /^http:\/\/127\.0\.0\.1:\d+$/.test(base));
  const browser = await chromium.launch({channel:process.env.CHANNEL || "msedge", headless:true});
  try {
    const host = await browser.newPage({ viewport:{width:390,height:844}, hasTouch:true, isMobile:true });
    const errors = [], prompts = [];
    let accept = false;
    host.setDefaultTimeout(12000);
    host.on("pageerror", e => errors.push(e.message));
    host.on("console", m => { if (m.type()==="error" && !m.text().startsWith("Failed to load")) console.log(m.text()); });
    host.on("dialog", async d => {
      prompts.push(d.message());
      await (accept ? d.accept() : d.dismiss());
    });
    await host.goto(base + "/host");
    await host.fill("input[name=password]", process.env.QA_PASS);
    await host.click("#login button.primary");
    await host.waitForSelector("#monitor-title .projection-off");
    assert.equal(await host.evaluate(()=>S.online),false);
    for (let width of [320, 375, 390, 768, 1366]) {
      await host.setViewportSize({width,height:844});
      assert(await host.locator("#hoststatus .projection-status").isVisible());
      assert(await host.evaluate(()=>document.body.scrollWidth<=innerWidth),"layout width " + width);
    }
    await host.setViewportSize({width:390,height:844});
    const click = (op,value) => host.locator('button[data-act="' + op +'"]' +
      (value ? '[data-v="'+value+'"]' : "")).first().click();
    await click("choose","rain");
    await host.locator('#desk button[data-act=start]').click();
    assert.match(prompts.pop(),/主屏未连接/);
    assert.equal(await host.evaluate(()=>L.kind),"standby");
    const token = await host.evaluate(async () => (await api("screen",{})).token);
    const url = base + "/screen?env=rehearsal#" + token;
    const screen = async () => {
      const p=await browser.newPage();
      p.on("pageerror", e => errors.push(e.message));
      await p.goto(url);
      await p.waitForSelector(".stagehead");
      await p.waitForSelector("#projection-id",{state:"attached",timeout:8000});
      return p;
    };
    const main = await screen();
    await host.waitForFunction(()=>S.online);
    const first = await host.evaluate(()=>S.projection.primary);
    await main.reload();
    await main.waitForSelector("#projection-id",{state:"attached"});
    await host.waitForFunction(()=>S.online);
    assert.equal(await host.evaluate(()=>S.projection.primary),first);
    const standby = await screen();
    await host.waitForFunction(()=>S.projection.devices.length===2);
    assert.equal(await host.evaluate(()=>S.projection.primary),first);
    console.log("PASS main receives visible frame, survives reload, backup stays separate");
    await main.close();
    await host.waitForFunction(()=>!S.online && S.projection.devices.some(d=>d.synced));
    await host.waitForSelector("#monitor-title .projection-bad");
    if(process.env.PROJECTION_SCREENSHOT) {
      await host.evaluate(()=>scrollTo(0,0));
      await host.screenshot({path:process.env.PROJECTION_SCREENSHOT});
    }
    await host.locator('#desk button[data-act=start]').click();
    assert.match(prompts.pop(),/主屏已离线/);
    assert.equal(await host.evaluate(()=>L.kind),"standby");
    await host.click("#hoststatus .projection-status");
    await host.waitForSelector('button[data-act=selectProjection]');
    await click("selectProjection");
    assert.match(await host.locator("dialog").textContent(), /设为会场主屏/);
    await host.locator("dialog [data-act=projectionPanel]").click();
    assert.equal(await host.evaluate(()=>S.projection.primary), first);
    await click("selectProjection");
    const stamp = await host.evaluate(()=>S.projection.devices.find(d=>d.synced).at);
    await host.waitForTimeout(5500);
    assert(await host.evaluate(t=>S.projection.devices.some(d=>d.synced && d.at>t),stamp));
    await click("confirmProjection");
    await host.waitForFunction(id=>S.online && S.projection.primary!==id,first);
    assert.equal(prompts.length,0);
    await click("close");
    accept=false;
    await host.locator('#desk button[data-act=start]').click();
    await standby.waitForFunction(()=>L.kind==="rain" && L.phase==="play");
    await host.waitForFunction(()=>S.online && L.phase==="play");
    assert.equal(prompts.length,0);
    console.log("PASS offline primary not masked, mobile cancel, manual reassignment and synchronized rain");
    await standby.route("**/api/projection?*", r=>r.abort());
    await host.waitForFunction(()=>!S.online, null, {timeout:6000});
    await standby.unroute("**/api/projection?*");
    await host.waitForFunction(()=>S.online);
    assert.deepEqual(errors,[]);
    console.log("PASS frozen screen detection and recovery without a restart");
  } finally {
    await browser.close();
  }
})().catch(e=>{
  console.error(e.message.split("Call log:")[0]);
  process.exitCode=1;
});
