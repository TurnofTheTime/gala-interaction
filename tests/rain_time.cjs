// Independent test room, no real payouts or shared rehearsal records.
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const fs = require('node:fs');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');

const needleSelector = "canvas.rain-needle";
async function readNeedle(p, pixels=false) {
  const needle = p.locator(needleSelector);
  await needle.waitFor({state:"visible",timeout:2500});
  await p.waitForFunction(sel=>document.querySelector(sel)?.dataset.angle?.length>0,
    needleSelector,{timeout:2500});
  const sample = await needle.evaluate((canvas,pixels)=>{
    const angle=Number(canvas.dataset.angle);
    const elapsed=30000-(L.due-(L.pause||L.resume||L.previewAt||now()));
    const expected=12*Math.floor(elapsed/1000);
    const delta=elapsed%1000;
    const tol = delta>860 || delta<80 ? 13 : 1;
    if(!pixels) return {angle,expected,tol};
    // Sample the hand itself, independently of the updating countdown text.
    const patch=document.createElement("canvas");
    patch.width=160;patch.height=100;
    const ctx=patch.getContext("2d");
    ctx.drawImage(canvas,0,0,patch.width,patch.height);
    const rgba=ctx.getImageData(0,0,patch.width,patch.height).data;
    let signature=0;
    for(const byte of rgba) signature=(Math.imul(signature,31)+byte)>>>0;
    return {angle,expected,signature,tol};
  },pixels);
  assert(Number.isFinite(sample.angle) && Math.abs(sample.angle-sample.expected)<sample.tol,
    "hand must track the shared deadline, 12 degrees per second: "+JSON.stringify(sample));
  return sample;
}

// Start observing before the transition. Waiting for "done" first risks
// missing the first reveal on whichever screen receives the result first.
async function watchAwards(page) {
  await page.evaluate(()=>{
    const order=[],leaks=new Set();
    const observer=new MutationObserver(()=>{
      const rows=document.querySelectorAll(".rain-awards .ranking > div[data-rank]");
      for(const row of rows){
        const rank=Number(row.dataset.rank);
        if(row.classList.contains("revealed")){
          if(!order.includes(rank)) order.push(rank);
        }else{
          const text=row.textContent;
          if(/[¥￥]|\d+\.\d{2}|\d{3}/.test(text) || S.top?.some(person=>text.includes(person.name)))
            leaks.add(rank);
        }
      }
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,
      attributes:true,attributeFilter:["class"]});
    window.finishAwardCheck=()=>{
      observer.disconnect();
      return {order,leaks:[...leaks]};
    };
  });
}

async function checkAwards(page) {
  await page.waitForSelector(".rain-awards.complete",{timeout:7500});
  const {order,leaks}=await page.evaluate(()=>window.finishAwardCheck());
  assert.deepEqual(order,[10,9,8,7,6,5,4,3,2,1],"expected one reveal per rank, tenth first");
  assert.deepEqual(leaks,[],"unrevealed rows disclosed player details");
  const rows=await page.locator(".rain-awards.complete .ranking > div").evaluateAll(list=>
    list.map(row=>({rank:Number(row.dataset.rank),revealed:row.classList.contains("revealed"),text:row.innerText})));
  assert.equal(rows.length,10);
  const winners=await page.evaluate(()=>S.top);
  assert.equal(winners.length,10);
  for(const [i,winner] of winners.entries()){
    const row=rows.find(item=>item.rank===i+1);
    assert(row?.revealed,"rank not revealed: "+(i+1));
    const text=row.text;
    assert(text.includes(winner.name),"wrong winner at rank "+(i+1));
    assert(text.replace(/\s/g,"").includes("¥"+(winner.amount/100).toFixed(2)),
      "wrong amount at rank "+(i+1));
  }
  return order;
}

