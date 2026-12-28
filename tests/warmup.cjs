// Run through tests/browser_run.py --warmup with a disposable, loopback-only room.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  assert(process.env.QA_PASS && process.env.QA_BUDGET_PORT === "18991");
  const browser = await chromium.launch({channel:process.env.CHANNEL || "msedge", headless:true,
    args:["--disable-background-timer-throttling", "--disable-renderer-backgrounding"]});
  const errors = [];
  const h = await browser.newPage({viewport:{width:1440,height:920}});
  h.context().on("page", page => page.on("pageerror", e => errors.push(e.stack)));
  h.on("pageerror", e => errors.push(e.stack));
  h.setDefaultTimeout(10000);
  fs.mkdirSync(".qa", {recursive:true});
  try {
    await h.goto("http://127.0.0.1:18991/host?env=rehearsal");
    await h.fill("#login [name=password]",process.env.QA_PASS);
    await h.click("#login button.primary");
    const start=h.locator("#tools [data-act=useTestPack]");
    await start.waitFor();
    await h.evaluate(async()=>{ await send("seed",{count:2}); await send("cut",{kind:"wall"}); });
    const popup = h.waitForEvent("popup");
    await h.click("[data-act=screen]");
    const screen = await popup;
    screen.setDefaultTimeout(10000);
    await screen.waitForSelector(".stage");
    await screen.waitForFunction(()=>typeof S!=="undefined" && S?.count===2);
    await h.locator("#tools").screenshot({path:".qa/pack-controls.png"});
    await start.click();
    await h.waitForSelector("#tools [data-act=leaveTestPack]");
    await screen.waitForFunction(()=>S?.count===124 && S.live.kind==="wall");
    await screen.waitForSelector(".wish-stream-item");
    await h.reload();
    await h.waitForSelector("#tools [data-act=leaveTestPack]");
    await h.click('[data-act="choose"][data-v="photos"]');
    await screen.waitForFunction(()=>S.live.kind==="photos" && S.posts.length===84);
    await screen.waitForFunction(()=>[...document.images].filter(i=>i.src.includes("/asset")&&i.naturalWidth).length>=10);
    await screen.waitForFunction(()=>!document.getAnimations().some(a=>a.animationName==="stage-page-turn"));
    await screen.screenshot({path:".qa/pack-photos.png"});
    await h.setViewportSize({width:390,height:844});
    await h.locator("#tools").screenshot({path:".qa/pack-mobile.png"});
    await h.click("#tools [data-act=leaveTestPack]");
    await h.click("dialog [data-act=confirmLeaveTestPack]");
    await h.waitForFunction(()=>S.count===2 && !S.testPack.active);
    await screen.waitForFunction(()=>S.count===2 && S.live.kind==="wall");
    assert.deepEqual(errors,[]);
    console.log("PASS 2 → 124 → 2, connected display, wall, photos, reload and mobile exit");
  } catch (e) {
    console.error(e.message,errors,await h.locator("#tools").textContent({timeout:700}).catch(()=>""));
    process.exitCode=1;
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1});
