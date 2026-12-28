// python tests/browser_run.py --wx_join   (disposable room, local OAuth provider)
const {chromium} = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  assert(process.env.QA_PASS && process.env.QA_BUDGET_PORT === "18987");
  const base = "http://127.0.0.1:18987", wx = "a[data-wx-begin]";
  const manual = "button[data-act=manualJoin]", name = "form[data-act=join] input[name=name]";
  const avatar = "[data-portrait-preview] img", errors = [];
  const browser = await chromium.launch({channel:process.env.CHANNEL || "msedge", headless:true});
  try {
    const host = await browser.newPage();
    await host.goto(base + "/host?env=rehearsal");
    await host.fill("#login [name=password]", process.env.QA_PASS);
    await host.click("#login button.primary");
    await host.waitForSelector("#monitor");
    const entry = await host.evaluate(() => S.url);
    assert.equal(new URL(entry).origin, base);
    async function scan(wechat = true) {
      const p = await browser.newPage({viewport:{width:320,height:640}, isMobile:true,
        hasTouch:true, userAgent:wechat ? "Mozilla/5.0 Mobile MicroMessenger/8.0" : undefined});
      p.setDefaultTimeout(6000);
      p.on("pageerror", e => errors.push(e.message));
      await p.route("**/*", r => new URL(r.request().url()).origin === base ? r.continue() : r.abort());
      await p.goto(entry);
      await p.waitForSelector(wechat ? manual : name);
      assert.equal(await p.isVisible(wx), wechat);
      assert.equal(await p.isVisible(name), !wechat);
      await fits(p);
      return p;
    }
    async function fits(p) {
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll("#guestview a, #guestview button, #guestview input")].every(el => {
          const rect = el.getBoundingClientRect();
          return !rect.width || (rect.left >= -1 && rect.right <= innerWidth + 1);
        })), "Horizontal overflow on 320px phone");
    }
    async function join(p, expected) {
      await p.click("form[data-act=join] button.gold");
      await p.waitForSelector(".arrival h2");
      assert.equal(await p.innerText(".arrival h2"), expected);
      await p.close();
    }
    const first = await scan();
    assert.equal((await first.innerText(wx)).trim(), "微信签到");
    const primary = await first.locator(wx).boundingBox();
    const secondary = await first.locator(manual).boundingBox();
    assert(primary.width >= 240 && primary.height >= 48 && primary.y + primary.height <= secondary.y);
    assert(secondary.y + secondary.height <= first.viewportSize().height);
    await first.click(wx);
    await first.waitForSelector(avatar);
    assert.equal(await first.inputValue(name), "微信来宾");
    await first.reload();
    await first.waitForSelector(avatar);
    const restore = '[data-act=nickname]';
    assert.equal(await first.isVisible(restore), false);
    await first.fill(name, "自选昵称");
    await first.click(restore);
    assert.equal(await first.inputValue(name), "微信来宾");
    assert.equal(await first.isVisible(restore), false);
    await fits(first);
    await join(first, "微信来宾");

    const custom = await scan();
    await custom.click(manual);
    await custom.fill(name, "自选昵称");
    await custom.fill("textarea[name=wish]", "新年快乐");
    await custom.click(wx);
    await custom.waitForSelector(avatar);
    assert.equal(await custom.inputValue(name), "自选昵称");
    assert.equal(await custom.inputValue("textarea[name=wish]"), "新年快乐");
    await custom.click("[data-act=clearPortrait]");
    await custom.reload();
    await custom.waitForSelector("[data-act=wxPortrait]");
    assert.equal(await custom.isVisible(avatar), false);
    await custom.click("[data-act=wxPortrait]");
    await custom.waitForSelector(avatar);
    await join(custom, "自选昵称");

    const denied = await scan();
    await denied.setExtraHTTPHeaders({"X-Test-Deny":"1"});
    await denied.click(wx);
    await denied.fill(name, "自行填写");
    assert(await denied.isVisible(wx));
    await join(denied, "自行填写");
    const external = await scan(false);
    await external.fill(name, "浏览器来宾");
    await join(external, "浏览器来宾");
    assert.deepEqual(errors, []);
    console.log("PASS WeChat first screen, profile, manual draft, denial, browser fallback and 320px layout");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
