const one=s=>document.querySelector(s), form=one('form'), file=one('#file'), nameField=form.elements.name;
const hints=document.querySelectorAll('.avatar-help'), warn=one('#message');
let imageUrl='',seq=0,number=0;
function show(url=''){
  if(imageUrl) URL.revokeObjectURL(imageUrl);
  imageUrl=url;
  for(const slot of document.querySelectorAll('picture-slot')){
    slot.innerHTML='<div class="portrait"><div class="silhouette-head"></div><div class="silhouette-body"></div></div>';
    if(url){const img=new Image();img.alt='我的头像';img.src=url;img.className='portrait-image';slot.firstChild.replaceChildren(img)}
  }
  hints[0].hidden=!!url;hints[1].hidden=!url;warn.textContent='';
}
show();
one('.avatar-picker').onclick=()=>file.click();
one('.avatar-clear').onclick=()=>{seq++;show()};
one('.example').onclick=()=>{nameField.value='小满';nameField.focus();nameField.select()};
file.onchange=async()=>{
  const f=file.files[0];file.value='';if(!f)return;
  const frame=++seq;
  if(f.size>2097152||!['image/jpeg','image/png','image/webp'].includes(f.type)){
    warn.textContent='请选用 2 MB 以内的 JPG、PNG 或 WebP 图片';return;
  }
  const url=URL.createObjectURL(f),img=new Image();img.src=url;
  try{await img.decode();if(frame===seq)return show(url)}
  catch{if(frame===seq)warn.textContent='图片未能读取，请重新选择'}
  URL.revokeObjectURL(url);
};
form.onsubmit=e=>{
  e.preventDefault();const nick=nameField.value.trim();
  if(!nick){warn.textContent='请选择或填写昵称';nameField.focus();return}
  seq++;one('.guest-name').textContent=nick;
  one('#number').textContent=String(++number).padStart(3,'0');
  one('#wishText').textContent=form.elements.wish.value.trim();
  warn.textContent='';form.hidden=true;one('#signed').hidden=false;window.scrollTo(0,0);
};
one('#again').onclick=()=>{seq++;show();form.reset();one('#signed').hidden=true;form.hidden=false;window.scrollTo(0,0)};
form.querySelector('.entry-submit').disabled=false;
