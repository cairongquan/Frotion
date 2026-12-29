import {scenes,illustrate} from './scenes.js'
import {Copy,CopyPlus,Download,RefreshCw,Expand,Maximize2,Captions,Ellipsis} from 'lucide'
import {Node} from '@tiptap/core'
import {createElement,AlignLeft,AlignCenter,AlignRight,Trash2} from 'lucide'
const $=s=>document.querySelector(s)
const make=t=>document.createElement(t)
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v))
export const valid=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id)
export const url=id=>valid(id)?'/media/'+id:''
async function send(blob){
 const r=await fetch('/media',{method:'POST',headers:{'X-Folio-Format':'2'},body:blob})
 if(!r.ok)throw Error('图片保存失败，请检查大小及连接')
 return (await r.json()).id
}
export async function upload(file,limit=2200){
 if(!file||!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)||file.size>20000000)throw Error('请选择 20 MB 以内的 PNG、JPEG、WebP 或 GIF 图片')
 const img=new Image(),src=URL.createObjectURL(file)
 try{
  img.src=src;await img.decode()
  const canvas=make('canvas'),ratio=Math.min(1,limit/Math.max(img.width,img.height))
  canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio))
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height)
  const blob=await new Promise(r=>canvas.toBlob(r,'image/webp',.9))
  if(!blob||blob.size>6000000)throw Error('图片压缩后仍超过 6 MB，请先缩小图片')
  return await send(blob)
 }finally{URL.revokeObjectURL(src)}
}
function mediaIds(pages){
 const ids=new Set()
 function walk(node){
  if(node.type==='bookmark'&&valid(node.attrs?.badge))ids.add(node.attrs.badge)
  if(node.type==='bookmark'&&valid(node.attrs?.image))ids.add(node.attrs.image)
  if(node.type==='picture'){
   if(!valid(node.attrs?.id))throw Error('无效图片')
   ids.add(node.attrs.id)
  }
  node.content?.forEach(walk)
 }
 for(const p of pages){if(valid(p.banner))ids.add(p.banner);walk(p.doc)}
 return ids
}
export async function exportData(body){
 const snapshot=structuredClone(body),media={}
 for(const id of mediaIds(snapshot.pages)){
  const r=await fetch(url(id))
  if(!r.ok)throw Error('有图片缺失，未导出')
  const blob=await r.blob()
  media[id]=await new Promise((ok,fail)=>{
   const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=fail;reader.readAsDataURL(blob)
  })
 }
 return JSON.stringify({...snapshot,format:2,media})
}
export async function restoreMedia(data){
 for(const id of mediaIds(data.pages)){
  const value=data.media?.[id]
  if(typeof value!=='string'||!/^data:image\/(png|webp|jpeg);base64,/.test(value))throw Error('图片不完整')
  const bin=atob(value.split(',')[1])
  if(await send(Uint8Array.from(bin,c=>c.charCodeAt(0)))!==id)throw Error('图片校验失败')
 }
}
export function chooseImage(callback){
 const file=make('input');file.type='file';file.accept='image/png,image/jpeg,image/webp,image/gif'
 file.onchange=()=>{if(file.files.length)callback(file.files[0])};file.click()
}
export async function embed(ed,file,pos){
 if(!file||ed.isDestroyed)return
 let at=pos??ed.state.selection.from
 const track=({transaction})=>{at=transaction.mapping.map(at)}
 ed.on('transaction',track)
 try{
  const id=await upload(file)
  if(!ed.isDestroyed)ed.chain().focus().insertContentAt(at,{type:'picture',attrs:{id}}).run()
 }catch(e){alert(e.message)}finally{ed.off('transaction',track)}
}
export const Picture=Node.create({
 name:'picture',group:'block',atom:true,draggable:false,
 addAttributes:()=>({id:{default:''},caption:{default:''},width:{default:100},align:{default:'center'}}),
 parseHTML:()=>[{tag:'figure[data-picture]',getAttrs:e=>valid(e.dataset.picture)?{id:e.dataset.picture,caption:e.dataset.caption||'',width:Number(e.dataset.width)||85,align:e.dataset.align}:false}],
 renderHTML:({node})=>['figure',{'data-picture':node.attrs.id,'data-caption':node.attrs.caption,'data-width':node.attrs.width,'data-align':node.attrs.align},['img',{src:url(node.attrs.id),alt:'图片'}]],
 addNodeView(){return photoView}
})
export function imagePanel(ed,replace){
 const dialog=make('dialog'),tabs=make('div'),file=make('button'),form=make('form'),input=make('input'),submit=make('button'),msg=make('small')
 dialog.className='imagePanel';tabs.className='imageTabs'
 const close=()=>dialog.close()
 const tab=(label,fn)=>{const b=make('button');b.textContent=label;b.onclick=fn;tabs.append(b);return b}
 const uploadTab=tab('上传',()=>mode(false)),webTab=tab('链接',()=>mode(true))
 tab('×',close).ariaLabel='关闭'
 function mode(web){
  file.hidden=web;form.hidden=!web
  uploadTab.classList.toggle('active',!web);webTab.classList.toggle('active',web)
  if(web)input.focus()
 }
 function accept(f){if(!ed.isDestroyed)(replace?replace(f):embed(ed,f));close()}
 file.textContent='上传文件';file.onclick=()=>chooseImage(accept)
 input.type='url';input.required=true;input.placeholder='粘贴 HTTPS 图片地址'
 submit.textContent='插入图片';form.append(input,submit)
 form.onsubmit=async e=>{
  e.preventDefault();submit.disabled=true
  try{
   const src=new URL(input.value)
   if(src.protocol!=='https:')throw Error()
   const r=await fetch(src,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
   if(!r.ok||!r.headers.get('Content-Type')?.startsWith('image/')||Number(r.headers.get('Content-Length'))>20000000)throw Error()
   const blob=await r.blob()
   if(dialog.open)accept(blob)
  }catch{msg.textContent='无法读取该图片。请检查地址或跨域权限，也可以直接上传文件。'}
  finally{submit.disabled=false}
 }
 dialog.append(tabs,file,form,msg);document.body.append(dialog)
 dialog.onclose=()=>dialog.remove();dialog.onclick=e=>{if(e.target===dialog)close()}
 mode(false);dialog.showModal()
}
function viewer(src){
 const d=make('dialog'),img=make('img'),exit=make('button')
 d.className='photoView';img.src=src;exit.textContent='×';exit.ariaLabel='关闭'
 d.append(img,exit);document.body.append(d)
 img.onclick=()=>d.classList.toggle('zoomed')
 d.onclick=e=>{if(e.target!==img)d.close()};d.onclose=()=>d.remove();d.showModal()
}
function photoView({node,editor,getPos}){
 const dom=make('figure'),img=make('img'),bar=make('div'),frame=make('div'),caption=make('input')
 dom.className='photo';frame.className='picFrame';bar.className='picBar';dom.contentEditable='false'
 img.draggable=false;img.alt='正文图片';caption.placeholder='添加图片说明…';caption.maxLength=500
 caption.className='picCaption'
 let menu,drag
 const outside=e=>{if(!menu?.contains(e.target))close()}
 const close=()=>{document.removeEventListener('pointerdown',outside,true);menu?.remove();menu=null;dom.classList.remove('chosenPhoto')}
 function draw(){
  const {id,align,width}=node.attrs
  if(img.getAttribute('src')!==url(id))img.src=url(id)
  dom.dataset.align=align;dom.style.width=clamp(Number(width)||100,10,100)+'%'
  if(document.activeElement!==caption){caption.value=node.attrs.caption||'';caption.hidden=!caption.value}
  for(const b of bar.querySelectorAll('[data-key]'))b.classList.toggle('active',b.dataset.key===align)
 }
 function patch(attrs){
  if(editor.isDestroyed)return
  const pos=getPos();if(pos==null)return
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,null,{...node.attrs,...attrs}))
 }
 caption.oninput=()=>patch({caption:caption.value})
 caption.onblur=()=>caption.hidden=!caption.value
 caption.onkeydown=e=>{if(!e.isComposing&&['Enter','Escape'].includes(e.key)){e.preventDefault();caption.blur();editor.view.focus()}}
 function editCaption(){caption.hidden=false;caption.focus()}
 function replace(){
  imagePanel(editor,async f=>{
   try{const id=await upload(f);if(dom.isConnected)patch({id})}catch(e){alert(e.message)}
  })
 }
 function download(){
  const a=make('a');a.href=img.src;a.download='image';a.click()
 }
 async function copy(){
  try{
   if(!navigator.clipboard?.write)throw Error()
   const canvas=make('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight
   canvas.getContext('2d').drawImage(img,0,0)
   await navigator.clipboard.write([new ClipboardItem({'image/png':new Promise(r=>canvas.toBlob(r))})])
  }catch{viewer(img.src);alert('当前浏览器未开放图片剪贴板，请在大图上右键或长按拷贝。')}
 }
 function popup(x,y){
  close();dom.classList.add('chosenPhoto')
  const panel=menu=make('section'),search=make('input')
  panel.className='picMenu';search.placeholder='搜索操作…';panel.append(search)
  for(const [label,icon,fn] of [
   ['放大查看',Maximize2,()=>viewer(img.src)],['替换',RefreshCw,replace],['拷贝图片',Copy,copy],['下载',Download,download],['添加或编辑图注',Captions,editCaption],
   ['左对齐',AlignLeft,()=>patch({align:'left'})],['居中对齐',AlignCenter,()=>patch({align:'center'})],['右对齐',AlignRight,()=>patch({align:'right'})],
   ['恢复满宽',Expand,()=>patch({width:100})],
   ['创建副本',CopyPlus,()=>editor.commands.insertContentAt(getPos()+node.nodeSize,node.toJSON())],
   ['删除图片',Trash2,()=>editor.commands.deleteRange({from:getPos(),to:getPos()+node.nodeSize})]
  ]){
   const b=make('button');b.append(createElement(icon),label);b.onclick=()=>{close();fn()};panel.append(b)
  }
  search.oninput=()=>{for(const b of panel.querySelectorAll('button'))b.hidden=!b.textContent.includes(search.value.trim())}
  document.addEventListener('pointerdown',outside,true)
  panel.onfocusout=e=>{if(e.relatedTarget&&!panel.contains(e.relatedTarget))close()}
  panel.onmousedown=e=>{if(e.target!==search)e.preventDefault()}
  panel.onkeydown=e=>{if(e.key==='Escape')close();if(e.key==='Enter'&&!e.isComposing)panel.querySelector('button:not([hidden])')?.click()}
  document.body.append(panel)
  panel.style.left=Math.max(6,Math.min(innerWidth-panel.offsetWidth-8,x))+'px'
  panel.style.top=Math.max(6,Math.min(innerHeight-panel.offsetHeight-8,y))+'px'
  search.focus({preventScroll:true})
 }
 frame.oncontextmenu=e=>{e.stopPropagation();e.preventDefault();popup(e.clientX,e.clientY)}
 img.ondblclick=()=>viewer(img.src)
 img.onclick=()=>{dom.classList.toggle('showPhoto')}
 for(const [icon,key,label,action] of [
  [AlignLeft,'left','居左'],[AlignCenter,'center','居中'],[AlignRight,'right','居右'],
  [Maximize2,null,'放大查看',()=>viewer(img.src)],[Captions,null,'图注',editCaption],
  [Ellipsis,null,'图片操作',e=>popup(e.clientX,e.clientY)]
 ]){
  const b=make('button');b.title=b.ariaLabel=label;b.append(createElement(icon))
  if(key)b.dataset.key=key
  b.onclick=action||(()=>patch({align:key}));bar.append(b)
 }
 frame.append(img,bar)
 for(const side of [-1,1]){
  const h=make('button');h.className='resizeEdge '+(side<0?'west':'east')
  h.title=h.ariaLabel=side<0?'从左侧调整宽度':'从右侧调整宽度'
  h.onpointerdown=e=>{
   if(e.button!==0)return
   e.preventDefault();e.stopPropagation();h.setPointerCapture(e.pointerId)
   drag={x:e.clientX,width:dom.getBoundingClientRect().width,base:dom.parentElement.clientWidth}
   dom.dataset.size=dom.style.width;dom.classList.add('resizing')
  }
  h.onpointermove=e=>{
   if(!drag||!h.hasPointerCapture(e.pointerId))return
   const delta=(e.clientX-drag.x)*side*(node.attrs.align==='center'?2:1)
   const percent=Math.round(clamp(100*(drag.width+delta)/drag.base,10,100))
   dom.style.width=percent+'%';dom.dataset.size=percent+'%'
  }
  h.onpointerup=()=>{if(drag)patch({width:parseInt(dom.style.width)});drag=null;dom.classList.remove('resizing')}
  h.onlostpointercapture=()=>{drag=null;dom.classList.remove('resizing');draw()}
  h.ondblclick=()=>patch({width:100})
  h.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();patch({width:clamp(node.attrs.width+side*(e.key==='ArrowRight'?5:-5),10,100)})}}
  frame.append(h)
 }
 dom.append(frame,caption);draw()
 const layout=new ResizeObserver(()=>{
  const parent=dom.parentElement
  if(!parent)return
  const css=getComputedStyle(parent)
  caption.style.setProperty('--captionWidth',parent.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight)+'px')
 })
 layout.observe(dom)
 return {dom,destroy(){layout.disconnect();close()},stopEvent:e=>e.type!=='drop',ignoreMutation:()=>true,update(next){if(next.type!==node.type)return false;node=next;draw();return true}}
}

