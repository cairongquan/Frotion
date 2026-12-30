import {insertTable} from './grid.js'
import {insertBookmark} from './bookmark.js'
import {Table2,Bookmark} from 'lucide'
import {selection,joinColumns,ungroup} from './blocks.js'
import {imagePanel} from './media.js'
import {chooseAttachments} from './attach.js'
import {Paperclip,ListTree,Clapperboard,AudioLines,Sigma,Calendar,Mic,MapPin,ChevronRight as ToggleIcon} from 'lucide'
import {insertRecord} from './record.js'
import {insertMapBlock} from './map.js'
import {insertToc,insertMedia,insertMath,insertInlineMath,insertToggleHeading,insertDate} from './notion.js'
import {Image as Photo,FileText,Columns2} from 'lucide'
import {findEmoji} from './picker.js'
import {Node} from '@tiptap/core'
import {Details,DetailsSummary,DetailsContent} from '@tiptap/extension-details'
import {TextStyle,Color} from '@tiptap/extension-text-style'
import Highlight from '@tiptap/extension-highlight'
import {createElement,Copy,Trash2,ArrowUp,ArrowDown,Plus,GripVertical,Lightbulb,ChevronRight,Palette} from 'lucide'
const CALLOUT_ICONS=['💡','📌','⚠️','✅','🔥','📝','💬','⭐']
const CALLOUT_COLORS=['gray','yellow','red','green','blue','purple','pink','brown']
const Callout=Node.create({
 name:'callout',group:'block',content:'paragraph block*',defining:true,
 addAttributes:()=>({icon:{default:'💡'},color:{default:'gray'}}),
 parseHTML:()=>[{tag:'div[data-callout]',getAttrs:e=>({icon:e.dataset.icon||'💡',color:CALLOUT_COLORS.includes(e.dataset.color)?e.dataset.color:'gray'})}],
 renderHTML:({node})=>['div',{'data-callout':'','data-icon':node.attrs.icon,'data-color':node.attrs.color,class:'callout'},0],
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node
  const dom=document.createElement('div');dom.className='callout'
  const btn=document.createElement('button');btn.type='button';btn.className='calloutIcon';btn.title=btn.ariaLabel='更换图标与颜色'
  const body=document.createElement('div');body.className='calloutBody'
  let panel=null
  const sync=()=>{dom.dataset.color=current.attrs.color;btn.textContent=current.attrs.icon}
  const patch=attrs=>{
   const pos=getPos()
   if(pos!=null&&editor.state.doc.nodeAt(pos)===current)
    editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,null,{...current.attrs,...attrs}))
  }
  const close=()=>{panel?.remove();panel=null;document.removeEventListener('pointerdown',outside,true)}
  const outside=e=>{if(panel&&!panel.contains(e.target)&&e.target!==btn)close()}
  btn.onmousedown=e=>e.preventDefault()
  btn.onclick=()=>{
   if(panel)return close()
   panel=document.createElement('div');panel.className='calloutPanel'
   const icons=document.createElement('div');icons.className='calloutIcons'
   for(const icon of CALLOUT_ICONS){
    const b=document.createElement('button');b.textContent=icon;b.title=b.ariaLabel='图标 '+icon
    b.classList.toggle('active',current.attrs.icon===icon)
    b.onclick=()=>{patch({icon});close()}
    icons.append(b)
   }
   const colors=document.createElement('div');colors.className='calloutColors'
   for(const color of CALLOUT_COLORS){
    const b=document.createElement('button');b.dataset.color=color;b.title=b.ariaLabel='颜色 '+color
    b.classList.toggle('active',current.attrs.color===color)
    b.onclick=()=>{patch({color});close()}
    colors.append(b)
   }
   panel.append(icons,colors);dom.append(panel)
   document.addEventListener('pointerdown',outside,true)
  }
  dom.append(btn,body);sync()
  return {dom,contentDOM:body,update(next){if(next.type!==current.type)return false;current=next;sync();return true},destroy:close}
 }}
})
export const extensions=[TextStyle,Color,Highlight.configure({multicolor:true}),Details.configure({persist:true}),DetailsSummary,DetailsContent,Callout]
const $=s=>document.querySelector(s)
function button(icon,name){
 const b=document.createElement('button')
 b.title=b.ariaLabel=name;b.append(createElement(icon));return b
}
function place(panel,rect,above=false){
 const vp=window.visualViewport,low=(vp?.offsetTop||0)+8,high=low+(vp?.height||innerHeight)-16
 panel.hidden=false
 panel.style.setProperty('--available-height',Math.max(80,high-low)+'px')
 const h=panel.offsetHeight,w=panel.offsetWidth
 const up=rect.top-low,down=high-rect.bottom
 const flip=above?up>h+8||up>down:down<h+8&&up>down
 panel.style.top=Math.max(low,Math.min(high-h,flip?rect.top-h-7:rect.bottom+7))+'px'
 panel.style.left=Math.max(6,Math.min(innerWidth-w-6,rect.left-(above?w/3:0)))+'px'
}
const hints=['text paragraph','h1 heading','h2 heading','h3 heading','todo task','bullet list','number list','quote','code','divider','callout','toggle','image picture photo','table grid','page link 页面引用 跳转','bookmark web 书签 网页','attachment file 附件 文件 上传','toc 目录 导航','video 视频 播放','audio 音频 音乐','pdf 文档 预览','math 公式 katex latex','inline-math 行内公式','toggle-h1 折叠标题1','toggle-h2 折叠标题2','toggle-h3 折叠标题3','date 日期 提及','record 录音 语音 转文字 mic','map 地图 位置 地点 mapbox']
export function attach(ed,buttons,pages,linkPage){
 const root=ed.view.dom,tools=$('#tools'),menu=$('#slash'),handles=$('#handles'),guide=$('#guide')
 const abort=new AbortController(),on=(target,type,fn,capture=false)=>target.addEventListener(type,fn,{capture,signal:abort.signal})
 let slash=null,active=0,items=[],dismissed='',frame,drag,block
 const blocks=[...buttons.slice(0,4),...buttons.slice(9,12),buttons[17],buttons[19],buttons[20]].map(([b])=>[b.title,b.firstChild,()=>b.click()])
 blocks.push(['提示框',createElement(Lightbulb),()=>ed.chain().focus().toggleWrap('callout').run()],
 ['折叠列表',createElement(ChevronRight),()=>ed.chain().focus().setDetails().run()])
 blocks.push(['图片',createElement(Photo),()=>imagePanel(ed)])
 blocks.push(['表格',createElement(Table2),()=>insertTable(ed)])
 blocks.push(['链接到页面',createElement(FileText),linkPage])
 blocks.push(['Web 书签',createElement(Bookmark),()=>insertBookmark(ed)])
 blocks.push(['附件',createElement(Paperclip),()=>chooseAttachments(ed)])
 blocks.push(['目录',createElement(ListTree),()=>insertToc(ed)])
 blocks.push(['视频',createElement(Clapperboard),()=>insertMedia(ed,'video')])
 blocks.push(['音频',createElement(AudioLines),()=>insertMedia(ed,'audio')])
 blocks.push(['PDF',createElement(FileText),()=>insertMedia(ed,'pdf')])
 blocks.push(['公式块',createElement(Sigma),()=>insertMath(ed)])
 blocks.push(['行内公式',createElement(Sigma),()=>insertInlineMath(ed)])
 for(const level of [1,2,3])blocks.push(['折叠标题 '+level,createElement(ToggleIcon),()=>insertToggleHeading(ed,level)])
 blocks.push(['日期',createElement(Calendar),()=>insertDate(ed)])
 blocks.push(['录音',createElement(Mic),()=>insertRecord(ed)])
 blocks.push(['地图',createElement(MapPin),()=>insertMapBlock(ed)])
 const palette=button(Palette,'文字与背景色'),colors=document.createElement('div')
 colors.className='paints';colors.hidden=true
 tools.append(palette,colors)
 for(const [label,values,bg] of [['文字',['#37352f','#787774','#cb493c','#c57521','#27845d','#2878bc','#8051b2'],false],['背景',['transparent','#efefef','#ffe2dd','#fff1bc','#d9f0e4','#ddecff','#efdefc'],true]]){
  for(const [i,value] of values.entries()){
   const b=document.createElement('button');b.textContent=i?'A':'×';b.title=label+' '+value
   b.style[bg?'background':'color']=value
   b.onclick=()=>{
    const c=ed.chain().focus()
    if(bg)(i?c.setHighlight({color:value}):c.unsetHighlight()).run()
    else (i?c.setColor(value):c.unsetColor()).run()
    colors.hidden=true
   }
   colors.append(b)
  }
 }
 palette.onclick=()=>{colors.hidden=!colors.hidden;sync()}
 for(const panel of [menu,tools,handles])on(panel,'mousedown',e=>e.preventDefault())
 function hide(){
  menu.hidden=tools.hidden=colors.hidden=handles.hidden=true;slash=null
 }
 function choose(i){
  if(!slash||!items[i])return
  const {from,to}=slash
  hide();ed.chain().focus().deleteRange({from,to}).run();items[i][2]()
 }
 function highlight(){
  Array.from(menu.querySelectorAll('button')).forEach((b,i)=>b.classList.toggle('active',i===active))
  const b=menu.querySelector('button.active')
  if(b){
   const top=b.offsetTop,bottom=top+b.offsetHeight
   if(top<menu.scrollTop)menu.scrollTop=top
   else if(bottom>menu.scrollTop+menu.clientHeight)menu.scrollTop=bottom-menu.clientHeight
  }
 }
 function commands(from,to,filter){
  const ref=filter.startsWith('@')
  const inline=filter.startsWith(':')
  items=inline?findEmoji(filter.slice(1)).map(([face,label])=>[label,document.createTextNode(face),()=>ed.chain().focus().insertContent(face).run()]):blocks.filter(([name],i)=>(name!=='提示框'||filter.toLowerCase()==='callout')&&(name+' '+hints[i]).includes(filter.toLowerCase()))
  if(ref)items=pages().filter(p=>(p.title||'无标题').toLowerCase().includes(filter.slice(1).toLowerCase())).slice(0,18)
   .map(p=>[p.title||'无标题',createElement(FileText),()=>ed.chain().focus().insertContent({type:'pageLink',attrs:{target:p.id}}).run()])
  if(!items.length){menu.hidden=true;slash=null;return}
  if(!slash||slash.filter!==filter||slash.from!==from){
   active=0;menu.replaceChildren()
   const small=document.createElement('small');small.textContent=ref?'引用页面':inline?'插入表情':'基础内容块';menu.append(small)
   items.forEach(([name,icon],i)=>{
    const b=document.createElement('button')
    b.append(icon.cloneNode(true),inline?'　'+name:name)
    if(!inline&&!ref){
     const hint=document.createElement('kbd')
     hint.textContent='/'+hints[blocks.indexOf(items[i])].split(' ')[0]
     b.append(hint)
    }
    b.onclick=()=>choose(i)
    b.onpointermove=()=>{if(active!==i){active=i;highlight()}}
    menu.append(b)
   })
   menu.scrollTop=0
  }
  slash={from,to,filter};place(menu,ed.view.coordsAtPos(to));highlight()
 }
 function sync(){
  if(ed.isDestroyed||ed.view.composing||drag||pinned)return
  if(!ed.isFocused){hide();return}
  const {empty,$from,from,to}=ed.state.selection
  if(ed.state.selection.$anchorCell){hide();return}
  if(!empty){
   menu.hidden=true;slash=null;handles.hidden=true
   for(const [button,name,attrs] of buttons){
    if(!name)continue
    const active=ed.isActive(name,attrs)
    button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))
   }
   const sel=getSelection()
   if(sel.rangeCount&&root.contains(sel.anchorNode))place(tools,sel.getRangeAt(0).getBoundingClientRect(),true)
   return
  }
  tools.hidden=colors.hidden=true
  const text=$from.parent.textBetween(Math.max(0,$from.parentOffset-28),$from.parentOffset,'',' ')
  const colon=text.match(/[:：]([一-鿿]{1,15})$/u)
  const ref=text.match(/(?:@|＠|\[\[)([^@＠\[\]\n]{0,24})$/u)
  const match=ed.isActive('codeBlock')||ed.isActive('code')?null:ref||colon||text.match(/(?:^|\s)([/／][^\s/／]{0,24})$/u)
  if(match&&dismissed!==from+':'+text){
   if(ref)commands(from-ref[0].length,from,'@'+ref[1])
   else if(colon)commands(from-colon[0].length,from,':'+colon[1])
   else commands(from-match[1].length,from,match[1].slice(1))
  }else{menu.hidden=true;slash=null}
  if(!match)dismissed=''
  if(matchMedia('(pointer:coarse)').matches)show(root.children[$from.index(0)])
 }
 function schedule(){
  if(frame)return
  frame=requestAnimationFrame(()=>{frame=0;sync()})
 }
 ed.on('transaction',schedule);ed.on('focus',schedule);ed.on('blur',schedule)
 on(root,'compositionend',schedule)
 on(root,'compositionstart',hide)
 on(root,'keydown',e=>{
  if(e.target.closest('input,select,.snippetTools')||e.isComposing||e.keyCode===229||ed.view.composing)return
  if(e.key==='Escape'){
   const {$from,from}=ed.state.selection
   dismissed=from+':'+$from.parent.textBetween(Math.max(0,$from.parentOffset-28),$from.parentOffset,'',' ')
   hide();return
  }
  if(['Enter','Tab','ArrowDown','ArrowUp'].includes(e.key)&&ed.state.selection.empty)sync()
  if(!slash||!['ArrowDown','ArrowUp','Enter','Tab'].includes(e.key))return
  e.preventDefault();e.stopImmediatePropagation()
  if(e.key==='Enter'||e.key==='Tab')choose(active)
  else{active=(active+(e.key==='ArrowDown'?1:-1)+items.length)%items.length;highlight()}
 },true)
 on(window,'resize',schedule);on($('#scroll'),'scroll',()=>{if(!drag)handles.hidden=true;schedule()})
 if(window.visualViewport){
  const viewport=window.visualViewport
  const fit=()=>{
   const inset=Math.max(0,innerHeight-viewport.height-viewport.offsetTop)
   root.style.scrollMarginBottom=(inset+30)+'px'
   $('#scroll').style.setProperty('--keyboard',inset+'px')
   if(!ed.isDestroyed&&ed.isFocused&&!ed.view.composing&&inset>80){
    const rect=ed.view.coordsAtPos(ed.state.selection.head)
    $('#scroll').scrollTop+=Math.max(0,rect.bottom+32-viewport.height-viewport.offsetTop)
   }
   schedule()
  }
  on(viewport,'resize',fit);on(viewport,'scroll',schedule)
 }
 const panel=$('#blockMenu')
 let pinned=null
 function closeBlock(){
  pinned?.classList.remove('targeted');pinned=null;panel.hidden=true
 }
 function openBlock(){
  if(block?.openGrid){hide();block.openGrid();return}
  const i=Array.from(root.children).indexOf(block)
  if(i<0||i>=ed.state.doc.childCount)return
  const start=pos(i),node=ed.state.doc.child(i),stop=start+node.nodeSize
  const before=ed.state.doc
  closeBlock();hide();pinned=block;block.classList.add('targeted')
  panel.replaceChildren()
  function action(icon,name,fn,disabled=false){
   const b=document.createElement('button');b.append(icon.cloneNode(true),name)
   b.disabled=disabled;b.onclick=()=>{
    closeBlock()
    if(!ed.isDestroyed&&before===ed.state.doc)fn()
   };if(name==='删除块')b.className='danger';panel.append(b)
  }
  function move(to){
   const tr=ed.state.tr.delete(start,stop)
   tr.insert(tr.mapping.map(to),node)
   ed.view.dispatch(tr);ed.view.focus()
  }
  action(createElement(Copy),'创建副本',()=>ed.chain().focus().insertContentAt(stop,node.toJSON()).run())
  action(createElement(ArrowUp),'上移',()=>move(pos(i-1)),!i)
  action(createElement(ArrowDown),'下移',()=>move(pos(i+2)),i+1===before.childCount)
  if(node.type.name==='split')action(createElement(Columns2),'取消分栏',()=>ungroup(ed,start,node))
  if(node.isTextblock){
   const convert=button(ChevronRight,'转换为')
   convert.append('转换为');panel.append(convert)
   convert.onclick=()=>{
    panel.replaceChildren()
    const back=button(ChevronRight,'返回');back.firstChild.style.transform='rotate(180deg)'
    back.append('返回');back.onclick=openBlock;panel.append(back)
   for(const j of [0,1,2,3,4,5,6,7,8,11]){
    const [label,icon,apply]=blocks[j]
    action(icon,label,()=>{
     ed.chain().focus().setTextSelection(start+1).setParagraph().run()
     if(j)apply()
    })
   }
   place(panel,{top:r.top,bottom:r.top+25,left:r.left-36})
   }
  }
  action(createElement(Trash2),'删除块',()=>ed.chain().focus().deleteRange({from:start,to:stop}).run())
  const r=block.getBoundingClientRect()
  place(panel,{top:r.top,bottom:r.top+25,left:r.left-36})
  panel.scrollTop=0
 }
 on(panel,'mousedown',e=>e.preventDefault())
 on(document,'pointerdown',e=>{if(!e.target.closest('#blockMenu'))closeBlock()},true)
 on(document,'keydown',e=>{if(!panel.hidden){closeBlock();if(e.key==='Escape')e.preventDefault()}},true)
 on($('#scroll'),'scroll',closeBlock)
 const add=button(Plus,'在下方插入块'),grip=button(GripVertical,'点击打开菜单，拖动排序')
 handles.replaceChildren(add,grip)
 function show(node){
  if(!node||drag||pinned)return
  const r=node.getBoundingClientRect()
  if(r.top<47||r.top>innerHeight)return
  block=node;handles.hidden=false
  // 与块首行垂直居中对齐：折叠标题取内部标题行，其余取块本身首行
  const anchor=node.querySelector?.('.thBody>:first-child')||node
  const ar=anchor.getBoundingClientRect()
  const cs=getComputedStyle(anchor)
  const lineH=Math.min(ar.height,parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.5)
  const padTop=parseFloat(cs.paddingTop)||0
  handles.style.left=Math.max(0,r.left-handles.offsetWidth-2)+'px'
  handles.style.top=(ar.top+padTop+Math.max(0,(lineH-handles.offsetHeight)/2))+'px'
 }
 on(root,'contextmenu',e=>{
  if(e.target.closest('.photo,.snippetTools')||!ed.state.selection.empty)return
  let n=e.target
  while(n&&n.parentElement!==root)n=n.parentElement
  if(n){e.preventDefault();block=n;openBlock()}
 })
 on(root,'pointermove',e=>{
  if(e.pointerType==='touch')return
  let n=e.target
  while(n&&n.parentElement!==root)n=n.parentElement
  if(n&&!handles.hidden&&block===n)return
  if(n)show(n)
 })
 on(document,'pointermove',e=>{
  if(!drag&&!handles.hidden&&!e.target.closest('#edit,#handles,article'))handles.hidden=true
 })
 function pos(index){
  let n=0
  for(let i=0;i<index;i++)n+=ed.state.doc.child(i).nodeSize
  return n
 }
 add.onclick=()=>{
  const i=Array.from(root.children).indexOf(block)
  if(i<0)return
  const at=pos(i+1)
  ed.chain().focus().insertContentAt(at,{type:'paragraph',content:[{type:'text',text:'/'}]}).setTextSelection(at+2).run()
 }
 on(grip,'pointerdown',e=>{
  if(e.button!==0)return
  const nodes=Array.from(root.children),i=nodes.indexOf(block)
  if(i<0||nodes.length!==ed.state.doc.childCount)return
  e.preventDefault();grip.setPointerCapture(e.pointerId)
  drag={nodes,i,target:i,x:e.clientX,y:e.clientY,started:false};menu.hidden=true
 })
 on(grip,'pointermove',e=>{
  if(!drag)return
  if(!drag.started&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<5)return
  drag.started=true;block.classList.add('moving')
  const {nodes}=drag
  drag.side=null
  for(let k=0;k<nodes.length;k++){
   if(k===drag.i)continue
   const r=nodes[k].getBoundingClientRect()
   const dx=e.clientX-r.left
   if(e.clientY<=r.top+4||e.clientY>=r.bottom-4||dx< -18||dx>r.width+18)continue
   if(dx<r.width*.18||dx>r.width*.82){
    drag.side={k,left:dx<r.width/2}
    Object.assign(guide.style,{left:(drag.side.left?r.left:r.right)+'px',width:'3px',top:r.top+'px',height:r.height+'px'})
    guide.hidden=false;return
   }
  }
  guide.style.height='3px'
  let j=nodes.findIndex(n=>{const r=n.getBoundingClientRect();return e.clientY<r.top+r.height/2})
  if(j<0)j=nodes.length
  drag.target=j
  const r=nodes[Math.min(j,nodes.length-1)].getBoundingClientRect()
  Object.assign(guide.style,{left:r.left+'px',width:r.width+'px',top:(j===nodes.length?r.bottom:r.top)+'px'})
  guide.hidden=false
 })
 function end(move){
  if(!drag)return
  const {i,target,started,side}=drag;drag=null;block.classList.remove('moving');guide.hidden=handles.hidden=true
  if(move&&side)return joinColumns(ed,i,side.k,side.left)
  if(move&&!started)return openBlock()
  if(!move||target===i||target===i+1)return
  const node=ed.state.doc.child(i),start=pos(i)
  const tr=ed.state.tr.delete(start,start+node.nodeSize)
  tr.insert(tr.mapping.map(pos(target)),node)
  ed.view.dispatch(tr);ed.view.focus()
 }
 on(grip,'pointerup',()=>end(true));on(grip,'pointercancel',()=>end(false))
 const clearSelected=selection(ed,on)
 return ()=>{
  clearSelected();closeBlock();abort.abort();cancelAnimationFrame(frame);hide();guide.hidden=true;palette.remove();colors.remove()
  ed.off('transaction',schedule);ed.off('focus',schedule);ed.off('blur',schedule)
 }
}
