// Markdown -> ProseMirror JSON, hand-written to match the editor schema.
// Remote/data images become picture placeholders (attrs.id === '') and are
// listed in `images` in document order; the caller uploads them and fills
// in real media ids, or downgrades failures to a link paragraph.
const LANGS={js:'javascript',javascript:'javascript',ts:'typescript',typescript:'typescript',py:'python',python:'python',html:'xml',xml:'xml',css:'css',sh:'bash',shell:'bash',bash:'bash',zsh:'bash',json:'json',sql:'sql',java:'java',go:'go',cpp:'cpp','c++':'cpp',cs:'csharp',csharp:'csharp',php:'php',rs:'rust',rust:'rust',yaml:'yaml',yml:'yaml',md:'markdown',markdown:'markdown',c:'c',rb:'ruby',ruby:'ruby',swift:'swift',kt:'kotlin',kotlin:'kotlin',plaintext:'plaintext',text:'plaintext',txt:'plaintext'}
const ENT={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' '}
const decode=s=>s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi,(m,e)=>{
 if(e[0]==='#'){const n=parseInt(e.slice(e[1]==='x'?2:1),e[1]==='x'?16:10);return Number.isFinite(n)?String.fromCodePoint(n):m}
 return ENT[e.toLowerCase()]??m
})
const text=(t,marks)=>t?{type:'text',text:t,...(marks.length?{marks}:{})}:null
const para=content=>({type:'paragraph',...(content?.length?{content}:{})})

