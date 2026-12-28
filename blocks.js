import {Node} from '@tiptap/core'
import {Fragment} from '@tiptap/pm/model'
import {TextSelection} from '@tiptap/pm/state'
export const Column=Node.create({name:'column',content:'block+',isolating:true,
 parseHTML:()=>[{tag:'div[data-column]'}],renderHTML:()=>['div',{'data-column':''},0]})
export const Split=Node.create({name:'split',group:'block',content:'column{2,4}',isolating:true,
 parseHTML:()=>[{tag:'div[data-split]'}],renderHTML:()=>['div',{'data-split':''},0]})
export function joinColumns(ed,i,j,left){
 const {doc,schema,tr}=ed.state
 const src=doc.child(i),dest=doc.child(j)
 const cols=n=>n.type===schema.nodes.split?n.content.content:[schema.nodes.column.create(null,n)]
 const a=cols(src),b=cols(dest)
 if(a.length+b.length>4)return
 const split=schema.nodes.split.createChecked(null,left?[...a,...b]:[...b,...a])
 const list=doc.content.content.flatMap((n,k)=>k===i?[]:[k===j?split:n])
 ed.view.dispatch(tr.replaceWith(0,doc.content.size,Fragment.fromArray(list)));ed.view.focus()
}
export function ungroup(ed,pos,node){
 const children=node.content.content.flatMap(c=>c.content.content)
 ed.view.dispatch(ed.state.tr.replaceWith(pos,pos+node.nodeSize,Fragment.fromArray(children)))
 ed.view.focus()
}
export function selection(ed,on){
 const root=ed.view.dom,area=document.querySelector('#scroll'),bar=document.querySelector('#batch'),box=document.querySelector('#marquee')
 let drag,low=-1,high=-1
 function clear(){
  root.querySelectorAll('.picked').forEach(n=>n.classList.remove('picked'))
  bar.hidden=box.hidden=true;low=high=-1
 }
 function draw(){
  const nodes=Array.from(root.children)
  nodes.forEach((n,i)=>n.classList.toggle('picked',i>=low&&i<=high))
  bar.hidden=low<0||!!drag
  if(!bar.hidden){
   bar.querySelector('span').textContent=(high-low+1)+' 个块'
   bar.querySelector('[data-do=up]').disabled=low===0
   bar.querySelector('[data-do=down]').disabled=high===nodes.length-1
  }
 }
 function run(cmd){
  if(low<0)return
  const {doc,tr,schema}=ed.state,list=doc.content.content.slice()
  const picked=list.slice(low,high+1)
  if(cmd==='copy')list.splice(high+1,0,...picked)
  else if(cmd==='delete')list.splice(low,picked.length)
  else if(cmd==='up'&&low>0)list.splice(high,0,list.splice(low-1,1)[0])
  else if(cmd==='down'&&high+1<list.length)list.splice(low,0,list.splice(high+1,1)[0])
  else return
  if(!list.length)list.push(schema.nodes.paragraph.create())
  clear();ed.view.dispatch(tr.replaceWith(0,doc.content.size,Fragment.fromArray(list)));ed.view.focus()
 }
 on(bar,'click',e=>{const cmd=e.target.closest('[data-do]')?.dataset.do;if(cmd)run(cmd)})
 on(document,'pointerdown',e=>{
  if(bar.contains(e.target))return
  clear()
  if(!area.contains(e.target)||e.button!==0||e.pointerType==='touch'||e.target.closest('button,input,textarea,section,#banner'))return
  const r=root.getBoundingClientRect()
  if(e.clientY<r.top-10||e.clientY>r.bottom||(!e.altKey&&e.clientX>=r.left&&e.clientX<=r.right))return
  if(e.clientX>=area.getBoundingClientRect().left+area.clientWidth)return
  e.preventDefault();ed.commands.blur();area.setPointerCapture(e.pointerId)
  drag={x:e.clientX,y:e.clientY}
 },true)
 on(area,'pointermove',e=>{
  if(!drag)return
  const x=Math.min(drag.x,e.clientX),y=Math.min(drag.y,e.clientY),bottom=Math.max(drag.y,e.clientY)
  box.hidden=false
  Object.assign(box.style,{top:y+'px',left:x+'px',width:Math.abs(e.clientX-drag.x)+'px',height:(bottom-y)+'px'})
  low=high=-1
  Array.from(root.children).forEach((n,i)=>{
   const r=n.getBoundingClientRect()
   if(r.top<=bottom&&r.bottom>=y){if(low<0)low=i;high=i}
  })
  draw()
 })
 on(area,'pointerup',()=>{if(drag){drag=null;box.hidden=true;draw()}})
 on(area,'pointercancel',()=>{drag=null;clear()})
 on(document,'keydown',e=>{
  if(low<0||e.isComposing||drag)return
  if(e.key==='Escape')return clear()
  const cmd=e.key==='Delete'||e.key==='Backspace'?'delete':(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'?'copy':e.altKey&&e.key==='ArrowUp'?'up':e.altKey&&e.key==='ArrowDown'?'down':null
  if(cmd){e.preventDefault();e.stopImmediatePropagation();run(cmd)}
  else clear()
 },true)
 on(root,'keydown',e=>{
  if(e.target.closest('input,select,.snippetTools')||e.isComposing||ed.view.composing||e.keyCode===229)return
  const {state}=ed,{$from,empty}=state.selection,mod=e.ctrlKey||e.metaKey
  if(mod&&e.key.toLowerCase()==='d'){
   e.preventDefault();e.stopImmediatePropagation()
   const idx=$from.index(0),n=state.doc.child(idx)
   ed.view.dispatch(state.tr.insert($from.posAtIndex(idx+1,0),n));return
  }
  if(mod&&e.altKey&&['0','1','2','3'].includes(e.key)){
   e.preventDefault();e.stopImmediatePropagation()
   if(e.key==='0')ed.commands.setParagraph()
   else ed.commands.setHeading({level:Number(e.key)})
  }
  if(e.key==='Enter'&&empty&&!e.shiftKey&&!mod&&!e.altKey&&$from.parent.isTextblock&&!$from.parent.content.size){
   for(const type of ['taskItem','listItem']){
    if(ed.isActive(type)&&ed.commands.liftListItem(type)){
     e.preventDefault();e.stopImmediatePropagation();return
    }
   }
  }
  if(e.key==='ArrowDown'&&empty&&$from.pos===state.doc.content.size-1&&$from.parent.type.name==='heading'){
   e.preventDefault()
   const tr=state.tr.insert(state.doc.content.size,state.schema.nodes.paragraph.create())
   ed.view.dispatch(tr.setSelection(TextSelection.atEnd(tr.doc)).scrollIntoView())
  }
 },true)
 return clear
}
