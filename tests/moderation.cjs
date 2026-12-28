// A guest sends a photo while the administrator is already waiting in the inbox.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  assert(process.env.QA_PASS);
  const origin = "http://127.0.0.1:18996";
  const browser = await chromium.launch({ channel:process.env.CHANNEL || "msedge", headless:true });
  const errors = [];
  try {
    const h = await browser.newPage({ viewport: { width: 1366, height: 830 } });
    const guest = await browser.newPage({ viewport: { width: 390, height: 844 } });
    for (const page of [h, guest]) {
      page.on("pageerror", e => errors.push(e.message));
      page.on("dialog", d => d.accept());
      page.setDefaultTimeout(9500);
    }
    const click = (op, value) => h.locator(`button[data-act="${op}"][data-v="${value}"]`).first().click();
    await h.goto(origin + "/host");
    await h.fill("#login [name=password]", process.env.QA_PASS);
    await h.click("#login button.primary");
    await h.waitForSelector("#monitor");
    assert.equal(await h.evaluate(() => S.count), 0);
    await guest.goto(await h.evaluate(() => S.url));
    await guest.fill("[name=name]", "远方来宾");
    await guest.click("[data-act=join] button.gold");
    await h.waitForFunction(() => S.count === 1);
    await click("choose", "photos");
    await click("toggle", "uploads");
    await guest.click('[data-act=tab][data-v=photo]');
    await click("people", "photo");
    await h.getByText("当前暂无记录").waitFor();
    const image = await guest.screenshot({ clip: {x:1,y:1,width:90,height:80} });
    const add = async () => {
      const r = await h.request.post(origin + "/api/upload?kind=photo", {
        data: image, headers: {"X-Gala":"1","X-Role":"admin","Content-Type":"image/png"},
      });
      assert.equal(r.status(), 200);
    };
    await guest.setInputFiles("[data-upload=photo]", { name:"guest.png",mimeType:"image/png",buffer:image });
    await h.waitForSelector("#moderation .review-image");
    assert.match(await h.innerText("#moderation"), /远方来宾/);
    assert.match(await h.textContent(".review-inbox"), /1/);
    await h.click('#moderation [data-v="pending"]');
    await h.locator("#moderation [data-act=enlargePost]").click();
    await add();
    await h.waitForFunction(() => document.querySelectorAll("#moderation .review-image").length === 2);
    assert.equal(await h.locator("#moderation [aria-expanded=true]").count(), 1);
    await h.locator("#moderation [aria-expanded=true]").click();
    await h.locator('#moderation button[data-v^="approved:"]').first().click();
    await h.waitForFunction(() => S.posts.some(x => x.status === "approved"));
    assert.equal(await h.locator("#moderation .review-image").count(), 1);
    console.log("PASS automatic roster update and photo decision while the inbox remains open");
    for (let i=0; i<7; i++) await add();
    await h.waitForFunction(() => document.querySelectorAll("#moderation .review-image").length === 8);
    await h.setViewportSize({ width: 375, height: 760 });
    const list = h.locator(".review-list");
    await list.evaluate(el => {el.scrollTop = 230;});
    const y = await list.evaluate(el => el.scrollTop);
    assert(y>0);
    await add();
    await h.waitForFunction(() => document.querySelectorAll("#moderation .review-image").length === 9);
    assert.equal(await list.evaluate(el => el.scrollTop), y);
    await h.click('#moderation [data-v="photo"]');
    await h.fill("#moderation [type=search]", "001");
    await add();
    await h.waitForFunction(() => S.posts.length === 11);
    assert.equal(await h.inputValue("#moderation [type=search]"), "001");
    assert.equal(await h.locator("#moderation .post").count(), 1);
    await h.click("dialog [data-act=close]");
    await h.evaluate(() => send("start", { kind:"rain" }));
    await h.waitForFunction(() => L.phase === "play");
    await h.click(".review-inbox");
    await h.locator('#review-controls [data-v="pause"]').click();
    await h.waitForFunction(() => L.pause);
    await h.locator('#review-controls [data-v="resume"]').click();
    await h.waitForFunction(() => !L.resume && !L.pause);
    for (const width of [320, 390, 1366]) {
      await h.setViewportSize({ width, height:760 });
      assert(await h.evaluate(() => document.querySelector("dialog").scrollWidth <= document.querySelector("dialog").clientWidth));
      assert(await h.locator("#review-controls [data-act=end]").isVisible());
      if (process.env.QA_MODERATION_DIR) await h.screenshot({path:process.env.QA_MODERATION_DIR+"/moderation-"+width+".png"});
    }
    await h.locator("#review-controls [data-act=end]").click();
    await h.click("dialog [data-act=confirmTransition]");
    await h.waitForFunction(() => L.kind==="home");
    assert.deepEqual(errors, []);
    console.log("PASS mobile scroll, search, pause/resume and end from inbox");
  } finally {
    await browser.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});
