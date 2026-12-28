// Display-only keepsake. All drawing is local and synchronous.
function makeTicket({ name, id, wish, amount, prize, theme, rehearsal }) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080; canvas.height = 1440;
  const c = canvas.getContext("2d");
  const serif = '"Noto Serif SC", "Songti SC", "SimSun", serif', latin = 'Georgia, "Times New Roman", serif';
  const red = "#660f10", dark = "#370908", gold = "#ffdb94", cream = "#fff1cd";
  function shade(g, ...colors) {
    colors.forEach((v,i) => g.addColorStop(i/(colors.length-1),v)); return g;
  }
  function rect(x,y,w,h,col) { c.fillStyle=col; c.fillRect(x,y,w,h) }
  function dot(x,y,r,col) { c.fillStyle=col; c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fill() }
  function path(d,col,stroke,width=1.5) {
    const p = new Path2D(d);
    if (col) { c.fillStyle=col; c.fill(p) }
    if (stroke) { c.lineWidth=width; c.strokeStyle=stroke; c.stroke(p) }
  }
  function text(str,x,y,size,col,weight=600,font=serif,max=832,align="center") {
    c.textAlign=align; c.fillStyle=col; c.font=weight+' '+size+'px '+font;
    c.fillText(String(str), x, y, max);
  }
  function star(x,y,s,color) {
    c.save(); c.translate(x,y); c.scale(s,s);
    path("M0 -1Q.08 -.08 .72 0Q.08 .08 0 1Q-.08 .08 -.72 0Q-.08 -.08 0 -1Z",color);
    c.restore();
  }
  const foil=shade(c.createLinearGradient(0,0,1080,310),"#d78936","#ffdfa4","#fff3d7","#e5a740","#ffe8af");
  rect(0,0,1080,1440,dark);
  c.save();
  c.beginPath(); if (c.roundRect) c.roundRect(43,43,994,1354,22); else c.rect(43,43,994,1354); c.clip();
  rect(43,43,994,1354,shade(c.createLinearGradient(37,670,1064,1210),"#f2d6aa","#fff3d9","#f9e7c4"));
  rect(43,43,994,630,shade(c.createRadialGradient(540,586,24,540,415,646),"#ffbd54","#d54b16","#9b1912","#510610"));
  text(theme.slogan || "新年晚宴",96,127,31,cream,620,serif,520,"left");
  text(theme.date,984,126,32,gold,"italic",latin,320,"right");
  path("M95 158H510 M570 158H985",null,"#f5c478ae"); star(540,158,13,gold);
  text(theme.title,540,308,146,foil,710);
  text("Happy New Year",540,378,86,cream,400,"Allura, Georgia, serif",680);
  for (const [x,y,s] of [[172,237,13],[195,275,6],[861,237,7],[894,265,18],[346,414,9],[760,433,8],[240,470,6]]) star(x,y,s,gold);
  // A miniature landscape inside the film gate.
  rect(43,461,994,201,shade(c.createLinearGradient(0,461,0,660),"#ffad3800","#ffd1648a","#ffb444"));
  dot(540,552,126,"#ffdb8960"); dot(540,552,115,"#ffdb89b0");
  dot(540,552,104,shade(c.createLinearGradient(0,442,0,658),"#fff3bf","#ffc367"));
  path("M43 454Q136 516 220 495T398 531T655 539T852 501T1037 445V666H43Z","#a61c1135");
  path("M43 492Q150 498 303 556T581 580Q699 595 849 538T1037 510V658H43Z","#a026148a");
  path("M43 554Q196 552 326 590T594 601Q724 579 806 590T1037 529V674H43Z","#811719");
  path("M43 613 Q218 660 387 617Q523 582 689 605T1037 597V675H43Z",red);
  const ink="#480d0a";
  // Parent and child, joined hands.
  dot(509,487,14,ink); dot(506,482,13,ink);
  path("M501 493L500 501Q486 505 485 516L478 550L484 555L491 527L492 553L488 595L481 601H497L504 559L517 599H531L524 592L518 553L521 520L530 537L548 548L552 543L537 529L528 508L516 501L515 492Z",ink);
  dot(576,534,10,ink); dot(584,526,5,ink);
  path("M572 539L571 545L548 543L547 549L566 554L564 569L555 580L566 582L565 596L559 601L570 600L574 582L582 598H591L585 594L582 581L591 578L582 556L595 549L601 539L597 537L590 545L581 549L579 541Z",ink);
  path("M598 540Q603 518 596 494",null,ink,1.4);
  path("M584 479L595 465L608 478L597 498Z","#b61f0e",cream,1.3);
  path("M584 479L608 478M595 465L597 498",null,"#ffbd61",1);
  rect(43,634,994,40,dark);
  for(let i=0;i<25;i++) rect(60+i*39,646,23,15,foil);
  c.strokeStyle=foil;c.lineWidth=2;c.strokeRect(63,63,954,1314);
  c.restore();
  const guest=String(name||"来宾").trim()||"来宾", num=String(id??"001");
  const msg=String(wish||"").trim()||"新的一年，愿我们常常见面。";
  text("新 年 晚 宴    /    纪 念 票 根",540,749,27,"#a34926",650);
  text(guest,540,851,78,red,750,serif,790);
  const chars=Array.from(msg);
  let split=Math.ceil(chars.length/2);
  if(/[，。！、：？…,.!?]/.test(chars[split]||"")) split++;
  const parts=chars.length<=14?[msg]:[chars.slice(0,split).join(""), chars.slice(split).join("")];
  parts.forEach((line,i)=>text(line,540,parts.length===1?961:929+i*64,47,"#4b2218",560));
  c.setLineDash([13,10]); path("M70 1062H1010",null,"#b57449",2); c.setLineDash([]);
  for(const x of [43,1037]) dot(x,1062,26,dark);
  const fields=[["入场编号","Nº "+num]];
  if(Number(amount)>0) fields.push(["模拟红包","¥ "+Number(amount).toFixed(2)]);
  if(prize) fields.push([rehearsal?"模拟奖品":"抽中奖品",String(prize)]);
  if(fields.length===1) fields.push(["相聚日期",theme.date]);
  const col=902/fields.length;
  fields.forEach(([key,value],i)=>{
    const x=89+(i+.5)*col;
    if(i)rect(x-col*.5,1120,1.6,114,"#c49360");
    text(key.split("").join(" "),x,1155,28,"#995030");
    text(value,x,1229,50,red,650,key.includes("奖品")?serif:latin,col-24);
  });
  path("M112 1281H508M572 1281H968",null,"#bb7941"); star(540,1281,12,"#b26632");
  text(rehearsal?"彩排纪念  ·  不可兑奖":"新年纪念  ·  非兑奖凭证",540,1340,27,"#85503b",520);
  return canvas.toDataURL("image/png");
};

