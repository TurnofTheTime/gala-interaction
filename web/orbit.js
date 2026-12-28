"use strict";
window.createGalaOrbit=function(canvas){
const T=THREE,pi=Math.PI,tau=pi*2,{sin,cos,pow,exp}=Math;
const r=new T.WebGLRenderer({canvas,alpha:false,antialias:true,powerPreference:'high-performance'});
const sc=new T.Scene(),cam=new T.PerspectiveCamera(36,1,.1,70);
const V=(x,y,z)=>new T.Vector3(x,y,z);
function size(){
 const w=canvas.clientWidth||960,h=canvas.clientHeight||540;
 cam.aspect=w/h;cam.updateProjectionMatrix();r.setPixelRatio(Math.min(devicePixelRatio,1.65,2750/w));r.setSize(w,h,false);
}
size();
const ease=t=>(t=Math.min(1,Math.max(0,t)),t*t*t*(t*(t*6-15)+10)),smooth=(a,b,t)=>ease((t-a)/(b-a));
const mix=(a,b,t)=>a+(b-a)*t;
let seed=227;function random(){seed=seed*16807%2147483647;return seed/2147483647}
function mesh(geo,mat,parent=sc){const m=new T.Mesh(geo,mat);parent.add(m);return m}
function texture(c){const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=Math.min(4,r.capabilities.getMaxAnisotropy());return tex}
let uniforms={time:{value:0},darken:{value:0},flash:{value:0}};
const bg=mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({uniforms,depthWrite:false,depthTest:false,vertexShader:`
varying vec2 p;void main(){ p=uv;gl_Position=vec4(position.xy,1.,1.); }`,fragmentShader:`
varying vec2 p;uniform float time,darken,flash;
void main(){
 vec2 q=p-.5;vec2 a=vec2(q.x*1.4,q.y);
 float d=length(a), t=time*.25;
 float rad=exp(-d*d*4.45);
 float cone=atan(q.x,1.25-p.y);
 float folds=sin(cone*25.+t*.6)*.24+cos(cone*57.-.8*t)*.08+cos(cone*16.+t)*.16;
 vec3 red=mix(vec3(.055,.006,.026),vec3(.66,.064,.035),rad*.88+.06);
 red+=vec3(.13,.022,.008)*folds*pow(p.y,.8);
 float light=0.;
 for(int i=0;i<2;i++){
  float signx=float(i)*2.-1.;
  float x=q.x*signx-.30+.105*(1.-p.y)+.077*sin(t+signx);
  float dist=x/(1.28-p.y);
  light+=exp(-dist*dist*35.)*.32+exp(-dist*dist*200.)*.12;
 }
 red+=vec3(.54,.28,.058)*light*p.y*p.y;
 red+=vec3(.63,.22,.037)*exp(-dot(a+vec2(0,.07),a+vec2(0,.07))*20.);
 red+=vec3(.57,.14,.025)*exp(-length(vec2(a.x*1.8,(q.y+.303)*15.))*2.);
 red*=.7+.3*rad;
 red*=1.-.45*darken;
 red+=vec3(.66,.38,.11)*darken*exp(-6.*d*d);
 red+=vec3(1.,.79,.44)*flash*exp(-8.*d*d);
 float grain=fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453);
 gl_FragColor=vec4(red+(grain-.5)*.018,1.);
}`}));bg.frustumCulled=false;bg.renderOrder=-9999;
const stage=new T.Group();sc.add(stage);
const haloCanvas=document.createElement('canvas');haloCanvas.width=haloCanvas.height=128;
const hc=haloCanvas.getContext('2d'),grad=hc.createRadialGradient(64,64,0,64,64,64);
[[0,1],[.05,.96],[.12,.65],[.25,.27],[.5,.065],[1,0]].forEach(([p,a])=>grad.addColorStop(p,'rgba(255,255,255,'+a+')'));hc.fillStyle=grad;hc.fillRect(0,0,128,128);const haloMap=texture(haloCanvas);
const add=T.AdditiveBlending;
function glow(parent,x,y,z,n,color=0xffa038,opacity=.8){const o=new T.Sprite(new T.SpriteMaterial({map:haloMap,blending:add,color,opacity,depthWrite:false}));parent.add(o);o.position.set(x,y,z);o.scale.setScalar(n);return o}
const specks=[];
function points(count,z,spread,sz,alpha){
 const g=new T.BufferGeometry(),pos=[],col=[];
 for(let i=0;i<count;i++){
  pos.push((random()-.5)*29,(random()-.5)*16,z+random()*spread);
  let k=.18+random()*.82;
  col.push(k,k*(.26+.43*random()),k*.12);
 }
 g.setAttribute("position",new T.Float32BufferAttribute(pos,3));g.setAttribute("color",new T.Float32BufferAttribute(col,3));
 let obj=new T.Points(g,new T.PointsMaterial({map:haloMap,size:sz,blending:add,transparent:true,depthWrite:false,opacity:alpha,vertexColors:true}));sc.add(obj);specks.push(obj);
}
points(3100,-10,10,.12,.86);points(330,-5,8,.28,.57);points(78,3,5,.43,.36);
const hemi=new T.HemisphereLight(0xffeace,0x692012,1.4);stage.add(hemi);
function lamp(x,y,z,c,intensity){const l=new T.DirectionalLight(c,intensity);stage.add(l);l.position.set(x,y,z)}
lamp(4,6,5,0xffdfaa,3);lamp(-6,-1,3,0xffb03e,2.6);lamp(-4,3,-3,0xffc462,2);
const gold=new T.MeshStandardMaterial({color:0xeab462,roughness:.28,metalness:.43,emissive:0x60300a});
function line(fn,radius,material=gold,parent=stage,n=220){
 const pts=[];for(let i=0;i<n;i++)pts.push(fn(i*tau/n));
 return mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts,true),n,radius,6,true),material,parent);
}
// Each orbit carries the same ticket stock, gauge and perforations.
const paths=[
 [6.03, 1.32,-1.08, 3.80,-.22],
 [6.58, 1.94, 1.48, 3.08,-.035],
 [6.94,-2.18, 1.32, 3.28,-.13],
 [7.36,-.9,-1.88, 3.09,-.18],
].map(([radius,tilt,lift,depth,y])=>v=>V(radius*sin(v),y+tilt*sin(v)+lift*cos(v),depth*cos(v)));
const ribbons=[];
function film(fn,width,frames,opacity=1){
 const pts=[],uv=[],ix=[];
 for(let i=0;i<=360;i++){
  let p=fn(tau*i/360);
  for(let j=0;j<2;j++){pts.push(p.x,p.y+width*(j-.5),p.z);uv.push(i/360,j)}
  let a=i*2;if(i<360)ix.push(a,a+1,a+2,a+1,a+3,a+2);
 }
 const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pts,3));geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geo.setIndex(ix);
 const mat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,uniforms:{...uniforms,amt:{value:opacity},turn:{value:0},num:{value:frames}},vertexShader:`
 varying vec2 st;varying float z;void main(){st=uv;vec4 p=modelViewMatrix*vec4(position,1.);z=-p.z;gl_Position=projectionMatrix*p;}`,fragmentShader:`
 varying vec2 st;varying float z;
 uniform float amt,turn,num,time,darken;
 void main(){
 float u=st.x-turn,v=st.y,edge=min(v,1.-v),q=fract(u*num);
 float aa=clamp(fwidth(u*num*5.)*.52,.015,.28);
 float hole=(1.-smoothstep(.295-aa,.295+aa,abs(fract(u*num*5.)-.5)))*smoothstep(.02,.065,edge)*(1.-smoothstep(.148,.196,edge));
 float border=1.-smoothstep(.012,.027,edge);
 float gl=pow(max(0.,sin(st.x*25.13+time*.57)),12.)+.4*pow(abs(cos(12.566*u)),6.);
 float gleam=.5+.5*sin(u*6.283*9.+v);
 vec3 base=mix(vec3(.18,.023,.012),vec3(.94,.36,.036),(.23+.47*gl+.15*gleam)*(.8+.2*v));
 base*=.56+.44*step(.046,q);
 base=mix(base,vec3(.97,.54,.16),step(.19,edge)*(1.-step(.204,edge))*.8);
 base=mix(base,vec3(1.,.68,.27)+.42*gl,border);
 base=mix(base,vec3(1.,.86,.49),hole);
 float fade=clamp(1.35-z*.047,.45,1.);
 gl_FragColor=vec4(base*fade*(1.-.68*darken),amt*(.87+.12*max(border,hole)));
 }`});
 const strip=mesh(geo,mat,stage);ribbons.push(strip);
 for(let s of [-1,1])line(t=>fn(t).add(V(0,width*.502*s,0)),.008,gold);
}
const orbitals=[];
paths.forEach(path=>{
  const filmPath=t=>path(t).add(V(0,-.488,-.13));
  film(filmPath,.165,32,.74);
  orbitals.push({s:glow(stage,0,0,0,.68,0xffbd6a,.7),path:filmPath});
});
for(let i=0;i<3;i++){const rad=3.6+i*.37;line(t=>V(rad*sin(t),-2.73,rad*.55*cos(t)),.009+i*.003,new T.MeshBasicMaterial({color:0xe89338,transparent:true,opacity:.38-.08*i,blending:add,depthWrite:false}))}
const baseLight=glow(stage,0,-2.67,.64,1,0xffb251,.83);baseLight.scale.set(10,.29,1);
const core=new T.Group();stage.add(core);core.position.y=.04;
const glow1=glow(core,0,0,-.2,3.45,0xff9426,.8),glow2=glow(core,0,0,0,.83,0xffeeb4,1);
const arm=[];
for(let i=0;i<6;i++){
 const o=new T.Group();core.add(o);
 const rad=1.01+i*.108;mesh(new T.TorusGeometry(rad,i%2?.014:.032,10,152),gold,o);
 for(let j=0;j<3;j++){
 const u=tau*j/3+.7*i,x=rad*cos(u),y=rad*sin(u);
 mesh(new T.SphereGeometry(j===0?.071:.036,16,12),gold,o).position.set(x,y,0);
 if(!j)glow(o,x,y,0,.56,0xffc46f,.7);
 }
 arm.push(o);
}
const starShape=new T.Shape();for(let i=0;i<=7;i++){const a=i*pi*.25,x=cos(a)*(i%2?.066:.32),y=sin(a)*(i%2?.066:.5);if(!i)starShape.moveTo(x,y);else starShape.lineTo(x,y)}
starShape.closePath();mesh(new T.ShapeGeometry(starShape),new T.MeshBasicMaterial({color:0xffefad,side:T.DoubleSide}),core);

