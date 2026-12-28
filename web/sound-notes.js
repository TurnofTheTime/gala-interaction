
const cards=[...document.querySelectorAll("article")],key="gala-audio-notes-1";
let picks={},filter="全部";
try{picks=JSON.parse(localStorage.getItem(key)||"{}")}catch(e){}
const get=(el,tag)=>el.querySelector(tag),title=el=>get(el,"h3").textContent;
function refresh(){
 document.querySelectorAll("[data-filter]").forEach(b=>b.classList.toggle("on",b.dataset.filter===filter));
 cards.forEach(el=>el.hidden=![el.dataset.kind,el.dataset.priority,get(el,"select").value,"全部"].includes(filter));
 document.querySelectorAll("section").forEach(s=>s.hidden=!s.querySelector("article:not([hidden])"));
 document.querySelector("#counter").textContent="当前显示 "+cards.filter(x=>!x.hidden).length+" 项，共 "+cards.length+" 项　·　已讨论 "+cards.filter(x=>get(x,"select").value!=="待讨论").length+" 项";
}
cards.forEach(el=>{
 const name=title(el),sel=get(el,"select"),input=get(el,"input");
 if(picks[name]) [sel.value,input.value]=picks[name];
 el.addEventListener("input",()=>{
 picks[name]=[sel.value,input.value];
 try{localStorage.setItem(key,JSON.stringify(picks))}catch(e){document.querySelector("#note").textContent="浏览器没有保存权限，请在关闭页面前导出记录。"}
 refresh();
 });
});
document.querySelectorAll("[data-filter]").forEach(b=>b.onclick=()=>{filter=b.dataset.filter;refresh()});
document.querySelector("#save").onclick=()=>{
 const lines=cards.map(el=>get(el.closest("section"),"h2").textContent+" · "+title(el)+"\n"+get(el,"p").textContent+"\n"+get(el,"select").value+"　"+get(el,"input").value);
 const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([lines.join("\n\n")],{type:"text/plain;charset=utf-8"}));
 a.download="大屏声音讨论记录.txt";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
};refresh();

document.querySelector("#print").onclick=()=>window.print();
