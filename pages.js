import {Node} from '@tiptap/core'
import {createElement,ChevronRight,Plus} from 'lucide'
export function uid(){return Array.from(crypto.getRandomValues(new Uint8Array(12)),n=>n.toString(16).padStart(2,'0')).join('')}
export function normalize(pages,copy=false){
 const ids=new Map(),used=new Set(),batches=new Map()
 for(const [i,p] of pages.entries()){
  const old=p.id||'legacy-'+i
  p.id=copy||used.has(old)||typeof old!=='string'?uid():old
  ids.set(old,p.id);used.add(p.id)
 }
 function remap(n){
  if(n.type==='pageLink')n.attrs.target=ids.get(n.attrs.target)||n.attrs.target
  n.content?.forEach(remap)
 }
 const map=new Map(pages.map(p=>[p.id,p]))
 for(const p of pages){
  p.parent=ids.get(p.parent)||null
  if(copy){
   remap(p.doc)
   if(p.trash){if(!batches.has(p.trash))batches.set(p.trash,uid());p.trash=batches.get(p.trash)}
  }
 }
 for(const p of pages){
  const seen=new Set([p.id])
  for(let a=map.get(p.parent);a;a=map.get(a.parent)){
   if(seen.has(a.id)){p.parent=null;break}
   seen.add(a.id)
  }
 }
}
export function pageLink(pages,go){
 return Node.create({
  name:'pageLink',group:'inline',inline:true,atom:true,selectable:false,
  addAttributes:()=>({target:{default:''}}),
  parseHTML:()=>[{tag:'span[data-page]',getAttrs:e=>({target:e.dataset.page})}],
  renderHTML({node}){return ['span',{'data-page':node.attrs.target},this.options.label(node.attrs.target)]},
  addOptions(){return {label:id=>'↗ '+(pages().find(p=>p.id===id)?.title||'无标题')}},
  renderText({node}){return this.options.label(node.attrs.target)},
  addNodeView(){return ({node})=>{
   const dom=document.createElement('span')
   dom.className='pageRef';dom.contentEditable='false';dom.tabIndex=0;dom.setAttribute('role','link')
   dom.textContent=this.options.label(node.attrs.target)
   dom.onmousedown=e=>e.preventDefault()
   dom.onclick=()=>{const p=pages().find(p=>p.id===node.attrs.target);if(p)go(p)}
   dom.onkeydown=e=>{if(e.key==='Enter')dom.click()}
   return {dom,stopEvent:()=>true}
  }}
 })
}
const closed=new Set()
export function expand(p){closed.delete(p.id)}
export function tree({pages,active,query,button,redraw,add,change}){
 const nav=document.querySelector('nav'),children=new Map()
 let drag
 for(const p of pages){
  if(!children.has(p.parent))children.set(p.parent,[])
  children.get(p.parent).push(p)
 }
 function heading(text){
  const h=document.createElement('small');h.textContent=text;nav.append(h);return h
 }
 function move(to,before){
  if(!drag||drag===to)return
  const parent=before?to.parent:to?.id||null
  for(let a=pages.find(p=>p.id===parent);a;a=pages.find(p=>p.id===a.parent))if(a===drag)return
  drag.parent=parent
  pages.splice(pages.indexOf(drag),1);pages.splice(before?pages.indexOf(to):pages.length,0,drag)
  if(to)expand(to)
  drag=null;redraw();change()
 }
 function drop(target,p){
  target.ondragover=e=>{
   if(!drag)return
   e.preventDefault();const r=target.getBoundingClientRect()
   target.dataset.drop=p&&e.clientY-r.top<7?'before':'in'
  }
  target.ondragleave=e=>{if(!target.contains(e.relatedTarget))delete target.dataset.drop}
  target.ondrop=e=>{e.preventDefault();const before=target.dataset.drop==='before';delete target.dataset.drop;move(p,before)}
 }
 function branch(p,depth,flat){
  const row=document.createElement('div'),b=button(p)
  row.className='treeRow';row.style.paddingLeft=Math.min(depth,8)*15+'px'
  row.classList.toggle('active',active===p)
  row.draggable=true;row.ondragstart=e=>{drag=p;e.dataTransfer.setData('text/plain',p.title);e.dataTransfer.effectAllowed='move'}
  row.ondragend=()=>{drag=null;nav.querySelectorAll('[data-drop]').forEach(n=>delete n.dataset.drop)}
  drop(row,p)
  const kids=children.get(p.id)
  function tool(icon,title,click){
   const a=document.createElement('button');a.title=title;a.ariaLabel=title;a.className='treeTool'
   a.append(createElement(icon));a.onclick=click;return a
  }
  const arrow=tool(ChevronRight,closed.has(p.id)?'展开':'折叠',()=>{
   if(closed.has(p.id))expand(p);else closed.add(p.id)
   redraw()
  })
  arrow.classList.toggle('expanded',!closed.has(p.id))
  if(!kids||flat)arrow.style.visibility='hidden'
  b.className='pageEntry'
  row.append(arrow,b,tool(Plus,'添加子页面',()=>add(p)))
  nav.append(row)
  if(!flat&&!closed.has(p.id))kids?.forEach(k=>branch(k,depth+1,false))
 }
 if(query){
  heading('搜索结果');pages.filter(p=>(p.title||'无标题').toLowerCase().includes(query)).forEach(p=>branch(p,0,true))
  if(!nav.querySelector('.pageEntry'))heading('没有匹配的页面')
 }else{
  if(pages.some(p=>p.star)){heading('最爱');pages.filter(p=>p.star).forEach(p=>branch(p,0,true))}
  const h=heading('我的页面');h.title='拖到这里移至顶层';drop(h,null)
  children.get(null)?.forEach(p=>branch(p,0,false))
 }
}
