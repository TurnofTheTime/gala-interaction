// Run from the project root with Node.js and Playwright. No server or event data.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({headless:true,channel:process.env.CHANNEL || "msedge"});
  try {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.setContent('<!doctype html><html lang="zh-CN"><body class="screen"><main id="app">' +
      '<div class="stage cloud-on" data-scene="wall" data-qr-layer="avoid" style="--wish-left:0%;--wish-right:0%">' +
      '<div class="center"><div id="rotation"></div></div></div></main></body></html>');
    for (const name of ["style","cinema","cinema-stage","scan","wish-stream"])
      await page.addStyleTag({path:"web/" + name + ".css"});
    await page.addScriptTag({path:"web/wish-stream.js"});

    // Keep native compositor animations and measured text widths. Speed up their
    // clock and the associated queue timers together on this blank page only.
    await page.evaluate(() => {
      const rate = 14, later = window.setTimeout.bind(window), animate = Element.prototype.animate;
      window.setTimeout = (fn,ms,...args) => later(fn,ms/rate,...args);
      Element.prototype.animate = function(...args) {
        const anim = animate.apply(this,args);
        anim.playbackRate = rate;
        return anim;
      };
      window.held = () => window.hold;
      window.exercise = async ({count, text, reserve=0, burst=false, resize=false, pause=false, duration}) => {
        const rot = document.querySelector("#rotation"), stage = rot.closest(".stage");
        const make = i => ({id:String(i), who:i, name:"来宾"+i, body:text});
        const posts = Array.from({length:count}, (_,i) => make(count-i));
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const sync = () => window.syncWishStream(rot,posts);
        const cards = () => Array.from(rot.querySelectorAll(".wish-stream-item"));
        const setReserve = value => stage.style.setProperty("--wish-right", value+"%");
        const check = (ok, message) => { if (!ok) throw Error(message); };
        const seen = new Set(), full = new Set(), removed = new Set();
        rot.replaceChildren();
        setReserve(reserve);
        window.hold = pause;
        sync();
        if (pause) {
          await frame();
          const initial = cards(), first = initial[0], original = first.getAnimations()[0];
          const x = first.getBoundingClientRect().left;
          removed.add(Number(initial[1].dataset.post));
          removed.add(count); // still waiting
          for (const id of removed) posts.splice(posts.findIndex(x=>x.who===id),1);
          posts.unshift(make(count+1));
          sync();
          posts.reverse();
          sync();
          await frame();
          await frame();
          check(first.getAnimations()[0] === original && first.getBoundingClientRect().left === x, "Pause or reorder reset motion");
          check(!cards().some(el=>removed.has(+el.dataset.post)), "Withdrawn wish still present while paused");
          window.hold = false;
          sync();
        }
        let t=0, extra=0, minVisible=Infinity, changes=0;
        const start = await frame();
        while (t < duration) {
          const bounds=rot.getBoundingClientRect(), active=new Set(), rows=new Map();
          let visible=0;
          for (const node of cards()) {
            const id=Number(node.dataset.post), b=node.getBoundingClientRect();
            check(!removed.has(id) && !active.has(id), "Withdrawn or duplicate message "+id);
            active.add(id);
            seen.add(id);
            if (b.right > bounds.left+.1 && b.left < bounds.right-.1) visible++;
            if (b.left >= bounds.left && b.right <= bounds.right) full.add(id);
            if (!rows.has(b.top)) rows.set(b.top,[]);
            const line=rows.get(b.top);
            check(!line.some(x => b.left < x.right-.2 && x.left < b.right-.2), "Collision on lane "+b.top);
            line.push(b);
          }
          minVisible=Math.min(minVisible,visible);
          if (burst) {
            while (extra < Math.min(150,Math.floor(t))) posts.unshift(make(count + ++extra));
            sync();
          }
          if (resize && changes < 18 && t >= 1 + changes*1.5) {
            setReserve(changes++ % 2 ? reserve : 20);
          }
          t = ((await frame()) - start) * rate / 1000;
        }
        const ids = posts.filter(p => !burst || p.who <= count).map(p=>p.who);
        return {missing:ids.filter(id=>!full.has(id)), first:Array.from(seen).slice(0,count), minVisible};
      };
    });

    const run = async config => {
      const result = await page.evaluate(opts=>window.exercise(opts),config);
      assert.deepEqual(result.missing,[], "Every approved phrase must appear in full");
      assert(result.minVisible>0, "Blank wall");
      return result;
    };
    const text="新年我们一起去看海";
    const traffic = await run({count:60,text,burst:true,duration:100});
    assert.deepEqual(traffic.first,Array.from({length:60},(_,i)=>i+1));
    console.log("PASS ongoing arrivals wait behind previously approved messages");
    for (let count=6;count<=10;count++) await run({count,text:"好",reserve:61.06,duration:30});
    console.log("PASS 6–10 short messages, narrow QR clearance, no empty frame");
    await run({count:60,text:"一二三四五六七八九十一二三四五六七八九十",reserve:61.06,
               resize:true,pause:true,duration:165});
    assert.deepEqual(errors,[]);
    console.log("PASS 20-character messages, repeated QR changes, paused moderation, reorder, resumed queue");
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
