// The ranking is final before it arrives. Only the presentation is staggered.
(() => {
  const reduce=matchMedia("(prefers-reduced-motion: reduce)");
  const tau=Math.PI*2;
  const clamp=x=>Math.min(1,Math.max(0,x)), ease=x=>1-(1-clamp(x))**3;
  let show;
  window.rainAwardsMarkup=(count,round)=>{
    const seats=Array.from({length:count},(_,i)=>{
      const rank=i+1;
      let row=(rank<=3?i*7+1:Math.floor((10-count)*1.5)+1+3*(rank-4));
      return `<div class="${rank<=3?'podium':'runner'}" data-rank="${rank}" style="--row:${row}">
        <strong>${String(rank).padStart(2,'0')}</strong></div>`;
    });
    return `<section class="rain-awards" data-round="${h(L.id)}">
      <div class="honor-title"><em>第 ${round} 轮　·　红包雨</em><h2>本轮手气榜</h2></div>
      <div class="ranking${count<=3?' few':''}" style="--leaders:${Math.min(count,3)}">${seats.join("")}</div>
    </section>`;
  };
  function schedule(count){
    let t=count>3?860:1180;
    const cues=[];
    for(let n=count;n>=1;n--){
      if(n===3&&count>3)t+=225;
      cues.push([n,t]);
      t+=n>3?236:n===3?704:900;
    }
    return cues;
  }
  function elapsed(){
    if(reduce.matches||L.aborted)return Infinity;
    if(L.revealElapsed!=null)return L.revealElapsed;
    return L.finished?Math.max(0,now()-L.finished):Infinity;
  }
  function enter(row,rank,person,late){
    if(row.classList.contains("revealed"))return;
    const n=Array.from(person.name).length;
    const size=Math.min(rank<=3?2.35:1.78,(rank<=3?19:17)/Math.max(1,n));
    row.style.setProperty('--name-size',Math.max(1.24,size)+'cqw');
    if(late)row.classList.add('settled');
    row.insertAdjacentHTML("beforeend",`<span><em>${h(person.name)}</em><small>${pad(person.id)}</small></span>
      <b>¥ ${money(person.amount)}</b>`);
    row.classList.add("revealed");
  }
  // Sparks are ballistic. The opening flare expands from the record spindle,
  // then smaller showers are attached to the three brass nameplates.
  const sparks=Array.from({length:172},(_,i)=>{
    const a=i*2.39996, v=145+(i*181%770);
    return {vx:Math.cos(a)*v,vy:Math.sin(a)*v*.76-215,delay:(i*73%240)/1000,
      radius:1+(i*31%32)/10,life:1+(i*37%104)/100};
  });
  function pulse(c,x,y,t,major){
    if(t<0||t>2.36)return;
    const power=major?1:.48;
    c.save();c.translate(x,y);c.scale(power,power);
    c.globalCompositeOperation="lighter";
    if(t<1.16){
      const a=(1-clamp(t/1.16))**2;
      const radius=50+ease(t/1.22)*(major?1500:510);
      const g=c.createRadialGradient(0,0,0,0,0,radius);
      g.addColorStop(0,"#ffeba6");g.addColorStop(.21,"#ffae36c9");
      g.addColorStop(.64,"#ff571126");g.addColorStop(.94,"#ff9f2b52");
      g.addColorStop(1,"#ff6a0000");
      c.globalAlpha=a*.95;c.fillStyle=g;c.fillRect(-radius,-radius,radius*2,radius*2);
      for(const scale of [.8,.95,.97]){
        c.beginPath();c.arc(0,0,radius*scale,0,tau);c.lineWidth=scale===.95?4:1.3;
        c.globalAlpha=a*.8;c.strokeStyle="#ffda77";c.stroke();
      }
      c.save();c.scale(1,.021);
      const line=c.createRadialGradient(0,0,1,0,0,975);
      line.addColorStop(0,"#fffde3");line.addColorStop(.48,"#ffa62287");line.addColorStop(1,"#ff910000");
      c.globalAlpha=a;c.fillStyle=line;c.fillRect(-975,-975,1950,1950);c.restore();
    }
    for(let i=0;i<(major?sparks.length:65);i++){
      const p=sparks[i], age=t-p.delay;
      if(age<=0||age>p.life)continue;
      const drag=(1-Math.exp(-1.35*age))/.99;
      const px=drag*p.vx,py=drag*p.vy+250*age*age;
      c.globalAlpha=clamp((p.life-age)*1.7)*(.68+.32*Math.sin(14*age+i));
      c.fillStyle=i%4?"#ffb83d":"#fff8c4";
      c.save();c.translate(px,py);c.rotate(i+age*5);
      c.fillRect(-p.radius,-1,p.radius*2,Math.max(1,p.radius*Math.abs(Math.sin(8*age+i))));
      c.restore();
    }
    c.restore();
  }
  function release(){
    if(!show)return;
    cancelAnimationFrame(show.raf);show.canvas?.remove();show=null;
  }
  function frame(){
    if(!show)return;
    const {root,stage,rows,cues,canvas,ctx}=show;
    if(!root.isConnected||L.kind!=="rain"||L.phase!=="done"||root.dataset.round!==String(L.id))return release();
    const ms=elapsed();
    if(ms!==show.last){
      show.last=ms;
      if(ms>=330)root.classList.add("raise");
      if(ms>=600)root.classList.add("seats");
      if(ctx){
        ctx.clearRect(0,0,1600,900);
        pulse(ctx,stage.classList.contains("customArt")?800:1327,342,ms/1000,true);
      }
      for(const [rank,start] of cues){
        if(ms<start)continue;
        const row=rows[rank-1];
        enter(row,rank,S.top[rank-1],ms-start>490);
        if(ctx&&rank<=3&&ms-start<1700){
          const box=stage.getBoundingClientRect(), rect=row.getBoundingClientRect();
          if(box.width&&box.height)pulse(ctx,(rect.left-box.left+rect.width*.19)*1600/box.width,
            (rect.top-box.top+rect.height*.5)*900/box.height,(ms-start)/1000,false);
        }
      }
      if(ms>=cues.at(-1)[1]+1160){
        root.classList.add("complete");
        canvas?.remove();return;
      }
    }
    show.raf=requestAnimationFrame(frame);
  }
  window.syncRainAwards=()=>{
    if(L?.kind!=="rain"||L.phase!=="done")return release();
    const root=$(".rain-awards");
    if(!root)return release();
    if(show?.root===root&&elapsed()>=show.last)return;
    release();
    const stage=root.closest(".stage");
    const rows=Array.from(root.querySelectorAll(".ranking > div"));
    const cues=schedule(rows.length);
    let canvas,ctx;
    if(elapsed()<cues.at(-1)[1]+1160){
      canvas=document.createElement("canvas");canvas.className="rain-finale";
      canvas.width=Math.min(1920,Math.max(640,Math.round(stage.clientWidth*devicePixelRatio)));
      canvas.height=Math.round(canvas.width*9/16);
      canvas.setAttribute("aria-hidden","true");ctx=canvas.getContext("2d");
      ctx?.scale(canvas.width/1600,canvas.height/900);stage.append(canvas);
    } else root.classList.add("settled");
    show={stage,root,rows,cues,canvas,ctx};frame();
  };
})();
