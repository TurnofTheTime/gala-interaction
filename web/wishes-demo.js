"use strict";
// Standalone stage mock-up. No server session, sign-in, or notification API.
const byId = id => document.getElementById(id);
const names = "林晓南 唐笑 陈晨 张小满 阿远 暖暖 陆鸣 向阳 宁宁 小海爸爸 彭月 何可可 夏天 老钟 赵一帆 木棉 白露 林一 诺诺妈 魏然 大川 柳青 小米粒 乐乐爸 顾阳 苏萌 宁夏 一朵 周小雨 袁浩 胡桃 小舟 唐恬 李晨 星野 安然 方玲 小芽 陈海 陶子 周周 谭欣 许嘉成 江帆 玥玥爸爸 云朵 初一 大鹏 白杨 唐梨 森森 小石头 麦穗 杨青 陈曦 何新 阿杰 丁丁妈 温言 陆远".split(" ");
const wishes = [
"爸，今晚换我给你拍照！","新年，愿我们常常在一起","谢谢你陪我慢慢长大","愿每个孩子都敢做梦",
"今晚的笑容，都要留下来","好想和爸爸再去看海","新的一年，多抱抱家人","祝大家平安，也尽兴",
"愿所有小小的心愿都发芽","爸爸，明年也一起去露营吧！","希望每天都有晚安故事","让我们再拍一张全家福",
"愿你眼里一直有光","今晚回家，记得带块蛋糕","愿每个孩子都有讲不完的故事","新年有爱，也有远方",
"谢谢老师记得我的小名","愿我们有更多一起散步的傍晚","长大一点，快乐多一点","来年，我们再相聚",
"愿孩子们勇敢问为什么","新年要有很多次击掌","想和爸爸学骑自行车","祝每一桌都笑声不断",
"愿生活里总有小惊喜","给努力了一年的自己鼓掌","期待下次一起看星星","愿每次出门都有好天气",
"愿孩子们笑着跑向明天","愿家人健康，饭菜温暖","爸爸，今天你也超棒","新年一起读完那本书吧",
"在这里遇见你们，真好","愿你一直保有好奇心","谢谢你听懂我的奇思妙想","愿我们每年都能坐满这一桌",
"今年也要记得好好吃饭","开心的日子再多一些","我们要一起去爬山呀","愿新年有更多相拥的时刻",
"愿每一个周末都有阳光","祝大家新年快乐，万事顺心","谢谢今晚所有忙碌的人","趁着春天一起去放风筝吧",
"新年，多一点陪伴","愿每一份努力都被看见","愿新的一年笑口常开","愿你总能做喜欢的事",
"看着你长大，是我的幸福","愿明年还有这一张合影","愿每个早晨都有好心情","祝大家一路有说有笑",
"把今晚的快乐带回家","谢谢老师这一年的耐心","爸爸，周末一起踢球吧","愿你有勇气，也有好运",
"愿所有爸爸都开心","孩子们，多分享你们的故事","愿这份温暖一直都在","新年快乐，明年再见！"
];
const pad=n=>String(n).padStart(3,"0");

const stage=byId("stage"), cloud=byId("cloud"), dust=byId("dust");
const ctx=dust.getContext("2d");
const rows=[
  {y:9.1, offset:6, period:72},
  {y:15.35, offset:-9, period:65},
  {y:21.5, offset:1, period:69},
  {y:27.75, offset:-16, period:66},
  {y:33.95, offset:5, period:73}
];
const sizes=[1.97,2.26,2.62,1.89,2.12,2.56,1.91,2.28,2.51,1.92,2.19,2.58,1.94];
const wrap=(x,n)=>((x%n)+n)%n;
const noise=i=>wrap(Math.sin(i*78.233+12.9898)*43758.5453,1);
let unit, paused=false, elapsed=0;