(async()=>{
 assert(process.env.QA_PASS);
 const b=await chromium.launch({channel:process.env.CHANNEL || "msedge",headless:true});
 const errors=[];
 fs.mkdirSync(".qa",{recursive:true});
 const page=async(width,height)=>{
   const p=await b.newPage({viewport:{width,height}});
   p.on("pageerror",e=>errors.push(e.message)); return p;
 };
 try{
   const offline=await page(1280,720);
   await offline.goto(pathToFileURL(resolve("红包雨大屏试映.html")).href);
   assert.equal(await offline.locator(needleSelector).count(),0);
   await offline.keyboard.press("2");
   await offline.waitForSelector('.rain-dial');
   await offline.waitForTimeout(750);
   await offline.screenshot({path:'.qa/rain-preview.png'});
   assert(!/[¥￥]|总额|余额|剩余金额/.test(await offline.innerText('body')));
   await offline.waitForFunction(()=>document.querySelector(".rain-seconds").textContent==="28");
   const flakes=()=>offline.locator(".rain-drift canvas").evaluateAll(items=>items.map(c=>c.style.transform));
   const drift1=await flakes();
   assert(drift1.length>0);
   await offline.waitForTimeout(165);
   const still=await readNeedle(offline);
   assert.equal(still.angle,24);
   await offline.waitForTimeout(400);
   assert.equal((await readNeedle(offline)).angle,24,"hand should rest on the mark");
   assert.notDeepEqual(await flakes(),drift1,"little packets not moving");
   await offline.keyboard.press("Space");
   await offline.waitForSelector(".stage.hold");
   await offline.waitForTimeout(80);
   const frozen=await flakes();
   const pausedNeedle=await readNeedle(offline);
   await offline.waitForTimeout(700);
   assert.deepEqual(await flakes(),frozen,"paused flurry drifted");
   assert(Math.abs((await readNeedle(offline)).angle-pausedNeedle.angle)<0.6,"paused hand drifted");
   await offline.keyboard.press("Space");
   await offline.waitForTimeout(1000);
   assert((await readNeedle(offline)).angle>pausedNeedle.angle+6,"hand did not resume");
   await watchAwards(offline);
   await offline.keyboard.press("3");
   await offline.waitForSelector(needleSelector,{state:"detached",timeout:1500});
   assert.equal(await offline.locator(".rain-drift").count(),0);
   await checkAwards(offline);
   await offline.screenshot({path:'.qa/rain-preview-top.png'});
   await offline.close();
   const host=await page(1540,940);
   await host.goto('http://127.0.0.1:18990/host?env=rehearsal');
   await host.fill('#login [name=password]',process.env.QA_PASS);
   await host.click('#login button.primary');
   await host.waitForSelector('#monitor');
   await host.evaluate(async()=>{if(!demo||S.count)throw Error('test room only');await send('seed',{count:200})});
   const popup=host.waitForEvent('popup');
   await host.click('button[data-act=screen]');
   const screen=await popup;
   screen.on("pageerror",e=>errors.push(e.message));
   await screen.setViewportSize({width:1280,height:720});
   await screen.waitForSelector('.stage');
   const mobile=await page(390,844);
   await mobile.goto(await host.evaluate(()=>S.url));
   await mobile.fill('[name=name]','试映来宾');
   await mobile.fill('[name=wish]','新年快乐！');
   await mobile.click('.gold');
   await mobile.waitForSelector('.lobby');
   await host.waitForFunction(()=>S.online && S.count===201);
   await host.click('button[data-act=choose][data-v=rain]');
   const started=Date.now();
   await host.click('#desk button[data-act=start][data-v=rain]');
   await screen.waitForSelector('.rain-dial');
   for(const p of [screen,host]){
     assert.equal(await p.locator('.stage').getAttribute('data-phase'),'count');
     assert.equal(await p.locator(needleSelector).count(),0);
     assert(!/[¥￥]|余额|总额/.test(await p.innerText('.stage')));
   }
   await screen.waitForTimeout(340);
   await screen.screenshot({path:'.qa/rain-ready.png'});
   for (const digit of ["5","4","3","2","1"]){
     await screen.waitForFunction(n=>document.querySelector(".rain-count .rain-seconds")?.textContent===n,digit,{timeout:1700});
     assert(!/[¥￥]/.test(await screen.innerText(".stage")));
   }
   assert(await screen.locator('.rain-curtain').count()===1);
   await screen.waitForSelector('.stage[data-phase=play] .rain-dial');
   const playing=Date.now();
   assert(playing-started>=4700 && playing-started<6800);
   await mobile.waitForSelector('.packet');
   await mobile.locator('.packet').first().evaluate(n=>n.click());
   await mobile.waitForFunction(()=>S.me.money>0);
   await host.evaluate(()=>send("bots"));
   await screen.waitForTimeout(850);
   const seconds = await Promise.all([host,screen,mobile].map(p=>p.evaluate(()=>Number(document.querySelector('.rain-seconds,[data-rain-clock]').textContent))));
   assert(Math.min(...seconds)>24&&Math.max(...seconds)<=30&&Math.max(...seconds)-Math.min(...seconds)<=1);
   assert(await screen.evaluate(()=>!S.rain && S.top.length===0));
   assert(!/[¥￥]|金额/.test(await screen.innerText('body')));
   assert(await host.evaluate(()=>S.rainBudget.cap===200000));
   await screen.screenshot({path:'.qa/rain-30.png'});
   await mobile.screenshot({path:'.qa/rain-phone.png'});
   await screen.waitForSelector('.rain-curtain',{state:'detached',timeout:4600});
   const bothNeedles=()=>Promise.all([host,screen].map(p=>readNeedle(p,true)));
   const first=await bothNeedles();
   assert(Math.abs(first[0].angle-first[1].angle)<12.9,"stage and monitor disagree");
   await screen.reload();
   await screen.waitForSelector('.rain-dial');
   const reloaded=await readNeedle(screen);
   assert(reloaded.angle>=first[1].angle-2,"reload restarted the needle");
   await screen.waitForFunction(()=>Number(document.querySelector('.rain-seconds')?.textContent)<=20);
   const mid=await bothNeedles();
   assert(Math.abs(mid[0].angle-mid[1].angle)<12.9,"stage and monitor drifted apart");
   mid.forEach((sample,i)=>{
     assert(sample.angle>first[i].angle+45,"expected clockwise progress");
     assert.notEqual(sample.signature,first[i].signature,"canvas pixels did not move");
   });
   await screen.waitForTimeout(300);
   await screen.screenshot({path:'.qa/rain-mid.png'});
   await Promise.all([host,screen].map(watchAwards));
   await screen.waitForFunction(()=>Number(document.querySelector('.rain-seconds')?.textContent)<=2);
   assert((await readNeedle(screen)).angle>330,"hand did not approach a complete turn");
   await screen.waitForFunction(()=>L.phase==="done",null,{timeout:26500});
   const duration=Date.now()-playing;
   assert(duration>=28900&&duration<31700);
   await mobile.waitForFunction(()=>L.phase==="done");
   await host.waitForFunction(()=>L.phase==="done");
   for(const p of [host,screen]) await p.waitForSelector(needleSelector,{state:"detached",timeout:1500});
   const top=await host.evaluate(()=>S.top);
   assert.equal(top.length,10);
   assert.deepEqual(await screen.evaluate(()=>S.top),top);
   assert(await screen.evaluate(()=>!S.rain && !S.rainBudget));
   const [monitorOrder,stageOrder]=await Promise.all([host,screen].map(checkAwards));
   assert.deepEqual(monitorOrder,stageOrder,"monitor and projector reveal order differ");
   assert.equal(((await screen.innerText('body')).match(/¥/g)||[]).length,10);
   assert(!/金额|余额|总额/.test(await screen.innerText('body')));
   await screen.screenshot({path:'.qa/rain-top10.png'});
   assert.deepEqual(errors,[]);
   console.log("PASS preview pause/resume, moving stage/monitor hands, screen reload, actual play ms",duration,"TOP 10 only, no total");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
