// Notion-style blocks batch: TOC, video/audio/PDF, KaTeX math,
// toggle headings, date mentions, super/subscript, text alignment.
import {Node,Mark,Extension} from '@tiptap/core'
import {createElement,ListTree,Clapperboard,AudioLines,FileText,Upload,Link2,Download,ChevronRight,ChevronLeft,Calendar,Sigma,TriangleAlert} from 'lucide'
import {validAttach,fmtSize,uploadAttachmentFile,registerAttachment,replaceAttachment} from './attach.js'
const el=t=>document.createElement(t)
const web=v=>{try{const u=new URL(v);if(['http:','https:'].includes(u.protocol)&&!u.username&&!u.password)return u.href}catch{}return ''}
function patchNode(editor,getPos,node,attrs){
 if(editor.isDestroyed)return
 const pos=getPos()
 if(pos!=null&&editor.state.doc.nodeAt(pos)===node)
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,null,{...node.attrs,...attrs}))
}

/* ---------- 目录 TOC ---------- */
export const TocBlock=Node.create({
 name:'toc',group:'block',atom:true,draggable:true,selectable:true,
 parseHTML:()=>[{tag:'div[data-toc]'}],
 renderHTML:()=>['div',{'data-toc':'',class:'tocBlock'},'目录'],
 renderText:()=>'目录',
 addNodeView(){return ({editor})=>{
  const dom=el('div');dom.className='tocBlock';dom.contentEditable='false'
  const draw=()=>{
   if(editor.isDestroyed)return
   const heads=[]
   editor.state.doc.descendants((n,pos)=>{if(n.type.name==='heading')heads.push({level:n.attrs.level,text:n.textContent.trim(),pos})})
   dom.replaceChildren()
   const h=el('div');h.className='tocTitle';h.append(createElement(ListTree),'目录');dom.append(h)
   if(!heads.length){
    const e=el('div');e.className='tocEmpty';e.textContent='添加标题后，目录会自动生成';dom.append(e);return
   }
   heads.forEach((item,i)=>{
    const b=el('button');b.className='tocItem tocL'+item.level;b.type='button'
    b.textContent=item.text||'无标题';b.title=b.textContent
    b.onclick=()=>{
     const nodes=editor.view.dom.querySelectorAll('h1,h2,h3')
     nodes[i]?.scrollIntoView({behavior:'smooth',block:'start'})
     editor.chain().focus().setTextSelection(item.pos+1).run()
    }
    dom.append(b)
   })
  }
  draw();requestAnimationFrame(draw);editor.on('transaction',draw);editor.on('create',draw)
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,update:()=>{draw();return true},destroy(){editor.off('transaction',draw);editor.off('create',draw)}}
 }}
})
export const insertToc=ed=>ed.chain().focus().insertContent([{type:'toc'},{type:'paragraph'}]).run()