const items=wishes.map((wish,i)=>{
  const node=document.createElement("article");
  const size=sizes[(i*7)%sizes.length];
  node.className="wish "+(size<2?"warm":size>2.4?"bright":"");
  node.style.fontSize=size+"cqw";
  const text=document.createElement("p"), author=document.createElement("footer");
  const number=document.createElement("i");
  text.textContent=wish;
  number.textContent=pad(i+1);
  author.append(number, names[i]);
  node.append(text,author);
  cloud.append(node);
  return {node, row:rows[i%rows.length], phase:noise(i)*Math.PI*2, gap:5.2+noise(i+76)*3.2};
});

const sparks=Array.from({length:134},(_,i)=>({
  x:noise(i+101)*104, y:noise(i+501)*32+5,
  size:.035+noise(i+301)*.095, phase:noise(i+401)*6.28,
  speed:.18+noise(i+201)*.76, star:i%11===0
}));
function shimmer(t){
  ctx.clearRect(0,0,100,56.26);
  ctx.fillStyle="#ffde8f";
  for(const p of sparks){
    const x=wrap(p.x-t*p.speed,104)-2;
    const y=p.y+Math.sin(t*.38+p.phase)*.64;
    const a=.5+.5*Math.cos(t*1.12+p.phase);
    const r=p.size*(.7+.4*a);
    ctx.globalAlpha=.08+.36*a;
    ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
    if(!p.star)continue;
    ctx.globalAlpha=.2+.53*a;
    ctx.beginPath();
    ctx.moveTo(x-r*3.7,y);
    ctx.quadraticCurveTo(x,y,x,y-r*5.5);
    ctx.quadraticCurveTo(x,y,x+r*3.7,y);
    ctx.quadraticCurveTo(x,y,x,y+r*5.5);
    ctx.quadraticCurveTo(x,y,x-r*3.7,y);
    ctx.fill();
  }
}
function layout(){
  unit=stage.getBoundingClientRect().width/100;
  dust.width=Math.min(2048, Math.round(unit*100*devicePixelRatio));
  dust.height=Math.round(dust.width*9/16);
  ctx.setTransform(dust.width/100,0,0,dust.width/100,0,0);
  for(const row of rows)row.span=0;

  for(const item of items){
    item.motion?.cancel();
    const box=item.node.getBoundingClientRect();
    item.width=box.width/unit;
    item.height=box.height/unit;
    item.start=item.row.span+item.row.offset;
    item.row.span+=item.width+item.gap;
  }
  // The compositor moves the glyphs at a fixed speed. No frame-by-frame
  // pixel rounding, and no change of baseline as a line crosses the stage.
  for(const item of items){
    const {node,row,start,width,height,phase}=item;
    const y=row.y-height/2+Math.max(0,2.9-height/2)*Math.sin(phase);
    const position=x=>({transform:`translate3d(${x*unit}px,${Math.round(y*unit*devicePixelRatio)/devicePixelRatio}px,0)`});
    item.motion=node.animate([position(row.span-width),position(-width)],{
      duration:row.period*1000,iterations:Infinity,easing:"linear",
      delay:-wrap(-start-width,row.span)/row.span*row.period*1000
    });
  }
  paint(elapsed);
}
function paint(t){
  for(const {motion} of items){
    motion.currentTime=t*1000;
    if(paused)motion.pause();else motion.play();
  }
  shimmer(t);
}
function frame(){
  if(!paused && !document.hidden) {
    elapsed=(items[0].motion.currentTime||0)/1000;
    shimmer(elapsed);
  }
  requestAnimationFrame(frame);
}
function toggleFull(){
  if(document.fullscreenElement)document.exitFullscreen();
  else stage.requestFullscreen?.().catch(()=>{});
}
document.addEventListener("keydown",e=>{
  if(e.repeat||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.code==="Space"){e.preventDefault();paused=!paused;elapsed=items[0].motion.currentTime/1000;paint(elapsed)}
  if(e.code==="KeyF")toggleFull();
});
stage.addEventListener("dblclick",toggleFull);
layout();
document.fonts.ready.then(layout);
new ResizeObserver(layout).observe(stage);
requestAnimationFrame(frame);
