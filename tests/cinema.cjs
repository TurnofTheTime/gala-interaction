// Run against the disposable server started by tests/browser_run.py --cinema.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const dir = ".qa/";
fs.mkdirSync(dir, { recursive: true });

(async () => {
  assert(process.env.QA_PASS);
  const browser = await chromium.launch({channel:process.env.CHANNEL || "msedge"});
  const errors = [];
  const watch = page => {
    page.setDefaultTimeout(10000);
    page.on("pageerror", e => errors.push(e.message));
    page.on("response", response => {
      if (response.url().includes("/ui/") && response.status() >= 400) errors.push(response.url());
    });
    return page;
  };
  try {
    const h = watch(await browser.newPage({viewport:{width:1536,height:940}}));
    const g = watch(await browser.newPage({viewport:{width:390,height:844}, isMobile:true, hasTouch:true}));
    const hostOp = (op, fields={}) => h.evaluate(([op,fields]) => send(op, fields), [op,fields]);
    const shot = (p, file) => p.screenshot({path:dir+file+".png"});
    await h.goto("http://127.0.0.1:18998/host");
    await h.fill("#login [name=password]",process.env.QA_PASS);
    await h.click("#login button.primary");
    await h.waitForSelector("#monitor");
    const popup = h.waitForEvent("popup");
    await h.click('button[data-act="screen"]');
    const s = watch(await popup);
    await s.setViewportSize({width:1280,height:720});
    await s.waitForSelector(".stage");
    await s.evaluate(() => document.fonts.ready);
    await shot(s,"opening-poster");
    await g.goto(await h.evaluate(() => S.url));
    await g.fill('[name="name"]', "林晓");
    await g.fill('[name="wish"]', "违规测试");
    await g.click('form[data-act="join"] button.gold');
    await g.waitForFunction(() => S.me?.posts[0]?.status === "rejected");
    assert.equal(await g.evaluate(() => souvenirData().wish),"");
    const first = "愿新的一年，多陪你去看海。";
    for (const text of [first, "也祝在场的每一位新年快乐"]) {
      await g.fill('[name="text"]', text);
      await g.click('form[data-act="wish"] button.gold');
      await g.waitForFunction(txt => S.me.posts[0].status==="approved" && S.me.posts[0].body===txt, text);
      if (text === first) {
        await g.click('[data-act="tab"][data-v="home"]');
        await g.waitForFunction(() => getComputedStyle(document.querySelector("#toast")).opacity === "0");
        await shot(g,"arrival");
        await g.click('[data-act="tab"][data-v="wish"]');
      }
    }
    await g.click('[data-act="tab"][data-v="home"]');
    await h.waitForFunction(() => S.count===1);
    await hostOp("cut",{kind:"wall"});
    await s.waitForSelector(".wish");
    await s.waitForTimeout(1600);
    assert(!(await s.innerText(".stage")).includes("违规测试"));
    assert((await s.innerText(".stage")).includes(first));
    assert.equal(await g.evaluate(() => souvenirData().wish),first);
    await g.click('[data-act="souvenir"]');
    await g.waitForFunction(() => document.querySelector(".keepsake img")?.naturalWidth===1080);
    await g.evaluate(() => document.fonts.ready);
    await shot(g,"souvenir");
    const download = g.waitForEvent("download");
    await g.click(".keepsake a");
    const file = await download;
    assert.equal(file.suggestedFilename(), "晚宴纪念-001.png");
    const buffer = fs.readFileSync(await file.path());
    assert.equal(buffer.toString("ascii",1,4),"PNG");
    assert.deepEqual([buffer.readUInt32BE(16),buffer.readUInt32BE(20)],[1080,1440]);
    fs.writeFileSync(dir+"ticket.png", buffer);
    console.log("PASS approved-only greeting, two-row wall, ticket PNG and admission ID");
    await hostOp("start",{kind:"rain"});
    await Promise.all([s,g].map(page => page.waitForFunction(() => L.kind==="rain" && L.phase==="count")));
    assert.equal(await g.locator("dialog[open]").count(),0);
    assert.equal(await s.evaluate(() => L.due),await g.evaluate(() => L.due));
    await g.waitForSelector(".packet");
    await g.locator(".packet").first().evaluate(el=>el.click());
    await g.waitForFunction(() => S.me.money > 0);
    await h.click('button[data-act="end"]');
    await h.click('button[data-act="keepResult"]');
    await g.waitForFunction(() => L.phase==="done");
    await g.click("button[data-act=dismiss]");
    await g.click('[data-act="tab"][data-v="records"]');
    await g.click('[data-act="souvenir"]');
    const before = await g.locator(".keepsake img").getAttribute("src");
    assert.equal(await g.isChecked(".keepsake input"),false);
    await g.check(".keepsake input");
    assert(before !== await g.locator(".keepsake img").getAttribute("src"));
    assert(await g.evaluate(() => souvenirData().amount === S.me.money / 100));
    await hostOp("reset",{confirm:true});
    await g.waitForFunction(() => !S.me && !document.querySelector("dialog[open],.keepsake"));
    assert.deepEqual(errors,[]);
    console.log("PASS synchronized countdown, ticket dismissal, reward opt-in and cleanup on reset");
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1});
