import {BookmarkBlock,insertBookmark,renderWebLinks} from './bookmark.js'
import {tables,insertTable} from './grid.js'
import {Code as Snippet} from './snippet.js'
import {tree,expand,normalize,uid,pageLink,pageJump,choosePage} from './pages.js'
import {Picture,mediaProps,coverControls,exportData,restoreMedia,imagePanel,upload} from './media.js'
import {parseMarkdown,exportMarkdown} from './markdown.js'
import {TocBlock,VideoBlock,AudioBlock,PdfBlock,MathBlock,InlineMath,ToggleHeading,DateMention,Superscript,Subscript,TextAlign,setAlign} from './notion.js'
import {AttachRef,initAttachments,renderAttachments,chooseAttachments,attachProps,syncAttachments} from './attach.js'
import {RecordBlock} from './record.js'
import {recordEditPlace,placeLabel,MapBlock} from './map.js'
import {Column,Split} from './blocks.js'
import {Trash2,Undo2 as RestoreIcon,Plus,ArrowUp,Smile,Image as Landscape,House,Clock,Files,FileText,ArrowDownUp,Sun,Moon} from "lucide"
import {glyph,setupPicker} from './picker.js'
import {extensions,attach} from './writing.js'
import {Editor} from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import Placeholder from '@tiptap/extension-placeholder'
import {createElement,Upload,FileUp,Search,SquarePen,Download,PanelLeft,Star,Ellipsis,CircleHelp,Bold,Italic,Underline,Strikethrough,Heading1,Heading2,Heading3,List,ListOrdered,ListTodo,Quote,Code,SquareCode,Minus,Undo2,Redo2,Type,Link,Superscript as SupIcon,Subscript as SubIcon,AlignLeft,AlignCenter,AlignRight} from 'lucide'
const $=s=>document.querySelector(s), el=t=>document.createElement(t)
const title=$('#title'),status=$('#save'),search=el('input')
let rev,body,page,editor,timer,dirty=false,busy=false,conflict=false,seq=0
let detach
const sample='<h2>一周手记</h2><p>给自己留一点空白，记下这周最值得记住的事情。</p><blockquote><p>好的计划，始于知道什么可以暂时不做。</p></blockquote><h3>今天的三件事</h3><ul data-type="taskList"><li data-type="taskItem" data-checked="true"><p>整理上周的阅读笔记</p></li><li data-type="taskItem"><p>写下一个想深入了解的问题</p></li><li data-type="taskItem"><p>傍晚去河边散步</p></li></ul><hr><h3>随手记</h3><p>选中文字，用浮动工具栏调整<strong>粗细</strong>、<em>斜体</em>或添加链接。</p>'
const api=(method='GET')=>{if(method==='GET'&&typeof window!=='undefined'&&window.__frotionApi){const p=window.__frotionApi;window.__frotionApi=null;return p}return fetch('/api',{method,headers:{'Content-Type':'application/json','X-Folio-Format':'2'},body:method==='PUT'?JSON.stringify({rev,body}):undefined})}
function change(target=page){
 if(target&&(!library||target!==page)){
  target.edited=Date.now()
  if(target===page)refreshEdited()
 }
 dirty=true;seq++;clearTimeout(timer)
 if(target&&target===page)recordEditPlace(target,()=>{refreshEdited();change(target)})
 if(conflict)return
 if(status.textContent!=='待保存')status.textContent='待保存'
 timer=setTimeout(save,550)
}
async function save(){
 if(!dirty||busy||conflict)return
 busy=true;let sent=seq
 try{
  const r=await api('PUT')
  if(r.status===409){conflict=true;status.textContent='有冲突，请导出后刷新';return}
  if(r.status===413){status.textContent='正文过大，请导出并精简';return}
  if(!r.ok)throw Error()
  rev=(await r.json()).rev
  dirty=sent!==seq
  status.textContent=dirty?'待保存':'已保存'
  if(dirty)timer=setTimeout(save,100)
 }catch{status.textContent='保存失败，请导出';timer=setTimeout(save,5000)}
 finally{busy=false}
}
window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=''}}
document.onvisibilitychange=()=>{if(document.hidden)save()}
function download(name,text,type='text/plain'){
 const a=el('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function bind(id,icon,fn){const b=$(id);b.prepend(createElement(icon));b.onclick=fn;b.ariaLabel=b.title||b.textContent}
let titleFrame,animation
const reduce=matchMedia('(prefers-reduced-motion: reduce)')
function resize(){
 cancelAnimationFrame(titleFrame)
 if(library)return
 title.style.height='auto';title.style.height=title.scrollHeight+'px'
}

let library=false,tab='recent',desc=true
const label=p=>p.title||'无标题'
const newer=(a,b)=>(Number(b.edited)||0)-(Number(a.edited)||0)
const live=()=>body.pages.filter(p=>!p.trash)
// Width changes (rail, fonts, rotation) must also update multiline titles.
let lastWidth=0
const titleObserver=new ResizeObserver(([entry])=>{
 const width=entry.contentRect.width
 if(width&&width!==lastWidth){
  lastWidth=width
  cancelAnimationFrame(titleFrame);titleFrame=requestAnimationFrame(resize)
 }
})
titleObserver.observe(title)
function recycle(p){
 const batch=uid(),ids=new Set([p.id])
 for(let i=0;i<body.pages.length;i++){
  const count=ids.size
  for(const q of live())if(ids.has(q.parent))ids.add(q.id)
  if(ids.size===count)break
 }
 if(!confirm('将「'+label(p)+'」及其子页面（共 '+ids.size+' 页）移入回收站？'))return
 for(const q of live())if(ids.has(q.id))q.trash=batch
 change();home('all')
}
function recover(p){
 const list=body.pages.filter(q=>q.trash===p.trash)
 for(const q of list)delete q.trash
 for(const q of list)if(!live().some(a=>a.id===q.parent))q.parent=null
 openPage(p);change()
}
const ctx=$('#pageMenu')
function context(p,x,y){
 ctx.replaceChildren()
 function item(name,fn){
  const b=el('button')
  const symbol=name.startsWith('恢复')?RestoreIcon:name==='移入回收站'?Trash2:name==='打开页面'?FileText:name==='重命名'?SquarePen:name==='新建子页面'?Plus:name==='移至顶层'?ArrowUp:Star
  b.append(createElement(symbol),name);b.onclick=()=>{ctx.hidden=true;fn()};ctx.append(b)
 }
 if(p.trash)item('恢复页面及同批子页面',()=>recover(p))
 else{
  item('打开页面',()=>openPage(p))
  item('重命名',()=>{openPage(p);title.select()})
  item('新建子页面',()=>newPage(p))
  item(p.star?'取消收藏':'加入收藏',()=>{p.star=!p.star;change();nav();if(library)renderRows()})
  if(p.parent)item('移至顶层',()=>{p.parent=null;change();nav()})
  item('移入回收站',()=>recycle(p))
 }
 ctx.hidden=false;ctx.style.left=Math.max(5,Math.min(x,innerWidth-ctx.offsetWidth-6))+'px'
 ctx.style.top=Math.max(5,Math.min(y,innerHeight-ctx.offsetHeight-6))+'px'
}
document.addEventListener('pointerdown',e=>{if(!ctx.contains(e.target))ctx.hidden=true},true)
document.addEventListener('keydown',e=>{if(e.key==='Escape')ctx.hidden=true})
bind('#trash',Trash2,()=>{$('#query').value='';home('trash')})
$('#deletePage').onclick=()=>recycle(page)
function pageButton(p){
 const b=el('button'),s=el('span'),icon=el('i')
 b.dataset.pageId=p.id
 icon.append(p.icon?glyph(p.icon):createElement(FileText));s.textContent=label(p);b.append(icon,s)
 b.onclick=()=>p.trash?recover(p):openPage(p)
 b.oncontextmenu=e=>{e.preventDefault();context(p,e.clientX,e.clientY)}
 const more=el('i');more.className='pageMore';more.title='页面操作';more.append(createElement(Ellipsis))
 more.onclick=e=>{e.stopPropagation();context(p,e.clientX,e.clientY)}
 b.append(more)
 return b
}
function refreshEdited(){
 const stamp=$('#lastEdited'),ms=Number(page?.edited)
 if(library||!(ms>0&&ms<=8.64e15)){stamp.hidden=true;$('#placeStamp').hidden=true;return}
 const minutes=Math.floor((Date.now()-ms)/60000)
 const unit=[[525600,'年'],[43200,'个月'],[1440,'天'],[60,'小时'],[1,'分钟']].find(([size])=>minutes>=size)
 const relative=unit?Math.floor(minutes/unit[0])+unit[1]+'前':'刚刚'
 const text=relative+'编辑'
 if(stamp.textContent!==text)stamp.textContent=text
 const date=new Date(ms)
 stamp.dateTime=date.toISOString()
 stamp.title='上次编辑：'+date.toLocaleString('zh-CN')
 stamp.hidden=false
 const placeBtn=$('#placeStamp'),places=Array.isArray(page.places)?page.places:[]
 const last=[...places].reverse().find(pl=>placeLabel(pl))
 if(last){
  const label=placeLabel(last)
  if(placeBtn.dataset.label!==label){
   placeBtn.dataset.label=label
   const pin=document.createElement('span');pin.className='placePin';pin.textContent='📍'
   const span=document.createElement('span');span.className='placeName';span.textContent=label
   placeBtn.replaceChildren(pin,span)
  }
  placeBtn.title='编辑地点历史（'+places.length+' 条）'
  placeBtn.hidden=false
 }else placeBtn.hidden=true
}
setInterval(refreshEdited,15000)
document.addEventListener('visibilitychange',refreshEdited)
function nav(){
 refreshEdited()
 const n=$('nav'),scroll=n.scrollTop;n.replaceChildren()
 tree({pages:live(),active:library?null:page,query:search.value.trim().toLowerCase(),button:pageButton,redraw:nav,add:newPage,change})
 if(!search.value.trim())n.scrollTop=scroll
 $('#home').classList.toggle('active',library)
 if(library){$('#crumb').textContent='';return}
 const name=el('span');name.textContent=label(page)
 const crumb=$('#crumb');crumb.replaceChildren()
 const chain=[];const seen=new Set([page.id])
 for(let a=body.pages.find(p=>p.id===page.parent);a&&!seen.has(a.id);a=body.pages.find(p=>p.id===a.parent)){chain.unshift(a);seen.add(a.id)}
 for(const a of chain){
  const up=el('button');up.className='crumbUp';up.title=label(a)
  const caption=el('span');caption.textContent=label(a)
  up.append(a.icon?glyph(a.icon):createElement(FileText),caption)
  up.onclick=()=>openPage(a);const sep=el('span');sep.className='crumbSep';sep.textContent='/';crumb.append(up,sep)
 }
 crumb.append(page.icon?glyph(page.icon):createElement(FileText),name)
 const parent=body.pages.find(p=>p.id===page.parent)
 $('#promote').hidden=!parent
 const symbol=$('#symbol')
 if(symbol.dataset.last!==page.icon){
  symbol.replaceChildren(glyph(page.icon));symbol.dataset.last=page.icon
 }
 symbol.hidden=!!(!page.icon)
 $('#addIcon').hidden=!!page.icon
 $('#pageActions').hidden=!!page.cover&&!!page.icon
 $('#star svg').style.fill=page.star?'#edbc49':'none'
 $('#star svg').style.color=page.star?'#edbc49':''
}
function renderRows(){
 $('.library-title h1').textContent=tab==='trash'?'回收站':'库'
 const rows=$('#rows');rows.replaceChildren()
 const q=$('#query').value.toLowerCase().trim()
 for(const key of ['all','recent','liked'])$('#'+key).classList.toggle('active',tab===key)
 let list=body.pages.filter(p=>!!p.trash===(tab==='trash')&&(tab!=='liked'||p.star)&&label(p).toLowerCase().includes(q))
 if(tab==='recent')list=list.sort(newer).slice(0,20)
 list.sort((a,b)=>desc?newer(a,b):newer(b,a))
 for(const p of list){
  const row=pageButton(p),d=el('time')
  const date=new Date(p.edited)
  d.textContent=p.edited&&Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—'
  row.append(d);rows.append(row)
 }
 if(!list.length){
  const empty=el('div');empty.className='empty'
  empty.append(createElement(q?Search:Star),q?'没有匹配的页面':tab==='trash'?'回收站为空':'还没有收藏。打开页面，点右上角的星标即可收藏。')
  const action=el('button');action.textContent=q?'清除搜索':'浏览全部页面'
  action.onclick=()=>{if(q){$('#query').value='';renderRows()}else home('all')}
  empty.append(action);rows.append(empty)
 }
}
function renderPageFooter(){
 renderWebLinks($('#webLinks'),library?null:page?.doc)
 renderBacklinks()
}
function renderBacklinks(){
 const box=$('#backlinks');if(!box||!page||library){if(box)box.hidden=true;return}
 const refs=[]
 const walk=(n,found)=>{if(!n||found)return found
  if((n.type==='pageLink'||n.type==='pageJump')&&n.attrs?.target===page.id)return true
  return (n.content||[]).some(c=>walk(c,false))}
 for(const p of live())if(p!==page&&walk(p.doc,false))refs.push(p)
 box.hidden=!refs.length;box.replaceChildren()
 if(!refs.length)return
 const h=el('h3');h.textContent='反向链接 · '+refs.length;box.append(h)
 for(const p of refs){
  const b=el('button');b.className='backlinkRow'
  const icon=el('i');icon.append(p.icon?glyph(p.icon):createElement(FileText))
  const name=el('span');name.textContent=label(p);b.append(icon,name)
  b.onclick=()=>openPage(p);box.append(b)
 }
}
let backlinkTimer
function view(isHome){
 library=isHome
 $('#library').hidden=!library
 for(const id of ['scroll','star','more'])$('#'+id).hidden=library
 if(library){$('#attachments').hidden=true;$('#backlinks').hidden=true;$('#webLinks').hidden=true}
 $('#options').hidden=$('#icons').hidden=true
 document.body.classList.remove('open')
}
function home(key='recent'){
 if(key==='trash')$('#query').value=''
 if(!body)return
 document.activeElement.blur();$('#batch').hidden=true;$('#blockMenu').hidden=true
 view(true);tab=key;nav();renderRows()
}
bind('#home',House,()=>home())
bind('#workspaceMenu',Ellipsis,()=>{
 const panel=$('#workspaceMenuPanel');panel.hidden=!panel.hidden
 $('#workspaceMenu').setAttribute('aria-expanded',String(!panel.hidden))
 if(!panel.hidden)$('#shortcuts').hidden=true
})
bind('#help',CircleHelp,()=>{
 const panel=$('#shortcuts');panel.hidden=!panel.hidden
 $('#help').setAttribute('aria-expanded',String(!panel.hidden))
 if(!panel.hidden)$('#workspaceMenuPanel').hidden=true
})
for(const id of ['restore','backup','importMd'])$('#'+id).addEventListener('click',()=>{$('#workspaceMenuPanel').hidden=true})
document.addEventListener('click',e=>{
 if(!e.target.closest('#workspaceMenu,#workspaceMenuPanel'))$('#workspaceMenuPanel').hidden=true
 if(!e.target.closest('#help,#shortcuts'))$('#shortcuts').hidden=true
})
bind('#recent',Clock,()=>home())
bind('#liked',Star,()=>home('liked'))
bind('#all',Files,()=>home('all'))
bind('#sort',ArrowDownUp,()=>{desc=!desc;$('#sort').classList.toggle('reverse',!desc);renderRows()})
bind('#find',Search,()=>{const box=$('#search');box.hidden=!box.hidden;search.value='';nav();if(!box.hidden)search.focus()})
bind('#lookup',Search,()=>{const q=$('#query');q.hidden=!q.hidden;q.value='';renderRows();if(!q.hidden)q.focus()})
$('#query').oninput=renderRows
$('#create').onclick=()=>$('#new').click()
$('#names').prepend(createElement(FileText));$('#dates').prepend(createElement(Clock))
function theme(dark){
 document.body.classList.toggle('dark',dark)
 $('#theme').replaceChildren(createElement(dark?Sun:Moon))
}
theme(localStorage.appearance!=='light')
$('#theme').onclick=()=>{const dark=!document.body.classList.contains('dark');theme(dark);localStorage.appearance=dark?'dark':'light'}
const showCover=coverControls(()=>page,()=>{layout();change()})
initAttachments({page:()=>page,editor:()=>editor,change})
function layout(){
 showCover()
 const font=page.font===true?'serif':page.font||'sans'
 for(const b of document.querySelectorAll('[data-font]'))b.classList.toggle('active',b.dataset.font===font)
 $('article').classList.toggle('mono',font==='mono')
 $('article').classList.toggle('tiny',!!page.tiny)
 $('#tiny').classList.toggle('active',!!page.tiny)
 $('#wide').classList.toggle('active',!!page.wide)
 $('article').classList.toggle('wide',!!page.wide)
 $('article').classList.toggle('serif',font==='serif')
 $('#scroll').classList.toggle('plain',!page.cover)
 $('#addCover').hidden=!!page.cover
 $('#pageActions').hidden=!!page.cover&&!!page.icon
 $('#cover').textContent=page.cover?'移除封面':'添加封面'
}
function openPage(p){
 for(let a=body.pages.find(q=>q.id===p.parent);a;a=body.pages.find(q=>q.id===a.parent))expand(a)
 view(false)
 animation?.cancel()
 if(!reduce.matches){
  const style=getComputedStyle(document.body)
  animation=$('#scroll').animate([{opacity:.72,translate:'0 5px'},{opacity:1,translate:'0 0'}],
   {duration:parseFloat(style.getPropertyValue('--motion-page')),easing:style.getPropertyValue('--ease-enter').trim()})
 }
 detach?.();editor?.destroy();page=p;title.value=p.title;layout();nav()
 document.body.classList.remove('open')
 $('#scroll').scrollTop=0
 editor=new Editor({element:$('#edit'),editorProps:(()=>{const mp=mediaProps(()=>editor),ap=attachProps(()=>editor);return{...mp,handlePaste:(v,e)=>ap.handlePaste(v,e)||mp.handlePaste(v,e),handleDrop:(v,e)=>ap.handleDrop(v,e)||mp.handleDrop(v,e),attributes:{spellcheck:'false'}}})(),extensions:[...tables,AttachRef,RecordBlock,MapBlock,TocBlock,VideoBlock,AudioBlock,PdfBlock,MathBlock,InlineMath,ToggleHeading,DateMention,Superscript,Subscript,TextAlign,BookmarkBlock,pageJump(live,openPage),Snippet,Picture,Column,Split,pageLink(live,p=>p.trash?home('trash'):openPage(p)),StarterKit.configure({codeBlock:false,trailingNode:false,link:{openOnClick:false}}),TaskList,TaskItem.configure({nested:true}),...extensions,Placeholder.configure({showOnlyCurrent:true,placeholder:({node})=>node.type.name==='heading'?'标题': '输入 / 查看命令'})],content:p.doc,
 onUpdate:({editor})=>{p.doc=editor.getJSON();syncAttachments(editor,p);change();clearTimeout(backlinkTimer);backlinkTimer=setTimeout(renderPageFooter,800)}})
 $('#icons').hidden=true; p.doc=editor.getJSON();resize();renderAttachments();renderPageFooter();detach=attach(editor,buttons,live,()=>choosePage(editor,live,page))
}
const buttons=[]
for(const [label,icon,cmd,n,args] of [
 ['正文',Type,'setParagraph','paragraph'],...[Heading1,Heading2,Heading3].map((ic,i)=>['标题 '+(i+1),ic,'toggleHeading','heading',{level:i+1}]),
 ['加粗',Bold,'toggleBold','bold'],['斜体',Italic,'toggleItalic','italic'],['下划线',Underline,'toggleUnderline','underline'],['删除线',Strikethrough,'toggleStrike','strike'],
 ['链接',Link,'link','link'],['待办',ListTodo,'toggleTaskList','taskList'],['项目列表',List,'toggleBulletList','bulletList'],['编号列表',ListOrdered,'toggleOrderedList','orderedList'],
 ['上标',SupIcon,'sup','superscript'],['下标',SubIcon,'sub','subscript'],['左对齐',AlignLeft,'alignLeft'],['居中',AlignCenter,'alignCenter'],['右对齐',AlignRight,'alignRight'],['引用',Quote,'toggleBlockquote','blockquote'],['行内代码',Code,'toggleCode','code'],['代码块',SquareCode,'toggleCodeBlock','codeBlock'],['分隔线',Minus,'setHorizontalRule'],['撤销',Undo2,'undo'],['重做',Redo2,'redo']
]){
 const b=el('button');b.title=b.ariaLabel=label;b.append(createElement(icon))
 b.onmousedown=e=>e.preventDefault()
 b.onclick=()=>{
  if(cmd==='sup'||cmd==='sub')return editor.chain().focus().toggleMark(cmd==='sup'?'superscript':'subscript').run()
  if(cmd.startsWith('align'))return setAlign(editor,cmd.slice(5).toLowerCase())
  let chain=editor.chain().focus()
  if(cmd!=='link')return chain[cmd](args).run()
  const href=prompt('链接地址（清空即移除）',editor.getAttributes('link').href||'https://')
  if(href===null)return
  if(!href)return chain.extendMarkRange('link').unsetLink().run()
  if(/^https?:\/\//i.test(href))chain.extendMarkRange('link').setLink({href}).run()
 }
 buttons.push([b,n,args]);$('#tools').append(b)
}
$('#search').append(createElement(Search),search);search.placeholder='搜索页面';search.oninput=nav
bind('#toggle',PanelLeft,()=>document.body.classList.toggle(innerWidth<=850?'open':'closed'))
function newPage(parent=null){
 const p={id:uid(),parent:parent?.id||null,title:'',icon:'',doc:'<p></p>'}
 body.pages.push(p);search.value='';openPage(p);change();title.focus()
}
bind('#new',SquarePen,()=>newPage())
$('#child').onclick=()=>newPage(page)
$('#promote').onclick=()=>{page.parent=null;nav();change()}
$('#insertBookmark').onclick=()=>insertBookmark(editor)
$('#insertPage').onclick=()=>choosePage(editor,live,page)
$('#insertTable').onclick=()=>insertTable(editor)
$('#insertImage').onclick=()=>imagePanel(editor)
$('#insertAttach').onclick=()=>chooseAttachments(editor)
bind('#backup',Download,async()=>{
 try{download('folio.json',await exportData(body))}catch(e){alert(e.message)}
})
bind('#star',Star,()=>{page.star=!page.star;nav();change()})
bind('#more',Ellipsis,()=>{
 const options=$('#options')
 options.hidden=!options.hidden
 if(!options.hidden){options.scrollTop=0;$('#icons').hidden=true}
})
for(const [id,panel] of [['more','options'],['find','search'],['symbol','icons']]){
 const toggle=$('#'+id),target=$('#'+panel)
 toggle.setAttribute('aria-controls',panel)
 const sync=()=>toggle.setAttribute('aria-expanded',String(!target.hidden))
 sync();new MutationObserver(sync).observe(target,{attributes:true,attributeFilter:['hidden']})
}
for(const b of document.querySelectorAll('[data-font]'))b.onclick=()=>{page.font=b.dataset.font;layout();change()}
for(const key of ['wide','tiny','cover'])$('#'+key).onclick=()=>{page[key]=!page[key];layout();change()}
$('#md').onclick=()=>download((page.title||'无标题')+'.md',exportMarkdown({...page,doc:editor.getJSON()},live()),'text/markdown')
title.oninput=()=>{
 page.title=title.value
 cancelAnimationFrame(titleFrame);titleFrame=requestAnimationFrame(resize)
 const name=label(page)
 $('#crumb > span:last-child').textContent=name
 if(search.value.trim())nav()
 else for(const b of document.querySelectorAll('nav .pageEntry')){
  if(b.dataset.pageId===page.id)b.querySelector('span').textContent=name
 }
 change()
}
title.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();editor.commands.focus('start')}}
bind('#addIcon',Smile,()=>$('#symbol').click())
bind('#addCover',Landscape,()=>$('#cover').click())
setupPicker($('#icons'),$('#symbol'),value=>{page.icon=value;nav();change()})
document.addEventListener('keydown',e=>{
 if(e.isComposing||e.keyCode===229||!body)return
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='s'){e.preventDefault();save()}
 if(e.key==='Escape'){
  if(e.target.closest('dialog'))return
  if(!$('#workspaceMenuPanel').hidden){$('#workspaceMenuPanel').hidden=true;$('#workspaceMenu').focus({preventScroll:true})}
  else if(!$('#shortcuts').hidden){$('#shortcuts').hidden=true;$('#help').focus({preventScroll:true})}
  else if(!$('#options').hidden){$('#options').hidden=true;$('#more').focus({preventScroll:true})}
  else if(!$('#icons').hidden)$('#icons').hidden=true
  else if(!$('#search').hidden&&$('#search').contains(e.target))$('#find').click()
  else if(e.target.closest('aside'))document.body.classList.remove('open')
 }
})
document.addEventListener('click',e=>{
 if(!e.target.closest('#more'))$('#options').hidden=true
 if(!e.composedPath().includes(document.querySelector('#icons'))&&!e.target.closest('#symbol,#addIcon'))$('#icons').hidden=true
 if(!e.target.closest('aside,#toggle'))document.body.classList.remove('open')
})
$('#placeStamp').onclick=()=>{
 const box=$('#placeHistory'),places=Array.isArray(page?.places)?[...page.places].reverse():[]
 box.replaceChildren()
 const h=el('h3');h.textContent='编辑地点历史';box.append(h)
 if(!places.length){const e=el('p');e.textContent='暂无地点记录';box.append(e)}
 for(const pl of places){
  const row=el('div');row.className='placeRow'
  const name=el('span');name.className='placeRowName'
  const pin=el('span');pin.className='placePin';pin.textContent='📍'
  const caption=el('span');caption.className='placeName';caption.textContent=placeLabel(pl)
  name.append(pin,caption)
  const when=el('time');when.textContent=new Date(pl.t).toLocaleString('zh-CN',{year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
  row.append(name,when);box.append(row)
 }
 box.hidden=!box.hidden
}
document.addEventListener('click',e=>{if(!e.target.closest('#placeStamp,#placeHistory'))$('#placeHistory').hidden=true})
document.addEventListener('keydown',e=>{if(e.key==='Escape')$('#placeHistory').hidden=true})
async function load(){
 try{
  const r=await api()
  if(!r.ok)throw Error()
  const x=await r.json();rev=x.rev;body=x.body||{pages:[{icon:'🧭',title:'我的一周',cover:true,doc:sample}]}
  normalize(body.pages)
  $('main').hidden=false;openPage(live()[0]||body.pages[0])
  if(!x.body)change()
  home();$('aside').inert=false
 }catch(e){console.error(e);$('#error').hidden=false}
 finally{
  document.body.classList.remove('booting')
  $('#boot')?.remove()
 }
}
load()


bind('#restore',Upload,()=>$('#file').click())
$('#file').onchange=async e=>{
 const f=e.target.files[0];e.target.value=''
 if(!f)return
 try{
  if(f.size>135000000)throw Error()
  const x=JSON.parse(await f.text())
  if(![1,2].includes(x.format)||!Array.isArray(x.pages)||!x.pages.length)throw Error()
  for(const p of x.pages){
   if(typeof p.title!=='string'||typeof p.icon!=='string'||p.doc.type!=='doc')throw Error()
   editor.schema.nodeFromJSON(p.doc).check()
  }
  if(new Blob([JSON.stringify([body.pages,x.pages])]).size>7900000)throw Error()
  if(!confirm('追加 '+x.pages.length+' 个页面？现有页面将保留。'))return
  normalize(x.pages,true);await restoreMedia(x)
  body.pages=body.pages.concat(x.pages);search.value='';openPage(x.pages.find(p=>!p.trash)||x.pages[0]);change();if(page.trash)home('trash')
 }catch{alert('请检查备份格式、图片和大小（正文约 8 MB，媒体 90 MB）')}
}
bind('#importMd',FileUp,()=>$('#mdFile').click())
$('#mdFile').onchange=async e=>{
 const files=[...e.target.files];e.target.value=''
 if(!files.length)return
 try{
  if(files.some(f=>f.size>7900000))throw Error()
  const parsed=[]
  for(const f of files)parsed.push(parseMarkdown(await f.text(),f.name))
  if(!confirm('导入 '+parsed.length+' 个 Markdown 文件为新页面？现有页面将保留。'))return
  let local=0,failed=0
  for(const item of parsed){
   const queue=item.images.filter(x=>!x.local)
   local+=item.images.length-queue.length
   let at=0
   const walk=async node=>{
    if(!node.content)return
    for(let k=0;k<node.content.length;k++){
     const child=node.content[k]
     if(child.type==='picture'&&!child.attrs.id){
      const img=queue[at++]
      try{
       let blob
       if(img.src.startsWith('data:'))blob=await (await fetch(img.src)).blob()
       else{
        const src=new URL(img.src)
        if(src.protocol!=='https:')throw Error()
        const r=await fetch(src,{credentials:'omit',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)})
        if(!r.ok||!r.headers.get('Content-Type')?.startsWith('image/')||Number(r.headers.get('Content-Length'))>20000000)throw Error()
        blob=await r.blob()
       }
       child.attrs.id=await upload(blob)
      }catch{
       failed++
       const label=img.alt||'图片'
       node.content[k]={type:'paragraph',content:/^https?:\/\//i.test(img.src)
        ?[{type:'text',text:label,marks:[{type:'link',attrs:{href:img.src}}]}]
        :[{type:'text',text:'[图片: '+label+']'}]}
      }
     }else await walk(child)
    }
   }
   await walk(item.doc)
   editor.schema.nodeFromJSON(item.doc).check()
  }
  const pages=parsed.map(x=>({id:uid(),parent:null,title:x.title,icon:'',doc:x.doc,edited:Date.now()}))
  if(new Blob([JSON.stringify([body.pages,pages])]).size>7900000)throw Error()
  body.pages=body.pages.concat(pages);search.value='';openPage(pages[0]);change()
  const notes=[]
  if(local)notes.push(local+' 张本地图片无法带入，已保留占位文字')
  if(failed)notes.push(failed+' 张远程图片下载失败，已降级为链接')
  if(notes.length)alert('导入完成。'+notes.join('；')+'。')
 }catch{alert('Markdown 导入失败，请检查文件格式和大小（正文约 8 MB）')}
}
const screenButton=$('#screen')
screenButton.hidden=!document.fullscreenEnabled
screenButton.onclick=async()=>{
 try{
  if(document.fullscreenElement)await document.exitFullscreen()
  else await document.documentElement.requestFullscreen()
 }catch{alert('浏览器未允许进入全屏。')}
}
document.addEventListener('fullscreenchange',()=>{
 screenButton.textContent=(document.fullscreenElement?'退出全屏':'全屏')+' · Ctrl+Shift+F'
})
document.addEventListener('keydown',e=>{
 if(e.isComposing||e.repeat||!e.ctrlKey||!e.shiftKey||e.altKey||e.metaKey)return
 const button=e.code==='KeyL'?$('#toggle'):e.code==='KeyF'?screenButton:null
 if(!button||button.hidden)return
 e.preventDefault();button.click()
})

if('serviceWorker' in navigator&&window.isSecureContext)addEventListener('load',()=>navigator.serviceWorker.register('/sw.js').catch(()=>{}))
