// Run only against a fresh, isolated rehearsal server on the test port.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  assert(process.env.QA_PASS, "QA_PASS is required");
  const browser = await chromium.launch({ channel: process.env.CHANNEL || "msedge", headless: true });
  try {
    const host = await browser.newPage({ viewport: { width: 1536, height: 960 } });
    host.on("dialog", d => d.accept());
    const errors = [];
    host.on("pageerror", (error) => errors.push(error.message));
    host.setDefaultTimeout(15000);
    const phone = host.frameLocator("iframe#guest-preview");
    const click = (op, value) => host.locator(`button[data-act="${op}"][data-v="${value}"]`).click();

    await host.goto("http://127.0.0.1:18991/host?env=rehearsal");
    await host.fill("[name=password]", process.env.QA_PASS);
    await host.click("#login button.primary");
    await host.waitForSelector("#monitor");
    await host.waitForSelector("iframe#guest-preview");
    assert.equal(await host.evaluate(() => S.env), "rehearsal");
    assert.equal(await host.evaluate(() => S.count), 0);
    await phone.locator("input[name=name]").fill("预览来宾");
    await phone.locator("form[data-act=join] button.gold").click();
    await phone.locator(".lobby").waitFor();
    await host.waitForFunction(() => S.count === 1 && S.people[0].name === "预览来宾");
    const guestId = await host.evaluate(() => S.people[0].id);

    await click("choose", "rain");
    await click("start", "rain");
    await phone.locator("#sky .packet").first().waitFor();
    if (process.env.QA_SCREENSHOT) {
      await host.waitForTimeout(2100);
      await host.screenshot({ path: process.env.QA_SCREENSHOT });
    }
    await click("simple", "pause");
    await phone.locator(".veil").filter({ hasText: "暂停" }).waitFor();
    await click("simple", "resume");
    await phone.locator(".veil").waitFor({ state: "hidden" });
    await phone.locator("#sky .packet").first().evaluate((el) => el.click());
    await host.waitForFunction(() => S.spent > 0);
    const expected = await host.evaluate(() => "¥ " + (S.spent / 100).toFixed(2));
    await phone.getByText(expected, { exact: true }).waitFor();

    await host.reload();
    await phone.locator("#sky").waitFor();
    assert.equal(await host.evaluate(() => S.count), 1);
    assert.equal(await host.evaluate(() => S.people[0].id), guestId);
    for (const width of [1366, 1024, 390]) {
      await host.setViewportSize({width, height:820});
      assert.equal(await host.evaluate(()=>document.body.scrollWidth<=window.innerWidth),true);
    }
    const panel = host.locator(".mobile-preview");
    if (await panel.isVisible()) await panel.locator('[data-act=previewToggle]').click();
    await host.locator(".counts-row .preview-toggle").click();
    await panel.waitFor();
    const measure = () => host.evaluate(() => {
      const end = document.querySelector("#current-controls [data-act=end]").getBoundingClientRect();
      const preview = document.querySelector(".mobile-preview").getBoundingClientRect();
      return {top:end.top, bottom:end.bottom, panelTop:preview.top, viewport:innerHeight};
    });
    const layout = await measure();
    console.log("Mobile preview and end control", layout);
    if (process.env.QA_MOBILE) {
      await phone.locator(".packet").first().waitFor();
      await host.waitForTimeout(2200);
      await host.screenshot({path:process.env.QA_MOBILE});
    }
    assert(layout.top >= 0 && layout.bottom <= layout.panelTop && layout.panelTop < layout.viewport);
    await host.locator("#current-controls [data-act=end]").click();
    await host.locator("dialog [data-act=confirmTransition]").click();
    await phone.locator(".lobby").waitFor();
    assert.deepEqual(errors, []);
    console.log("PASS interactive mobile preview, rain, pause/resume, shared ledger and identity after reload");
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
