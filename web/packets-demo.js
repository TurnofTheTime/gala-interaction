// Isolated art preview. No boot(), no sign-in, API calls or storage.
role="guest";
S={config:{theme:{title:"看见彼此",slogan:"开心老爸 · 喜乐娃教育"}},me:{id:25,name:"林晓",money:0,posts:[],records:[]}};
let takes=0;
function replayPackets(){
  clearInterval(fallTimer);
  const view=$("#guestview");
  view.replaceChildren();
  view._html=null;
  S.me.money=0;
  L=S.live={kind:"rain",id:String(++takes),number:1,phase:"play",due:now()+30000};
  render();
}
actions.packet=(_,button)=>{
  const value=90+Math.floor(Math.random()*310);
  openPacket(button)(value);
  S.me.money+=value;
  $("#amount").textContent="¥ "+money(S.me.money);
};
$("#restart-trial").onclick=replayPackets;
replayPackets();
setInterval(()=>{if(now()>=L.due)replayPackets();else clock()},100);
