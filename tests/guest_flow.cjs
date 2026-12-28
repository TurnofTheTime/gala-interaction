// Verify that updates for other attendees cannot disrupt a guest editing text.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
(async () => {
  assert(process.env.QA_PASS);
  const browser = await chromium.launch({channel: process.env.CHANNEL || "msedge"});
  const problems = [];
  try {
    const host = await browser.newPage({viewport:{width:1536,height:940}});
    const guest = await browser.newPage({viewport:{width:375,height:780}, isMobile:true, hasTouch:true});
    for (const page of [host, guest]) {
      page.on("pageerror", e => problems.push(e.message));
      page.setDefaultTimeout(9000);
    }
    await host.goto("http://127.0.0.1:18994/host?env=rehearsal");
    await host.fill("[name=password]",process.env.QA_PASS);
    await host.click("#login button.primary");
    await host.waitForSelector("#monitor");
    await guest.goto(await host.evaluate(() => S.url));
    const sendHost = (op, fields={}) => host.evaluate(([op, fields]) => send(op, fields), [op, fields]);
    async function typing(name, text) {
      const field = guest.locator('[name="'+name+'"]');
      await field.fill(text);
      await field.evaluate(el => {
        window.editing = el;
        el.setSelectionRange(1,2);
      });
      const count = await guest.evaluate(() => S.count);
      await sendHost("seed",{count:1});
      await guest.waitForFunction(c => S.count > c,count);
      const preserved = await field.evaluate(el => document.activeElement === el &&
        el === window.editing && el.selectionStart === 1 && el.selectionEnd === 2);
      if(!preserved || await field.inputValue() !== text) problems.push(name+" lost focus or selection");
    }
    await guest.waitForSelector("#guestview [name=name]");
    await guest.click('button[data-act=nickname]');
    assert.equal(await guest.inputValue('#guestview [name=name]'), "小满");
    assert.equal(await guest.locator('#guestview [name=name]').count(), 1);
    const shortName=await guest.evaluate(()=>{
      S.suggestion="春风拂过长江岸🌟一起出发";
      actions.nickname();
      return document.querySelector("#guestview [name=name]").value;
    });
    assert.equal(shortName,"春风拂过长江岸");
    const portrait = guest.locator('input[data-portrait]');
    await portrait.setInputFiles("web/happy-dad.webp");
    await guest.waitForSelector('[data-portrait-preview] .pass-photo');
    await guest.click('button[data-act=clearPortrait]');
    assert.equal(await guest.locator('[data-portrait-preview] .pass-photo').count(),0);
    await portrait.setInputFiles("web/happy-dad.webp");
    await guest.waitForSelector('[data-portrait-preview] .pass-photo');
    await typing("name", "签到测试");
    await typing("wish", "恭喜发财");
    await guest.click("form[data-act=join] button.gold");
    await guest.waitForSelector('.arrival .pass-photo');
    assert.equal(await guest.innerText(".arrival h2"), "签到测试");
    await guest.reload();
    await guest.waitForSelector('.arrival .pass-photo');
    await guest.click('button[data-v="wish"]');
    await typing("text", "新年新气象");
    await sendHost("start",{kind:"rain"});
    await guest.waitForSelector(".packet");
    await sendHost("pause");
    await guest.waitForSelector("#cover .veil");
    await sendHost("reset",{confirm:true});
    await guest.waitForFunction(() => !S.me && S.count===0);
    if (await guest.locator("#cover .veil, .phone.hold").count()) problems.push("pause overlay after reset");
    if (await guest.evaluate(() => !!fallTimer || !!drafts.text)) problems.push("interval or guest draft after reset");
    await guest.goto(await host.evaluate(() => S.url));
    await guest.fill("[name=name]", "答题测试");
    await guest.click("form[data-act=join] button.gold");
    await guest.waitForSelector(".lobby");
    assert.equal(await guest.locator('.arrival .pass-photo').count(),0);
    await host.waitForFunction(() => S.count===1);
    const opening={id:"show-opening",kind:"opening",label:"开幕",spec:{title:"新年团聚",finale:"欢迎入席",qr:"on"}};
    await sendHost("save",{key:"lineup",value:[opening]});
    await sendHost("start",{kind:"opening",step:opening.id});
    await guest.waitForSelector('#guestview[data-scene=opening] h1');
    assert.equal(await guest.innerText("#guestview h1"),opening.spec.title);
    await guest.waitForFunction(()=>L.phase==="done");
    assert.equal(await guest.innerText("#guestview h1"),opening.spec.finale);
    await sendHost("cut",{kind:"home"});
    const quiz = await host.evaluate(() => S.config.quiz);
    quiz.questions = quiz.questions.slice(0,1);
    await sendHost("save",{key:"quiz",value:quiz});
    for (const correct of [false,true]) {
      await sendHost("start",{kind:"quiz"});
      const choice = correct ? 2 : 0;
      await guest.click('button[data-act="answer"][data-v="'+choice+'"]');
      await host.waitForFunction(() => L.phase==="done",null,{timeout:20000});
      const screen = await host.locator(".stage .center").innerText();
      if (!screen.includes("3,600") || !screen.includes(correct?"新年好礼":"暂无获奖来宾")) {
        problems.push("final quiz display: "+screen);
      }
      if (!correct && screen.includes("答题测试")) problems.push("zero-score podium");
      await guest.waitForFunction(() => L.phase==="done");
      assert.equal((await guest.locator("#guestview").innerText()).includes("上台领奖"),correct);
      await sendHost("cut",{kind:"home"});
      if (correct) {
        await guest.waitForFunction(()=>L.kind==="home");
        assert((await guest.locator("#guestview").innerText()).includes("上台领奖"));
        await guest.click("[data-act=dismiss]");
      }
      await guest.waitForSelector(".lobby");
    }
    console.log("Guest flow failures",problems);
    assert.deepEqual(problems,[]);
    console.log("PASS guest editing, pause, reset, session cleanup and final answer with/without a winner");
    await guest.close();
    await host.close();
  } finally { await browser.close(); }
})().catch(e => {console.error(e);process.exitCode=1;});
