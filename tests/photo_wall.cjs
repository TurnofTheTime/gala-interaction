// Run from the project root with Node + Playwright. Optional QA_PHOTOS
// points at a local collection. No active room or guest account is required.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path");
const files = [];
function collect(dir) {
  for (const f of fs.readdirSync(dir,{withFileTypes:true})) {
    if (f.isDirectory() && process.env.QA_PHOTOS) collect(path.join(dir,f.name));
    if (f.isFile() && /\.(jpg|png|jpeg)$/i.test(f.name)) files.push(path.join(dir,f.name));
  }
}
collect(process.env.QA_PHOTOS || "web");
assert(files.length);
(async()=>{
  const b = await chromium.launch({channel:process.env.CHANNEL || "msedge",headless:true});
  try {
    const p = await b.newPage({viewport:{width:1280,height:720}});
    const errors = [];
    p.on("pageerror",e=>errors.push(e.message));
    await p.route("**/*",route=>{
      const u = new URL(route.request().url());
      if (u.pathname === "/") return route.fulfill({contentType:"text/html",body:'<body class="screen"><main id="app"></main><dialog id="dialog"></dialog></body>'});
      if (u.pathname === "/asset") return route.fulfill({path:files[Number(u.searchParams.get("id")) % files.length]});
      return route.fulfill({path:files[0]});
    });
    await p.goto("http://localhost/");
    for (const f of ["style","cinema","cinema-stage","photo-wall"]) await p.addStyleTag({path:"web/"+f+".css"});
    for (const f of ["core","photo-wall","stage"]) await p.addScriptTag({path:"web/"+f+".js"});
    await p.evaluate(()=>{
      role="screen";
      app.innerHTML=stageHTML;
      L={id:1,kind:"photos",phase:"idle"};
      S={live:L,qr:true,uploads:true,url:"/qr",count:10,posts:[],config:{theme:{size:100,corner:"right",title:"测试",slogan:"合影"}}};
      window.generate=n=>Array.from({length:n},(_,i)=>({id:String(i).padStart(3,"0"),body:i,name:"彩排",kind:"photo",status:"approved"}));
      window.show=(n,qr=true,corner="right",size=100)=>{
        S.posts=generate(n).concat([{id:"unapproved",body:1,status:"pending",kind:"photo"}]);
        S.qr=qr; Object.assign(S.config.theme,{size,corner});
        paintStage();
      };
      window.tiles=()=>Array.from(document.querySelectorAll(".photo-tile"));
      window.ids=()=>tiles().map(x=>x.dataset.post);
      window.waitForPhotos=async()=>{
        const root=document.querySelector(".photo-rotation");
        for(let t=0;t<300;t++){
          if(root.wall?.ready && (!root.wall.waiting.length||root.wall.next?.ready)) return;
          await new Promise(r=>setTimeout(r,10));
        }
        throw new Error("loading timeout");
      };
      show(0);
    });
    assert((await p.locator(".photo-rotation").textContent()).includes("期待"));
    for(const [width,height] of [[1280,720],[1024,768],[1680,720],[480,854]]) {
      await p.setViewportSize({width,height});
      for(const [qr,corner,size] of [[true,"right",100],[true,"left",160],[false,"right",100]]){
        const m=await p.evaluate(async ([q,c,s])=>{
          show(56,q,c,s); await waitForPhotos();
          const grid=document.querySelector(".gallery");
          const rects=[...grid.children].map(n=>n.getBoundingClientRect());
          const pin=document.querySelector(".photo-space")?.getBoundingClientRect();
          const code=document.querySelector(".scan img")?.getBoundingClientRect();
          const coverage=rects.reduce((v,r)=>v+r.width*r.height,0)/innerWidth/innerHeight;
          const fit=tiles().every(t=>t.querySelector("img").naturalWidth>0);
          const clean=rects.every((r,i)=>r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&rects.slice(i+1).every(s=>s.left>=r.right||s.right<=r.left||s.top>=r.bottom||s.bottom<=r.top));
          const scan=!q? !pin&&!code:code.left>=pin.left&&code.right<=pin.right&&code.top>=pin.top&&code.bottom<=pin.bottom;
          return {coverage,fit,clean,scan,count:new Set(ids()).size};
        },[qr,corner,size]);
        assert(m.coverage>.94 && m.clean && m.fit && m.scan && m.count===(qr?(size>120?10:19):20),JSON.stringify({width,height,qr,corner,size,m}));
      }
      console.log("PASS",width,height,"wall, coverage, code on both sides and hidden");
    }
    await p.setViewportSize({width:1440,height:810});
    await p.evaluate(async()=>{show(56);await waitForPhotos()});
    if(process.env.QA_PHOTOS) await p.screenshot({path:".qa/wall-sample.png"});
    const metrics=await p.evaluate(async()=>{
      const root=document.querySelector(".photo-rotation");
      const seen=new Set(ids());
      const shapes=new Set();
      const advance=async()=>{
        await waitForPhotos();
        // Advance one beat, not a whole group of three. If this triggers
        // an adaptive spread, check the settled wall, not both flip faces.
        const nextBeat=root.wall.tick+1;
        const target=Math.floor(nextBeat/3)*4800+(nextBeat%3)*700+50;
        offset=target-Date.now();
        stageTick();
        if(root.wall.swap){
          for(let k=0;k<300 && root.wall.swap && !root.wall.swap.end;k++){
            await new Promise(r=>setTimeout(r,10));
            stageTick();
          }
          if(root.wall.swap?.end){
            offset=root.wall.swap.end+10-Date.now();
            stageTick();
            stageTick();
          }
          if(root.wall.swap)throw Error("wall did not finish turning");
        }
        for(const a of root.getAnimations({subtree:true})) a.finish();
        await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        for(const id of ids()) seen.add(id);
        if(new Set(ids()).size!==ids().length||seen.has("unapproved"))throw Error("repeated or unapproved");
        for(const tile of tiles()) {
          const img=tile.querySelector("img");
          const ratio=img.naturalWidth/img.naturalHeight;
          if(ratio<=.5&&ratio/tile.ratio<.74&&!img.closest(".fit"))throw Error("tall shot clipped");
          if (ratio>1.3 && ratio/tile.ratio>1.1 && !img.closest(".fit"))throw Error("wide shot clipped");
          shapes.add(Math.round(tile.ratio*100));
        }
      };
      for(let i=0;i<37 && seen.size<56;i++)await advance();
      const total=seen.size;
      S.posts=[{id:"fresh",name:"新来宾",body:2,status:"approved",kind:"photo"},...S.posts];
      stageTick();await advance();
      if(!ids().includes("fresh"))throw Error("fresh photo not prioritized");
      L.pause=now();paintStage();const paused=ids().join();offset+=12000;stageTick();
      if(paused!==ids().join())throw Error("changed while paused");
      S.posts=S.posts.filter(x=>x.id!=="fresh");stageTick();
      if(ids().includes("fresh"))throw Error("photo not removed");
      delete L.pause;paintStage();
      for(const n of [1,2,3,4,5,6,10,11,19,20,56]){
        show(n);await waitForPhotos();
        if(!ids().length || ids().length>n || new Set(ids()).size!==ids().length)throw Error("invalid small layout "+n);
      }
      show(0);
      if(tiles().length)throw Error("wall should be empty");
      return {total,shapes:shapes.size};
    });
    assert.equal(metrics.total,56);
    assert.deepEqual(errors,[]);
    console.log("PASS",metrics,"all shown, priority, moderation, pause, small sets");
  } finally {await b.close()}
})().catch(e=>{ console.error(e);process.exitCode=1;});
