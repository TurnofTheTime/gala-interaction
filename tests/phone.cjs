const { chromium } = require("playwright"),
  { resolve } = require("path"),
  { pathToFileURL } = require("url"),
  assert = require("assert/strict");
(async () => {
  const b = await chromium.launch({ channel: process.env.CHANNEL || "msedge", headless: true });
  try {
    const page = await b.newPage({ viewport: { width: 375, height: 820 }, hasTouch: true, isMobile: true });
    let errors = [],
      calls = [];
    page.on("pageerror", (e) => {
      console.log(e);
      errors.push(e);
    });
    page.on("request", (r) => {
      if (r.url().startsWith("http")) calls.push(r.url());
    });
    page.setDefaultTimeout(6500);
    await page.goto(pathToFileURL(resolve("手机体验.html")).href);
    await page.fill("input[name=name]", "白云");
    await page.fill("[name=wish]", "新年好");
    await page.click(".gold");
    await page.waitForSelector(".lobby");
    await page.click('button[data-act="souvenir"]');
    await page.waitForFunction(() => document.querySelector(".keepsake img")?.naturalWidth === 1080);
    assert.equal(await page.evaluate(() => souvenirData().wish), "新年好");
    await page.click('button[data-act="close"]');
    await page.selectOption("#step", "1");
    await page.fill("textarea", "第二条");
    await page.click(".gold");
    await page.getByText("第二条").waitFor();
    assert.equal(await page.inputValue("textarea"), "");
    await page.selectOption("#step", "4");
    await page.waitForSelector(".packet");
    await page.waitForTimeout(850);
    await page
      .locator(".packet")
      .first()
      .evaluate((x) => x.click());
    assert(await page.evaluate(() => S.me.money > 0));
    assert(await page.locator("[data-rain-clock]").isVisible());
    await page.waitForFunction(() => L.phase === "done", null, {timeout: 36000});
    await page.selectOption("#step", "5");
    await page.locator('[data-act=answer][data-v="2"]').click();
    await page.getByText(/赢得/).waitFor();
    await page.selectOption("#step", "6");
    await page.waitForSelector(".pick");
    await page.selectOption("#step", "7");
    await page.waitForSelector(".sub");
    await page.click('button[data-act="souvenir"]');
    await page.check(".keepsake input");
    await page.waitForSelector(".keepsake a[download]");
    assert.equal(await page.evaluate(() => souvenirData().wish), "新年好");
    assert.deepEqual(errors, []);
    assert.deepEqual(calls, []);
    console.log("PASS phone standalone");
  } finally {
    await b.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
