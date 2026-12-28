// Run through tests/browser_run.py --scan with a disposable room.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const fs=require("node:fs");
(async()=>{
  assert(process.env.QA_PASS && process.env.QA_BUDGET_PORT==="18983");
  const b=await chromium.launch({channel:process.env.CHANNEL||"msedge",headless:true,
    args:["--disable-background-timer-throttling","--disable-renderer-backgrounding"]});
  const errors=[];
  const watch=p=>{
    p.setDefaultTimeout(6500);
    p.on("pageerror",err=>errors.push(String(err)));
    p.on("dialog",d=>{errors.push(d.message());d.dismiss()});
    return p;
  };
  const h=watch(await b.newPage({viewport:{width:1536,height:960}}));
  fs.mkdirSync(".qa",{recursive:true});
  const a=async(op,v)=>h.click(`[data-act="${op}"][data-v="${v}"]`);
  let screen;
  try{
    await h.goto("http://127.0.0.1:18983/host?env=rehearsal");
    await h.fill("#login [name=password]",process.env.QA_PASS);
    await h.click("#login button.primary");
    await h.waitForSelector("#monitor");
    await h.evaluate(async()=>{
      if(!demo || S.count)throw Error("Need empty rehearsal");
      for(let i=0;i<4;i++)await send("seed",{count:15});
      await send("cut",{kind:"wall"});
    });
    const popup=h.waitForEvent("popup");
    await h.click('[data-act="screen"]');
    screen=watch(await popup);
    await screen.setViewportSize({width:1440,height:810});
    await screen.waitForSelector(".wish-stream-item");
    const waitLayout=async values=>{
      for(const p of [h,screen]){
        await p.waitForFunction(values=>Object.entries(values).every(([k,v])=>S.config.theme[k]===v),values);
        const r=await p.evaluate(()=>{
          if(!S.qr)return [];
          const s=document.querySelector(".stage").getBoundingClientRect();
          const c=document.querySelector(".stage .scan").getBoundingClientRect();
          return [c.left-s.left,c.top-s.top,s.right-c.right,s.bottom-c.bottom].map(x=>x/s.width*100);
        });
        assert(r.every(n=>n>=-.01),"Offstage "+r);
        if(p===h)waitLayout.rect=r;
        else assert(r.every((n,i)=>Math.abs(n-waitLayout.rect[i])<.12),"projection mismatch "+JSON.stringify([r,waitLayout.rect]));
      }
    };
    await h.waitForFunction(()=>S.online);
    await h.click("#qr-edit");
    await h.waitForSelector("#qr-panel");
    await h.screenshot({path:".qa/scan-host.png"});
    await h.locator("#monitor").screenshot({path:".qa/scan-controller.png"});
    await screen.screenshot({path:".qa/scan-wall.png"});
    await h.click('[data-spot="4"]');
    await waitLayout({qrX:50,qrY:50});
    await h.focus("#qr-size");
    await h.keyboard.press("End");
    await waitLayout({size:160});
    await h.selectOption("#qr-layer","behind");
    await waitLayout({qrLayer:"behind"});
    assert(await screen.evaluate(()=>+getComputedStyle($(".scan")).zIndex<+getComputedStyle($(".center")).zIndex));
    await h.selectOption("#qr-layer","avoid");
    await waitLayout({qrLayer:"avoid"});
    assert(await screen.evaluate(()=>{
      const qr=$(".scan").getBoundingClientRect(), r=$("#rotation").getBoundingClientRect();
      return r.right<=qr.left||r.left>=qr.right;
    }));
    await h.click('[data-spot="2"]');
    await waitLayout({qrX:100,qrY:0});
    await screen.screenshot({path:".qa/scan-avoid.png"});
    const drag=async(x,y)=>{
      const s=await h.locator("#monitor .stage").boundingBox(), c=await h.locator("#monitor .scan").boundingBox();
      await h.mouse.move(c.x+c.width/2,c.y+c.height/2);
      await h.mouse.down();
      await h.mouse.move(s.x+x*s.width,s.y+y*s.height,{steps:6});
      await h.mouse.up();
    };
    await drag(.36,.38);
    await screen.waitForFunction(()=>S.config.theme.qrX>15&&S.config.theme.qrX<45&&S.config.theme.qrY>5&&S.config.theme.qrY<48);
    const layout=await screen.evaluate(()=>scanLayout(S.config.theme));
    await waitLayout({qrX:layout.x,qrY:layout.y});
    await h.evaluate(()=>send("pause"));
    await screen.waitForSelector(".stage.hold");
    await h.click('[data-spot="8"]');
    await waitLayout({qrX:100,qrY:100});
    assert(await screen.evaluate(()=>+getComputedStyle($(".scan")).zIndex>+getComputedStyle($(".veil")).zIndex));
    await h.evaluate(()=>send("resume"));
    await screen.waitForSelector(".stage:not(.hold)");
    await a("toggle","qr");
    await screen.waitForSelector(".scan img",{state:"detached"});
    await h.click("#qr-reset");
    await waitLayout({qrX:100,qrY:100,qrLayer:"front",size:100});
    await a("toggle","qr");
    await screen.waitForSelector(".scan img");
    for(const kind of ["home","draw","rain","quiz","photos","wall"]){
      if(kind==="home")await a("cut","home");else await a("choose",kind);
      await screen.waitForFunction(k=>(L.module||L.kind)===k,kind);
      await h.click('[data-spot="0"]');
      await waitLayout({qrX:0,qrY:0});
      await h.click('[data-spot="8"]');
      await waitLayout({qrX:100,qrY:100});
    }
    console.log("PASS drag, snapping, zoom, three layers, hide, pause and scene changes");
    const g=watch(await b.newPage({viewport:{width:390,height:844},hasTouch:true,isMobile:true}));
    await h.evaluate(()=>refresh(true));
    await g.goto(await h.evaluate(()=>S.url));
    await g.fill("[name=name]","红包测试");
    await g.click("form[data-act=join] button.gold");
    await g.waitForSelector(".lobby");
    await h.waitForFunction(()=>S.count===61);
    await h.evaluate(()=>send("start",{kind:"rain"}));
    await screen.waitForSelector(".stage[data-scene=rain]");
    await h.click('[data-spot="5"]');
    await waitLayout({qrX:100,qrY:50});
    await screen.reload();
    await screen.waitForSelector(".scan img");
    await waitLayout({qrX:100,qrY:50});
    await h.setViewportSize({width:390,height:844});
    await h.click('[data-spot="6"]');
    await waitLayout({qrX:0,qrY:100});
    assert(await h.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await h.locator("#monitor").screenshot({path:".qa/scan-small.png"});
    await g.waitForSelector("#sky .packet",{timeout:11000});
    await g.waitForTimeout(2300);
    await g.screenshot({path:".qa/rain.png"});
    const target=g.locator(".packet").first();
    assert(await target.evaluate(el=>getComputedStyle(el.firstElementChild).backgroundImage.includes("pocket.png")));
    const box=await target.boundingBox();
    await g.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
    await g.waitForFunction(()=>S.me.money>0);
    await h.waitForFunction(()=>S.spent>0);
    await h.setViewportSize({width:1536,height:960});
    const reset=async()=>{
      await h.click('[data-act="askResetRain"]');
      await h.click('[data-act="confirmResetRain"]');
      for(const p of [h,g,screen]){
        await p.waitForFunction(()=>S.count===61 && L.kind==="standby" && L.module==="rain");
      }
      await g.waitForSelector(".lobby");
      assert(await g.evaluate(()=>S.me.money===0 && !S.me.records.length && !fallTimer && !document.querySelector("#sky")));
      await h.waitForFunction(()=>S.rounds===0 && S.spent===0 && S.online);
    };
    await reset();
    await h.click('#desk [data-act="start"]');
    await g.waitForSelector("#sky .packet",{timeout:10500});
    await g.waitForTimeout(820);
    await g.locator(".packet").first().evaluate(el=>el.click());
    await g.waitForFunction(()=>S.me.money>0 && L.number===1);
    await h.click('[data-act="end"]');
    await h.click('[data-act="keepResult"]');
    await g.waitForFunction(()=>L.phase==="done" && S.me.records.length===1);
    await reset();
    console.log("PASS mobile tap, reset during play and on a receipt, guest session and screen retained");
    assert.deepEqual(errors,[]);
    console.log("PASS active rain, reload and phone-sized controls");
  }catch(e){
    console.error(errors);
    console.error(await h.locator("#toast").textContent().catch(()=>""));
    await h.screenshot({path:".qa/scan-fail.png"}).catch(()=>{});
    throw e;
  }finally{await b.close()}
})();