// The renderer is read-only. Roster entries and announced results come from
// the controller. No ticket slot, draw order or WebGL state affects the draw.
const lanes=paths.map((path,i)=>({path,rate:[.92,-.88,.9,-.86][i],rotation:.6*i}));
const cards=[],cardGeo=new T.PlaneGeometry(1.88,.955,32,1);
const attr=cardGeo.attributes.position;
for(let i=0;i<attr.count;i++)attr.setZ(i,-.065*attr.getX(i)**2);
cardGeo.computeVertexNormals();
const sparks=[],burst=new T.Group();sc.add(burst);burst.position.z=4;
for(let i=0;i<84;i++){let a=tau*random();const obj=glow(burst,0,0,0,.08+random()*.22,0xffca57,0);sparks.push({obj,a,k:random()})}
const gleam=glow(sc,0,0,0,.9,0xffedbd,0);
const flare=glow(sc,0,0,0,1,0xffc64b,0);flare.scale.set(7,.13,1);
let state,roster=[],cursor=0,seatCursor=0,elapsed=0,travel=0,transit=0,swapAt=0;
let frame=0,previous=0,stopped=false,dirty=true,shown='',page=-1,pages=1,nextPage=Infinity;
let revealStart=-100,theme={},current=[],stageStart=0;
const glowAnchor=V(0,0,0),active=new Set();
const PAGE_SIZE=12, CAPACITY=51;
const textureFor=(member,won=false)=>texture(raffleTicket(member.name,member.id,won,theme,!won));
const cssClock=()=>elapsed-stageStart;
function makeCard(member,lane,angle){
 const map=textureFor(member),blend={value:0},prize={value:map};
 const mat=new T.MeshBasicMaterial({map,alphaTest:.35,side:T.FrontSide});
 mat.onBeforeCompile=shader=>{
  shader.uniforms.blend=blend;shader.uniforms.prize=prize;
  shader.fragmentShader='uniform sampler2D prize; uniform float blend;\n'+shader.fragmentShader.replace('#include <map_fragment>',
   'vec4 texel=texture2D(map,vMapUv); if(blend>0.0) texel=mix(texel,texture2D(prize,vMapUv),blend); diffuseColor*=texel;');
 };
 const obj=mesh(cardGeo,mat,stage);
 const ticket={obj,mat,member,prize,blend,lane,angle,slot:null,next:null,turnAt:-100};
 cards.push(ticket);active.add(member.id);
}
function releasePrize(c){
 if(c.prize.value!==c.mat.map)c.prize.value.dispose();
 c.prize.value=c.mat.map;c.blend.value=0;
}
function removeCard(c){
 releasePrize(c);c.mat.map.dispose();c.mat.dispose();c.obj.removeFromParent();
}
function identify(){
 canvas.dataset.visibleIds=cards.map(c=>c.member.id).join(',');
 canvas.dataset.winnerIds=current.filter(c=>c.slot&&c.blend.value>.98).map(c=>c.member.id).join(',');
}
function mountMembers(list,seed){
 cards.splice(0).forEach(removeCard);active.clear();current=[];
 roster=list.slice();stageStart=elapsed;cursor=seatCursor=0;page=-1;shown='';nextPage=Infinity;
 // Independent display shuffle, identical for the stage and preview.
 let order=37;
 for(const c of String(seed))order=(Math.imul(order,31)+c.charCodeAt(0))>>>0;
 for(let j=roster.length-1;j>0;j--){
  order=(Math.imul(1664525,order)+1013904223)>>>0;
  const k=order%(j+1);[roster[j],roster[k]]=[roster[k],roster[j]];
 }
 const n=Math.min(CAPACITY,roster.length);
 lanes.forEach((lane,k)=>{
  lane.rotation=.61*k;
  const count=Math.floor(n/4)+(k<n%4?1:0);
  for(let i=0;i<count;i++)makeCard(roster[cursor++],lane,tau*i/count+.2*k);
 });
 canvas.dataset.rosterCount=String(list.length);
 swapAt=elapsed+.28;identify();
}
function substitute(c,person){
 if(c.member.id===person.id)return;
 active.delete(c.member.id);active.add(person.id);
 const map=textureFor(person);
 if(c.prize.value===c.mat.map)c.prize.value=map;
 c.mat.map.dispose();c.mat.map=map;c.member=person;
}
function queueChange(c,person){
 c.next=person;c.turnAt=elapsed;
 active.add(person.id);
}
function rotateRoster(){
 if(roster.length<=cards.length||current.length||state.phase==='done')return;
 // Stagger swaps, one ticket at a time. Traversal cycles through the whole
 // list even when it contains more people than the available 3D seats.
 const delay=Math.min(.086,Math.max(.032,((state.drawDuration||7000)/1000-.55)/(roster.length-cards.length)));
 for(let m=0;m<3&&elapsed>=swapAt;m++){
  swapAt+=delay;
  const c=cards[seatCursor++%cards.length];
  if(c.next||elapsed-c.turnAt<.38)continue;
  for(let z=0;z<roster.length;z++){
   const member=roster[cursor++%roster.length];
   if(!active.has(member.id)){queueChange(c,member);break}
  }
 }
}
function layout(){
 const n=current.length;if(!n)return;
 const ratio=cam.aspect,a=Math.min(1,ratio/1.72);
 const h=2*(8.8/a)*Math.tan(cam.fov*pi/360),w=h*ratio;
 const wide=ratio>1,left=state.safeLeft||0,right=state.safeRight||0;
 const usableH=(wide?.565:.43)*h,usableW=w*(.90-left-right);
 let best=0,cols=1;
 for(let c=1;c<=n;c++){
  const scale=Math.min(usableW/(2.03*c),usableH/(1.088*Math.ceil(n/c)),wide?2.08:4.1);
  if(scale>best+.000001){best=scale;cols=c}
 }
 if(n===3&&ratio>=1.58){cols=3;best=Math.min(usableW/6.09,usableH/1.088)}
 const rows=Math.ceil(n/cols);
 for(let i=0;i<n;i++){
   const y=Math.floor(i/cols),length=Math.min(n-y*cols,cols);
   const c=current[i],from=c.slot;
   c.slot={x:(i%cols-(length-1)*.5)*best*2.03+(left-right)*w*.5,
      y:((rows-1)*.5-y)*best*1.08-h*(wide?.059:.014),size:best,index:i};
   c.oldSlot=from;c.shiftAt=elapsed;
 }
}
function present(index){
 page=index;const rows=state.winners.slice(index*PAGE_SIZE,(index+1)*PAGE_SIZE);
 const ids=new Set(rows.map(p=>p.id));
 for(const c of cards){
  if(c.next){active.delete(c.next.id);c.next=null;c.turnAt=-100}
  if(c.slot&&!ids.has(c.member.id)){releasePrize(c);c.slot=null;c.oldSlot=null}
 }
 // A redraw can include prior winners who are not eligible to win again.
 // They enter only after publication, never through the selection roster.
 const seats=new Map(cards.map(c=>[c.member.id,c]));
 const available=cards.filter(c=>!ids.has(c.member.id)).sort((a,b)=>{
  const score=c=>{const v=c.angle+c.lane.rotation;return Math.cos(v)+.35*Math.abs(Math.sin(v))};
  return score(b)-score(a);
 });
 current=rows.map((person,i)=>{
   let c=seats.get(person.id);
   if(!c){
    c=available.shift();
    if(!c){
     const lane=lanes[i%4];makeCard(person,lane,.81*i);c=cards.at(-1);
    }else queueChange(c,person);
   }
   if(!c.slot){
    c.arrival=elapsed;c.arrivalAngle=c.angle+c.lane.rotation;
    c.prize.value=textureFor(person,true);r.initTexture(c.prize.value);
   }
   return c;
 });
 layout();revealStart=elapsed;
 nextPage=pages>1?elapsed+5:Infinity;
 state.onPage?.(index,pages);
 identify();
}
function update(d){
 if(stopped)return;
 const was=state;state=d;
 const reset=!was||d.run!==was.run;
 if(reset){
  theme=d.theme||{};mountMembers(d.roster||[],d.run);
  travel=0;transit=0;revealStart=-100;
 }
 const key=d.winners.map(m=>m.id).join(',');
 if(key!==shown){
  shown=key;pages=Math.max(1,Math.ceil(d.winners.length/PAGE_SIZE));
  // Start a simultaneous reveal at page one. For later batches, show
  // the first newly published winner before continuing the page loop.
  const firstNew=reset?0:Math.min(was.winners.length,Math.max(0,d.winners.length-1));
  if(d.winners.length)present(Math.floor(firstNew/PAGE_SIZE));
 }else if(was&&(d.safeLeft!==was.safeLeft||d.safeRight!==was.safeRight))layout();
 if(d.aborted&&!d.winners.length)state.onPage?.(0,1);
 dirty=true;
}