/* ---------- 视频 / 音频 / PDF ---------- */
const MEDIA={
 video:{name:'videoBlock',label:'视频',icon:Clapperboard,accept:'video/*',hint:'上传视频，或粘贴视频链接嵌入'},
 audio:{name:'audioBlock',label:'音频',icon:AudioLines,accept:'audio/*',hint:'上传音频，或粘贴音频链接嵌入'},
 pdf:{name:'pdfBlock',label:'PDF',icon:FileText,accept:'application/pdf,.pdf',hint:'上传 PDF，或粘贴 PDF 链接嵌入'}
}
function mediaNode(kind){
 const cfg=MEDIA[kind]
 return Node.create({
  name:cfg.name,group:'block',atom:true,draggable:true,selectable:true,
  addAttributes:()=>({aid:{default:''},name:{default:''},size:{default:0},mime:{default:''},src:{default:''}}),
  parseHTML:()=>[{tag:'div[data-media="'+kind+'"]',getAttrs:e=>({aid:validAttach(e.dataset.aid)?e.dataset.aid:'',name:e.dataset.name||'',src:web(e.dataset.src||'')})}],
  renderHTML:({node})=>['div',{'data-media':kind,'data-aid':node.attrs.aid,'data-name':node.attrs.name,'data-src':node.attrs.src},node.attrs.name||node.attrs.src||cfg.label],
  renderText:({node})=>node.attrs.name||node.attrs.src||cfg.label,
  addNodeView(){return ({node,editor,getPos})=>{
   let current=node,dead=false,progress=null
   const dom=el('div');dom.className='mediaBlock media-'+kind;dom.contentEditable='false'
   const srcOf=()=>validAttach(current.attrs.aid)?'/attachments/'+current.attrs.aid+'?inline=1':web(current.attrs.src)
   function upload(){
    const f=el('input');f.type='file';f.accept=cfg.accept
    f.onchange=async()=>{
     const file=f.files[0];if(!file)return
     const temp={id:'uploading-'+Math.random().toString(36).slice(2),name:file.name,size:file.size,mime:file.type||'',kind,uploading:0}
     registerAttachment(temp);progress=0;render()
     try{
      const meta=await uploadAttachmentFile(file,r=>{temp.uploading=r;progress=r;render()})
      replaceAttachment(temp,{id:meta.id,name:meta.name,size:meta.size,mime:meta.mime,kind})
      progress=null
      if(!dead)patchNode(editor,getPos,current,{aid:meta.id,name:meta.name,size:meta.size,mime:meta.mime,src:''})
     }catch(e){replaceAttachment(temp,null);progress=null;render();alert(e.message)}
    }
    f.click()
   }
   function embedForm(bar){
    bar.replaceChildren()
    const input=el('input');input.placeholder='粘贴 https://… 链接';input.inputMode='url';input.autocomplete='off';input.spellcheck=false
    const ok=el('button');ok.textContent='嵌入';ok.className='mediaOk'
    const note=el('small');note.textContent=cfg.hint
    const submit=()=>{
     const href=web(input.value.trim())
     if(!href){note.textContent='请输入完整的 http:// 或 https:// 地址';input.focus();return}
     patchNode(editor,getPos,current,{aid:'',name:'',size:0,mime:'',src:href})
    }
    ok.onclick=submit
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();submit()}if(e.key==='Escape'){e.preventDefault();render()}}
    bar.append(input,ok,note);input.focus()
   }
   function render(){
    dom.replaceChildren()
    const src=srcOf()
    if(progress!==null){
     const box=el('div');box.className='mediaEmpty'
     box.append(createElement(cfg.icon),'上传中 '+Math.round(progress*100)+'%')
     const bar=el('span');bar.className='attachProgress';bar.style.setProperty('--p',(progress*100)+'%')
     box.append(bar);dom.append(box);return
    }
    if(!src){
     const box=el('div');box.className='mediaEmpty'
     const head=el('div');head.className='mediaEmptyHead';head.append(createElement(cfg.icon),'添加'+cfg.label)
     const actions=el('div');actions.className='mediaActions'
     const up=el('button');up.append(createElement(Upload),'上传')
     up.onclick=upload
     const link=el('button');link.append(createElement(Link2),'嵌入链接')
     link.onclick=()=>embedForm(box)
     actions.append(up,link);box.append(head,actions);dom.append(box);return
    }
    let player
    if(kind==='video'){player=el('video');player.controls=true;player.preload='metadata';player.playsInline=true;player.src=src}
    else if(kind==='audio'){player=el('audio');player.controls=true;player.preload='metadata';player.src=src}
    else{player=el('iframe');player.src=src;player.title=current.attrs.name||'PDF 预览';player.setAttribute('sandbox','allow-scripts allow-same-origin');player.loading='lazy'}
    player.className='mediaPlayer'
    const bar=el('div');bar.className='mediaBar'
    const name=el('span');name.className='mediaName'
    name.textContent=current.attrs.name||current.attrs.src
    name.title=name.textContent
    if(current.attrs.size)name.textContent+=' · '+fmtSize(current.attrs.size)
    bar.append(createElement(cfg.icon),name)
    if(validAttach(current.attrs.aid)){
     const dl=el('a');dl.href='/attachments/'+current.attrs.aid;dl.download=current.attrs.name||cfg.label
     dl.title=dl.ariaLabel='下载';dl.append(createElement(Download));bar.append(dl)
    }
    const rep=el('button');rep.title=rep.ariaLabel='更换';rep.append(createElement(Upload));rep.onclick=upload;bar.append(rep)
    dom.append(player,bar)
   }
   render()
   return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
    update(next){if(next.type!==current.type)return false;current=next;render();return true},
    destroy(){dead=true}}
  }}
 })
}
export const VideoBlock=mediaNode('video')
export const AudioBlock=mediaNode('audio')
export const PdfBlock=mediaNode('pdf')
export const insertMedia=(ed,kind)=>ed.chain().focus().insertContent([{type:MEDIA[kind].name},{type:'paragraph'}]).run()

