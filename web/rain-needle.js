// A clock in the same perspective as the vinyl record on the default poster.
// The hands use the round deadline, never elapsed time since the page opened.
(() => {
  const tau = Math.PI * 2, {sin, cos} = Math;
  const x = 1386, y = 392, tilt = .552;
  const box = {left:1096,top:136,w:576,h:404};
  const resolution = 2;
  let plate, active, frame;
  const oval = (c,cx,cy,w,h,fill,edge,width=1) => {
    c.beginPath();c.ellipse(cx,cy,w,h,0,0,tau);
    if(fill){c.fillStyle=fill;c.fill()}
    if(edge){c.strokeStyle=edge;c.lineWidth=width;c.stroke()}
  };
  function grad(g, stops) {
    stops.forEach(([i,color])=>g.addColorStop(i,color));return g;
  }
  const shine = (c,cx,cy,r,bright,dim) => {
    c.fillStyle=grad(c.createRadialGradient(cx,cy,0,cx,cy,r),[[0,bright],[.38,dim],[1,"#ff900000"]]);
    c.fillRect(cx-r,cy-r,r*2,r*2);
  };
  const face = (c,points,fill) => {
    c.beginPath();for(const [xx,yy] of points)c.lineTo(xx,yy);
    c.closePath();c.fillStyle=fill;c.fill();
  };
  function surface(){
    const canvas=document.createElement("canvas");
    canvas.width=box.w*resolution;canvas.height=box.h*resolution;
    return canvas;
  }
  function coordinates(c){
    c.setTransform(resolution,0,0,resolution,-box.left*resolution,-box.top*resolution);
  }
  function buildPlate(){
    const canvas=surface(), c=canvas.getContext("2d");
    coordinates(c);
    // The top of the moving mechanism sits over the printed hands.
    // Fade the continuation of the record grooves into the existing highlights.
    c.save();
    c.beginPath();c.ellipse(x,y,445,244,0,0,tau);c.clip();
    const vinyl=grad(c.createLinearGradient(1170,222,1510,222),[
      [0,"#20100a"],[.18,"#60351c"],[.32,"#25140c"],[.5,"#0c0603"],
      [.68,"#0b0604"],[1,"#201108"]]);
    c.fillStyle=vinyl;c.fillRect(1150,145,420,218);
    for(let r=230;r<460;r+=1.34){
      oval(c,x,y,r,.549*r,null,"rgba(243,162,98,"+(.033+.028*sin(5.4*r))+")",.55);
    }
    c.globalCompositeOperation="destination-in";
    c.fillStyle=grad(c.createLinearGradient(1195,240,1500,240),[
      [0,"#0000"],[.25,"#000"],[.7,"#000"],[1,"#0000"]]);
    c.fillRect(1090,130,600,420);
    c.restore();
    // Satin-black dial, a thin brass rim, and machined concentric grooves.
    oval(c,x,y,236,131,"#120b07","#422811",1.4);
    const brass=grad(c.createLinearGradient(x-225,y-35,x+226,y+20),[
      [0,"#915120"],[.17,"#ffcb76"],[.39,"#835120"],[.53,"#f6ae56"],
      [.78,"#673110"],[1,"#ffbd69"]]);
    const ebony=grad(c.createRadialGradient(x-33,y+48,0,x,y,248),[
      [0,"#392317"],[.53,"#20120c"],[1,"#100a07"]]);
    oval(c,x,y,230,127,ebony,brass,1.25);
    for(let r=16;r<225;r+=1.23)oval(c,x,y,r,r*tilt,null,"rgba(255,193,135,"+(.016+.01*cos(5.11*r))+")",.48);
    oval(c,x,y,165,165*tilt,null,"#ffc87520",.75);
    for(let i=0;i<60;i++){
      const a=tau*i/60, big=i%5===0;
      c.save();c.translate(x,y);c.scale(1,tilt);c.rotate(a);
      c.fillStyle=big?"#ffb652":"#dd9648";
      c.fillRect(big?-2.6:-1.1,-215,big?5.2:2.2,big?37:11);
      if(big){c.fillStyle="#ffedae";c.fillRect(-2.6,-215,1.4,37)}
      c.restore();
    }
    return canvas;
  }
  function draw(c,angle) {
    const a=angle*tau/360, u=sin(a), v=-cos(a), z=y-31;
    const onArm = (r,d=0,elevation=0) =>
      [x+r*u-d*v,z+(r*v+d*u)*tilt-elevation];
    const metal=grad(c.createLinearGradient(x-34,0,x+34,0),[
      [0,"#702a09"],[.12,"#f49c2c"],[.21,"#ffeb99"],[.27,"#be6110"],
      [.52,"#7d3104"],[.75,"#efa332"],[.85,"#fff5ba"],[1,"#773000"]]);
    c.resetTransform();c.clearRect(0,0,c.canvas.width,c.canvas.height);
    c.drawImage(plate,0,0);coordinates(c);
    const light=onArm(211,0,-26);
    shine(c,light[0],light[1],48,"#ffc85ad4","#ff760037");
    // The shadow follows the hand on the lower plane of the record.
    c.save();
    c.translate(-9,28);
    c.shadowColor="#000d";c.shadowBlur=13*resolution;
    face(c,[onArm(-26,-9),onArm(150,-12),onArm(223),onArm(150,12),onArm(-26,9)],"#120601a6");
    c.restore();
    oval(c,x,y+8,39,21,"#06000077");
    oval(c,x,y-4,34,18.5,metal,"#683005");
    oval(c,x,y-10,34,18.5,metal,"#ffb450",1.5);
    c.fillStyle=metal;c.fillRect(x-24,z,48,19);
    oval(c,x,y-13,24,13.3,metal);
    // Raised central bevel and triangular facets catch light at different angles.
    const blade=grad(c.createLinearGradient(x,z,x+212*u,z+212*v*tilt),[
      [0,"#fdb650"],[.26,"#c46c11"],[.53,"#ffdf80"],[.8,"#f9ab32"],[1,"#fff7b8"]]);
    const point=onArm(224,0,4), L=onArm(150,-13,4), R=onArm(150,13,4);
    const baseL=onArm(-36,-7,4),baseR=onArm(-36,7,4),ridge=onArm(151,0,9);
    face(c,[onArm(-36,-7),onArm(150,-13),onArm(224),onArm(150,13),onArm(-36,7)],"#954006");
    face(c,[baseL,L,point,R,baseR],blade);
    const glint=Math.tanh(3*cos(a+.55));
    c.globalAlpha=Math.abs(glint);
    face(c,[baseL,L,point,ridge,onArm(-34,0,8)],glint>0?"#fff5bcb5":"#8d360066");
    face(c,[baseR,R,point,ridge,onArm(-34,0,8)],glint>0?"#a9450055":"#fffbc58c");
    c.globalAlpha=1;
    c.beginPath();c.moveTo(...onArm(0,0,8));c.lineTo(...ridge);c.lineTo(...point);
    c.strokeStyle="#fff7b7";c.lineWidth=1.45;c.stroke();
    shine(c,point[0],point[1],19,"#fffacd","#ffb43b6b");
    oval(c,x,z,23,12.8,metal,"#ffda7e",1.5);
    oval(c,x,z-4,22,12.2,grad(c.createLinearGradient(x-16,z-14,x+14,z+5),[
      [0,"#f6b34a"],[.35,"#fff4ad"],[.62,"#e38813"],[1,"#fff2a8"]]),"#ffdc7f",1);
    c.save();c.globalCompositeOperation="lighter";
    shine(c,x+16,z-6,32,"#ffffe3","#ff9d3244");
    c.translate(x+16,z-6);c.rotate(a*.42);
    for(let i=0;i<2;i++){
      face(c,[[-26,0],[0,-1.6],[26,0],[0,1.6]],"#fff5cb82");c.rotate(Math.PI/2);
    }
    c.restore();
  }
  function stop(){
    if(!active)return;
    cancelAnimationFrame(frame);active.canvas.remove();active=null;
  }
  // Hold on each mark, snap to the next, then let the escapement settle.
  // A deterministic beat also works after a pause or reloading the projector.
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  function tickAngle(ms){
    const whole=Math.floor(ms/1000), fraction=ms-whole*1000;
    if(reduced.matches || whole>=30)return whole*12;
    if(fraction>=912){
      const t=(fraction-912)/88;
      return (whole+1.055*t*t*(3-2*t))*12;
    }
    if(whole && fraction<122){
      const t=fraction/122;
      return (whole+.055*cos(t*tau)*(1-t)**2)*12;
    }
    return whole*12;
  }
  function paint(){
    if(!active)return;
    if(!active.canvas.isConnected||L?.kind!=="rain"||L.phase!=="play"||
       active.stage.classList.contains("customArt"))return stop();
    const angle=tickAngle(30000-rainTimeLeft());
    if(angle!==active.last){
      draw(active.ctx,angle);active.canvas.dataset.angle=angle.toFixed(3);active.last=angle;
    }
    frame=requestAnimationFrame(paint);
  }
  window.syncRainNeedle=()=>{
    const finished=L?.kind==="rain"&&L.phase==="done"&&!L.aborted&&S.top?.length>0;
    if(L?.kind!=="rain"||(!finished&&L.phase!=="play")||S.config.theme.background)return stop();
    if(active?.canvas.isConnected&&!!active.finished===!!finished)return;
    stop();
    const stage=$(".stage");
    if(!stage)return;
    const canvas=surface(), ctx=canvas.getContext("2d");
    if(!ctx)return;
    plate ||= buildPlate();
    canvas.className="rain-needle";canvas.setAttribute("aria-hidden","true");
    // The 1672 × 941 poster is centered and scaled to the width of the 16:9 frame.
    const unit=100/1672;
    Object.assign(canvas.style,{position:"absolute",pointerEvents:"none",zIndex:"-1",
      left:box.left*unit+"cqw",top:"calc(50% - "+((470.5-box.top)*unit)+"cqw)",
      width:box.w*unit+"cqw", height:box.h*unit+"cqw"});
    stage.append(canvas);active={canvas,ctx,stage,finished};
    if(finished){
      canvas.className="rain-clock-rest";
      draw(ctx,360);
    }else paint();
  };
})();