function draw(dt){
 const go=travel,sceneTime=elapsed;
 const activeNow=current.length>0;
 if(elapsed>=nextPage&&pages>1)present((page+1)%pages);
 const age=elapsed-revealStart;
 const wanted=activeNow?0:1;
 transit+=Math.min(1,dt*4.5)*(wanted-transit);
 const onset=smooth(0,1.1,cssClock());
 travel+=dt*.135*transit*onset;
 for(const lane of lanes)lane.rotation+=dt*lane.rate*.89*transit*onset;
 rotateRoster();
 const focusAge=activeNow?elapsed-current[0].arrival:0;
 const reveal=activeNow?smooth(.34,1.45,focusAge):0;
 const rim=sin(pi*reveal),flash=activeNow?exp(-(((age-1.07)/.27)**2))*.28:0;
 const aspect=Math.min(1,cam.aspect/1.72);
 cam.position.set((1-reveal)*(.94*sin(sceneTime*.32)+.36*sin(go*tau)),mix(2.10+.38*sin(go*tau),.29,reveal),mix(15.95-.69*sin(pi*go),14.4,reveal)/aspect);
 cam.lookAt(0,0,0);cam.updateMatrixWorld();
 uniforms.time.value=sceneTime;uniforms.darken.value=reveal;uniforms.flash.value=flash;
 for(let i=0;i<specks.length;i++){const o=specks[i];o.rotation.z=sceneTime*.012*(i+1)+go*.16;o.position.y=.35*sin(sceneTime*.2+i)}
 orbitals.forEach(({s,path},i)=>s.position.copy(path(.32*sceneTime+i*2.2+go*tau)));
 ribbons.forEach((strip,i)=>strip.material.uniforms.turn.value=lanes[i].rotation/tau);
 core.rotation.y=sin(sceneTime*.48)*.5;core.scale.setScalar((1+.054*sin(sceneTime*1.4)+.06*sin(go*pi))*(1-.58*reveal));
 arm.forEach((o,i)=>{o.rotation.set(.48+.57*i+sceneTime*.18, .54*i+sin(sceneTime*.4)*.9,sceneTime*.36+.72*i+go*tau)});
 glow1.material.opacity=.7+.15*sin(sceneTime*2)+rim*.5;
 const targetZ=cam.position.z-8.8/aspect;
 let changed=false;
 for(const card of cards){
  const {obj,mat,lane,angle,blend,slot,oldSlot}=card;
  const v=angle+lane.rotation,c=cos(v),z=(1+c)*.5;
  const delay=elapsed-card.turnAt;
  if(card.next&&delay>=.122){
    substitute(card,card.next);card.next=null;changed=true;
  }
  const flip=delay<.245?1-.95*sin(pi*smooth(0,.245,delay)):1;
  const chosen=!!slot,life=elapsed-card.arrival;
  // Let the admission side land and travel on its orbit. Only then move the
  // published ticket toward the lens and turn its stub into a prize stub.
  const focus=chosen?smooth(.39,1.52,life):0;
  const p=lane.path(v);p.y+=.041*sin(v*5+sceneTime*1.09);
  let scaleTo=1;
  if(!chosen){p.x*=1+reveal*.10;p.y-=reveal*.13;p.z-=reveal*1.05}
  else{
   const slide=oldSlot?smooth(0,.52,elapsed-card.shiftAt):1;
   const x=oldSlot?mix(oldSlot.x,slot.x,slide):slot.x;
   const y=oldSlot?mix(oldSlot.y,slot.y,slide):slot.y;
   scaleTo=oldSlot?mix(oldSlot.size,slot.size,slide):slot.size;
   p.z+=smooth(.12,.56,life)*(3.99-p.z);
   p.lerp(V(x,y,targetZ+y*cam.position.y/cam.position.z),focus);
   const bend=sin(pi*focus);
   p.x-=Math.sign(lane.rate)*.16*bend;p.z+=bend*(.89+(slot.index%3)*.17);
   if(slot.index===Math.floor(current.length/2))glowAnchor.copy(p);
  }
  obj.position.copy(p);
  const away=1-focus;
  obj.quaternion.copy(cam.quaternion);
  obj.rotateY(away*(-.64*sin(v)+.07*sin(sceneTime+v))+.24*sin(pi*focus));
  obj.rotateZ((.09*cos(v*2)-.045+.035*sin(sceneTime+v))*away-.056*sin(pi*focus));
  obj.rotateX(.057*away*sin(v*3+sceneTime));
  const base=(.445+.135*z)*(1-(chosen?0:.14*reveal));
  const scale=mix(base,scaleTo+sin(pi*focus)*.056,focus);
  obj.scale.set(scale*flip,scale,scale);
  const factor=smooth(.22,.73,focus);
  if((blend.value>.98)!==(factor>.98))changed=true;
  blend.value=factor;
  const brightness=mix((.32+.68*z*z)*(chosen?1:1-.88*reveal),1,focus);
  mat.color.setRGB(brightness,brightness*mix(.66+.34*z,1,focus),brightness*mix(.47+.53*z,1,focus));
 }
 if(changed)identify();
 burst.visible=activeNow&&age>.85&&age<2.95;
 const q=Math.max(0,Math.min(1,(age-.85)/2.10));
 if(burst.visible)for(const {obj,a,k} of sparks){
  const rad=(1-pow(1-q,3))*(2+k*3.7);
  obj.position.set(rad*cos(a),rad*sin(a)*.69-q*q*.55,(k-.5)*1.4);
  obj.material.opacity=Math.min(1,q*9)*pow(1-q,1.6);
 }
 gleam.visible=flare.visible=activeNow&&age>1.4&&age<2.91;
 if(gleam.visible){
  const scale=current[Math.floor(current.length/2)].slot.size;
  gleam.position.copy(glowAnchor);gleam.position.z+=.25;
  const shine=smooth(1.4,2.91,age);
  gleam.position.x+=(shine-.5)*1.69*scale;gleam.position.y+=scale*.448;
  gleam.scale.setScalar(Math.min(.9,scale*.62));flare.scale.x=scale*3.36;
  gleam.material.opacity=sin(pi*shine)*1.1;
  flare.position.copy(gleam.position);flare.material.opacity=gleam.material.opacity*.73;
 }
 r.render(sc,cam);
}
function tick(ts){
 if(stopped)return;
 const dt=previous?Math.max(0,Math.min(.07,(ts-previous)/1000)):0;previous=ts;
 if(state&&!document.hidden&&(dirty||!state.held)){
  const step=state.held?0:dt;
  elapsed+=step;dirty=false;
  try{draw(step)}catch(err){console.error(err);const fail=state.onError;destroy();fail?.(err);return}
 }
 frame=requestAnimationFrame(tick);
}
function destroy(){
 if(stopped)return;stopped=true;
 cancelAnimationFrame(frame);observer.disconnect();
 cards.splice(0).forEach(removeCard);
 sc.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});
 cardGeo.dispose();haloMap.dispose();r.dispose();
}
const observer=new ResizeObserver(()=>{if(stopped)return;size();layout();dirty=true});
observer.observe(canvas);frame=requestAnimationFrame(tick);
return {update,destroy};
};

