// Local fake reverse proxy. No credentials, production traffic or persistent profile.
const { chromium } = require("playwright");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const files = path.resolve(__dirname, "../web");
const mime = {
  ".html":"text/html", ".js":"application/javascript", ".css":"text/css",
  ".png":"image/png", ".webp":"image/webp", ".woff2":"font/woff2"
};
let updating = false, drops = 0, qr = 0, expired = false, revision = 1;
const proxy = http.createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1");
  const send = (code, type, body) => {
    res.writeHead(code, {"content-type":type, "cache-control":"no-store"});
    res.end(body);
  };
  const reply = obj => send(200, "application/json", JSON.stringify(obj));
  if (updating) return send(url.pathname === "/screen" ? 502 : 503, "text/plain", "Maintenance");
  if (url.pathname === "/api/state") {
    if (drops > 0) { drops--; return send(503, "text/plain", "Offline"); }
    if (expired) return send(401, "application/json", "{}");
    if (url.searchParams.get("tag") === String(revision)) return reply({same:true,time:Date.now()});
    return reply({
      live:{kind:"wall",id:"waiting",phase:"idle"}, rev:revision, frame:"wall", tag:String(revision),
      time:Date.now(), config:{theme:{title:"年会",slogan:"欢迎",date:"2027",size:100}},
      qr:true, posts:[], arrivals:[], count:0, url:"/enter?env=rehearsal&t=test"
    });
  }
  if (url.pathname === "/api/projection") return reply({primary:true, device:"abcdef"});
  if (url.pathname === "/api/qr") {
    if (++qr === 1) return send(503, "text/plain", "Unavailable");
    return send(200, "image/webp", fs.readFileSync(path.join(files,"happy-dad.webp")));
  }
  const file = url.pathname === "/screen" ? "index.html" :
    url.pathname === "/gala-worker.js" ? "worker.js" : /^\/ui\/([\w.-]+)$/.exec(url.pathname)?.[1];
  if (!file || !mime[path.extname(file)] || !fs.existsSync(path.join(files,file)))
    return send(404,"text/plain","Missing");
  send(200, mime[path.extname(file)], fs.readFileSync(path.join(files,file)));
});

(async () => {
  await new Promise(resolve => proxy.listen(0,"127.0.0.1",resolve));
  const origin = "http://127.0.0.1:" + proxy.address().port;
  const browser = await chromium.launch({channel:process.env.CHANNEL || "msedge", headless:true});
  try {
    const page = await browser.newPage(), errors = [];
    page.setDefaultTimeout(8000);
    page.on("pageerror", err => errors.push(err.message));
    await page.goto(origin + "/ui/core.js");
    await page.evaluate(() => Promise.all(["yh-screen-v18", "yh-media-live"].map(key => caches.open(key).then(() => true))));
    await page.goto(origin + "/screen?env=rehearsal#test");
    await page.waitForFunction(() => document.querySelector(".scan img")?.naturalWidth > 0);
    assert.equal(qr, 2, "the same ticket should retry after a failed QR fetch");
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    const keys = await page.evaluate(() => caches.keys());
    assert(!keys.includes("yh-screen-v18") && keys.includes("yh-media-live"));
    assert.equal(await page.evaluate(async () => (await caches.keys()).filter(k => k.startsWith("yh-screen-")).length),1);
    await page.evaluate(() => { window.firstStage = document.querySelector(".stagehead"); });
    drops = 1;
    await page.waitForFunction(() => !online);
    await page.waitForFunction(() => online);
    assert(await page.evaluate(() => window.firstStage === document.querySelector(".stagehead")));
    console.log("PASS QR retry, old shell cleanup, media retained and single dropped poll without flicker");
    updating = true;
    await page.reload();
    await page.waitForSelector(".standby");
    assert.equal(await page.evaluate(() => fetch("/api/state").then(r => r.status)),503);
    const cached = await page.evaluate(async () => {
      const urls = [];
      for (const name of await caches.keys())
        for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
      return urls;
    });
    assert(!cached.some(x => x.startsWith("/api/")));
    assert(cached.includes("/screen") && cached.includes("/ui/core.js"));
    updating = false;
    revision++;
    await page.waitForSelector(".stagehead");
    await page.waitForFunction(() => S.rev === 2);
    expired = true;
    await page.waitForSelector(".standby .fullbar span", {state:"attached"});
    assert.match(await page.locator(".standby .fullbar").textContent(),/授权已过期/);
    assert.deepEqual(errors, []);
    console.log("PASS 502/503 on reload, no cached API, fresh state on reconnect and deferred expired-link guidance");
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e); process.exitCode=1; }).finally(() => proxy.close());