export function mediaProps(getEditor){
 return {
  handlePaste(view,event){
   const file=Array.from(event.clipboardData?.files||[]).find(f=>f.type.startsWith('image/'))
   if(!file)return false
   event.preventDefault();embed(getEditor(),file);return true
  },
  handleDrop(view,event){
   const file=Array.from(event.dataTransfer?.files||[]).find(f=>f.type.startsWith('image/'))
   if(!file)return false
   event.preventDefault()
   embed(getEditor(),file,view.posAtCoords({left:event.clientX,top:event.clientY})?.pos)
   return true
  },
  transformPastedHTML(html){
   const box=make('template');box.innerHTML=html
   box.content.querySelectorAll('script,style,iframe,object,embed,meta,link').forEach(n=>n.remove())
   for(const n of box.content.querySelectorAll('*')){
    for(const a of [...n.attributes])if(/^on/i.test(a.name)||['class','id','srcset','src'].includes(a.name))n.removeAttribute(a.name)
    const style=n.style
    if(style){const {fontWeight,fontStyle,textDecoration}=style;n.removeAttribute('style')
     if(fontWeight==='bold'||Number(fontWeight)>=600)n.style.fontWeight='bold'
     if(fontStyle==='italic')n.style.fontStyle='italic'
     if(textDecoration?.includes('underline'))n.style.textDecoration='underline'
    }
   }
   return box.innerHTML
  }
 }
}
export function coverControls(current,refresh){
 const frame=$('#banner'),img=$('#bannerImg')
 let anchor
 $('#uploadCover').onclick=()=>{
  const p=current()
  chooseImage(async file=>{
   try{
    const id=await upload(file)
    if(p!==current())return
    Object.assign(p,{banner:id,cover:true,bx:50,by:50});refresh()
   }catch(e){alert(e.message)}
  })
 }
 const template=$('#land').cloneNode(true)
 const presets=[
  ['晨雾',null],
  ['落日余晖','f5a181 ffe1ae f8cc91 d69576 a35956 6e4656 402f46',520,120],
  ['蓝调时刻','34497b afbbdf ffc9b0 8187b1 515d88 34436c 172846',980,77],
  ['松林初雪','bbd3e3 f6f9fa d3e4ed c1d1d8 94afb9 627f91 374e5d',640,106],
  ['山间暮色','553f73 e9a2ab fedc9e b77991 795978 493d62 252744',785,62],
  ['春山','9ecab7 f6edcb f7dfa8 b3c796 809c77 517962 254f47',465,88]
 ]
 presets.push(...scenes)
 const photoStart=presets.length
 for(let i=1;i<=100;i++)presets.push(['版画封面 '+String(i).padStart(2,'0')])
 const photoUrl=(index,thumb)=>'/covers/'+(thumb?'thumb-':'cover-')+String(index-photoStart+1).padStart(2,'0')+'.jpg'
 function artwork(index,thumb=false){
  if(index>=photoStart){
   const photo=make('img')
   photo.src=photoUrl(index,thumb);photo.alt=presets[index][0];photo.loading='lazy';photo.decoding='async';photo.draggable=false
   return photo
  }
  if(index>=6)return illustrate(index-6,thumb)
  const svg=template.cloneNode(true)
  const [,palette,x,y]=presets[index]
  if(thumb){
   svg.removeAttribute('id')
   svg.querySelector('linearGradient').id='coverSky'+index
   svg.querySelector('path').setAttribute('fill','url(#coverSky'+index+')')
   svg.querySelector('filter')?.remove();svg.querySelector('[filter]')?.remove()
  }
  if(palette){
   const colors=palette.split(' ')
   svg.querySelectorAll('stop').forEach((s,i)=>s.setAttribute('stop-color','#'+colors[i]))
   const sun=svg.querySelector('circle')
   sun.setAttribute('cx',x);sun.setAttribute('cy',y);sun.setAttribute('r',index%2?50:30)
   svg.querySelectorAll('path[fill^="#"]').forEach((p,i)=>{
    p.setAttribute('fill','#'+colors[3+i])
    const flip=index%2===1
    p.setAttribute('transform','translate('+(flip?1400:0)+' '+(i-2)*index*2+') scale('+(flip?-1:1)+' 1.08)')
   })
   svg.querySelector('path[stroke]').setAttribute('transform','translate('+(index%2?215:-155)+' 0)')
  }
  return svg
 }
 $('#gallery').onclick=$('#replaceCover').onclick=()=>{
  const p=current(),dialog=document.createElement('dialog'),grid=document.createElement('div')
  dialog.className='coverGallery'
  const upload=document.createElement('button')
  upload.textContent='上传自定义封面'
  upload.onclick=()=>{dialog.close();$('#uploadCover').click()}
  dialog.append('封面图库',grid,upload)
  const pager=document.createElement('footer'),prev=make('button'),next=make('button'),status=make('span')
  prev.textContent='上一页';next.textContent='下一页'
  dialog.insertBefore(pager,upload);pager.append(prev,status,next)
  const pageSize=6,totalPages=Math.ceil(presets.length/pageSize)
  let page=presets[p.preset]?Math.floor(p.preset/pageSize):0
  function render(){
   grid.replaceChildren()
   prev.disabled=page===0;next.disabled=page+1>=totalPages
   status.textContent=(page+1)+' / '+totalPages+' · '+presets.length+' 款'
   presets.forEach(([name],index)=>{
   if(Math.floor(index/pageSize)!==page)return
   const b=document.createElement('button')
   b.append(artwork(index,true),name)
   b.setAttribute('aria-pressed',String(p.cover&&!valid(p.banner)&&(p.preset??0)===index))
   b.onclick=()=>{
    dialog.close()
    if(p!==current())return
    delete p.banner;p.preset=index;p.cover=true;p.bx=50;p.by=50;refresh()
   }
   grid.append(b)
   })
  }
  prev.onclick=()=>{page--;render()};next.onclick=()=>{page++;render()};render()
  dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
  dialog.onclose=()=>dialog.remove()
  document.body.append(dialog);dialog.showModal()
 }
 $('#moveCover').onclick=()=>{frame.classList.toggle('adjust');$('#moveCover').textContent=frame.classList.contains('adjust')?'完成':'调整位置'}
 function position(){
  const p=current()
  img.style.objectPosition=(p.bx??50)+'% '+(p.by??50)+'%'
 }
 img.onpointerdown=e=>{
  if(!frame.classList.contains('adjust'))return
  const p=current();anchor=[e.clientX,e.clientY,p.bx??50,p.by??50];img.setPointerCapture(e.pointerId)
 }
 img.onpointermove=e=>{
  if(!anchor)return
  const p=current(),scale=Math.max(img.width/img.naturalWidth,img.height/img.naturalHeight)
  const dx=img.naturalWidth*scale-img.width,dy=img.naturalHeight*scale-img.height
  if(dx>1)p.bx=clamp(anchor[2]-(e.clientX-anchor[0])*100/dx,0,100)
  if(dy>1)p.by=clamp(anchor[3]-(e.clientY-anchor[1])*100/dy,0,100)
  position()
 }
 img.onlostpointercapture=()=>{if(anchor){anchor=null;refresh()}}
 return ()=>{
  const p=current()
  frame.hidden=!p.cover;frame.classList.remove('adjust');$('#moveCover').textContent='调整位置'
  const custom=valid(p.banner)
  const index=Number.isInteger(p.preset)&&presets[p.preset]?p.preset:0
  const photo=!custom&&index>=photoStart
  if(!custom&&!photo&&$('#land').dataset.preset!==String(index)){
   const svg=artwork(index);svg.dataset.preset=index;$('#land').replaceWith(svg)
  }
  img.hidden=!custom&&!photo;$('#moveCover').hidden=!custom&&!photo;$('#land').style.display=custom||photo?'none':'block'
  if(custom||photo){img.src=custom?url(p.banner):photoUrl(index);position()}else img.removeAttribute('src')
 }
}
