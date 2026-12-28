(() => {
  "use strict";
  const W=1024,H=520,stub=756, mid=stub/2, sx=(W+stub)/2;
  const song='"Songti SC","STSong","SimSun","Noto Serif SC",serif';
  const roman='Georgia,"Times New Roman",serif';
  const paperCache=[];
  function stock(winner) {
    const canvas=document.createElement("canvas");
    canvas.width=W;canvas.height=H;
    const c=canvas.getContext("2d"), gold="#bb802e", ink="#672014";
    function rule(x,y,a,b,color=gold,w=1.6) {
      c.strokeStyle=color;c.lineWidth=w;c.beginPath();c.moveTo(x,y);c.lineTo(a,b);c.stroke();
    }
    function text(str,x,y,size,color,font=song,weight=600,align="center") {
      c.font=weight+" "+size+"px "+font;c.textAlign=align;c.fillStyle=color;c.fillText(str,x,y);
    }
    function sparkle(x,y,s,color) {
      c.save();c.translate(x,y);c.scale(s,s);
      c.beginPath();c.moveTo(0,-1);c.quadraticCurveTo(.09,-.08,.87,0);
      c.quadraticCurveTo(.09,.08,0,1);c.quadraticCurveTo(-.09,.08,-.87,0);
      c.quadraticCurveTo(-.09,-.08,0,-1);c.fillStyle=color;c.fill();c.restore();
    }
    function gradient(x,y,a,b,colors) {
      const g=c.createLinearGradient(x,y,a,b);
      colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));return g;
    }
    const foil=gradient(0,0,W,260,["#ad7223","#e5b867","#9a5616","#e1ae53","#b07322","#fff0a3"]);
    c.beginPath();
    if(c.roundRect)c.roundRect(3,3,W-6,H-6,15);else c.rect(3,3,W-6,H-6);
    c.clip();
    for(const x of [2,W-2])for(let i=0;i<10;i++) {
      const y=35+50*i;c.moveTo(x+9,y);c.arc(x,y,9,0,2*Math.PI);
    }
    for(const y of [0,H]){c.moveTo(stub+24,y);c.arc(stub,y,24,0,2*Math.PI)}
    c.clip("evenodd");
    c.fillStyle=gradient(35,40,530,670,["#f2dba9","#fff6dd","#ffefd2","#f0d29a"]);c.fillRect(0,0,W,H);
    c.fillStyle=gradient(stub,0,W-10,H,winner?["#9a0d0d","#d9391c","#a01510"]:["#730d12","#b72312","#881016"]);
    c.fillRect(stub,0,W-stub,H);
    // Fine, deterministic grain shared by all tickets.
    const px=c.getImageData(0,0,W,H);let seed=3801;
    for(let i=0;i<px.data.length;i+=4) {
      seed=(1664525*seed+1013904223)>>>0;
      const k=(seed/4294967296-.5)*12;
      px.data[i]+=k;px.data[i+1]+=k;px.data[i+2]+=k;
    }
    c.putImageData(px,0,0);
    // Guilloche fans engraved into either edge of the paper.
    c.save();c.beginPath();c.rect(36,121,stub-72,278);c.clip();
    for(const x of [26,stub-26]) {
      c.strokeStyle="#b5782136";c.lineWidth=1.25;
      for(let i=0;i<46;i++) {
        c.beginPath();c.ellipse(x,260,39+i*.26,115+i*.38,(i-23)*.074,0,2*Math.PI);c.stroke();
      }
    }
    c.restore();
    for(const [x,width,color] of [[24,stub-46,foil],[stub+22,W-stub-46,"#ffdb89"]]) {
      c.strokeStyle=color;c.lineWidth=3;c.strokeRect(x,21,width,H-42);
      c.lineWidth=1.3;c.strokeRect(x+7,28,width-14,H-56);
      for(const X of [x+7,x+width-7])for(const y of [28,H-28])sparkle(X,y,13,color);
    }
    c.setLineDash([6,7]);rule(stub,28,stub,H-28,"#ffdf9c",3);c.setLineDash([]);
    for(const y of [110,410]) {
      rule(54,y,mid-26,y,foil,2);rule(mid+26,y,stub-54,y,foil,2);
      sparkle(mid,y,15,gold);sparkle(mid-18,y,5,gold);sparkle(mid+18,y,5,gold);
    }



    text(winner?"中 奖 票":"入 场 票",sx,95,35,"#fff0bd");
    rule(sx-71,122,sx+71,122,"#ffda86");
    text("Nº",sx,206,58,"#ffdc8e",roman,"italic");
    rule(sx-72,189,sx-42,189,"#ffcf77");rule(sx+42,189,sx+72,189,"#ffcf77");
    for(let x=sx-78;x<sx+76;) {
      seed=(1664525*seed+1013904223)>>>0;
      const wide=2+(seed%4);
      c.fillStyle="#ffe9a7";c.fillRect(x,375,wide,39);x+=wide+2+seed%3;
    }
    text(winner?"L U C K Y":"A D M I T   O N E",sx,459,19,"#ffdf9b",roman,600);
    return canvas;
  }
  window.raffleTicket=function(name,number,winner=false,theme={},small=false) {
    const flag=winner?1:0;
    if(!paperCache[flag])paperCache[flag]=stock(flag);
    const out=document.createElement("canvas");out.width=small?384:W;out.height=small?195:H;
    const c=out.getContext("2d");
    c.scale(out.width/W,out.height/H);
    c.drawImage(paperCache[flag],0,0);
    c.fillStyle='#672014';c.textAlign='left';c.font='700 42px '+song;
    c.fillText(theme.title??"看 见 彼 此",61,85,319);
    c.textAlign="right";c.font='400 33px '+roman;c.fillText(theme.date??"2027 . 01 . 01",stub-62,83,288);
    c.font='600 33px '+song;c.textAlign='center';c.fillText(theme.slogan??"开心老爸  ·  喜乐娃教育",mid,470,633);
    const guest=String(name??"").trim()||"来宾", num=String(number??1).padStart(3,"0");
    function centered(value,x,y,max,font,ink) {
      c.textAlign="center";c.font=font;c.fillStyle=ink;
      const m=c.measureText(value), shift=(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2;
      c.fillText(value,x,y+shift,max);
    }
    const size=Math.min(178,Math.max(75,Math.floor(608/Math.max(1,Array.from(guest).length))));
    centered(guest,mid,260,611,"700 "+size+"px "+song,"#4a1610");
    centered(num,sx,282,181,"700 111px "+roman,"#fff0bf");
    return out;
  };
})();

