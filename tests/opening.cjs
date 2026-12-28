// Use tests/browser_run.py --opening. This rehearsal and its tickets are temporary.
const { chromium, request } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const origin = "http://127.0.0.1:18981";
(async()=>{
  assert(process.env.QA_PASS && process.env.QA_BUDGET_PORT==="18981");
  const browser = await chromium.launch({channel:process.env.CHANNEL || "msedge",headless:true,
    args:["--disable-background-timer-throttling","--disable-renderer-backgrounding"]});
  const errors=[];
  const watch=p=>{
    p.setDefaultTimeout(14000);
    p.on("pageerror",e=>errors.push(e.message));
    return p;
  };
  try {
    fs.mkdirSync(".qa",{recursive:true});
    const h=watch(await browser.newPage({viewport:{width:1536,height:960}}));
    await h.goto(origin+"/host?env=rehearsal");
    await h.fill("#login [name=password]",process.env.QA_PASS);
    await h.click("#login button.primary");
    await h.waitForSelector("#monitor");
    const sendHost=(op,fields={})=>h.evaluate(([op,fields])=>send(op,fields),[op,fields]);
    assert(await h.evaluate(()=>demo && S.count===0));
    await sendHost("cut",{kind:"wall"});
    const popup=h.waitForEvent("popup");
    await h.click('[data-act="screen"]');
    const s=watch(await popup);
    await s.setViewportSize({width:1920,height:1080});
    await s.waitForSelector(".arrival");
    assert.match(await s.innerText(".arrival"),/扫码签到/);
    const entry=await h.evaluate(()=>S.url);
    const add=async(name,wish)=>{
      const guest=await request.newContext({extraHTTPHeaders:{"X-Role":"guest","X-Gala":"1"}});
      try {
        await guest.get(entry);
        const result=await guest.post(origin+"/api/do?env=rehearsal",{data:{op:"join",name,wish}});
        assert(result.ok(),await result.text());
        const state=await (await guest.get(origin+"/api/state?env=rehearsal")).json();
        assert.equal(state.arrivals,undefined);
      } finally {await guest.dispose()}
    };
    await add("小雨","新年快乐！");
    await s.waitForSelector('[data-arrival="1"]');
    await s.waitForSelector(".wish");
    await sendHost("cut",{kind:"home"});
    await s.waitForFunction(()=>L.kind==="home");
    const names = ["陈晨","林溪","郑阳","小雪","林晓南","许星辰","向阳","诗诗","小满","周宁","安然","叶秋","陆知遥","星河","明月","赵一帆","唐笑","汤圆"];
    const wishes = ["下次散步，换我牵你的手","愿每个孩子都有讲不完的故事","山海皆可赴","岁岁平安","谢谢这一年的陪伴","明年也要常见面","新的一年，事事顺心","慢慢长大，好好相爱","记得多回家看看","愿大家健康，笑口常开","祝大家心想事成","一起去看海吧","来日方长，来年再聚！","爸，今晚给你拍张照片","愿每一份热爱都有回响","年年有今日，岁岁有今朝","新年好，老朋友","此刻，举杯！"];
    for (const [i,name] of names.entries()) await add(name,wishes[i]);
    await add("林一诺","祝大家团圆喜乐");
    await h.waitForFunction(()=>S.count===20);
    await sendHost("cut",{kind:"wall"});
    await s.waitForSelector(".wish-stream-item");
    await s.waitForSelector('[data-arrival="20"]');
    await s.evaluate(()=>document.fonts.ready);
    await s.waitForTimeout(920);
    const devices=[s,h];
    for (const p of devices) {
      await p.waitForSelector('[data-arrival="20"]');
      assert(await p.evaluate(()=>{
        const box=q=>document.querySelector(q).getBoundingClientRect();
        const cloud=box(".wish-stream");
        const cards=[...document.querySelectorAll(".wish-stream-item")].map(node=>node.getBoundingClientRect());
        return box(".arrival strong").bottom<=box(".arrival-window").bottom &&
          box(".wall-welcome").bottom<=cloud.top && cloud.bottom<=box(".scan").top &&
          new Set(cards.map(b=>b.top)).size===5 && cards.every(b=>b.top>=cloud.top && b.bottom<=cloud.bottom);
      }),"All five tracks should fit between the welcome and the default QR");
    }
    await s.screenshot({path:".qa/opening-welcome.png"});
    console.log("PASS empty state, two-message wall, latest guest, full-screen preview, guest data separation");
    for(const p of devices)await p.evaluate(()=>{
      const box=document.querySelector(".arrival-window");
      window.welcomeLog=[];
      new MutationObserver(records=>{
        for(const record of records) for(const row of record.addedNodes)
          if(row.dataset?.arrival) welcomeLog.push(+row.dataset.arrival);
      }).observe(box,{childList:true});
      window.firstStream=document.querySelector(".wish-stream");
    });
    await sendHost("pause");
    await s.waitForFunction(()=>L.pause);
    await sendHost("seed",{count:4});
    await s.waitForFunction(()=>S.arrivals.length===24);
    assert.deepEqual(await s.evaluate(()=>welcomeLog),[]);
    await sendHost("resume");
    for(const p of devices) {
      await p.waitForFunction(()=>welcomeLog.includes(24));
      assert.deepEqual(await p.evaluate(()=>welcomeLog),[21,22,23,24]);
      assert(await p.evaluate(()=>window.firstStream===document.querySelector(".wish-stream")));
      assert.equal(await p.locator(".welcome-title").count(),1);
    }
    console.log("PASS simultaneous check-ins resume in order on both screens without restarting the cloud");
    await s.reload();
    await s.waitForSelector('[data-arrival="24"]');
    assert.equal(await s.locator(".arrival").count(),1);
    for (const [x,y] of [[0,0],[50,0],[100,0],[50,50],[100,100]]) {
      await sendHost("qrLayout",{size:160,x,y,layer:"avoid"});
      for (const p of devices) {
        await p.waitForFunction(([x,y])=>S.config.theme.size===160 && S.config.theme.qrX===x && S.config.theme.qrY===y,[x,y]);
        const clear=await p.evaluate(()=>{
          const box=q=>document.querySelector(q).getBoundingClientRect();
          const qr=box(".scan"), title=box(".wall-welcome"), cloud=box(".wish-stream");
          const apart=(a,b)=>a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top;
          return apart(title,qr) && apart(cloud,qr) && title.bottom<=cloud.top+.1;
        });
        assert(clear,"QR and heading need clearance at "+x+","+y);
      }
    }
    await sendHost("cut",{kind:"home"});
    await s.waitForFunction(()=>L.kind==="home" && !S.arrivals);
    await sendHost("cut",{kind:"wall"});
    await s.waitForSelector('[data-arrival="24"]');
    assert.equal(await s.locator(".arrival").count(),1);
    console.log("PASS QR clearance at maximum size, fresh page and re-entry without duplicates");
    await Promise.all(devices.map(p=>p.goto("about:blank")));
    assert.deepEqual(errors,[]);
  } finally { await browser.close() }
})().catch(e=>{console.error(e);process.exitCode=1;});
