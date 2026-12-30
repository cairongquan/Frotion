import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import {createLowlight} from 'lowlight'
import bash from 'highlight.js/lib/languages/bash'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import diff from 'highlight.js/lib/languages/diff'
import go from 'highlight.js/lib/languages/go'
import java from 'highlight.js/lib/languages/java'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import kotlin from 'highlight.js/lib/languages/kotlin'
import markdown from 'highlight.js/lib/languages/markdown'
import php from 'highlight.js/lib/languages/php'
import plaintext from 'highlight.js/lib/languages/plaintext'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import sql from 'highlight.js/lib/languages/sql'
import swift from 'highlight.js/lib/languages/swift'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'
import {createElement,Copy,WrapText,Ellipsis,Check} from 'lucide'
const lowlight=createLowlight({bash,c,cpp,csharp,css,diff,go,java,javascript,json,kotlin,markdown,php,plaintext,python,rust,sql,swift,typescript,xml,yaml})
const names={plaintext:'纯文本',javascript:'JavaScript',typescript:'TypeScript',python:'Python',xml:'HTML / XML',css:'CSS',bash:'Bash',json:'JSON',sql:'SQL',java:'Java',go:'Go',cpp:'C++',csharp:'C#',php:'PHP',rust:'Rust',yaml:'YAML',markdown:'Markdown',c:'C',ruby:'Ruby',swift:'Swift',kotlin:'Kotlin'}
const langs=['plaintext',...lowlight.listLanguages().filter(x=>x!=='plaintext').sort()]
function copyText(text){
 if(navigator.clipboard?.writeText)return navigator.clipboard.writeText(text)
 const a=document.createElement('textarea')
 a.value=text;a.style.cssText='position:fixed;left:-5000px'
 document.body.append(a);a.select()
 const ok=document.execCommand('copy');a.remove()
 return ok?Promise.resolve():Promise.reject()
}
export const Code=CodeBlockLowlight.extend({
 addAttributes(){
  return {...this.parent(),wrap:{default:false,renderHTML:()=>({})}}
 },
 addNodeView(){return ({node,editor,getPos})=>{
  const make=t=>document.createElement(t)
  const dom=make('div'),pre=make('pre'),code=make('code'),tools=make('div'),select=make('select'),menu=make('div')
  dom.className='snippet';tools.className='snippetTools';tools.contentEditable='false'
  menu.className='snippetMenu';menu.hidden=true
  select.title=select.ariaLabel='代码语言'
  for(const lang of langs)select.add(new Option(names[lang]||lang,lang))
  tools.append(select)
  function patch(attrs){
   const pos=getPos();if(pos==null)return
   editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,null,{...node.attrs,...attrs}))
  }
  select.onchange=()=>{patch({language:select.value});editor.view.focus()}
  function tool(icon,label,action){
   const b=make('button');b.title=b.ariaLabel=label;b.append(createElement(icon))
   b.onmousedown=e=>e.preventDefault();b.onclick=action;tools.append(b);return b
  }
  const copy=tool(Copy,'复制代码',async()=>{
   try{await copyText(node.textContent);copy.replaceChildren(createElement(Check));setTimeout(()=>copy.replaceChildren(createElement(Copy)),1200)}
   catch{prompt('请手动复制',node.textContent)}
  })
  const wrap=tool(WrapText,'自动换行',()=>patch({wrap:!node.attrs.wrap}))
  const more=tool(Ellipsis,'代码块选项',()=>{menu.hidden=!menu.hidden;more.focus()})
  tools.onfocusout=e=>{if(!tools.contains(e.relatedTarget))menu.hidden=true}
  tools.onkeydown=e=>{if(e.key==='Escape'){menu.hidden=true;editor.view.focus()}}
  for(const [name,fn] of [
   ['创建副本',()=>editor.commands.insertContentAt(getPos()+node.nodeSize,node.toJSON())],
   ['转为正文',()=>editor.chain().focus().setTextSelection(getPos()+1).setParagraph().run()],
   ['删除代码块',()=>editor.commands.deleteRange({from:getPos(),to:getPos()+node.nodeSize})]
  ]){
   const b=make('button');b.textContent=name;b.onmousedown=e=>e.preventDefault();b.onclick=()=>{menu.hidden=true;fn()};menu.append(b)
  }
  tools.append(menu);pre.append(code);dom.append(tools,pre)
  function draw(){
   const lang=node.attrs.language||'plaintext'
   if(![...select.options].some(o=>o.value===lang))select.add(new Option(lang,lang))
   select.value=lang;wrap.classList.toggle('active',!!node.attrs.wrap)
   pre.classList.toggle('wrapped',!!node.attrs.wrap)
  }
  draw()
  return {dom,contentDOM:code,stopEvent:e=>tools.contains(e.target),
   ignoreMutation:m=>m.type!=='selection'&&!code.contains(m.target),
   update(next){if(next.type!==node.type)return false;node=next;draw();return true}}
 }}
}).configure({lowlight,defaultLanguage:'plaintext',enableTabIndentation:true})
