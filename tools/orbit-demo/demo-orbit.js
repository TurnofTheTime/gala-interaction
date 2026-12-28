"use strict";
// Standalone simulator only. The integrated renderer gets exclusively
// published winners supplied by the room, and never runs this lottery.
(()=>{
 const $=s=>document.querySelector(s);
 const names="林晓 周宁 小满 明月 安然 阳阳 夏天 可可 陈晨 汤圆 林溪 沐沐 云朵 长风 思远 方晴 冬青 沈星 向晚 李可 叶秋 许星辰 悠悠 林子 乔木 微光 小橘 季风 齐月 唐笑 南乔 瑶瑶 星河 张澄 茉莉 温然 苏苏 江禾 启明 小树 花花 路遥 晓雪 小七 夏雨 平安 童童 小鱼 陆知遥 木子 何青".split(" ");
 const surnames=Array.from("沈李江卢陈林张贺孙裴乔钱王景杨梁周唐齐方");
 const given="子安 可欣 清扬 皓月 童心 小禾 星野 予宁 初夏 暖阳 明远".split(" ");
 const roster=Array.from({length:200},(_,i)=>({id:i+1,name:names[i]||(surnames[i%20]+given[Math.floor(i/20)])}));
 const player=window.createGalaOrbit($('#world'));
 let round=0,time=0,prev=performance.now(),paused=false,resume=false,result=[],count=0,tag="",pages=1,page=0;
 function sample(){
   const pool=roster.slice();
   for(let i=0;i<count;i++){
     const j=i+Math.floor(Math.random()*(pool.length-i));
     [pool[i],pool[j]]=[pool[j],pool[i]];
   }
   return pool.slice(0,count);
 }
 const redraw=()=>{
   player.update({run:round,roster,winners:result,phase:result.length?'done':'play',held:paused,
    drawDuration:7200,drawTotal:count,theme:{},onPage(i,n){page=i;pages=n;tag=''},
    onError(){ $('#fail').textContent='当前浏览器未能渲染三维场景，请尝试刷新页面'; }});
   $('#pause').textContent=paused?'继续':'暂停';
 };
 function caption(){
   const done=time>=8.1&&result.length,sub=done?'共 '+count+' 位　·　请上台领奖'+(pages>1?'　'+(page+1)+' / '+pages:''):time>=5.55?'即将揭晓':'新年好礼　·　抽取 '+count+' 位';
   const title=done?window.awardTitle():'幸运抽奖';
   if(tag===title+sub)return;tag=title+sub;
   const n=Array.from(title).length;
   $('#headline').textContent=title;$('#headline').style.fontSize=n>5?'min('+(58/n)+'vw, '+Math.min(8.8,66/n)+'vh)':'';
   $('#en').textContent=done?'Congratulations':'Lucky Draw';
   $('#hint').textContent=sub;
 }
 function begin(){
   count=window.awardCount();round++;pages=1;page=0;time=0;result=[];tag='';
   redraw();caption();$('#world').style.opacity=1;
 }
 function pause(){paused=!paused;redraw()}
 function restart(){paused=false;begin()}
 function screen(){if(!document.fullscreenElement)document.documentElement.requestFullscreen().catch(()=>{});else document.exitFullscreen()}
 $('#pause').onclick=pause;$('#next').onclick=restart;$('#fs').onclick=screen;
 addEventListener('keydown',e=>{if(e.repeat||$('dialog[open]')||e.target.tagName==='BUTTON')return;
  if(e.code==='Space'){e.preventDefault();pause()}if(e.key==='Enter')restart();if(e.key==='f')screen()});
 addEventListener('awardopen',()=>{resume=!paused;if(resume)pause()});
 addEventListener('awardchange',()=>{if(window.awardCount()!==count){begin();resume=true}else{tag='';caption()}});
 addEventListener('awardclose',()=>{if(resume&&paused)pause();resume=false;prev=performance.now()});
 function tick(now){
  const dt=Math.min(.07,(now-prev)/1000);prev=now;
  if(!document.hidden&&!paused){
   time+=Math.max(0,dt);if(time>=7.2&&!result.length){result=sample();redraw()}
   const max=9.5+5*pages;
   if(time>=max)begin();
   $('#track i').style.transform='scaleX('+time/max+')';
   $('#world').style.opacity=String(Math.min(1,(max-time)/.42,time/.37));
   $('.heading').style.opacity=String(Math.min(1,.02+Math.abs(time-8.1)/.32));
   caption()
  }
  requestAnimationFrame(tick)
 }
 begin();$('#fail').textContent='';requestAnimationFrame(tick);
})();