/* ---------- 公式 KaTeX ---------- */
let katexModule=null
function renderTex(target,tex,display){
 target.dataset.tex=tex||''
 if(!document.querySelector('link[data-katex]')){const l=el('link');l.rel='stylesheet';l.href='/katex/katex.min.css';l.dataset.katex='';document.head.append(l)}
 const draw=katex=>{if(target.dataset.tex!==(tex||''))return
  try{target.innerHTML=katex.renderToString(tex||'',{displayMode:display,throwOnError:true,strict:false});target.classList.remove('mathError')}
  catch(e){target.replaceChildren(createElement(TriangleAlert),String(e.message||e).replace(/^KaTeX parse error:\s*/,''));target.classList.add('mathError')}}
 if(katexModule){draw(katexModule);return true}
 target.textContent=tex||''
 import('katex').then(m=>{katexModule=m.default;draw(katexModule)})
 return true
}
export const MathBlock=Node.create({
 name:'mathBlock',group:'block',atom:true,draggable:true,selectable:true,
 addAttributes:()=>({tex:{default:''}}),
 parseHTML:()=>[{tag:'div[data-math]',getAttrs:e=>({tex:e.dataset.math||''})}],
 renderHTML:({node})=>['div',{'data-math':node.attrs.tex,class:'mathBlock'},node.attrs.tex],
 renderText:({node})=>'$$'+node.attrs.tex+'$$',
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node,editing=false
  const dom=el('div');dom.className='mathBlock';dom.contentEditable='false'
  function render(){
   dom.replaceChildren()
   if(editing){
    const input=el('textarea');input.className='mathInput';input.value=current.attrs.tex
    input.placeholder='输入 LaTeX 公式，如 \\frac{a}{b}';input.rows=2;input.spellcheck=false
    const preview=el('div');preview.className='mathPreview'
    const draw=()=>renderTex(preview,input.value.trim()||'\\text{预览}',true)
    input.oninput=draw;draw()
    const row=el('div');row.className='mathRow'
    const ok=el('button');ok.textContent='完成';ok.className='mediaOk'
    ok.onclick=()=>{editing=false;patchNode(editor,getPos,current,{tex:input.value.trim()});render()}
    const cancel=el('button');cancel.textContent='取消';cancel.onclick=()=>{editing=false;render()}
    row.append(ok,cancel);dom.append(input,preview,row);input.focus()
    input.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();editing=false;render()}
     if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();ok.click()}}
    return
   }
   const view=el('div');view.className='mathView';view.title='点击编辑公式'
   if(current.attrs.tex)renderTex(view,current.attrs.tex,true)
   else{view.append(createElement(Sigma),'点击输入公式');view.classList.add('mathEmpty')}
   view.onclick=()=>{editing=true;render()}
   dom.append(view)
  }
  render()
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
   update(next){if(next.type!==current.type)return false;current=next;if(!editing)render();return true}}
 }}
})
export const InlineMath=Node.create({
 name:'inlineMath',group:'inline',inline:true,atom:true,selectable:true,
 addAttributes:()=>({tex:{default:''}}),
 parseHTML:()=>[{tag:'span[data-math-inline]',getAttrs:e=>({tex:e.dataset.mathInline||''})}],
 renderHTML:({node})=>['span',{'data-math-inline':node.attrs.tex,class:'inlineMath'},node.attrs.tex],
 renderText:({node})=>'$'+node.attrs.tex+'$',
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node
  const dom=el('span');dom.className='inlineMath';dom.contentEditable='false';dom.title='点击编辑公式'
  const draw=()=>renderTex(dom,current.attrs.tex||'x',false)
  dom.onclick=e=>{
   e.preventDefault();e.stopPropagation()
   const tex=prompt('行内公式（LaTeX）',current.attrs.tex)
   if(tex!==null)patchNode(editor,getPos,current,{tex:tex.trim()})
  }
  draw()
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
   update(next){if(next.type!==current.type)return false;current=next;draw();return true}}
 }}
})
export const insertMath=ed=>ed.chain().focus().insertContent([{type:'mathBlock'},{type:'paragraph'}]).run()
export function insertInlineMath(ed){
 const tex=prompt('行内公式（LaTeX）','E = mc^2')
 if(tex===null||!tex.trim())return
 ed.chain().focus().insertContent({type:'inlineMath',attrs:{tex:tex.trim()}}).run()
}

