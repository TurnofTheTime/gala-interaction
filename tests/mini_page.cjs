// Exercise the real Page methods without a device, WeChat SDK, or network.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const data = {env:"rehearsal",origin:"https://example.invalid"};
const wx = {getStorageSync:()=> "guest",showToast:()=>{},setStorageSync:()=>{}};
let page, drop;
const env={Page:p=>page=p,getApp:()=>({globalData:data}),wx,clearInterval:()=>{drop=null},
  setInterval:f=>{drop=f;return 1}, setTimeout:()=>1,clearTimeout:()=>{}};
vm.runInNewContext(fs.readFileSync("mini/pages/gala/index.js","utf8"),env);
page.setData = patch=>{
  for(const [key,value] of Object.entries(patch)){
    if(key==="m.money")page.data.m.money=value;
    else page.data[key]=value;
  }
};
let requested=0, state, hits=[];
page.request=async (path,body,binary,suffix)=>{
  if (path==="state"){ requested++; return structuredClone(state); }
  assert.equal(body.op,"claim");
  return new Promise(resolve=>hits.push({body,resolve}));
};
function snapshot(run,phase="play",money=0,reset=0){
  return {time:Date.now(),tag:"state"+requested,config:{theme:{title:"test"}},rainReset:reset,
    live:{id:run,number:1,kind:phase==="idle"?"standby":"rain",phase,due:Date.now()+30000},
    me:{id:1,name:"guest",money,records:[]}};
}
const hit=()=>page.hit({currentTarget:{dataset:{id:page.data.packets[0].id}}});
(async()=>{
  state=snapshot("first");
  await page.onLoad({});
  assert.equal(page.data.packets.length,1);
  const first=page.data.packets[0].id;
  const p=hit();
  await page.hit({currentTarget:{dataset:{id:first}}});
  assert.equal(hits.length,1);
  drop(); const q=hit();
  hits[1].resolve({total:99,amount:43,run:"first"});
  await q;
  hits[0].resolve({total:56,amount:56,run:"first"});
  await p;
  assert.equal(requested,1);
  assert.equal(page.data.amount,"0.99");
  await page.poll();
  assert.equal(page.data.amount,"0.99");
  state={same:true,time:Date.now()+14000};await page.poll();
  assert.equal(page.data.clock,16);
  state=snapshot("first","play",99);state.live.pause=state.time;
  await page.poll();assert.equal(drop,null);assert.equal(page.data.packets.length,0);
  state=snapshot("first","play",99);
  await page.poll();const late=hit();
  state=snapshot("first","done",107);await page.poll();
  state=snapshot("quiet","idle",0);await page.poll();
  assert.equal(page.data.amount,"1.07");assert(page.data.active);
  state=snapshot("reset","idle",0,1);await page.poll();
  assert.equal(page.data.amount,"0.00");assert.equal(page.data.active,false);
  state=snapshot("second","play",0,1);await page.poll();
  hits[2].resolve({total:107,amount:8,run:"first"});await late;
  assert.equal(page.data.amount,"0.00");
  page.onHide();assert.equal(drop,null);assert.equal(page.data.packets.length,0);
  page.onShow();await new Promise(resolve=>setImmediate(resolve));assert.equal(page.data.packets.length,1);
  state=snapshot("after-reset","idle");
  state.me=null;state.form=false;page.data.draft="draft";
  await page.poll(true);
  assert.equal(page.session,"");assert.equal(page.ready,false);assert.equal(page.data.draft,"");
  assert.equal(page.data.m,null);assert.equal(page.data.r,null);assert.equal(page.data.packets.length,0);
  page.onUnload();assert.equal(drop,null);
  assert.equal(page.pending.size,0);
  console.log("PASS Mini Program page mock: double tap, out-of-order response, clock, hold, retained result, reset, stale claim and unload");
})().catch(e=>{console.error(e);process.exitCode=1});
