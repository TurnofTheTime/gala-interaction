// Local movement previews on the monitor. Only a committed change is sent.
(() => {
  const spots=["左上","上方居中","右上","左侧居中","正中","右侧居中","左下","下方居中","右下"];
  const clamp=n=>Math.max(0,Math.min(100,Math.round(n)));
  const same=(a,b)=>["size","x","y","layer"].every(k=>a[k]===b[k]);

  function mount(monitor) {
    const stage=$(".stage",monitor), code=$(".scan",stage);
    const panel=document.createElement("div");
    panel.id="qr-panel";
    panel.hidden=true;
    panel.innerHTML=`
      <div class="qr-presets" role="group" aria-label="签到码快捷定位">
        ${spots.map((s,i)=>`<button type="button" title="${s}" aria-label="${s}" data-spot="${i}"></button>`).join("")}
      </div>
      <label>大小<output for="qr-size"></output>
        <input id="qr-size" aria-label="签到码大小" type="range" min="70" max="160" step="1"></label>
      <label>与字幕的关系<select id="qr-layer" aria-label="签到码与字幕">
        <option value="front">签到码置顶</option>
        <option value="avoid">祝福避让</option>
        <option value="behind">字幕在前</option>
      </select></label>
      <div class="qr-note"><span role="status"></span><button type="button" id="qr-reset">恢复右下角</button></div>`;
    monitor.append(panel);
    const size=$("#qr-size",panel), layer=$("#qr-layer",panel);
    let drag=null, preview=null, queued=null, saving=false, edit=null;
    const actual=()=>scanLayout(S.config.theme);
    const current=()=>preview || actual();
    function open(yes){
      panel.hidden=!yes;
      edit.setAttribute("aria-expanded",String(yes));
      edit.classList.toggle("lit",yes);
    }
    function refresh(){
      const value=current();
      const button=$("#qr-edit",monitor);
      if(button!==edit){
        edit=button;
        edit.onclick=()=>open(panel.hidden);
        open(!panel.hidden);
      }
      size.value=String(value.size);
      $("output",panel).textContent=value.size+"%";
      layer.value=value.layer;
      for(const el of all("[data-spot]",panel)){
        const i=+el.dataset.spot;
        el.setAttribute("aria-pressed",String(value.x===i%3*50 && value.y===Math.floor(i/3)*50));
      }
      code.title="拖动签到码，松开后同步到大屏";
      const label=drag?`横向 ${value.x}%　纵向 ${value.y}%`:
          saving?"正在同步…":!S.qr?"已隐藏，调整后可点「显示签到码」上屏。":
          value.layer==="behind"?"字幕可能遮住码，扫码时可切回置顶。":
          value.layer==="avoid"?"签到祝福会为码留出空间。可直接拖动。":
          "可在预览里拖动签到码，松开后全场生效。";
      $(".qr-note span",panel).textContent=label;
      stage.classList.toggle("qr-moving",!!drag);
      stage.classList.toggle("qr-preview",!!preview);
      positionScan(stage,value);
    }
    function draft(delta){
      preview={...current(),...delta};
      refresh();
    }
    async function commit(){
      queued=current();
      if(saving)return;
      saving=true;
      refresh();
      try{
        while(queued && monitor.isConnected){
          const next=queued;
          queued=null;
          if(!same(next,actual()))await send("qrLayout",next);
          if(preview===next)preview=null;
        }
      } catch(e) {
        queued=preview=null;
        toast(e.message || "签到码未同步，请重试");
      } finally{
        saving=false;
        if(monitor.isConnected && S)refresh();
      }
    }
    panel.addEventListener("click",e=>{
      const el=e.target.closest("[data-spot]");
      if(el){
        const n=+el.dataset.spot;
        draft({x:n%3*50,y:Math.floor(n/3)*50});
      }else if(e.target.id==="qr-reset")draft({size:100,x:100,y:100,layer:"front"});
      else return;
      commit();
    });
    size.oninput=()=>draft({size:+size.value});
    size.onchange=()=>{draft({size:+size.value});commit()};
    layer.onchange=()=>{draft({layer:layer.value});commit()};
    code.addEventListener("dragstart",e=>e.preventDefault());
    code.addEventListener("pointerdown",e=>{
      if(!S.qr || !e.isPrimary || e.button!==0 || drag)return;
      e.preventDefault();
      const b=code.getBoundingClientRect(), r=stage.getBoundingClientRect();
      drag={id:e.pointerId,dx:(e.clientX-b.left)/b.width,dy:(e.clientY-b.top)/b.height,
        r, x:e.clientX,y:e.clientY,prior:preview};
      code.setPointerCapture(e.pointerId);
      open(true);
      refresh();
    });
    code.addEventListener("pointermove",e=>{
      if(!drag || e.pointerId!==drag.id || !S.qr)return;
      const {r,dx,dy,x,y}=drag;
      if(!drag.moved && Math.hypot(e.clientX-x,e.clientY-y)<3)return;
      drag.moved=true;
      const u=r.width/100, w=current().size*.122*u, h=w*1.16, edge=1.65*u;
      draft({x:clamp((e.clientX-r.left-dx*w-edge)/(r.width-2*edge-w)*100),
             y:clamp((e.clientY-r.top-dy*h-edge)/(r.height-2*edge-h)*100)});
    });
    function done(e){
      if(!drag || e.pointerId!==drag.id)return;
      const {moved,prior}=drag;
      drag=null;
      if(e.type!=="pointerup" || !S?.qr)preview=prior;
      else if(moved)commit();
      if(S && monitor.isConnected)refresh();
    }
    for(const type of ["pointerup","pointercancel","lostpointercapture"])code.addEventListener(type,done);
    return refresh;
  }
  window.refreshScanControls=()=>{
    const monitor=$("#monitor");
    monitor.syncCode ||= mount(monitor);
    monitor.syncCode();
  };
})();
