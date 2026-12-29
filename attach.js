import {Node} from '@tiptap/core'
import {createElement,Paperclip,Download,Trash2,File,FileText,FileImage,FileAudio,FileVideo,FileArchive,FileCode,FileSpreadsheet,Presentation} from 'lucide'
const $=s=>document.querySelector(s),make=t=>document.createElement(t)
export const validAttach=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
let ctx=null
export function initAttachments(c){ctx=c}
const list=()=>{const p=ctx.page();if(!Array.isArray(p.attachments))p.attachments=[];return p.attachments}
const visible=()=>list().filter(a=>!a.kind)
export function attachIndex(aid){const i=visible().findIndex(a=>a.id===aid);return i<0?null:i+1}
export function attachLabel(el,aid){const items=(ctx?.page()?.attachments||[]).filter(a=>!a.kind);const i=items.findIndex(a=>a.id===aid);if(i<0){el.textContent='[失效]';el.classList.add('missing');el.title='附件已删除';return}const name=items[i].name||'未命名文件';el.textContent='['+(i+1)+'] '+name;el.classList.remove('missing');el.title=name+'，点击定位附件'}
export const fmtSize=n=>{if(n<1024)return n+' B';const u=['KB','MB','GB','TB'];let i=-1;do{n/=1024;i++}while(n>=1024&&i<3);return n.toFixed(n>=100?0:1)+' '+u[i]}
function iconFor(name,mime=''){
 const ext=(name.split('.').pop()||'').toLowerCase()
 if(['pdf'].includes(ext)||mime==='application/pdf')return FileText
 if(['doc','docx','odt','rtf','txt','md','pages'].includes(ext)||mime.startsWith('text/'))return FileText
 if(['xls','xlsx','csv','ods','numbers'].includes(ext))return FileSpreadsheet
 if(['ppt','pptx','odp','key'].includes(ext))return Presentation
 if(['zip','rar','7z','tar','gz','bz2','xz','dmg','iso'].includes(ext))return FileArchive
 if(['png','jpg','jpeg','gif','webp','svg','bmp','heic','avif','tif','tiff'].includes(ext)||mime.startsWith('image/'))return FileImage
 if(['mp3','wav','flac','aac','ogg','m4a'].includes(ext)||mime.startsWith('audio/'))return FileAudio
 if(['mp4','mov','mkv','webm','avi','m4v'].includes(ext)||mime.startsWith('video/'))return FileVideo
 if(['js','ts','py','java','c','cpp','h','css','html','json','sh','go','rs','php','rb','swift','kt'].includes(ext))return FileCode
 return File
}
export function uploadAttachmentFile(file,onProgress){
 return new Promise((resolve,reject)=>{
  const xhr=new XMLHttpRequest()
  xhr.open('POST','/attachments?name='+encodeURIComponent(file.name))
  xhr.setRequestHeader('X-Folio-Format','2')
  xhr.setRequestHeader('Content-Type',file.type||'application/octet-stream')
  xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress?.(e.loaded/e.total)}
  xhr.onload=()=>{try{if(xhr.status!==200)throw Error();resolve(JSON.parse(xhr.responseText))}catch{reject(Error('附件上传失败：'+file.name))}}
  xhr.onerror=()=>reject(Error('附件上传失败：'+file.name))
  xhr.send(file)
 })
}
export async function insertAttachments(ed,files,pos){
 if(!files?.length||ed.isDestroyed)return
 let at=pos??ed.state.selection.from
 const track=({transaction})=>{at=transaction.mapping.map(at)}
 ed.on('transaction',track)
 const page=ctx.page()
 try{
  for(const file of files){
   const temp={id:'uploading-'+Math.random().toString(36).slice(2),name:file.name,size:file.size,mime:file.type||'',uploading:0}
   list().push(temp);renderAttachments()
   try{
    const meta=await uploadAttachmentFile(file,r=>{temp.uploading=r;renderAttachments()})
    const i=list().indexOf(temp);if(i<0)continue
    list()[i]={id:meta.id,name:meta.name,size:meta.size,mime:meta.mime}
    if(page===ctx.page()&&!ed.isDestroyed){
     ed.chain().focus().insertContentAt(at,{type:'attachRef',attrs:{aid:meta.id}}).run();at++
    }
   }catch(e){
    const i=list().indexOf(temp);if(i>=0)list().splice(i,1)
    alert(e.message)
   }
   renderAttachments();ctx.change()
  }
 }finally{ed.off('transaction',track);renderAttachments()}
}
export function registerAttachment(entry){list().push(entry);renderAttachments();ctx.change()}
export function replaceAttachment(temp,entry){
 const i=list().indexOf(temp)
 if(i>=0){if(entry)list()[i]=entry;else list().splice(i,1)}
 renderAttachments();ctx.change()
}
export function chooseAttachments(ed){
 const f=make('input');f.type='file';f.multiple=true
 f.onchange=()=>insertAttachments(ed,[...f.files]);f.click()
}
export const AttachRef=Node.create({
 name:'attachRef',group:'inline',inline:true,atom:true,selectable:true,
 addAttributes:()=>({aid:{default:''}}),
 parseHTML:()=>[{tag:'sup[data-attach]',getAttrs:e=>validAttach(e.dataset.attach)?{aid:e.dataset.attach}:false}],
 renderHTML:({node})=>['sup',{'data-attach':node.attrs.aid,class:'attachRef'},'[附件]'],
 addNodeView(){
  return ({node})=>{
   let current=node
   const dom=make('sup');dom.className='attachRef';dom.contentEditable='false'
   const draw=()=>attachLabel(dom,current.attrs.aid)
   dom.onclick=e=>{e.preventDefault();e.stopPropagation();focusAttachment(current.attrs.aid)}
   draw();dom.dataset.aid=current.attrs.aid
   return {dom,update(next){if(next.type!==current.type)return false;current=next;dom.dataset.aid=current.attrs.aid;draw();return true},stopEvent:()=>true,ignoreMutation:()=>true}
  }
 }
})
export function focusAttachment(aid){
 renderAttachments()
 const el=document.querySelector('#attachments [data-aid="'+aid+'"]')
 if(!el)return
 el.scrollIntoView({behavior:'smooth',block:'center'})
 el.classList.remove('flash');void el.offsetWidth;el.classList.add('flash')
}
// 正文删角标 -> 底部列表同步删。列表立即移除，服务端文件延迟删除：
// 宽限期内撤销/剪切粘贴把角标带回来，附件原位恢复；过期才真删文件。
const pending=new Map(),gone=new Set()
export function syncAttachments(ed,page,graceMs=60000){
 if(!ed||ed.isDestroyed||!page||!Array.isArray(page.attachments))return
 const refs=new Set()
 ed.state.doc.descendants(node=>{if(['attachRef','videoBlock','audioBlock','pdfBlock'].includes(node.type.name)&&validAttach(node.attrs.aid))refs.add(node.attrs.aid)})
 let changed=false
 for(const aid of refs){
  const p=pending.get(aid)
  if(p&&p.page===page&&!page.attachments.some(a=>a.id===aid)){
   clearTimeout(p.timer);pending.delete(aid)
   page.attachments.splice(Math.min(p.index,page.attachments.length),0,p.entry);changed=true
  }
 }
 for(let i=page.attachments.length-1;i>=0;i--){
  const a=page.attachments[i]
  if(!validAttach(a.id)||a.uploading!==undefined||refs.has(a.id))continue
  page.attachments.splice(i,1);changed=true
  if(gone.has(a.id)||pending.has(a.id))continue
  const timer=setTimeout(()=>{
   pending.delete(a.id)
   fetch('/attachments/'+a.id,{method:'DELETE',headers:{'X-Folio-Format':'2'}}).catch(()=>{})
  },graceMs)
  pending.set(a.id,{page,entry:a,index:i,timer})
 }
 if(changed&&typeof document!=='undefined'&&ctx?.page()===page)renderAttachments()
 return changed
}
function removeAttachment(a){
 if(!confirm('删除附件「'+a.name+'」？正文中的角标引用也会移除。'))return
 gone.add(a.id)
 const p=pending.get(a.id);if(p){clearTimeout(p.timer);pending.delete(a.id)}
 const ed=ctx.editor()
 if(ed&&!ed.isDestroyed){
  const ranges=[]
  ed.state.doc.descendants((node,pos)=>{if(node.type.name==='attachRef'&&node.attrs.aid===a.id)ranges.push([pos,pos+node.nodeSize])})
  let tr=ed.state.tr
  for(const [from,to] of ranges.reverse())tr=tr.delete(from,to)
  if(ranges.length)ed.view.dispatch(tr)
 }
 const i=list().indexOf(a);if(i>=0)list().splice(i,1)
 fetch('/attachments/'+a.id,{method:'DELETE',headers:{'X-Folio-Format':'2'}}).catch(()=>{})
 renderAttachments();ctx.change()
}
export function renderAttachments(){
 const box=$('#attachments');if(!box||!ctx)return
 const items=(ctx.page()?.attachments||[]).filter(a=>!a.kind)
 box.hidden=!items.length
 box.replaceChildren()
 if(!items.length)return
 const h=make('h3');h.append(createElement(Paperclip),'附件 · '+items.length);box.append(h)
 items.forEach((a,i)=>{
  const fname=a.name||'未命名文件'
  const row=make('div');row.className='attachRow';row.dataset.aid=a.id
  const icon=make('span');icon.className='attachIcon';icon.append(createElement(iconFor(fname,a.mime)))
  const dot=fname.lastIndexOf('.')
  const ext=dot>0?fname.slice(dot+1,dot+6).toUpperCase():''
  const main=make('span');main.className='attachMain'
  const name=make('span');name.className='attachName';name.textContent='['+(i+1)+'] '+fname;name.title=fname
  const meta=make('small');meta.textContent=a.uploading!==undefined?'上传中 '+Math.round((a.uploading||0)*100)+'%':fmtSize(a.size||0)+(ext?' · '+ext:'')
  main.append(name,meta)
  if(a.uploading!==undefined){
   row.append(icon,main)
   const bar=make('span');bar.className='attachProgress';bar.style.setProperty('--p',((a.uploading||0)*100)+'%');row.append(bar)
  }else{
   const link=make('a');link.className='attachLink';link.href='/attachments/'+a.id;link.download=fname
   link.title=link.ariaLabel='下载 '+fname
   const dl=make('span');dl.className='attachDl';dl.append(createElement(Download))
   link.append(icon,main,dl)
   const del=make('button');del.className='attachDel';del.title=del.ariaLabel='删除 '+fname;del.append(createElement(Trash2));del.onclick=()=>removeAttachment(a)
   row.append(link,del)
  }
  box.append(row)
 })
 // renumber inline citations
 document.querySelectorAll('.attachRef').forEach(el=>attachLabel(el,el.dataset.aid))
}
export function attachProps(getEditor){
 return {
  handlePaste(view,event){
   const files=[...(event.clipboardData?.files||[])].filter(f=>!f.type.startsWith('image/'))
   if(!files.length)return false
   event.preventDefault();insertAttachments(getEditor(),files);return true
  },
  handleDrop(view,event){
   const files=[...(event.dataTransfer?.files||[])]
   const nonImage=files.filter(f=>!f.type.startsWith('image/'))
   if(!nonImage.length&&files.length<=1)return false
   event.preventDefault()
   insertAttachments(getEditor(),files,view.posAtCoords({left:event.clientX,top:event.clientY})?.pos)
   return true
  }
 }
}
