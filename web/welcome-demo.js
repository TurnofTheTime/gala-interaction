
(() => {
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

role="screen";
let serial=0,next=0,hide=0;
const bar=$("#try");
function showControls(){
  bar.classList.remove("sleep");clearTimeout(hide);
  hide=setTimeout(()=>bar.classList.add("sleep"),3100);
}
function add(withWish){
  const i=S.count++,id=i+1, person={id,name:names[i%names.length]};
  S.arrivals.push(person);
  if(withWish) S.posts=[{id:"wish"+id,who:id,name:person.name,kind:"wish",status:"approved",body:wishes[i%wishes.length]},...S.posts];
}
function display(){
  paintStage();
  const hint=$(".scan b");if(hint)hint.textContent="试映示意码";
}
function begin(count){
  app.innerHTML=stageHTML;
  S={count:0,arrivals:[],posts:[],qr:true,url:"wishes-sample.svg",
     config:{theme:{title:"看见彼此",slogan:"开心老爸 · 喜乐娃教育",date:"2027.01.01",size:100,qrX:100,qrY:100,qrLayer:"avoid"}}};
  L=S.live={kind:"wall",phase:"idle",id:"trial"+ ++serial};
  $("#freeze").textContent="暂停";
  for(let i=0;i<count;i++)add(i%5!==3);
  display();
  next=Date.now()+1900;
}
const arrive=()=>{add(S.count%5!==3);display();next=Date.now()+2450};
$("#one").onclick=()=>{if(!L.pause)arrive()};
$("#rush").onclick=()=>{
  begin(0);
  for(let i=0;i<60;i++)add(i%5!==3);
  display();next=Date.now()+70000;
};
$("#empty").onclick=()=>begin(0);
$("#freeze").onclick=()=>{
  L.pause=L.pause?0:Date.now();
  $(".stage").classList.toggle("hold",!!L.pause);
  stageTick();
  $("#freeze").textContent=L.pause?"继续":"暂停";
};
$("#wide").onclick=()=>{(document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()).catch(()=>{});};
document.addEventListener("pointermove",showControls);
document.addEventListener("pointerdown",showControls);
document.addEventListener("keydown",e=>{
 if(e.key===" "){e.preventDefault();$("#freeze").click()}
 if(e.key==="1")$("#one").click();
 if(e.key==="2")$("#rush").click();
 if(e.key==="3")$("#empty").click();
 showControls();
});
bar.addEventListener("click",e=>{e.target.blur();showControls()});
begin(25);showControls();
setInterval(()=>{
 if(document.hidden || L.pause)return;
 if(Date.now()>=next){
  if(S.count>=120)begin(12);else arrive();
 }
 if(S.posts.length && !$(".cloud-on"))L.focus=S.posts[0].id;
 stageTick();
},100);
})();
