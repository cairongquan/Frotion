import {Node} from '@tiptap/core'
import {Bookmark,Globe,createElement} from 'lucide'
import {upload,url,valid} from './media.js'
const el=t=>document.createElement(t)
function web(value){
 try{
  const u=new URL(value)
  if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)return u
 }catch{}
}
export function renderWebLinks(box,doc){
 const links=[]
 function visit(node){
  if(node.type==='bookmark'){
   const u=web(node.attrs?.href)
   if(u)links.push({href:u.href,title:node.attrs.title||u.hostname})
  }else node.content?.forEach(visit)
 }
 if(doc)visit(doc)
 box.hidden=!links.length
 box.replaceChildren()
 if(!links.length)return
 const heading=el('h3')
 heading.textContent='Web 书签 · '+links.length
 box.append(heading)
 for(const {href,title} of links){
  const row=el('a'),icon=el('i'),name=el('span')
  row.className='backlinkRow'
  row.href=href;row.title=href;row.target='_blank';row.rel='noopener noreferrer'
  icon.append(createElement(Globe))
  name.textContent=title
  row.append(icon,name);box.append(row)
 }
}
export function insertBookmark(ed){
 ed.chain().focus().insertContent([{type:'bookmark'},{type:'paragraph'}]).run()
}
async function enrich(href){
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),10000)
 try{
  const r=await fetch('/preview',{method:'POST',headers:{'X-Folio-Format':'2'},body:href,signal:controller.signal})
  if(!r.ok)return {}
  const {title,description,photo,icon}=await r.json()
  let image=''
  if(photo){
   try{
    const bytes=Uint8Array.from(atob(photo.split(',')[1]),c=>c.charCodeAt(0))
    image=await upload(new Blob([bytes],{type:photo.slice(5,photo.indexOf(';'))}),640)
   }catch{}
  }
  let badge=''
  if(icon){
   try{
    const bytes=Uint8Array.from(atob(icon.split(',')[1]),c=>c.charCodeAt(0))
    badge=await upload(new Blob([bytes],{type:'image/png'}),48)
   }catch{}
  }
  return {title:title||new URL(href).hostname,description,image,badge}
 }catch{return {}}
 finally{clearTimeout(timer)}
}
export const BookmarkBlock=Node.create({
 name:'bookmark',group:'block',atom:true,draggable:true,
 addAttributes:()=>({href:{default:''},title:{default:''},description:{default:''},image:{default:''},badge:{default:''}}),
 parseHTML:()=>[{tag:'a[data-bookmark]',getAttrs:a=>({href:web(a.href)?.href||''})}],
 renderHTML({node}){return ['a',{'data-bookmark':'',href:web(node.attrs.href)?.href},node.attrs.title||node.attrs.href||'添加 Web 书签']},
 renderText:({node})=>node.attrs.href||'',
 addNodeView(){return ({node,editor,getPos})=>{
  const dom=el('div')
  dom.className='webBlock';dom.contentEditable='false'
  let dead=false,form
  function patch(attrs){
   if(dead||editor.isDestroyed)return
   const pos=getPos()
   if(pos!=null&&editor.state.doc.nodeAt(pos)===node)editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,null,{...node.attrs,...attrs}))
  }
  function outside(e){if(!form?.contains(e.target)&&!dom.contains(e.target))close()}
  function close(){
   form?.remove();form=null
   document.removeEventListener('pointerdown',outside,true)
   window.visualViewport?.removeEventListener('resize',place)
   window.visualViewport?.removeEventListener('scroll',place)
   window.removeEventListener('resize',place)
   document.removeEventListener('scroll',place,true)
  }
  function place(){
   if(!form)return
   const vp=window.visualViewport,low=(vp?.offsetTop||0)+6,high=low+(vp?.height||innerHeight)-12
   form.style.maxHeight=Math.max(80,high-low)+'px'
   const b=dom.getBoundingClientRect(),w=form.offsetWidth,h=form.offsetHeight
   form.style.left=Math.max(6,Math.min(innerWidth-w-6,b.left+(b.width-w)/2))+'px'
   form.style.top=Math.max(low,Math.min(high-h,b.bottom+h+2<=high?b.bottom+2:b.top-h-2))+'px'
  }
  function popup(){
   if(form){close();return}
   form=el('form');form.className='webForm'
   const input=el('input'),button=el('button'),note=el('small')
   input.placeholder='以 https://… 格式粘贴';input.inputMode='url';input.autocomplete='off';input.spellcheck=false
   button.textContent='创建书签';note.textContent='从链接创建可视化书签。'
   form.append(input,button,note);document.body.append(form)
   form.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close();dom.firstChild.focus()}}
   form.onsubmit=async e=>{
    e.preventDefault()
    const u=web(input.value.trim())
    if(!u){note.textContent='请输入完整的 http:// 或 https:// 地址';input.focus();return}
    const href=u.href
    close();patch({href})
    const info=await enrich(href)
    if(node.attrs.href===href&&info.title)patch(info)
   }
   document.addEventListener('pointerdown',outside,true)
   document.addEventListener('scroll',place,true);window.addEventListener('resize',place)
   window.visualViewport?.addEventListener('resize',place)
   window.visualViewport?.addEventListener('scroll',place)
   place();input.focus()
  }
  function render(){
   dom.replaceChildren()
   const a=node.attrs,u=web(a.href)
   if(!u){
    const b=el('button');b.className='webEmpty';b.append(createElement(Bookmark),'添加 Web 书签');b.onclick=popup;dom.append(b);return
   }
   const link=el('a'),body=el('div'),title=el('strong'),address=el('small')
   link.href=u.href;link.target='_blank';link.rel='noopener noreferrer';link.className='webCard'
   if(valid(a.image)){
    const photo=el('img');photo.alt='';photo.onerror=()=>photo.remove();photo.src=url(a.image);link.append(photo)
   }
   if(valid(a.badge)){
    const icon=el('img');icon.alt='';icon.width=icon.height=20;icon.onerror=()=>icon.remove();icon.src=url(a.badge);body.append(icon)
   }else if(a.description||a.image)body.append(createElement(Globe))
   title.textContent=a.title||u.hostname;address.textContent=u.href
   body.append(title)
   if(a.description){const text=el('span');text.textContent=a.description;body.append(text)}
   body.append(address);link.append(body);dom.append(link)
  }
  render()
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
   update(next){if(next.type!==node.type)return false;node=next;close();render();return true},
   destroy(){dead=true;close()}}
 }}
})
