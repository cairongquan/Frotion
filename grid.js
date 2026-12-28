import {Table,TableCell,TableHeader,TableRow,TableView} from '@tiptap/extension-table'
import {TableMap,CellSelection} from '@tiptap/pm/tables'
import {TextSelection} from '@tiptap/pm/state'
import {createElement,GripHorizontal,GripVertical,Plus,Ellipsis,MoveHorizontal,PanelTop,PanelLeft,ArrowUp,ArrowDown,ArrowLeft,ArrowRight,Trash2,Copy,Download,CornerDownLeft} from 'lucide'

const make=(tag,cls)=>{const n=document.createElement(tag);n.className=cls;return n}
const clamp=(x,a,b)=>Math.max(a,Math.min(x,b))
const header=c=>c.type.name==='tableHeader'
export function insertTable(ed){
 if(!ed.isActive('table'))ed.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:false}).run()
}
function grid({editor:ed,view,node,getPos}){
 const base=new TableView(node,82,view),{table,contentDOM:tbody}=base
 const dom=make('div','sheet'),canvas=make('div','gridCanvas')
 dom.append(canvas);canvas.append(base.dom)
 const badge=make('span','gridOutline'),line=make('span','gridLine')
 canvas.append(badge,line)
 badge.hidden=line.hidden=true
 let row=0,col=0,drag,menu,raf,dead=false
 const map=()=>TableMap.get(node)
 const start=()=>getPos()+1
 const at=(r,c)=>start()+map().map[r*map().width+c]
 const cells=()=>Array.from(table.rows[0]?.cells||[])
 const rows=()=>Array.from(table.rows)
 const rect=n=>n.getBoundingClientRect()
 function button(cls,icon,title){
  const b=make('button',cls);b.title=b.ariaLabel=title;b.contentEditable='false'
  b.append(createElement(icon));b.onmousedown=e=>e.preventDefault();canvas.append(b);return b
 }
 const top=button('gridGrip colGrip',GripHorizontal,'选择或拖动列')
 const side=button('gridGrip rowGrip',GripVertical,'选择或拖动行')
 const addRow=button('gridAdd bottomAdd',Plus,'点击添加行，拖动增加或移除末尾行')
 const addCol=button('gridAdd rightAdd',Plus,'点击添加列，拖动增加或移除末尾列')
 const more=button('gridMore',Ellipsis,'表格选项')
 const resize=button('gridResize',MoveHorizontal,'拖动调整列宽')
 function position(){
  if(dead||!cells().length||!table.offsetWidth)return
  row=clamp(row,0,rows().length-1);col=clamp(col,0,cells().length-1)
  const c=rect(cells()[col]),r=rect(table.rows[row]),o=rect(canvas),t=rect(table)
  addRow.style.width=t.width+'px'
  addCol.style.left=t.right-o.left+4+'px'
  more.style.left=t.right-o.left+3+'px'
  top.style.left=c.left-o.left+c.width/2+'px'
  side.style.top=r.top-o.top+r.height/2+'px'
  resize.style.left=c.right-o.left+'px';resize.style.height=t.height+'px'
  canvas.style.width=table.style.width?Math.max(dom.clientWidth,t.width+40)+'px':'100%'
  const sel=ed.state.selection
  const active=view.domAtPos(sel.from).node
  const current=(active.nodeType===1?active:active.parentElement)?.closest('td,th')
  if(!(sel instanceof CellSelection)&&current?.closest('table')===table){
   const box=rect(current)
   Object.assign(badge.style,{left:box.left-o.left+'px',top:box.top-o.top+'px',width:box.width+'px',height:box.height+'px'})
   badge.hidden=false;return
  }
  if(sel instanceof CellSelection&&sel.$anchorCell.pos>=start()&&sel.$anchorCell.pos<start()+node.content.size){
   const box=map().rectBetween(sel.$anchorCell.pos-start(),sel.$headCell.pos-start())
   const a=cells()[box.left],b=cells()[box.right-1],u=table.rows[box.top],v=table.rows[box.bottom-1]
   if(a&&b&&u&&v){
    Object.assign(badge.style,{left:rect(a).left-o.left+'px',top:rect(u).top-o.top+'px',width:rect(b).right-rect(a).left+'px',height:rect(v).bottom-rect(u).top+'px'})
    badge.hidden=false;return
   }
  }
  badge.hidden=true
 }
 function schedule(){
  if(raf||dead)return
  raf=requestAnimationFrame(()=>{raf=0;position()})
 }
 const observer=new ResizeObserver(schedule);observer.observe(table);observer.observe(dom)
 ed.on('selectionUpdate',schedule);schedule()
 function track(e){
  if(drag||menu)return
  const cell=e.target.closest('td,th')
  if(!cell||cell.closest('table')!==table)return
  const nextRow=cell.parentNode.rowIndex,nextCol=cell.cellIndex
  if(nextRow===row&&nextCol===col)return
  row=nextRow;col=nextCol;position()
 }
 table.onpointermove=track;table.onpointerdown=track
 function focus(r=row,c=col){
  const pos=at(r,c)
  view.dispatch(ed.state.tr.setSelection(TextSelection.near(ed.state.doc.resolve(pos+1))))
  view.focus()
 }
 function select(horizontal){
  const m=map(),a=at(horizontal?0:row,horizontal?col:0),b=at(horizontal?m.height-1:row,horizontal?col:m.width-1)
  view.dispatch(ed.state.tr.setSelection(CellSelection.create(ed.state.doc,a,b)));view.focus();schedule()
 }
 function widths(values){
  const tr=ed.state.tr,m=map()
  const done=new Set()
  m.map.forEach((offset,i)=>{
   if(done.has(offset))return
   done.add(offset)
   const cell=node.nodeAt(offset),colwidth=values?values.slice(i%m.width,i%m.width+cell.attrs.colspan):null
   tr.setNodeMarkup(start()+offset,null,{...cell.attrs,colwidth})
  })
  view.dispatch(tr);schedule()
 }
 function close(){
  menu?.remove();menu=null;dom.classList.remove('sheetOpen')
  document.removeEventListener('pointerdown',outside,true);document.removeEventListener('keydown',escape,true)
 }
 function outside(e){if(!menu?.contains(e.target))close()}
 function escape(e){if(e.key==='Escape')close()}
 function popup(x,y){
  close();dom.classList.add('sheetOpen')
  menu=make('section','sheetMenu')
  const search=make('input','');search.placeholder='搜索操作…'
  const title=make('small','');title.textContent='表格'
  menu.append(search,title)
  function item(label,icon,fn,on){
   const b=make('button','');b.append(createElement(icon),label)
   if(on!==undefined){b.setAttribute('role','switch');b.setAttribute('aria-checked',String(on));b.append(make('i',''))}
   b.onclick=()=>{close();if(!dead)fn()};menu.append(b)
  }
  item('适应宽度',MoveHorizontal,()=>widths(null))
  item('标题行',PanelTop,()=>{focus();ed.commands.toggleHeaderRow()},node.firstChild.content.content.every(header))
  item('标题列',PanelLeft,()=>{focus();ed.commands.toggleHeaderColumn()},node.content.content.every(n=>header(n.firstChild)))
  for(const [name,icon,cmd] of [['上方插入行',ArrowUp,'addRowBefore'],['下方插入行',ArrowDown,'addRowAfter'],['左侧插入列',ArrowLeft,'addColumnBefore'],['右侧插入列',ArrowRight,'addColumnAfter'],['删除此行',Trash2,'deleteRow'],['删除此列',Trash2,'deleteColumn']]){
   item(name,icon,()=>{focus();ed.commands[cmd]()})
  }
  item('创建副本',Copy,()=>ed.commands.insertContentAt(getPos()+node.nodeSize,node.toJSON()))
  item('导出 CSV',Download,()=>{
   const data=node.content.content.map(r=>r.content.content.map(c=>{
    let v=c.textContent;if(/^[=+@\-\t\r]/.test(v))v="'"+v
    return '"'+v.replaceAll('"','""')+'"'
   }).join(',')).join('\r\n')
   const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',data],{type:'text/csv'}));a.download='table.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
  })
  item('在下方继续写作',CornerDownLeft,()=>{const p=getPos()+node.nodeSize;ed.chain().insertContentAt(p,{type:'paragraph'}).setTextSelection(p+1).focus().run()})
  item('删除表格',Trash2,()=>ed.commands.deleteRange({from:getPos(),to:getPos()+node.nodeSize}))
  search.oninput=()=>{for(const b of menu.querySelectorAll('button'))b.hidden=!b.textContent.includes(search.value.trim())}
  document.body.append(menu)
  menu.style.left=clamp(x,6,innerWidth-menu.offsetWidth-6)+'px'
  menu.style.top=clamp(y,6,innerHeight-menu.offsetHeight-6)+'px'
  document.addEventListener('pointerdown',outside,true);document.addEventListener('keydown',escape,true)
  search.focus({preventScroll:true})
 }
 dom.openGrid=()=>{const r=rect(dom);popup(r.left,r.top)}
 more.onclick=e=>popup(e.clientX,e.clientY)
 table.oncontextmenu=e=>{e.preventDefault();e.stopPropagation();track(e);popup(e.clientX,e.clientY)}
 function move(horizontal,to){
  const from=horizontal?col:row
  if(to===from)return
  const list=node.content.content
  if(list.some(r=>r.content.content.some(c=>c.attrs.colspan!==1||c.attrs.rowspan!==1)))return
  const swap=a=>{const b=a.slice();b.splice(to,0,b.splice(from,1)[0]);return b}
  const result=horizontal?list.map(r=>swap(r.content.content)):swap(list).map(r=>r.content.content)
  const next=result.map((r,i)=>node.firstChild.type.create(null,r.map((c,j)=>{
   const original=list[i].child(j)
   return original.type.create({...c.attrs,colwidth:horizontal?c.attrs.colwidth:original.attrs.colwidth},c.content)
  })))
  const p=getPos()
  view.dispatch(ed.state.tr.replaceWith(p,p+node.nodeSize,node.type.createChecked(node.attrs,next)))
  if(!dead){if(horizontal)col=to;else row=to;select(horizontal)}
 }
 function grow(horizontal,count){
  const m=map(),n=horizontal?m.width:m.height
  count=clamp(count,1-n,30)
  if(!count)return
  if(count<0){
   const occupied=node.content.content.some((r,i)=>r.content.content.some((c,j)=>
    (horizontal?j:i)>=n+count&&(c.textContent||c.childCount!==1||c.firstChild?.content.size)))
   if(occupied&&!confirm('末尾有内容，确认删除？'))return
  }
  const cmd=horizontal?(count>0?'addColumnAfter':'deleteColumn'):(count>0?'addRowAfter':'deleteRow')
  const chain=ed.chain().setTextSelection(at(m.height-1,m.width-1)+2)
  for(let i=0;i<Math.abs(count);i++)chain[cmd]()
  chain.focus().run()
 }
 function wire(b,kind,horizontal){
  const coord=e=>horizontal?e.clientX:e.clientY
  b.onpointerdown=e=>{
   if(e.button!==0)return
   e.preventDefault();e.stopPropagation();b.setPointerCapture(e.pointerId)
   drag={x:coord(e),sizes:cells().map(c=>Math.round(rect(c).width)),amount:1}
   if(kind==='move')select(horizontal)
   dom.classList.add('sheetBusy')
  }
  b.onpointermove=e=>{
   if(!drag||!b.hasPointerCapture(e.pointerId))return
   const delta=coord(e)-drag.x
   if(Math.abs(delta)<4&&!drag.moved)return
   drag.moved=true
   if(kind==='size'){
    const sizes=drag.sizes.slice();sizes[col]=clamp(sizes[col]+delta,82,1800)
    drag.values=sizes.map(Math.round)
    Array.from(base.colgroup.children).forEach((c,i)=>c.style.width=drag.values[i]+'px')
    table.style.width=drag.values.reduce((a,v)=>a+v,0)+'px';position()
   }else if(kind==='grow'){
    drag.amount=clamp(Math.round(delta/(horizontal?90:34)),1-(horizontal?map().width:map().height),30)
    b.dataset.count=drag.amount>0?'+'+drag.amount:String(drag.amount)
   }else{
    const list=horizontal?cells():rows(),o=rect(canvas)
    let idx=list.findIndex(n=>{const r=rect(n);return coord(e)<(horizontal?r.left+r.width/2:r.top+r.height/2)})
    if(idx<0)idx=list.length
    const r=rect(list[Math.min(idx,list.length-1)])
    drag.to=idx-(idx>(horizontal?col:row)?1:0)
    line.classList.toggle('across',!horizontal);line.hidden=false
    line.style.left=(horizontal?(idx===list.length?r.right:r.left)-o.left:14)+'px'
    line.style.top=(horizontal?20:(idx===list.length?r.bottom:r.top)-o.top)+'px'
   }
  }
  function end(cancel){
   if(!drag)return
   const d=drag;drag=null;line.hidden=true;delete b.dataset.count;dom.classList.remove('sheetBusy')
   if(cancel){base.update(node);schedule();return}
   if(kind==='size'&&d.values)widths(d.values)
   if(kind==='move'&&d.moved)move(horizontal,d.to)
   if(kind==='grow')grow(horizontal,d.amount)
  }
  b.onpointerup=()=>end(false);b.onlostpointercapture=()=>end(true)
  b.onclick=e=>{if(!e.detail&&e.pointerType!=='touch'&&!e.pointerType){if(kind==='grow')grow(horizontal,1);if(kind==='move')select(horizontal)}}
 }
 wire(top,'move',true);wire(side,'move',false);wire(resize,'size',true);wire(addRow,'grow',false);wire(addCol,'grow',true)
 return {dom,contentDOM:tbody,stopEvent:e=>!tbody.contains(e.target),
  ignoreMutation:m=>m.type!=='selection'&&!tbody.contains(m.target),
  update(n){if(!base.update(n))return false;node=n
   if(!table.style.width)for(const col of base.colgroup.children)col.style.width=''
   schedule();return true},
  destroy(){dead=true;close();observer.disconnect();ed.off('selectionUpdate',schedule);cancelAnimationFrame(raf)}}
}
export const tables=[Table.extend({addNodeView(){return grid}}),TableRow,TableCell,TableHeader]
