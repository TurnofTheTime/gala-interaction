// Run from the project root with node tests/photo_reflow.cjs. Every route
// is fulfilled in memory, including the mock screen, QR square and photos.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

const period = 180000;
const profiles = {
  classic: [[800,800], [1000,800], [800,1000]],
  wide: [[1600,400], [1500,500], [1200,480], [800,800]],
  tall: [[400,1200], [480,1440], [600,1350], [800,800]],
  mixed: [[1600,400], [400,1200], [1500,500], [480,1440]]
};

function mock(route, sizes) {
  const u = new URL(route.request().url());
  if (u.pathname === "/screen") return route.fulfill({
    contentType:"text/html",
    body:'<!doctype html><body class="screen"><main id="app"></main><dialog id="dialog"></dialog></body>'
  });
  if (u.pathname === "/ui/happy-dad.webp") return route.fulfill({path:"web/happy-dad.webp"});
  if (u.pathname !== "/asset" && u.pathname !== "/qr") return route.abort();
  const id = Number(u.searchParams.get("id") || 0);
  const [w,h] = u.pathname === "/qr" ? [200,200]
    : id >= 200 ? (id%2 ? [480,960] : [960,480]) : sizes[id % sizes.length];
  return route.fulfill({
    contentType:"image/svg+xml",
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'">' +
      '<rect width="100%" height="100%" fill="hsl('+(id*137%360)+',50%,40%)"/>' +
      '<text x="50%" y="50%" fill="white" font-size="90" text-anchor="middle">'+id+'</text></svg>'
  });
}