function souvenirData() {
  const me = S?.me;
  if (!me) return null;
  // Own posts arrive newest first. A rejected or withdrawn text must never be exported.
  const wish = me.posts.slice().reverse().find(p => p.kind === "wish" && p.status === "approved");
  let cents = 0, prize = "";
  // Only include finished rounds from the private record. Active counters reset each round.
  for (const row of me.records) {
    const rain = row.match(/^模拟红包 · (?:第 \d+ 轮 )?¥\s*(\d+)\.(\d\d)$/);
    if (rain) cents += Number(rain[1]) * 100 + Number(rain[2]);
    if (!prize && row.startsWith("抽奖中奖 · ")) prize = row.slice("抽奖中奖 · ".length);
  }
  return { id: pad(me.id), name: me.name, wish: wish?.body || "", amount: cents / 100,
    prize, theme: S.config.theme, rehearsal: demo };
}

let ticketState = "";
function dismissTicket() {
  ticketState = "";
  dialog.classList.remove("ticket-dialog");
  const card = $(".keepsake", dialog);
  if (card) card.remove();
}
dialog.addEventListener("close", () => {
  if (!dialog.open && ticketState) dismissTicket();
});
function syncSouvenir() {
  if (!ticketState) return;
  if (!dialog.open || !$(".keepsake", dialog)) return dismissTicket();
  if (busy() || ticketState !== JSON.stringify(souvenirData())) {
    dialog.close();
    dismissTicket();
  }
}
function showSouvenir() {
  const data = souvenirData();
  if (!data || busy()) return toast("本轮结束后再领取票根吧");
  ticketState = JSON.stringify(data);
  modal("我的纪念票根", `<div class="keepsake">
    <img alt="编号 ${h(data.id)} 的纪念票根" width="1080" height="1440">
    ${data.amount || data.prize ? '<label><input type="checkbox">附上我的' +
      [data.amount ? "模拟红包合计" : "",data.prize ? "一份抽奖奖品" : ""].filter(Boolean).join("和") + '</label>' : ''}
    <small>${data.wish ? "已收录第一条通过审核的祝福" : "暂用晚宴寄语"} · 可长按图片保存</small>
    <a download="晚宴纪念-${h(data.id)}.png">保存票根</a></div>`);
  dialog.classList.add("ticket-dialog");
  const card = $(".keepsake", dialog), toggle = $("input", card);
  const paint = () => {
    if (!card.isConnected || !dialog.open || !ticketState) return;
    const src = makeTicket(toggle?.checked ? data : { ...data, amount: 0, prize: "" });
    $("img", card).src = src;
    $("a", card).href = src;
  };
  if (toggle) toggle.onchange = paint;
  paint();
  if (document.fonts && !document.fonts.check("86px Allura")) {
    document.fonts.load("86px Allura").then(paint).catch(() => {});
  }
}

