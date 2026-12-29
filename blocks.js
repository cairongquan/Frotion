import {Node} from '@tiptap/core'
import {Fragment} from '@tiptap/pm/model'
import {Decoration,DecorationSet} from '@tiptap/pm/view'
import {Plugin,PluginKey,TextSelection} from '@tiptap/pm/state'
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
 // ProseMirror reconciles node classes; keep highlighting in view state, never in the document.
 const key=new PluginKey('marquee')
 ed.registerPlugin(new Plugin({
  key,
  state:{
   init:()=>DecorationSet.empty,
   apply(tr,old){
    const range=tr.getMeta(key)
    if(!range)return tr.docChanged?DecorationSet.empty:old
    if(range.low<0)return DecorationSet.empty
    const marks=[]
    tr.doc.forEach((node,pos,i)=>{
     if(i>=range.low&&i<=range.high)marks.push(Decoration.node(pos,pos+node.nodeSize,{class:'picked'}))
    })
    return DecorationSet.create(tr.doc,marks)
   }
  },
  props:{decorations:state=>key.getState(state)}
 }))
 function mark(){
  if(!ed.isDestroyed)ed.view.dispatch(ed.state.tr.setMeta(key,{low,high}).setMeta('addToHistory',false))
 }
 function clear(){
  if(low>=0){low=high=-1;mark()}
  bar.hidden=box.hidden=true;low=high=-1
 }
 function draw(){
  const nodes=root.children
  mark()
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
 let frame=0
 function stop(){
  const id=drag?.id
  drag=null;cancelAnimationFrame(frame);frame=0
  area.classList.remove('selecting')
  if(id!=null&&area.hasPointerCapture(id))area.releasePointerCapture(id)
  box.hidden=true
 }
 function paint(scroll){
  const d=drag
  if(!d?.started)return
  const view=area.getBoundingClientRect()
  if(scroll){
   const edge=38
   const speed=Math.max(-20,Math.min(20,Math.min(0,d.y-view.top-edge)+Math.max(0,d.y-view.bottom+edge)))
   const before=area.scrollTop
   if(speed)area.scrollTop+=speed*.45
   if(area.scrollTop!==before)schedule()
  }
  const startY=d.startY-area.scrollTop
  const left=Math.max(view.left,Math.min(d.startX,d.x)),right=Math.min(view.right,Math.max(d.startX,d.x))
  const top=Math.min(startY,d.y),bottom=Math.max(startY,d.y)
  const visibleTop=Math.max(top,view.top)
  box.hidden=false
  Object.assign(box.style,{top:visibleTop+'px',left:left+'px',width:(right-left)+'px',
   height:Math.max(0,Math.min(bottom,view.bottom)-visibleTop)+'px'})
  let first=-1,last=-1
  for(const [i,r] of d.rects.entries()){
   if(r.bottom<top+area.scrollTop||r.top>bottom+area.scrollTop||r.left>right||r.right<left)continue
   if(first<0)first=i
   last=i
  }
  if(low!==first||high!==last){low=first;high=last;draw()}
 }
 function schedule(){
  if(!frame)frame=requestAnimationFrame(()=>{frame=0;paint(true)})
 }
 on(document,'pointerdown',e=>{
  if(bar.contains(e.target)||drag)return
  clear()
  if(area.hidden||!area.contains(e.target)||e.button!==0||e.pointerType==='touch'||!e.isPrimary||
     e.target.closest('button,input,textarea,select,section,a,video,audio,iframe,#banner,#attachments,#backlinks'))return
  const view=area.getBoundingClientRect()
  if(e.clientX>=view.left+area.clientWidth)return
  // Keep native selection in text and embedded controls. Alt explicitly opts into block selection.
  if(!e.altKey&&root.contains(e.target)&&e.target!==root)return
  if(!e.altKey&&e.target===root&&e.clientY<(root.lastElementChild?.getBoundingClientRect().bottom||0))return
  if(e.target!==root)e.preventDefault()
  drag={id:e.pointerId,startX:e.clientX,startY:e.clientY+area.scrollTop}
 },true)
 on(document,'pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return
  drag.x=e.clientX;drag.y=e.clientY
  if(!drag.started){
   if(Math.hypot(drag.x-drag.startX,drag.y+area.scrollTop-drag.startY)<4)return
   drag.started=true
   area.setPointerCapture(e.pointerId)
   area.classList.add('selecting')
   ed.view.dom.blur();window.getSelection()?.removeAllRanges()
   drag.rects=Array.from(root.children,n=>{
    const r=n.getBoundingClientRect()
    return {top:r.top+area.scrollTop,bottom:r.bottom+area.scrollTop,left:r.left,right:r.right}
   })
  }
  schedule()
 },true)
 on(document,'pointerup',e=>{
  if(drag?.id!==e.pointerId)return
  if(!drag.started){stop();return}
  drag.x=e.clientX;drag.y=e.clientY;paint(false);stop();draw()
 },true)
 const cancel=()=>{stop();clear()}
 on(document,'pointercancel',e=>{if(drag?.id===e.pointerId)cancel()})
 on(area,'lostpointercapture',e=>{if(drag?.id===e.pointerId)cancel()})
 on(window,'blur',()=>{if(drag)cancel()})
 on(area,'scroll',()=>{if(drag?.started)schedule()})
 on(document,'keydown',e=>{
  if(e.key==='Escape'&&drag)return cancel()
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
 return cancel
}
