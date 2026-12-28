const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const file = name => path.join(process.env.QA_DIR, name);

(async () => {
  const browser = await chromium.launch({ channel: process.env.CHANNEL || "msedge", headless: true });
  const errors = [];
  const p = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  p.on("dialog", d => d.accept());
  p.on("pageerror", e => errors.push(e.message));
  p.setDefaultTimeout(4500);
  const act = (k, v) => p.locator('button[data-act="' + k + '"]' +
      (v == null ? "" : '[data-v="' + v + '"]')).first().click();
  const fill = (k, v) => p.fill('dialog [name="' + k + '"]', String(v));
  const edit = async k => { await act("settings"); await p.click('dialog button[data-act=edit][data-v="'+k+'"]'); };
  const submit = async () => {
    await p.click("dialog form button.primary");
    await p.waitForSelector("dialog", { state: "hidden" });
  };
  const cfg = () => p.evaluate(() => S.config);
  const login = async mode => {
    await p.goto("http://127.0.0.1:18993/host?env=" + mode);
    await p.waitForSelector("[name=password], #monitor");
    if (await p.isVisible("[name=password]")) {
      await p.fill("[name=password]", process.env.QA_PASS);
      await p.click("form button.primary");
    }
    await p.waitForSelector("#monitor");
    assert.equal(await p.evaluate(() => env), mode);
  };
  const download = async (actName, filename) => {
    const next = p.waitForEvent("download");
    await act(actName);
    await (await next).saveAs(file(filename));
  };
  try {
    await login("rehearsal");
    const [first, second, ...rest] = (await cfg()).order.filter(k=>k!=="opening");
    await act("settings");
    await act("move", 1);
    await p.waitForFunction(next => S.config.order[0] === next, second);
    await act("close");
    assert.deepEqual((await cfg()).order.filter(k=>k!=="opening"), [second, first, ...rest]);
    await edit("theme");
    await fill("title", "测试主题");
    await submit();
    await edit("draw");
    await fill("name", "晚宴大奖");
    await fill("only", "1,2,3,4");
    await fill("exclude", "2");
    await submit();
    await edit("rain");
    assert.deepEqual((await cfg()).rain,{plan:[],cap:null});
    // A tab with new JS must not submit an edit against an older service.
    assert(await p.evaluate(() => {
      const state = S;
      try {
        S = {...state, config:{...state.config, rain:{plan:[]}}};
        const form = document.querySelector("#rain-form");
        form.dataset.snapshot = rainSnapshot();
        try { rainRead(form); return false; }
        catch (e) { return e.message.includes("刷新"); }
      } finally {
        S = state;
        document.querySelector("#rain-form").dataset.snapshot = rainSnapshot();
      }
    }));
    await fill("cap","3200");
    await fill("r0", "3200.01");
    await p.click("dialog form button.primary");
    await p.waitForFunction(() => document.querySelector("#toast").textContent.includes("超出全场上限"));
    assert.deepEqual((await cfg()).rain, {plan:[],cap:null});
    await fill("r0","2468.09");
    await act("rainRow");
    await fill("r1","100");
    await submit();
    assert.deepEqual((await cfg()).rain, {plan:[246809,10000], cap:320000});
    console.log("PASS reorder theme draw rain budget");
    await edit("quiz");
    await download("template", "template.xlsx");
    await p.setInputFiles("[data-upload=questions]", file("template.xlsx"));
    await p.waitForFunction(() => document.querySelector("[name=t0]").value.includes("元旦"));
    await act("newQ");
    await fill("t1", "一加一");
    await fill("o1_0", "1");
    await fill("o1_1", "2");
    await p.check("input[name=a1][value='1']");
    await act("newQ");
    await act("deleteQ", 2);
    await submit();
    const saved = await cfg();
    assert.equal(saved.quiz.questions.length, 2);
    assert.equal(saved.quiz.questions[1].correct, 1);
    await p.reload();
    await p.waitForSelector("#monitor");
    assert.deepEqual(await cfg(), saved);
    await download("export", "archive.zip");
    console.log("PASS quiz template import add delete save reload export");
    await login("live");
    const live = await cfg();
    assert.notEqual(live.theme.title, saved.theme.title);
    await act("compare", "");
    await p.uncheck("input[name=keys][value=rain]");
    await submit();
    const synced = await cfg();
    assert.deepEqual(synced.rain, live.rain);
    assert.deepEqual(synced.theme, saved.theme);
    assert.deepEqual(synced.quiz, saved.quiz);
    assert.deepEqual(synced.order, saved.order);
    assert.equal(synced.draw.name, saved.draw.name);
    assert.equal(synced.draw.only, "");
    assert.equal(synced.draw.exclude, "");
    await act("compare", "backup");
    await submit();
    assert.deepEqual(await cfg(), live);
    console.log("PASS selective sync, exclude draw IDs, restore");
    await login("rehearsal");
    await edit("quiz");
    await p.locator("#bank details").nth(1).locator("summary").click();
    await fill("o1_0", "");
    await fill("o1_2", "3");
    await p.click("dialog form button.primary");
    await p.waitForFunction(() => !document.querySelector("dialog").open ||
      (document.querySelector("dialog #toast.on") &&
       !document.querySelector("dialog form").disabled &&
       !document.querySelector("#toast").textContent.includes("已保存")));
    if (!(await p.isVisible("dialog"))) {
      const question = (await cfg()).quiz.questions[1];
      if (question.options[question.correct] !== "2") errors.push("错位判分 " + JSON.stringify(question));
      await edit("quiz");
    }
    await p.setInputFiles("[data-upload=questions]", file("zero.xlsx"));
    await p.waitForFunction(() => /检查第|已导入/.test(document.querySelector("#toast").textContent));
    if (await p.inputValue("[name=t0]") !== "一减一") {
      errors.push("数字 0 导入失败 " + await p.textContent("#toast"));
    } else {
      await submit();
      const item = (await cfg()).quiz.questions[0];
      assert.deepEqual(item.options, ["0", "1"]);
      assert.equal(item.correct, 0);
    }
    assert.deepEqual(errors, []);
    console.log("PASS quiz blank option and numeric zero");
  } catch (e) {
    console.error("toast", await p.textContent("#toast"), errors);
    throw e;
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
