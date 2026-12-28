// Inspect both sides of the full-screen cut using the standalone simulated clock.
const {chromium}=require("playwright"), assert=require("node:assert/strict");
const {resolve}=require("node:path"),{pathToFileURL}=require("node:url");
const fs=require("node:fs");
(async()=>{
 fs.mkdirSync('.qa',{recursive:true});
 const browser=await chromium.launch({channel:process.env.CHANNEL||'msedge'});
 try{
 const p=await browser.newPage({viewport:{width:1024,height:576},offline:true});
 const errors=[];
 p.on("pageerror",e=>errors.push(e.message));
 await p.goto(pathToFileURL(resolve("红包雨大屏试映.html")).href);
 const frames=[];
 for(const dt of [-1850,-1770,-1400,-920,-640,-425,-225,-85,0,65,150,270,370,555,810,1150,1650,2300,2500]){
   const row=await p.evaluate(async d=>{
     paused=true;ms=5000+d;show();
     await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
     const c=document.querySelector('.rain-curtain');
     const text=document.querySelector('.rain-seconds').textContent;
     if(!c)return [d,0,text];
     const data=c.getContext("2d").getImageData(0,0,c.width,c.height).data;
     let covered=0;
     for(let i=3;i<data.length;i+=4)if(data[i]===255)covered++;
     return [d,covered*4/data.length,text];
   },dt);
   frames.push(row);
   if([-1770,-920,-425,0,370,810].includes(dt))await p.screenshot({path:'.qa/curtain-'+dt+'.png'});
 }
 console.log(JSON.stringify(frames.map(r=>[r[0],+(r[1]*100).toFixed(3),r[2]])));
 assert(frames.filter(r=>[-85,0,65].includes(r[0])).every(r=>r[1]>.999));
 assert.equal(frames.at(-1)[1],0);
 assert.deepEqual(errors,[]);
 await p.emulateMedia({reducedMotion:"reduce"});
 await p.evaluate(()=>{ms=5010;show()});
 assert.equal(await p.locator('.rain-curtain').count(),0);
 console.log("PASS cut covered and cleared, reduced motion supported");
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