async function scene(browser, name, corner) {
  const p = await browser.newPage({viewport:{width:1280,height:720}});
  const errors = [];
  p.on("pageerror",e=>errors.push(e.message));
  p.setDefaultTimeout(11000);
  try {
    await p.route("**/*",r=>mock(r,profiles[name]));
    await p.goto("http://localhost/screen");
    for (const f of ["style","cinema","cinema-stage","photo-wall"])
      await p.addStyleTag({path:"web/"+f+".css"});
    for (const f of ["core","photo-wall","stage"]) await p.addScriptTag({path:"web/"+f+".js"});

    await p.evaluate(corner=>{
      app.innerHTML=stageHTML;
      L={id:"rehearsal",kind:"photos",phase:"idle"};
      const posts=Array.from({length:84},(_,i)=>({
        id:String(i).padStart(3,"0"),body:i,name:"彩排",kind:"photo",status:"approved"
      }));
      posts.push({id:"blocked",body:999,name:"待审核",kind:"photo",status:"pending"});
      S={live:L,qr:!!corner,uploads:true,url:"/qr",count:10,posts,
        config:{theme:{size:100,corner:corner||"right",title:"测试",slogan:"合影",date:"2027"}}};
      window.root=()=>document.querySelector(".photo-rotation");
      window.turning=()=>!!document.querySelector(".wall-reflow");
      window.ids=()=>[...document.querySelectorAll(".photo-tile[data-post]")].map(x=>x.dataset.post);
      window.seek=timestamp=>{offset=timestamp-Date.now();stageTick()};
      window.inspect=()=>{
        const grid=document.querySelector(".gallery");
        const rects=[...grid.children].map(n=>n.getBoundingClientRect());
        const pin=document.querySelector(".photo-space")?.getBoundingClientRect();
        const code=document.querySelector(".scan img")?.getBoundingClientRect();
        const tiles=[...grid.querySelectorAll(".photo-tile")];
        const ratios=tiles.map(n=>n.clientWidth/n.clientHeight);
        const allowed=new Set(S.posts.filter(x=>x.status==="approved").map(x=>x.id));
        return {
          layout:grid.dataset.layout,reason:grid.dataset.reason,
          unique:ids().length===new Set(ids()).size && ids().length===tiles.length && tiles.length>0,
          approved:ids().every(id=>allowed.has(id)) && [...grid.querySelectorAll("img[data-post]")].every(i=>allowed.has(i.dataset.post)),
          loaded:tiles.every(n=>n.querySelector("img")?.naturalWidth>0),
          one:document.querySelectorAll(".gallery").length===1 && !turning(),
          qr:!corner ? !pin&&!code : !!(pin&&code&&code.left>=pin.left-1&&code.right<=pin.right+1&&
            code.top>=pin.top-1&&code.bottom<=pin.bottom+1&&
            (corner==="right"?pin.right>=innerWidth-1:pin.left<=1)),
          coverage:rects.reduce((v,r)=>v+r.width*r.height,0)/(innerWidth*innerHeight),
          fits:rects.every((r,i)=>r.left>=-1&&r.top>=-1&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&
            rects.slice(i+1).every(s=>s.left>=r.right||s.right<=r.left||s.top>=r.bottom||s.bottom<=r.top)),
          widest:Math.max(...ratios), narrowest:Math.min(...ratios), count:tiles.length,
          remaining:root().wall.nextReflow-now()
        };
      };
      paintStage();
    },corner);
    await p.waitForFunction(()=>root().wall?.ready);
      if (name==="classic") {
        await p.waitForFunction(()=>document.querySelector(".photo-brand img")?.naturalWidth>0);
        const brand = ms=>p.evaluate(ms=>{
          seek(root().wall.brandAt + ms);
          return document.querySelector(".scan").dataset.brand==="on";
        },ms);
        assert.equal(await brand(-1200), false);
        assert.equal(await brand(100), true);
        await p.waitForTimeout(950);
        assert(await p.evaluate(()=>{
          const front=document.querySelector(".scan > img"), rear=document.querySelector(".photo-brand");
          return new DOMMatrix(getComputedStyle(front).transform).m11<-.92 &&
                 new DOMMatrix(getComputedStyle(rear).transform).m11>.92 && front.naturalWidth>0;
        }));
        assert.equal(await brand(5100),false);
        await p.waitForTimeout(960);
        assert(await p.evaluate(()=>new DOMMatrix(getComputedStyle(document.querySelector(".scan > img")).transform).m11>.92));
        console.log("PASS QR stays first, company mark, return to QR");
      }
    const initial=await p.evaluate(()=>inspect());
    assert(Number.isFinite(initial.remaining) && initial.remaining>0 && initial.remaining<=period+1000,
           "Missing or invalid three-minute reflow timer for "+name);

    if(name==="classic"){
      const paused=await p.evaluate(duration=>{
        L.pause=now();paintStage();
        const before=ids().join();
        offset+=duration+2000;stageTick();
        const unchanged=before===ids().join()&&!turning();
        delete L.pause;paintStage();
        return unchanged;
      },period);
      assert(paused,"Wall changed while paused");
    }
    const enter=async()=>{
      await p.evaluate(()=>{
        if (!turning()) seek(Math.max(now(),root().wall.nextReflow+25));
        window.ticker=setInterval(stageTick,60);
      });
      await p.waitForFunction(()=>turning());
    };
    const finish=async()=>{
      await p.waitForFunction(()=>!turning() && root().wall?.ready && root().wall.nextReflow>now());
      await p.evaluate(()=>clearInterval(window.ticker));
      await p.waitForFunction(()=>!document.querySelector(".gallery.developing") &&
        [...document.querySelectorAll(".gallery img")].every(img=>img.complete&&img.naturalWidth));
    };
    await enter();
    await finish();
    const after=await p.evaluate(()=>inspect());
    const detail=JSON.stringify({name,after});
    assert.equal(after.layout,name,detail);
    assert.equal(after.reason,"timer",detail);
    assert(after.unique && after.approved && after.loaded && after.one && after.qr && after.fits,detail);
    assert(after.coverage>.91 && after.coverage<=1.001,detail);
    assert(after.remaining>period-12000 && after.remaining<=period+1000,detail);
    if(name==="wide"||name==="mixed") assert(after.widest>1.65,detail);
    if(name==="tall"||name==="mixed") assert(after.narrowest<.70,detail);
    if(name==="classic"){
      // Four newly approved extreme photos cannot trigger the early flip.
      // The fifth should, even when every other photo has a normal aspect.
      const add=async numbers=>p.evaluate(numbers=>{
        const arrivals=numbers.map(i=>({
          id:String(i),body:i,name:"新来宾",kind:"photo",status:"approved"
        }));
        S.posts=arrivals.concat(S.posts);
        stageTick();
      },numbers);
      const step=async()=>{
        await p.waitForFunction(()=>root().wall.next?.ready || turning());
        await p.evaluate(()=>{offset+=4800;stageTick()});
        await p.waitForTimeout(120);
      };
      await p.evaluate(()=>{offset+=2000;stageTick()});
      await add([200,201,202,203]);
      for(let i=0;i<4;i++)await step();
      assert(await p.evaluate(()=>!turning()&&root().wall.nextReflow>now()+100000),
             "Four extreme ratios cannot trigger reflow");
      await add([204]);
      await step();
      assert(await p.evaluate(()=>!turning()&&!root().wall.swap),
             "Early flip within the 30-second cooldown");
      for(let i=0;i<3;i++){
        if(await p.evaluate(()=>turning()))break;
        await step();
      }
      await p.evaluate(()=>{window.ticker=setInterval(stageTick,60)});
      await p.waitForFunction(()=>turning());
      await finish();
      const result=await p.evaluate(()=>inspect());
      assert.equal(result.reason,"ratio");
      assert(result.remaining>period-12000 && result.remaining<=period+1000 && result.unique &&
             result.approved && result.one,JSON.stringify(result));
      console.log("PASS early flip at fifth new extreme ratio, next deadline reset");
    }
    if(name==="wide"||name==="mixed"){
      await enter();
      if(name==="wide"){
        await p.evaluate(()=>{
          S.live=L={id:"next",kind:"home",phase:"idle"};
          paintStage();
        });
        await p.waitForTimeout(2900);
        assert.equal(await p.locator(".photo-rotation,.wall-reflow,.gallery").count(),0,
                     "A late reflow restored a closed wall");
      } else {
        const removed=await p.evaluate(()=>{
          const id=document.querySelector('.gallery.incoming .photo-tile').dataset.post;
          S.posts=S.posts.map(post=>post.id===id?{...post,status:"removed"}:post);
          stageTick();return id;
        });
        assert(removed);
        await p.waitForFunction(id=>!document.querySelector('[data-post="'+id+'"]'),removed,{timeout:800});
        await finish();
        assert(await p.evaluate(id=>!ids().includes(id),removed),"Withdrawn photo reappeared");
      }
    }
    assert.deepEqual(errors,[]);
    console.log("PASS",name,after.count,"tiles,",Math.round(after.coverage*100)+"% coverage,",corner||"hidden","QR");
  } finally {await p.close()}
}

(async()=>{
  const browser=await chromium.launch({channel:process.env.CHANNEL||"msedge",headless:true});
  try{
    const tests=[["classic","right"],["wide","left"],["tall",null],["mixed","right"]];
    const results=await Promise.allSettled(tests.map(args=>scene(browser,...args)));
    for(const [i,result] of results.entries()) if(result.status==="rejected"){
      console.error("FAIL",tests[i][0],result.reason);
      process.exitCode=1;
    }
  } finally {await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

