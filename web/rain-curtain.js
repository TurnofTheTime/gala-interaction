// Projection-only animation. Time zero is the server's switch from count to play.
(() => {
  const PI = Math.PI, sin = Math.sin, cos = Math.cos;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let sheet, playing, frame;

  // Paint embossed paper once. Only the small cached faces move during the burst.
  function makePaper(i) {
    const sprite = document.createElement("canvas");
    sprite.width = 276; sprite.height = 364;
    const ctx = sprite.getContext("2d");
    ctx.translate(138,176);
    const silk = (x,y,u,v,colors) => {
      const g = ctx.createLinearGradient(x,y,u,v);
      colors.forEach((s,k)=>g.addColorStop(k/(colors.length-1),s));
      return g;
    };
    const gold = () => silk(-68,-85,50,15,["#bf6108","#fff1ac","#ffb02c","#fff2ba","#efa330"]);
    const body = [["#ff8746","#ef301a","#be0907","#800607"],["#ff5652","#cd0c17","#a90710","#72000b"],["#ffab4a","#ff4b18","#dc1d09","#a41000"]][i%3];
    ctx.shadowColor="#3a01029e";ctx.shadowBlur=15;ctx.shadowOffsetY=9;
    ctx.beginPath();ctx.roundRect(-117,-159,234,324,19);
    ctx.fillStyle="#72070a";ctx.fill();
    ctx.shadowColor="transparent";
    ctx.beginPath();ctx.roundRect(-117,-162,234,322,18);
    ctx.fillStyle=silk(-118,-129,115,158,body);ctx.fill();
    ctx.lineWidth=2;ctx.strokeStyle="#ffb260";ctx.stroke();
    ctx.save();ctx.clip();
    ctx.strokeStyle="#ffce7036";ctx.lineWidth=1.3;
    for(let j=0;j<10;j++){
      ctx.beginPath();ctx.arc(-50,248,120+j*6,0,2*PI);ctx.stroke();
      ctx.beginPath();ctx.arc(100,226,94+j*6,0,2*PI);ctx.stroke();
    }
    ctx.strokeStyle="#ffd48980";ctx.beginPath();ctx.roundRect(-107,-152,214,302,12);ctx.stroke();
    ctx.beginPath();ctx.moveTo(-125,-93);ctx.bezierCurveTo(-63,-12,65,-12,125,-93);
    ctx.lineTo(126,-171);ctx.lineTo(-126,-171);ctx.closePath();
    ctx.shadowColor="#60030094";ctx.shadowBlur=9;ctx.shadowOffsetY=6;
    ctx.fillStyle=silk(-89,-165,40,-33,[body[0],body[1],body[2]]);ctx.fill();
    ctx.lineWidth=3.4;ctx.strokeStyle=gold();ctx.stroke();ctx.restore();
    if (i < 3) {
      ctx.beginPath();ctx.arc(0,-37,49,0,PI*2);
      ctx.shadowColor="#680508aa";ctx.shadowBlur=7;ctx.shadowOffsetY=6;ctx.fillStyle=gold();ctx.fill();
      ctx.shadowColor="transparent";ctx.beginPath();ctx.arc(0,-37,42,0,PI*2);
      ctx.lineWidth=1.7;ctx.strokeStyle="#a44b10";ctx.stroke();
      ctx.fillStyle="#ab1b08";ctx.textAlign="center";ctx.textBaseline="middle";
      ctx.font="bold 62px KaiTi, STKaiti, SimSun, serif";ctx.fillText("福",0,-34);
      ctx.fillStyle="#ffe9a0";ctx.beginPath();ctx.arc(-22,-71,3.3,0,2*PI);ctx.fill();
      ctx.strokeStyle="#ffc561";ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(-12,86);ctx.lineTo(0,74);
      ctx.lineTo(12,86);ctx.lineTo(0,98);ctx.closePath();ctx.stroke();
    } else {
      ctx.fillStyle=silk(-110,-30,105,105,[body[1],body[2]]);ctx.fillRect(-109,-71,218,180);
      ctx.lineWidth=2;ctx.strokeStyle="#fdbb5655";ctx.beginPath();ctx.moveTo(-115,-130);
      ctx.lineTo(0,-4);ctx.lineTo(115,-130);ctx.moveTo(-114,147);ctx.lineTo(-29,-35);
      ctx.moveTo(114,147);ctx.lineTo(29,-35);ctx.stroke();
      ctx.beginPath();ctx.arc(0,-4,20,0,PI*2);ctx.fillStyle=gold();ctx.fill();
    }
    return sprite;
  }
  function createCloud() {
    let seed=1843;
    const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
    const pieces=[];
    function add(x,y,size,velocity,drift,tilt,roll,depth) {
      pieces.push({x,y,size,velocity,drift,tilt,roll,depth,
        a:rand()*2*PI,b:rand()*2*PI,spin:(rand()-.5)*3,variant:Math.floor(rand()*3)});
    }
    // Overlapping inner layers close every gap during the cut. Their leading
    // and trailing edges have a changing contour rather than a straight wipe.
    for(let row=-3;row<=10;row++)for(let col=-1;col<=16;col++){
      const x=col/15+(row%2)*.018+(rand()-.5)*.012;
      add(x,row*.148+.052*sin(12*x)+.014*rand(),.106+rand()*.022,2.5+rand()*.27,
        .014,.6,.36,1+rand());
    }
    // Loose confetti drifts in first and trails the release in multiple depths.
    for(let j=0;j<295;j++){
      const z=rand(), slow=j<115, size=slow?.017+.046*z:.043+.091*z;
      const v=slow?.66+.48*z:1.3+1.46*z;
      const y=slow?-.44+rand()*2.07:-.29+rand()*1.55;
      add(-.10+1.2*rand(),y,size,v,.025+rand()*.074,1.8+rand()*2.6,.95+rand()*.85,
        slow?z:2+z);
    }
    for(let i=0;i<20;i++){
      add(rand()*1.1-.05,rand()*1.74-.35,.128+rand()*.064,2.0+rand()*1.5,.064,2.45,1.25,4+rand());
    }
    return pieces.sort((a,b)=>a.depth-b.depth);
  }
  const cloud=createCloud();
  function paint(c,t) {
    const w=c.canvas.width,h=c.canvas.height;
    c.resetTransform();c.clearRect(0,0,w,h);
    for(const p of cloud) {
      const far=p.depth<1, ripple=sin(3.6*t+p.a), sway=sin(t*2.64+p.b);
      // Every loose piece enters above the frame, even the farthest slow ones.
      const approach=t<0 && (far || p.depth>=2) ? .63*t*t : 0;
      const y=p.y+p.velocity*t*(1+(far?.09:.16)*t)+p.drift*.54*ripple-approach;
      if(y< -p.size*1.96||y>1+p.size*1.96)continue;
      const x=p.x+p.drift*(sway+.27*ripple);
      const spin=p.tilt*(.78*ripple+.32*sway)+p.spin*t*.28;
      const yaw=cos(p.roll*sin(4.3*t+p.a)+ (far?1.7:0)*t);
      const roll=cos(spin), pitch=sin(spin);
      const scale=p.size*w/234, sx=scale*(.045+.955*Math.abs(yaw));
      const sy=scale*(.94+.06*sway), shear=scale*.15*sin(4.1*t+p.b);
      c.setTransform(sx*roll,sx*pitch,sy*(-pitch)+shear*roll,sy*roll+shear*pitch,x*w,y*h);
      c.drawImage(sheet[p.variant+(yaw<0?3:0)],-138,-176);
    }
  }
  function close() {
    if(!playing)return;
    cancelAnimationFrame(frame);playing.canvas.remove();playing=null;
  }
  function relativeTime() {
    const stamp=L.pause||L.resume||L.previewAt||now();
    if(L.phase==="count")return Math.min(0,(stamp-L.due)/1000);
    return 30+(stamp-L.due)/1000;
  }
  function run() {
    if(!playing)return;
    if(!playing.canvas.isConnected||L?.id!==playing.id||L.kind!=="rain"||
       !["count","play"].includes(L.phase)||reduce.matches)return close();
    const time=relativeTime();
    if(time>2.45||time< -1.85)return close();
    if(playing.last!==time){
      paint(playing.ctx,time);playing.last=time;
    }
    frame=requestAnimationFrame(run);
  }
  // A sparse second layer after the cut. The shared round clock makes its
  // paths reproducible and freezes them along with the hands on pause.
  let drift;
  const fade=n=>Math.max(0,Math.min(1,n));
  function clearDrift(){
    if(!drift)return;
    cancelAnimationFrame(drift.frame);drift.layer.remove();drift=null;
  }
  function floatPapers(){
    if(!drift)return;
    if(!drift.layer.isConnected||L?.kind!=="rain"||L.phase!=="play"||reduce.matches)return clearDrift();
    const t=(30000-rainTimeLeft())/1000;
    if(drift.last!==t){
      drift.last=t;
      const custom=!!S.config.theme.background;
      const dialX=custom?50:drift.stage.classList.contains("safeLeft")?38:27.5;
      for(const item of drift.items){
        const {canvas,i,period,alpha}=item;
        const a=t*1.42+i*2.718;
        const cycle=t/period+(i*.61803399)%1;
        const y=-5+66.25*(cycle%1);
        const x=2.6+94.8*((i*13/23+Math.floor(cycle)*.211+.07)%1)
              +sin(a)*1.8+cos(.56*a)*1.1;
        const dial=fade((Math.hypot(x-dialX,y-26.5)-15.6)/5.2);
        const needle=custom?1:fade((Math.hypot(x-83,(y-22)*1.58)-12.4)/5);
        const edge=fade((y-4.5)/3.6)*fade((57.5-y)/3);
        const cue=1-fade((17-Math.abs(x-dialX))/3)*fade((5-Math.abs(y-46))/2);
        canvas.style.opacity=alpha*dial*needle*edge*cue*fade((t-.38)/1.2);
        canvas.style.transform=`translate3d(${x}cqw,${y}cqw,0) translate(-50%,-50%) perspective(14cqw) rotateZ(${32*sin(.79*a)+12*cos(1.34*a)}deg) rotateY(${48*cos(a)}deg) rotateX(${17*sin(1.17*a)}deg)`;
      }
    }
    drift.frame=requestAnimationFrame(floatPapers);
  }
  function syncDrift(){
    if(!L||L.kind!=="rain"||L.phase!=="play"||reduce.matches)return clearDrift();
    if(drift?.layer.isConnected)return;
    clearDrift();
    const stage=$(".stage");
    if(!stage)return;
    sheet ||= Array.from({length:6},(_,i)=>makePaper(i));
    const layer=document.createElement("div");
    layer.className="rain-drift";
    layer.setAttribute("aria-hidden","true");
    const items=Array.from({length:23},(_,i)=>{
      const z=(i*.75487767)%1;
      const canvas=document.createElement("canvas");
      canvas.width=96; canvas.height=126;
      const ctx=canvas.getContext("2d");
      if(ctx){
        ctx.imageSmoothingQuality="high";
        ctx.drawImage(sheet[i%3],0,0,96,126);
      }
      canvas.style.width=(1.65+z*2.14)+"cqw";
      layer.append(canvas);
      return {i,canvas,period:10.7-3.46*z,alpha:.48+z*.49};
    });
    stage.append(layer);drift={stage,items,layer};
    floatPapers();
  }
  window.syncRainCurtain=()=>{
    syncDrift();
    if(role==="guest"||!L||L.kind!=="rain"||!["count","play"].includes(L.phase)||reduce.matches) return close();
    if(playing?.id===L.id&&playing.canvas.isConnected)return;
    close();
    const time=relativeTime();
    if(time < -1.8||time>2.4)return;
    const stage=$(".stage");
    if(!stage)return;
    sheet ||= Array.from({length:6},(_,i)=>makePaper(i));
    const canvas=document.createElement("canvas");
    canvas.className="rain-curtain";
    canvas.setAttribute("aria-hidden","true");
    canvas.width=Math.min(1920,Math.max(640,Math.round(stage.clientWidth*devicePixelRatio)));
    canvas.height=Math.round(canvas.width*9/16);
    const ctx=canvas.getContext("2d");
    if(!ctx)return;
    stage.append(canvas);playing={canvas,ctx,id:L.id};run();
  };
})();