/* ---------- 折叠标题 ---------- */
export const ToggleHeading=Node.create({
 name:'toggleHeading',group:'block',content:'heading block*',defining:true,
 addAttributes:()=>({level:{default:1},open:{default:true}}),
 parseHTML:()=>[{tag:'div[data-toggle-heading]',getAttrs:e=>({level:Math.min(3,Math.max(1,Number(e.dataset.level)||1)),open:e.dataset.open!=='false'})}],
 renderHTML:({node})=>['div',{'data-toggle-heading':'','data-level':node.attrs.level,'data-open':String(node.attrs.open!==false),class:'toggleHeading'},0],
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node
  const dom=el('div');dom.className='toggleHeading'
  const btn=el('button');btn.type='button';btn.className='thToggle'
  btn.append(createElement(ChevronRight))
  const body=el('div');body.className='thBody'
  const sync=()=>{
   dom.dataset.level=current.attrs.level
   dom.dataset.open=String(current.attrs.open!==false)
   btn.removeAttribute('title');btn.ariaLabel=current.attrs.open===false?'展开':'折叠'
   btn.setAttribute('aria-expanded',String(current.attrs.open!==false))
  }
  btn.onmousedown=e=>e.preventDefault()
  btn.onclick=()=>patchNode(editor,getPos,current,{open:current.attrs.open===false})
  dom.append(btn,body);sync()
  return {dom,contentDOM:body,
   update(next){if(next.type!==current.type)return false;current=next;sync();return true}}
 }}
})
export function insertToggleHeading(ed,level){
 const at=ed.state.selection.from
 ed.chain().focus().insertContent({type:'toggleHeading',attrs:{level,open:true},content:[
  {type:'heading',attrs:{level}},{type:'paragraph'}]}).setTextSelection(at+2).run()
}

