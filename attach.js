import {Node} from '@tiptap/core'
import {createElement,Paperclip,Download,Trash2,File,FileText,FileImage,FileAudio,FileVideo,FileArchive,FileCode,FileSpreadsheet,Presentation} from 'lucide'
const $=s=>document.querySelector(s),make=t=>document.createElement(t)
export const validAttach=id=>typeof id==='string'&&/^[a-f0-9]{32}$/.test(id)
let ctx=null
export function initAttachments(c){ctx=c}
const list=()=>{const p=ctx.page();if(!Array.isArray(p.attachments))p.attachments=[];return p.attachments}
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
// Progress is transient: do not persist placeholders while an autosave runs.
const uploading=new WeakMap()
export async function insertAttachments(ed,files){
 if(!files?.length||ed.isDestroyed)return
 const page=ctx.page()
 if(!uploading.has(page))uploading.set(page,[])
 const queue=uploading.get(page)
 const refresh=()=>{if(ctx.page()===page)renderAttachments()}
 for(const file of files){
  const temp={id:'uploading-'+Math.random().toString(36).slice(2),name:file.name,size:file.size,mime:file.type||'',uploading:0}
  queue.push(temp);refresh()
  try{
   const meta=await uploadAttachmentFile(file,r=>{temp.uploading=r;refresh()})
   if(!Array.isArray(page.attachments))page.attachments=[]
   page.attachments.push({id:meta.id,name:meta.name,size:meta.size,mime:meta.mime})
   ctx.change(page)
  }catch(e){alert(e.message)}
  finally{queue.splice(queue.indexOf(temp),1);refresh()}
 }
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
// Legacy documents can still contain citations. Preserve their JSON for round trips.
export const AttachRef=Node.create({
 name:'attachRef',group:'inline',inline:true,atom:true,selectable:false,
 addAttributes:()=>({aid:{default:''}}),
 renderHTML:({node})=>['span',{'data-attach':node.attrs.aid,hidden:'','aria-hidden':'true'}],
 renderText:()=>''
})
// Only embedded media follow block deletion and its undo grace period.
const pending=new Map(),gone=new Set()
export function syncAttachments(ed,page,graceMs=60000){
 if(!ed||ed.isDestroyed||!page||!Array.isArray(page.attachments))return
 const refs=new Set()
 ed.state.doc.descendants(node=>{if(['videoBlock','audioBlock','pdfBlock','recordBlock'].includes(node.type.name)&&validAttach(node.attrs.aid))refs.add(node.attrs.aid)})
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
  if(!['audio','video','pdf','record'].includes(a.kind)||!validAttach(a.id)||a.uploading!==undefined||refs.has(a.id))continue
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
 if(!confirm('删除附件「'+a.name+'」？'))return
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
 const items=(ctx.page()?.attachments||[]).filter(a=>!a.kind).concat(uploading.get(ctx.page())||[])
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
   insertAttachments(getEditor(),files)
   return true
  }
 }
}
