// Run through tests/browser_run.py --presets against its disposable rehearsal.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");

(async () => {
  assert(process.env.QA_PASS && process.env.QA_BUDGET_PORT === "18985", "Use the isolated preset runner");
  fs.mkdirSync(".qa", {recursive:true});
  const browser = await chromium.launch({
    channel: process.env.CHANNEL || "msedge",
    headless: true,
    args: ["--disable-background-timer-throttling", "--disable-renderer-backgrounding"],
  });
  const errors = [];
  const watch = page => {
    page.on("pageerror", e => errors.push(e.message));
    page.on("dialog", d => { errors.push(d.message()); return d.dismiss(); });
    page.setDefaultTimeout(16000);
    return page;
  };
  try {
    const h = watch(await browser.newPage({viewport:{width:1536,height:960}}));
    const panel = h.locator("#presets");
    const action = (op, value) => panel.locator('[data-act="' + op + '"]' +
      (value ? '[data-v="' + value + '"]' : ""));
    const choose = async kind => {
      await h.click('#queue [data-act="choose"][data-v="' + kind + '"]');
      await h.waitForFunction(k=> (L.module || L.kind) === k,kind);
      await screen.waitForFunction(k=> (L.module || L.kind) === k,kind);
      await panel.waitFor();
      assert((await panel.innerText()).trim(), "Empty panel for " + kind);
    };
    const fill = (key, value) => h.fill('dialog [name="' + key + '"]', String(value));
    const save = async () => {
      await h.click("dialog form button.primary");
      await h.waitForSelector("dialog[open]", {state:"hidden"});
    };
    const edit = id => action("presetEdit", id).first().click();
    const start = async id => {
      await h.waitForFunction(() => !busy() && screenCondition(primaryScreen()).state === "ok");
      await action("presetStart", id).first().click();
    };
    const drawData = () => h.evaluate(() => S.lineup.filter(x => x.kind === "draw"));
    const ids = ["preset-draw-3", "preset-draw-2", "preset-draw-1"];
    await h.goto("http://127.0.0.1:18985/host?env=rehearsal");
    await h.fill("#login [name=password]", process.env.QA_PASS);
    await h.click("#login button.primary");
    await h.waitForSelector("#monitor");
    await h.evaluate(async () => {
      if (!demo || S.count || S.played.length) throw Error("Expected a fresh rehearsal");
      await send("seed", {count:30});
    });
    const popup = h.waitForEvent("popup");
    await h.click('[data-act="screen"]');
    const screen = watch(await popup);
    await screen.setViewportSize({width:1440, height:810});
    await screen.waitForSelector(".stage");
    await h.waitForFunction(() => S.count === 30 && S.online);
    await choose("draw");
    const initialScene = await screen.evaluate(() => L.id);
    assert.equal(await screen.evaluate(()=>L.kind),"standby");
    await screen.waitForSelector(".stage-invitation");
    assert.equal(await h.locator("#run-strip").count(),0);
    assert(await h.evaluate(() => {
      const box = q => document.querySelector(q).getBoundingClientRect();
      return box("#monitor").bottom <= box("#presets").top && box("#presets").bottom <= box("#tools").top;
    }), "Presets should be between the stage and the rehearsal tools");
    const original = await drawData();
    assert.deepEqual(original.map(x => [x.spec.name, x.spec.count]), [["三等奖",3],["二等奖",2],["一等奖",1]]);
    for (const op of ["presetStart","presetEdit"]) {
      assert.deepEqual(await action(op).evaluateAll(nodes => nodes.map(x => x.dataset.v)), ids);
    }
    const title = "三等奖 · 开心礼盒";
    await edit(ids[0]);
    await fill("name", title);
    await fill("count", 5);
    await fill("duration", 3);
    await h.click('dialog [data-act="drawReveal"][data-v="all"]');
    await save();
    await h.reload();
    await h.waitForSelector("#monitor");
    await choose("draw");
    const updated = await drawData();
    const {name, count, batch, duration} = updated[0].spec;
    assert.deepEqual([name,count,batch,duration], [title,5,5,3]);
    assert.deepEqual(updated.slice(1), original.slice(1));
    assert((await panel.innerText()).includes(title));
    assert.equal(await screen.evaluate(() => L.id), initialScene);
    assert.equal(await h.evaluate(() => L.id), initialScene);

    for (const width of [1536, 1024, 390, 320]) {
      await h.setViewportSize({width, height:width > 1200 ? 960 : 844});
      await h.evaluate(() => document.fonts.ready);
      await panel.scrollIntoViewIfNeeded();
      assert(await panel.evaluate(el => document.body.scrollWidth <= innerWidth &&
        el.scrollWidth <= el.clientWidth + 1), "Horizontal overflow at " + width);
      if (width === 1536 || width === 390) {
        await h.screenshot({path:".qa/presets-" + width + ".png"});
      }
    }
    await h.setViewportSize({width:1536,height:960});
    console.log("PASS independent draw settings survive reload without changing the screen, 320–1536 layouts");

    await start(ids[0]);
    await h.waitForFunction(id => L.kind === "draw" && L.step === id && L.phase === "play", ids[0]);
    await screen.waitForFunction(t => L.kind === "draw" && L.name === t && L.phase === "play", title);
    assert.deepEqual(await screen.evaluate(() => [L.drawTotal,L.drawRoster.length,L.shown.length]), [5,30,0]);
    await h.waitForFunction(id => S.played.includes(id) && L.phase === "done", ids[0]);
    await screen.waitForFunction(() => L.phase === "done" && L.winners.length === 5);
    const winners = await h.evaluate(() => S.prizeBook[0].winners);
    assert.deepEqual(await screen.evaluate(() => L.winners), winners);
    assert.equal(new Set(winners.map(w => w.id)).size, 5);
    assert.equal(await screen.locator(".prizes b").count(), 5);
    assert.equal(await action("presetStart", ids[0]).and(h.locator(":enabled")).count(), 0);
    assert.equal(await h.evaluate(() => S.drawChecks["preset-draw-2"].eligible), 25);
    const blocked = await h.evaluate(async id => {
      try { await api("do", {op:"start",kind:"draw",step:id,rev:S.rev,run:L.id}); }
      catch (error) { return /已执行|已变动/.test(error.message); }
      return false;
    }, ids[0]);
    assert(blocked, "A repeated click must not reopen a completed award");
    await h.reload();
    await h.waitForSelector("#monitor");
    await choose("draw");
    assert.deepEqual(await h.evaluate(() => S.played), [ids[0]]);
    assert.equal(await h.evaluate(() => S.awards.length), 1);
    assert.equal(await action("presetStart", ids[1]).isEnabled(), true);
    await action("presetAdd").click();
    await fill("name", "现场加抽");
    await save();
    const expanded = await drawData();
    assert.deepEqual(expanded.map(x => x.spec.name), [title,"二等奖","一等奖","现场加抽"]);
    console.log("PASS direct start, full five-person result, replay guard, next pool and added award");

    await choose("quiz");
    await edit();
    await fill("title", "来宾知识赛");
    await save();
    assert.equal(await h.evaluate(() => S.lineup.find(x => x.kind === "quiz").spec.title), "来宾知识赛");
    assert.equal(await screen.evaluate(()=>L.module), "quiz");
    await h.click('#desk [data-act="addQuestion"]');
    await fill("t3","照片有几张？");
    await fill("o3_0",1); await fill("o3_1",2);
    await h.check('input[name=a3][value="1"]');
    await save();
    assert.equal(await h.evaluate(()=>readyPreset("quiz").spec.questions[3].correct),1);
    await choose("draw");
    await action("presetIntro",ids[1]).click();
    await screen.waitForFunction(()=>L.kind==="intro" && L.name==="二等奖");
    assert.equal(await action("presetStart",ids[2]).count(),0);
    await start(ids[1]);
    await screen.waitForFunction(()=>L.phase==="done" && L.name==="二等奖" && L.winners.length===2);
    await h.waitForFunction(()=>S.drawChecks["preset-draw-1"].eligible===23);
    console.log("PASS optional introduction still allows a direct start on its own card");
    await choose("rain");
    assert.equal(await panel.locator('[data-act="presetStart"]:enabled').count(), 1);
    await panel.getByRole("button",{name:/预算/}).first().click();
    await h.waitForSelector("#rain-form");
    await h.click('dialog [data-act="close"]');
    assert.equal(await h.evaluate(() => S.rounds), 0);
    console.log("PASS independent quiz settings, only next rain round enabled, budget opens without starting");

    assert.equal(await h.locator('#queue [data-v="opening"]').count(),0);
    for (const [kind, qr] of [["wall","off"],["photos","on"]]) {
      await choose(kind);
      await edit();
      await h.selectOption('dialog select[name="qr"]', qr);
      if (kind === "wall") await fill("title","星光启程");
      await save();
      assert.equal(await h.evaluate(k => S.lineup.find(x => x.kind === k).spec.qr,kind), qr);
      const previous=await screen.evaluate(()=>L.id);
      await start();
      await screen.waitForFunction(([k,old])=>L.kind===k && L.id!==old,[kind,previous]);
      if (kind==="wall") assert.equal(await screen.locator(".welcome-title").innerText(),"星光启程");
      assert.equal(await screen.evaluate(() => S.qr), qr !== "off");
      assert.equal(await screen.locator('.scan img[alt="签到码"]').count(), qr === "off" ? 0 : 1);
    }
    await choose("photos");
    await h.selectOption("#landing","photos");
    await h.waitForFunction(()=>S.config.landing==="photos");
    const pic=await screen.screenshot({clip:{x:0,y:0,width:240,height:160}});
    await h.setInputFiles('#warm-photos',["x","y"].map(name=>({name:name+".png",mimeType:"image/png",buffer:pic})));
    await h.click('#warm-form button.primary');
    await screen.waitForFunction(()=>S.posts.length===2);
    assert(await screen.evaluate(()=>S.posts.every(p=>p.status==="approved" && !p.who)));
    await choose("rain");await screen.waitForSelector(".stage-invitation");
    await h.click("#show-tools [data-v=landing]");
    await screen.waitForFunction(()=>L.kind==="photos" && S.posts.length===2);
    await h.click("#show-tools [data-act=eveningSummary]");
    assert((await h.innerText("dialog")).includes("30 位来宾"));
    assert.equal(await screen.evaluate(()=>L.kind),"photos");
    console.log("PASS warm-up batch, default photo wall and private recap");
    assert.deepEqual(errors, []);
    console.log("PASS combined welcome wall, photo wall, QR modes and projected title");
  } finally {
    await browser.close();
  }
})().catch(error => {console.error(error);process.exitCode=1;});