// Inline parsing. `marks` accumulates; code spans and escapes win first.
function inline(src,marks=[]){
 const out=[]
 let buf='',i=0
 const flush=()=>{const n=text(decode(buf),marks);if(n)out.push(n);buf=''}
 const push=(nodes)=>{flush();out.push(...nodes)}
 while(i<src.length){
  const rest=src.slice(i),c=src[i]
  if(c==='\\'&&/\\[\\`*_{}[\]()#+\-.!|~<>]/.test(rest.slice(0,2))){buf+=rest[1];i+=2;continue}
  let m
  if(c==='`'&&(m=rest.match(/^(`+)([\s\S]*?)\1(?!`)/))){
   let code=m[2].replace(/\n/g,' ')
   if(code.length>1&&code.startsWith(' ')&&code.endsWith(' ')&&code.trim())code=code.slice(1,-1)
   push([text(code,[...marks.filter(x=>x.type!=='code'),{type:'code'}])].filter(Boolean));i+=m[0].length;continue
  }
  // Image inline among text: keep as a labelled link/placeholder text.
  if((m=rest.match(/^!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/))){
   const alt=m[1]||'图片'
   if(/^https?:\/\//i.test(m[2]))push(inline(alt,[...marks,{type:'link',attrs:{href:m[2]}}]))
   else buf+='[图片: '+alt+']('+m[2]+')'
   i+=m[0].length;continue
  }
  if((m=rest.match(/^\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/))){
   const href=m[2]
   push(inline(m[1],/^https?:\/\//i.test(href)?[...marks,{type:'link',attrs:{href}}]:marks))
   i+=m[0].length;continue
  }
  if((m=rest.match(/^<(https?:\/\/[^>\s]+)>/))){
   push([text(m[1],[...marks,{type:'link',attrs:{href:m[1]}}])]);i+=m[0].length;continue
  }
  if((m=rest.match(/^(\*\*\*|___)([\s\S]+?)\1/))){
   push(inline(m[2],[...marks,{type:'bold'},{type:'italic'}]));i+=m[0].length;continue
  }
  if((m=rest.match(/^(\*\*|__)([\s\S]+?)\1/))){
   push(inline(m[2],[...marks,{type:'bold'}]));i+=m[0].length;continue
  }
  if((m=rest.match(/^~~([\s\S]+?)~~/))){
   push(inline(m[1],[...marks,{type:'strike'}]));i+=m[0].length;continue
  }
  if((m=rest.match(/^==([\s\S]+?)==/))){
   push(inline(m[1],[...marks,{type:'highlight'}]));i+=m[0].length;continue
  }
  if((m=rest.match(/^\*([^*\n]+)\*/))||(m=rest.match(/^_([^_\n]+)_/))){
   push(inline(m[1],[...marks,{type:'italic'}]));i+=m[0].length;continue
  }
  if((m=rest.match(/^https?:\/\/[^\s<>()[\]]+/))&&(i===0||/\s/.test(src[i-1]))){
   const href=m[0].replace(/[，。；：、）】]+$/,'')
   push([text(href,[...marks,{type:'link',attrs:{href}}])]);i+=href.length;continue
  }
  buf+=c;i++
 }
 flush()
 return out
}
const plain=src=>inline(src).map(n=>n.text).join('')

const splitRow=line=>{
 let s=line.trim()
 if(s.startsWith('|'))s=s.slice(1)
 if(s.endsWith('|')&&!s.endsWith('\\|'))s=s.slice(0,-1)
 const cells=[];let cur=''
 for(let i=0;i<s.length;i++){
  if(s[i]==='\\'&&s[i+1]==='|'){cur+='|';i++}
  else if(s[i]==='|'){cells.push(cur.trim());cur=''}
  else cur+=s[i]
 }
 cells.push(cur.trim())
 return cells
}
const isTableSep=line=>/^\s*\|?[\s:|-]+\|?\s*$/.test(line)&&line.includes('-')&&splitRow(line).every(c=>/^:?-{1,}:?$/.test(c))

const LIST=/^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
function parseList(lines,start){
 // Collect items with their indent; nested lines belong to the last item.
 const items=[];let i=start
 while(i<lines.length){
  const line=lines[i]
  if(!line.trim()){ // blank: continue only if a later line is still list-ish
   let j=i+1;while(j<lines.length&&!lines[j].trim())j++
   if(j<lines.length&&(LIST.test(lines[j])||/^\s{2,}\S/.test(lines[j]))){i=j;continue}
   break
  }
  const m=line.match(LIST)
  if(m){
   const indent=m[1].replace(/\t/g,'  ').length,ordered=/\d/.test(m[2]),task=/^\[[ xX]\]\s/.test(m[3])
   if(items.length&&indent===items[0].indent&&(ordered!==items[0].ordered||task!==items[0].task))break
   items.push({indent,ordered,task,num:parseInt(m[2])||1,lines:[m[3]]});i++;continue
  }
  if(/^\s{2,}\S/.test(line)&&items.length){items[items.length-1].lines.push(line);i++;continue}
  break
 }
 const base=Math.min(...items.map(x=>x.indent))
 const build=(list)=>{
  const first=list[0]
  const task=first.lines[0].match(/^\[([ xX])\]\s/)
  const type=task?'taskList':first.ordered?'orderedList':'bulletList'
  const node={type,content:[]}
  if(type==='orderedList'&&first.num!==1)node.attrs={start:first.num}
  let k=0
  while(k<list.length){
   const item=list[k],children=[]
   let head=item.lines[0],checked
   const tm=head.match(/^\[([ xX])\]\s+(.*)$/)
   if(type==='taskList'&&tm){checked=tm[1].toLowerCase()==='x';head=tm[2]}
   children.push(para(inline(head)))
   // Continuation / nested content inside this item.
   const rest=item.lines.slice(1)
   if(rest.length){
    const dedented=rest.map(l=>l.replace(new RegExp('^\\s{0,'+(item.indent+2)+'}'),''))
    children.push(...parseBlocks(dedented.join('\n'),null))
   }
   k++
   const nested=[]
   while(k<list.length&&list[k].indent>item.indent)nested.push(list[k++])
   if(nested.length)children.push(build(nested))
   const li={type:type==='taskList'?'taskItem':'listItem',content:children}
   if(type==='taskList')li.attrs={checked:!!checked}
   node.content.push(li)
  }
  return node
 }
 return {node:build(items.filter(x=>x.indent>=base)),next:i}
}

function parseBlocks(src,images){
 const lines=src.replace(/\r\n?/g,'\n').split('\n')
 const out=[];let i=0
 const isBlockStart=(line,next)=>{
  return /^#{1,6}\s/.test(line)||/^```|^~~~/.test(line)||/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)
   ||/^>/.test(line)||LIST.test(line)||(line.includes('|')&&next!==undefined&&isTableSep(next))
 }
 while(i<lines.length){
  const line=lines[i]
  if(!line.trim()){i++;continue}
  let m
  if((m=line.match(/^(```+|~~~+)\s*([\w+#.-]*)\s*$/))){
   const fence=m[1][0],lang=LANGS[(m[2]||'').toLowerCase()]||'plaintext',buf=[];i++
   while(i<lines.length&&!new RegExp('^'+(fence==='`'?'```':'~~~')).test(lines[i]))buf.push(lines[i++])
   i++ // closing fence (or EOF)
   out.push({type:'codeBlock',attrs:{language:lang},...(buf.length?{content:[{type:'text',text:buf.join('\n')}]}:{})})
   continue
  }
  if((m=line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))){
   out.push({type:'heading',attrs:{level:m[1].length},content:inline(m[2])});i++;continue
  }
  if(/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)){out.push({type:'horizontalRule'});i++;continue}
  if(/^>/.test(line)){
   const buf=[]
   while(i<lines.length&&(/^>/.test(lines[i])||(lines[i].trim()&&buf.length&&!/^#{1,6}\s/.test(lines[i])))){
    buf.push(lines[i].replace(/^>\s?/,''));i++
    if(i<lines.length&&!lines[i].trim())break
   }
   const inner=parseBlocks(buf.join('\n'),images)
   out.push({type:'blockquote',content:inner.length?inner:[para()]})
   continue
  }
  if(line.includes('|')&&i+1<lines.length&&isTableSep(lines[i+1])){
   const head=splitRow(line),rows=[];i+=2
   while(i<lines.length&&lines[i].trim()&&lines[i].includes('|'))rows.push(splitRow(lines[i++]))
   const width=head.length
   const cell=(type,v)=>({type,content:[para(inline(v??''))]})
   out.push({type:'table',content:[
    {type:'tableRow',content:head.map(v=>cell('tableHeader',v))},
    ...rows.map(r=>({type:'tableRow',content:Array.from({length:width},(_,c)=>cell('tableCell',r[c]))}))
   ]})
   continue
  }
  if(LIST.test(line)){
   const {node,next}=parseList(lines,i);out.push(node);i=next;continue
  }
  // Setext heading / paragraph (collect until blank or a block start).
  const buf=[line];i++
  while(i<lines.length&&lines[i].trim()&&!isBlockStart(lines[i],lines[i+1])){
   if(/^(=+|-+)\s*$/.test(lines[i])&&buf.length===1){
    out.push({type:'heading',attrs:{level:lines[i][0]==='='?1:2},content:inline(buf[0].trim())})
    buf.length=0;i++;break
   }
   buf.push(lines[i++])
  }
  if(!buf.length)continue
  const joined=buf.join('\n').trim()
  // Split out block-level images: ![alt](src) on their own or inline.
  const imgRe=/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g
  if(images&&imgRe.test(joined)){
   imgRe.lastIndex=0;let last=0,mm
   const emitText=s=>{const t=s.replace(/\n/g,' ').trim();if(t)out.push(para(inline(t)))}
   while((mm=imgRe.exec(joined))){
    emitText(joined.slice(last,mm.index))
    const [,alt,srcUrl]=mm
    if(/^(https?:|data:image\/)/i.test(srcUrl)){
     images.push({alt,src:srcUrl})
     out.push({type:'picture',attrs:{id:'',caption:alt||'',width:100,align:'center'}})
    }else{
     images.push({alt,src:srcUrl,local:true})
     out.push(para([{type:'text',text:'[图片: '+(alt||srcUrl)+']('+srcUrl+')'}]))
    }
    last=mm.index+mm[0].length
   }
   emitText(joined.slice(last))
   continue
  }
  out.push(para(inline(joined.replace(/\n/g,' '))))
 }
 return out
}

export function parseMarkdown(source,filename=''){
 let src=String(source??'').replace(/^﻿/,'')
 let title=''
 const fm=src.match(/^---\n([\s\S]*?)\n---\s*\n?/)
 if(fm){
  const t=fm[1].match(/^title:\s*["']?(.*?)["']?\s*$/m)
  if(t)title=t[1].trim()
  src=src.slice(fm[0].length)
 }
 const images=[]
 let content=parseBlocks(src,images)
 if(!title){
  const h1=content.find(n=>n.type==='heading'&&n.attrs.level===1)
  if(h1){
   title=h1.content.map(n=>n.text||'').join('').trim()
   if(title&&content[0]===h1)content=content.slice(1)
  }
 }
 if(!title)title=filename.replace(/\.(md|markdown|txt)$/i,'').trim()
 if(!content.length)content=[para()]
 return {title,doc:{type:'doc',content},images}
}

/* ---------- ProseMirror JSON -> Markdown 导出 ---------- */
const esc=s=>String(s??'').replace(/([\\`*_[\]])/g,'\\$1')
export function exportMarkdown(page,pages=[]){
 const titleOf=id=>pages.find(p=>p.id===id)?.title||'无标题'
 function inline(nodes=[]){
  return nodes.map(n=>{
   if(n.type==='attachRef')return ''
   if(n.type==='pageLink')return '[['+titleOf(n.attrs?.target)+']]'
   if(n.type==='inlineMath')return '$'+(n.attrs?.tex||'')+'$'
   if(n.type==='dateMention')return '@'+(n.attrs?.date||'')
   if(n.type==='hardBreak')return '  \n'
   let t=n.text||''
   const marks=n.marks||[]
   if(marks.some(m=>m.type==='code'))return '`'+t.replace(/`/g,'\\`')+'`'
   t=esc(t)
   if(marks.some(m=>m.type==='bold'))t='**'+t+'**'
   if(marks.some(m=>m.type==='italic'))t='*'+t+'*'
   if(marks.some(m=>m.type==='strike'))t='~~'+t+'~~'
   if(marks.some(m=>m.type==='highlight'))t='=='+t+'=='
   if(marks.some(m=>m.type==='underline'))t='<u>'+t+'</u>'
   if(marks.some(m=>m.type==='superscript'))t='<sup>'+t+'</sup>'
   if(marks.some(m=>m.type==='subscript'))t='<sub>'+t+'</sub>'
   const link=marks.find(m=>m.type==='link')
   if(link)t='['+t+']('+link.attrs.href+')'
   return t
  }).join('')
 }
 function blocks(nodes=[],depth=0){
  const out=[]
  for(const n of nodes){
   const a=n.attrs||{}
   switch(n.type){
    case 'heading':out.push('#'.repeat(a.level||1)+' '+inline(n.content));break
    case 'paragraph':out.push(inline(n.content));break
    case 'blockquote':out.push(blocks(n.content,depth).split('\n').map(l=>'> '+l).join('\n'));break
    case 'horizontalRule':out.push('---');break
    case 'codeBlock':out.push('```'+(a.language||'')+'\n'+(n.content?.map(c=>c.text).join('')||'')+'\n```');break
    case 'bulletList':case 'orderedList':case 'taskList':
     (n.content||[]).forEach((li,i)=>{
      const marker=n.type==='orderedList'?(i+(a.start||1))+'. ':n.type==='taskList'?'- ['+(li.attrs?.checked?'x':' ')+'] ':'- '
      const inner=blocks(li.content,depth+1).split('\n\n')
      out.push(marker+inner[0]+(inner.length>1?'\n'+inner.slice(1).join('\n\n').split('\n').map(l=>'  '+l).join('\n'):''))
     });break
    case 'table':{
     const rows=(n.content||[]).map(r=>(r.content||[]).map(c=>inline(c.content?.[0]?.content).replace(/\|/g,'\\|')))
     if(rows.length){
      out.push('| '+rows[0].join(' | ')+' |')
      out.push('| '+rows[0].map(()=>'---').join(' | ')+' |')
      rows.slice(1).forEach(r=>out.push('| '+r.join(' | ')+' |'))
     }
     break}
    case 'picture':out.push('!['+esc(a.caption||'图片')+']('+(a.id?'/media/'+a.id:'')+')');break
    case 'bookmark':out.push('['+esc(a.title||a.href||'书签')+']('+(a.href||'')+')');break
    case 'videoBlock':case 'audioBlock':case 'pdfBlock':
     out.push('['+esc(a.name||a.src||'媒体')+']('+(a.aid?'/attachments/'+a.aid:a.src||'')+')');break
    case 'recordBlock':{
     let segs=[];try{segs=JSON.parse(a.segments||'[]')}catch{}
     out.push('['+esc(a.name||'录音')+']('+(a.aid?'/attachments/'+a.aid:'')+')'+(segs.length?'\n\n'+segs.map(s=>s.text).join('\n'):''))
     break}
    case 'mapBlock':out.push('['+esc(a.title||a.name||'地图')+'](https://www.google.com/maps?q='+a.lat+','+a.lng+')');break
    case 'mathBlock':out.push('$$\n'+(a.tex||'')+'\n$$');break
    case 'toc':out.push('[TOC]');break
    case 'pageJump':out.push('[['+titleOf(a.target)+']]');break
    case 'callout':out.push('> '+(a.icon||'💡')+' '+blocks(n.content,depth).replace(/\n/g,'\n> '));break
    case 'toggleHeading':out.push(blocks(n.content,depth));break
    case 'details':{
     const summary=n.content?.find(c=>c.type==='detailsSummary')
     const content=n.content?.find(c=>c.type==='detailsContent')
     out.push('<details>\n<summary>'+inline(summary?.content)+'</summary>\n\n'+blocks(content?.content,depth)+'\n\n</details>')
     break}
    case 'split':case 'column':out.push(blocks(n.content,depth));break
    default:if(n.content)out.push(blocks(n.content,depth))
   }
  }
  return out.filter(x=>x!==undefined&&x!=='').join('\n\n')
 }
 let md='# '+(page.title||'无标题')+'\n\n'+blocks(page.doc?.content||[])
 const files=(page.attachments||[]).filter(x=>!x.kind&&/^[a-f0-9]{32}$/.test(x.id))
 if(files.length)md+='\n\n## 附件\n\n'+files.map((f,i)=>(i+1)+'. ['+esc(f.name||'附件')+'](/attachments/'+f.id+')').join('\n')
 return md.trim()+'\n'
}