/* ---------- @日期提及 ---------- */
export function fmtDate(iso){
 const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso||'')
 if(!m)return iso||'日期'
 const d=new Date(Number(m[1]),Number(m[2])-1,Number(m[3]))
 const today=new Date();today.setHours(0,0,0,0)
 const diff=Math.round((d-today)/86400000)
 const base=d.getFullYear()+'年'+(d.getMonth()+1)+'月'+d.getDate()+'日'
 if(diff===0)return '今天 '+base
 if(diff===1)return '明天 '+base
 if(diff===-1)return '昨天 '+base
 return base
}
const isoOf=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')
const parseIso=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s||'');return m?new Date(Number(m[1]),Number(m[2])-1,Number(m[3])):null}
// 独立日期选择：Notion 式小日历，默认选中今天，点选即生效。
function pickDate(initial,done,anchor){
 document.querySelector('.datePicker')?.remove()
 const today=new Date();today.setHours(0,0,0,0)
 const selected=parseIso(initial)||today
 let view=new Date(selected.getFullYear(),selected.getMonth(),1)
 const pop=el('div');pop.className='datePicker';pop.setAttribute('role','dialog');pop.ariaLabel='选择日期'
 const head=el('div');head.className='dateHead'
 const title=el('span');title.className='dateTitle'
 const prev=el('button');prev.type='button';prev.ariaLabel='上个月';prev.append(createElement(ChevronLeft))
 const next=el('button');next.type='button';next.ariaLabel='下个月';next.append(createElement(ChevronRight))
 const nav=el('span');nav.className='dateNav';nav.append(prev,next)
 head.append(title,nav)
 const week=el('div');week.className='dateWeek'
 for(const w of ['一','二','三','四','五','六','日']){const s=el('span');s.textContent=w;week.append(s)}
 const grid=el('div');grid.className='dateGrid'
 const quick=el('div');quick.className='dateQuick'
 const close=()=>{
  pop.remove()
  document.removeEventListener('pointerdown',outside,true)
  document.removeEventListener('keydown',onKey,true)
 }
 const pick=d=>{close();done(isoOf(d))}
 for(const [label,offset] of [['昨天',-1],['今天',0],['明天',1]]){
  const b=el('button');b.type='button';b.textContent=label
  if(offset===0)b.classList.add('dateQuickToday')
  b.onclick=()=>pick(new Date(today.getFullYear(),today.getMonth(),today.getDate()+offset))
  quick.append(b)
 }
 function draw(){
  title.textContent=view.getFullYear()+'年'+(view.getMonth()+1)+'月'
  grid.replaceChildren()
  const first=new Date(view.getFullYear(),view.getMonth(),1)
  const start=new Date(view.getFullYear(),view.getMonth(),1-((first.getDay()+6)%7))
  for(let i=0;i<42;i++){
   const d=new Date(start.getFullYear(),start.getMonth(),start.getDate()+i)
   const b=el('button');b.type='button';b.className='dateDay';b.textContent=d.getDate()
   if(d.getMonth()!==view.getMonth())b.classList.add('dateOther')
   if(isoOf(d)===isoOf(today))b.classList.add('dateToday')
   if(isoOf(d)===isoOf(selected)){b.classList.add('dateSelected');b.setAttribute('aria-current','date')}
   b.ariaLabel=fmtDate(isoOf(d))
   b.onclick=()=>pick(d)
   grid.append(b)
  }
 }
 prev.onclick=()=>{view=new Date(view.getFullYear(),view.getMonth()-1,1);draw()}
 next.onclick=()=>{view=new Date(view.getFullYear(),view.getMonth()+1,1);draw()}
 pop.append(head,week,grid,quick);draw();document.body.append(pop)
 const r=anchor||{left:innerWidth/2-130,top:innerHeight/2-170,bottom:innerHeight/2-140}
 const w=pop.offsetWidth,h=pop.offsetHeight
 pop.style.left=Math.max(8,Math.min(innerWidth-w-8,r.left))+'px'
 pop.style.top=(r.bottom+8+h<=innerHeight-8?r.bottom+8:Math.max(8,r.top-h-8))+'px'
 const outside=e=>{if(!pop.contains(e.target))close()}
 const onKey=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}}
 setTimeout(()=>{
  document.addEventListener('pointerdown',outside,true)
  document.addEventListener('keydown',onKey,true)
  pop.querySelector('.dateSelected')?.focus()
 })
}
export const DateMention=Node.create({
 name:'dateMention',group:'inline',inline:true,atom:true,selectable:true,
 addAttributes:()=>({date:{default:''}}),
 parseHTML:()=>[{tag:'span[data-date]',getAttrs:e=>({date:e.dataset.date||''})}],
 renderHTML:({node})=>['span',{'data-date':node.attrs.date,class:'dateMention'},fmtDate(node.attrs.date)],
 renderText:({node})=>'@'+fmtDate(node.attrs.date),
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node
  const dom=el('span');dom.className='dateMention';dom.contentEditable='false'
  const draw=()=>{dom.replaceChildren(createElement(Calendar),fmtDate(current.attrs.date))}
  dom.onclick=e=>{e.preventDefault();e.stopPropagation();pickDate(current.attrs.date,v=>patchNode(editor,getPos,current,{date:v}),dom.getBoundingClientRect())}
  draw()
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
   update(next){if(next.type!==current.type)return false;current=next;draw();return true}}
 }}
})
export const insertDate=ed=>{
 let anchor=null
 try{anchor=ed.view.coordsAtPos(ed.state.selection.from)}catch{}
 pickDate('',v=>ed.chain().focus().insertContent({type:'dateMention',attrs:{date:v}}).run(),anchor)
}

/* ---------- 上标 / 下标 / 对齐 ---------- */
export const Superscript=Mark.create({
 name:'superscript',excludes:'subscript',
 parseHTML:()=>[{tag:'sup'}],renderHTML:()=>['sup',{},0],
 addKeyboardShortcuts:()=>({'Mod-Shift-=':()=>this.editor.chain().focus().toggleMark('superscript').run()})
})
export const Subscript=Mark.create({
 name:'subscript',excludes:'superscript',
 parseHTML:()=>[{tag:'sub'}],renderHTML:()=>['sub',{},0],
 addKeyboardShortcuts:()=>({'Mod-Shift--':()=>this.editor.chain().focus().toggleMark('subscript').run()})
})
export const TextAlign=Extension.create({
 name:'textAlign',
 addGlobalAttributes:()=>[{
  types:['paragraph','heading'],
  attributes:{textAlign:{default:null,
   parseHTML:e=>['left','center','right','justify'].includes(e.style.textAlign)?e.style.textAlign:null,
   renderHTML:a=>a.textAlign&&a.textAlign!=='left'?{style:'text-align:'+a.textAlign}:{}}}
 }]
})
export function setAlign(ed,align){
 const {from,to}=ed.state.selection
 let tr=ed.state.tr
 ed.state.doc.nodesBetween(from,to,(node,pos)=>{
  if(['paragraph','heading'].includes(node.type.name))
   tr=tr.setNodeMarkup(pos,null,{...node.attrs,textAlign:align==='left'?null:align})
 })
 if(tr.docChanged)ed.view.dispatch(tr)
 ed.commands.focus()
}
