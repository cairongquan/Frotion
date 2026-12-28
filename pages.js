import {glyph} from './picker.js'
import {FileText,ArrowUpRight} from 'lucide'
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
  if(n.type==='pageLink'||n.type==='pageJump')n.attrs.target=ids.get(n.attrs.target)||n.attrs.target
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
   const opening=closed.has(p.id),scroll=nav.scrollTop,focused=document.activeElement===arrow
   if(opening)expand(p);else closed.add(p.id)
   redraw()
   nav.scrollTop=scroll
   const owner=Array.from(nav.querySelectorAll('[aria-expanded]')).find(a=>a.parentElement.querySelector('.pageEntry')?.dataset.pageId===p.id)
   if(!owner)return
   if(focused)owner.focus({preventScroll:true})
   owner.classList.add('turning')
   if(opening){
    let next=owner.parentElement.nextElementSibling
    while(next?.classList.contains('treeRow')&&Number(next.dataset.depth)>depth){
     next.classList.add('revealed')
     next=next.nextElementSibling
    }
   }
  })
  arrow.classList.toggle('expanded',!closed.has(p.id))
  row.dataset.depth=depth
  if(!kids||flat)arrow.style.visibility='hidden'
  else arrow.setAttribute('aria-expanded',String(!closed.has(p.id)))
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
function pageLabel(p){
 const icon=document.createElement('i'),label=document.createElement('span')
 icon.append(p?.icon?glyph(p.icon):createElement(FileText))
 label.textContent=p?(p.title||'无标题'):'页面已移除'
 return [icon,label]
}
export function pageJump(pages,open){
 return Node.create({
  name:'pageJump',group:'block',atom:true,draggable:true,
  addAttributes:()=>({target:{default:''}}),
  parseHTML:()=>[{tag:'div[data-jump]',getAttrs:e=>({target:e.dataset.jump})}],
  renderHTML({node}){return ['div',{'data-jump':node.attrs.target},this.options.label(node)]},
  addOptions(){return {label:n=>pageLabel(pages().find(p=>p.id===n.attrs.target))[1].textContent}},
  renderText({node}){return this.options.label(node)},
  addNodeView(){return ({node})=>{
   const dom=document.createElement('div'),find=()=>pages().find(p=>p.id===node.attrs.target)
   const target=find()
   dom.className='pageJump';dom.contentEditable='false';dom.tabIndex=0;dom.setAttribute('role','link')
   dom.append(...pageLabel(target),createElement(ArrowUpRight))
   if(!target)dom.setAttribute('aria-disabled','true')
   dom.onmousedown=e=>e.preventDefault()
   dom.onclick=()=>{const p=find();if(p)open(p)}
   dom.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();dom.click()}}
   return {dom,stopEvent:()=>true}
  }}
 })
}
export function choosePage(editor,pages,current){
 const dialog=document.createElement('dialog'),input=document.createElement('input'),list=document.createElement('div')
 dialog.className='jumpPicker';input.placeholder='搜索要链接的页面…';input.type='search'
 dialog.append(input,list);document.body.append(dialog)
 const all=pages(),children=new Map(),collapsed=new Set()
 for(const page of all){
  if(!children.has(page.parent))children.set(page.parent,[])
  children.get(page.parent).push(page)
 }
 list.setAttribute('role','tree')
 function render(){
  const query=input.value.trim().toLowerCase(),matches=new Set(),visible=new Set()
  const byId=new Map(all.map(p=>[p.id,p]))
  for(const page of all){
   if(page===current||!(page.title||'无标题').toLowerCase().includes(query))continue
   matches.add(page)
   for(let a=page;a&&!visible.has(a);a=byId.get(a.parent))visible.add(a)
  }
  list.replaceChildren()
  function visit(p,depth){
   if(!visible.has(p))return
   const row=document.createElement('div'),toggle=document.createElement('button'),b=document.createElement('button')
   row.className='jumpRow';row.style.paddingLeft=depth*20+'px'
   row.setAttribute('role','treeitem');row.setAttribute('aria-level',depth+1)
   const kids=(children.get(p.id)||[]).filter(c=>visible.has(c)),open=!collapsed.has(p)
   toggle.className='treeToggle';toggle.append(createElement(ChevronRight))
   if(kids.length){
    row.setAttribute('aria-expanded',String(open))
    toggle.ariaLabel=open?'折叠':'展开'
    toggle.onclick=()=>{if(open)collapsed.add(p);else collapsed.delete(p);render()}
   }else toggle.style.visibility='hidden'
   b.className='jumpTarget';b.disabled=!matches.has(p);b.append(...pageLabel(p))
   if(p===current)b.append('（当前）')
   b.onclick=()=>{
    dialog.close()
    if(!editor.isDestroyed)editor.chain().focus().insertContent([{type:'pageJump',attrs:{target:p.id}},{type:'paragraph'}]).run()
   }
   row.append(toggle,b);list.append(row)
   if(open)for(const child of kids)visit(child,depth+1)
  }
  for(const p of all)if(!byId.has(p.parent))visit(p,0)
  if(!list.childElementCount)list.textContent=all.length>1?'没有匹配的页面':'请先新建另一个页面'
 }
 input.oninput=()=>{collapsed.clear();render()}
 dialog.onkeydown=e=>{
  if(e.isComposing)return
  const items=[...list.querySelectorAll('.jumpTarget:enabled')]
  if(e.key==='Enter'&&e.target===input){e.preventDefault();items[0]?.click()}
  if(['ArrowDown','ArrowUp'].includes(e.key)){
   e.preventDefault()
   const next=items.indexOf(e.target)+(e.key==='ArrowDown'?1:-1)
   ;(items[next]||input).focus()
  }
 }
 dialog.onclick=e=>{if(e.target===dialog)dialog.close()}
 dialog.onclose=()=>dialog.remove()
 render();dialog.showModal();input.focus()
}
