// Render our paper envelope once for the phone and the mini-program.
// The moving layer is a single transparent sprite. No font or graphics library at runtime.
const {chromium}=require("playwright");
const fs=require("node:fs");
(async()=>{
  const browser=await chromium.launch({channel:process.env.CHANNEL||"msedge"});
  try{
    const page=await browser.newPage();
    const art=await page.evaluate(()=>{
      const c=document.createElement("canvas");
      c.width=440;c.height=604;
      const g=c.getContext("2d");
      g.scale(2,2);
      g.lineJoin=g.lineCap="round";
      const path=s=>new Path2D(s);
      const gradient=(x,y,u,v,colors)=>{
        const gr=g.createLinearGradient(x,y,u,v);
        colors.forEach((color,i)=>gr.addColorStop(i/(colors.length-1),color));
        return gr;
      };
      function fill(p,color){g.fillStyle=color;g.fill(p)}
      function line(p,color,width=1){g.lineWidth=width;g.strokeStyle=color;g.stroke(p)}
      function circle(x,y,r){
        const p=new Path2D();p.arc(x,y,r,0,Math.PI*2);return p
      }
      function rect(x,y,w,h,r){
        const p=new Path2D();p.roundRect(x,y,w,h,r);return p
      }
      const gold=gradient(5,30,195,189,["#f3ae51","#ffefb5","#d98023","#fff0b2","#db8124","#ffdc84"]);
      const foil=gradient(10,247,212,269,["#cb650d","#ffda7e","#ffefae","#f49f36","#ffdd82","#ffeab5"]);
      const body=rect(3,3,214,293,18);
      fill(rect(3,7,214,293,18),"#750e0b");
      fill(body,gradient(25,52,151,291,["#f23a21","#df2517","#c91010","#a80913","#7d0611"]));
      g.save();
      g.clip(body);
      fill(rect(0,0,220,300,0),gradient(2,0,218,0,["#72051756","#ffb46212","#ffed8411","#a70e0922","#5b030555"]));
      // Woven inset border with inward-folded corners.
      line(rect(11,11,198,276,10),"#ffb24e9c",1.7);
      line(rect(16,16,188,266,7),"#fdb65e4a",1);
      const sun=circle(150,217,20);
      fill(sun,gradient(140,198,160,234,["#fff1b0","#ffc060","#f38134"]));
      line(circle(150,217,25),"#ffe59b7b",1.2);
      for(let i=0;i<12;i++){
        const y=184+i*5;
        line(path(`M${62-i*5} ${y}h${15+i%4*9}M${188+i*1.2} ${y+2}h20`),"#ffd68547",1);
      }
      function peak(s,c,w){
        fill(path(s+"V315H-5Z"),c);line(path(s),foil,w);
      }
      peak("M-6 217Q18 198 42 210T99 223Q118 212 158 224T230 203",
        gradient(52,202,37,287,["#ff9b48","#f24a19","#bc1d10"]),1.8);
      peak("M-6 201C54 197 68 249 133 244S188 213 228 225",
        gradient(38,203,128,280,["#ee3c17","#d5210c","#7e0716"]),2.7);
      for(let i=0;i<12;i++){
        g.save();g.translate(0,i*4.2+6);
        line(path("M-6 201C54 197 68 249 133 244S188 213 228 225"),"#ffe27570",1.4);
        g.restore()
      }
      peak("M-6 256C51 284 96 252 147 240S193 243 230 218",
        gradient(62,232,125,289,["#ff7c25","#dc240c","#9b0713"]),3.4);
      for(let i=0;i<5;i++){
        g.save();g.translate(-3*i,7*i+6);
        line(path("M-6 256C51 284 96 252 147 240S193 243 230 218"),i===1?foil:"#ffb74d8c",i===1?2:1.1);
        g.restore()
      }
      peak("M-6 228C38 236 53 285 116 281S174 259 230 245",
        gradient(31,249,176,295,["#ec3f11","#ac090f","#800511"]),2);
      for(let i=0;i<4;i++){
        g.save();g.translate(-i*3,5+i*5);
        line(path("M-6 228C38 236 53 285 116 281S174 259 230 245"),"#ffa64cbd",1.1);
        g.restore()
      }
      line(path("M51 178q8 -2 14 5q3 -10 16 -12 M84 189q6 -1 10 4q3 -7 12 -9"),foil,2.2);
      // A softly arched lid, raised gold piping, and a slight cast shadow.
      const lid=path("M-5 -8H226V55C192 75 157 85 110 107C63 85 28 75 -5 55Z");
      g.save();
      g.shadowColor="#720409bd";g.shadowOffsetY=14;g.shadowBlur=20;
      fill(lid,gradient(58,-15,110,118,["#ff8853","#ff4b26","#f33514","#d0160d"]));
      g.restore();
      line(lid,gold,4.3);
      line(path("M-5 48C28 68 63 78 110 100C157 78 192 68 226 48"),"#ffcb756b",1.5);
      line(path("M13 55V22Q13 13 23 13H197Q207 13 207 22V55"),"#ffde8475",1.4);
      for(let i=0;i<5;i++){
        const y=26+i*4;
        line(path(`M20 ${y+7}q22 0 38 -9t38 -3M204 ${y}q-20 0 -39 9t-32 3`),"#ffc6785b",1.1);
      }
      // Fibres are fixed to the paper. A deterministic seed keeps exports identical.
      let seed=18;
      const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      for(let i=0;i<35000;i++){
        g.fillStyle=i%2?"#ffe19619":"#4c0b0913";
        g.fillRect(rand()*220,rand()*300,rand()*1.55,.38+rand()*.43);
      }
      for(let i=0;i<29;i++){
        const x=17+rand()*186,y=25+rand()*242;
        fill(circle(x,y,.55+rand()*1.35),"#ffe698ac");
      }
      function star(x,y,r){
        g.save();g.translate(x,y);g.scale(r,r);
        fill(path("M0 -1Q.08 -.09 .77 0Q.08 .09 0 1Q-.08 .09 -.77 0Q-.08 -.09 0 -1"),"#fff1ae");
        g.restore()
      }
      star(32,136,9);star(183,79,6);star(180,163,9);star(160,175,4);star(56,31,5);
      g.restore();
      line(body,gold,2.8);
      // Embossed seal with a pale raised lip and inset red lettering.
      g.save();g.shadowColor="#770804b8";g.shadowOffsetY=10;g.shadowBlur=13;
      fill(circle(110,106,55),"#922a03");g.restore();
      fill(circle(110,103,55),gold);
      line(circle(110,103,51),"#b35a0b",2.3);
      const coin=gradient(64,75,156,143,["#ffa42d","#ffde78","#fff2b3","#ffd469","#e59b2e"]);
      fill(circle(110,103,48),coin);
      line(circle(110,103,44),"#f1a546",1.2);
      g.textAlign="center";g.textBaseline="middle";
      g.font='900 70px KaiTi, STKaiti, "Noto Serif SC", SimSun, serif';
      g.fillStyle="#fff6b7";g.fillText("福",110,109);
      g.fillStyle=gradient(110,73,110,140,["#9c1202","#c62706","#a11004"]);g.fillText("福",110,107);
      star(78,61,10);
      const mobile=document.createElement("canvas");
      mobile.width=220;mobile.height=302;
      mobile.getContext("2d").drawImage(c,0,0,220,302);
      return [c,mobile].map(canvas=>canvas.toDataURL("image/png").split(",")[1]);
    });
    fs.writeFileSync("web/envelope.png",Buffer.from(art[0],"base64"));
    for(const file of ["web/pocket.png","mini/pages/gala/envelope.png"])
      fs.writeFileSync(file,Buffer.from(art[1],"base64"));
  }finally{await browser.close()}
})();
