// 真渲染回归：合成工作区逐块验证 Notion 控件批（TOC/媒体/PDF/公式/
// 折叠标题/日期/上下标/对齐/callout/面包屑/反向链接/斜杠菜单）。
import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {mkdtempSync,copyFileSync,cpSync,readdirSync,existsSync} from 'node:fs'
import {tmpdir,homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'folio-notion-')),url='http://127.0.0.1:18788'
copyFileSync('server.py',join(dir,'server.py'))
cpSync('public',join(dir,'public'),{recursive:true})
const s=spawn('python3',['server.py'],{cwd:dir,env:{...process.env,BIND:'127.0.0.1',PORT:'18788'},stdio:'ignore'})
const cache=join(homedir(),'.cache/ms-playwright')
const exe=readdirSync(cache).filter(d=>d.startsWith('chromium')).sort()
 .map(d=>[join(cache,d,'chrome-linux/chrome'),join(cache,d,'chrome-linux/headless_shell')]).flat().find(existsSync)
let browser
try{
 for(let i=0;i<50;i++){
  try{assert.equal((await fetch(url+'/api')).status,200);break}
  catch(e){if(i===49)throw e;await new Promise(r=>setTimeout(r,100))}
 }
 const up=async(name,type,bytes)=>{
  const r=await fetch(url+'/attachments?name='+encodeURIComponent(name),
   {method:'POST',headers:{'X-Folio-Format':'2','Content-Type':type},body:bytes})
  assert.equal(r.status,200);return r.json()
 }
 const vid=await up('clip.mp4','video/mp4',new Uint8Array(2048))
 const aud=await up('song.mp3','audio/mpeg',new Uint8Array(1024))
 const pdf=await up('doc.pdf','application/pdf',new TextEncoder().encode('%PDF-1.4 test'))
 // inline + Range
 const ranged=await fetch(url+'/attachments/'+vid.id+'?inline=1',{headers:{Range:'bytes=0-99'}})
 assert.equal(ranged.status,206);assert.equal(ranged.headers.get('content-type'),'video/mp4')
 assert.equal((await ranged.arrayBuffer()).byteLength,100)
 const dl=await fetch(url+'/attachments/'+vid.id)
 assert.match(dl.headers.get('content-disposition'),/attachment/)
 const evil=await up('x.html','text/html',new TextEncoder().encode('<script>1</script>'))
 const evilInline=await fetch(url+'/attachments/'+evil.id+'?inline=1')
 assert.match(evilInline.headers.get('content-disposition'),/attachment/)
 const P=(...content)=>({type:'paragraph',content})
 const T=(text,marks)=>({type:'text',text,...(marks?{marks}:{})})
 const doc={type:'doc',content:[
  {type:'toc'},
  {type:'heading',attrs:{level:1},content:[T('第一章')]},
  P(T('正文 '),T('上标',[{type:'superscript'}]),T(' 下标',[{type:'subscript'}]),
    {type:'inlineMath',attrs:{tex:'E=mc^2'}},{type:'dateMention',attrs:{date:'2026-12-29'}}),
  {type:'paragraph',attrs:{textAlign:'center'},content:[T('居中段落')]},
  {type:'heading',attrs:{level:2},content:[T('第二节')]},
  {type:'videoBlock',attrs:{aid:vid.id,name:vid.name,size:vid.size,mime:vid.mime,src:''}},
  {type:'audioBlock',attrs:{aid:aud.id,name:aud.name,size:aud.size,mime:aud.mime,src:''}},
  {type:'pdfBlock',attrs:{aid:pdf.id,name:pdf.name,size:pdf.size,mime:pdf.mime,src:''}},
  {type:'mathBlock',attrs:{tex:'\\frac{a}{b}=\\sqrt{x}'}},
  {type:'mathBlock',attrs:{tex:'\\frac{'}},
  {type:'toggleHeading',attrs:{level:2,open:false},content:[
   {type:'heading',attrs:{level:2},content:[T('折叠标题')]},
   P(T('折叠里的内容'))]},
  {type:'callout',attrs:{icon:'📌',color:'yellow'},content:[P(T('提示内容'))]},
  P(T('结尾'))
 ]}
 const pages=[
  {id:'root1',parent:null,title:'祖父页',icon:'',doc:{type:'doc',content:[P(T('根'))]}},
  {id:'mid1',parent:'root1',title:'父页',icon:'',doc:{type:'doc',content:[P(T('中'))]}},
  {id:'main1',parent:'mid1',title:'主页面',icon:'',doc,
   attachments:[{...vid,kind:'video'},{...aud,kind:'audio'},{...pdf,kind:'pdf'}]},
  {id:'ref1',parent:null,title:'引用页',icon:'',doc:{type:'doc',content:[
   P({type:'pageLink',attrs:{target:'main1'}})]}}
 ]
 const put=await fetch(url+'/api',{method:'PUT',headers:{'Content-Type':'application/json','X-Folio-Format':'2'},
  body:JSON.stringify({rev:0,body:{pages}})})
 assert.equal(put.status,200)
 browser=await chromium.launch(exe?{executablePath:exe}:{})
 const p=await browser.newPage({viewport:{width:1280,height:900}})
 const errors=[];p.on('pageerror',e=>{errors.push(String(e));console.log('PAGEERROR',e)});
 await p.goto(url)
 await p.waitForSelector('#library:not([hidden])')
 // 打开主页面（库里点）
 await p.click('#all');await p.waitForSelector('#rows button')
 await p.locator('#rows button',{hasText:'主页面'}).first().click()
 await p.waitForSelector('.tocBlock')
  const check=async(sel,n=1)=>assert.equal(await p.locator(sel).count(),n,sel)
 await check('.tocItem',3) // 第一章/第二节/折叠标题
 assert.match(await p.locator('.tocBlock').innerText(),/第一章/)
 await check('.media-video video');await check('.media-audio audio');await check('.media-pdf iframe')
 assert.equal(await p.locator('.media-pdf iframe').getAttribute('sandbox'),'allow-scripts allow-same-origin')
 await check('.mathBlock .katex');await check('.mathError')
 await check('.inlineMath .katex');await check('.dateMention')
 assert.match(await p.locator('.dateMention').innerText(),/2026年12月29日/)
 await check('.toggleHeading[data-open="false"]')
 assert.equal(await p.locator('.toggleHeading .thBody p').isVisible(),false)
 await p.click('.thToggle')
 await p.waitForSelector('.toggleHeading[data-open="true"]')
 assert.equal(await p.locator('.toggleHeading .thBody p').isVisible(),true)
 await check('.callout[data-color="yellow"]')
 assert.equal(await p.locator('.calloutIcon').innerText(),'📌')
 await check('sup');await check('sub')
 const align=await p.locator('.ProseMirror p',{hasText:'居中段落'}).evaluate(e=>e.style.textAlign)
 assert.equal(align,'center')
 // 面包屑完整路径 + 反向链接
 assert.match(await p.locator('#crumb').innerText(),/祖父页.*父页.*主页面/s)
 await check('#backlinks .backlinkRow')
 assert.match(await p.locator('#backlinks').innerText(),/引用页/)
 // 媒体条目不进底部附件列表
 assert.equal(await p.locator('#attachments').isVisible(),false)
 // 版本号
 assert.match(await p.locator('#version').innerText(),/v1\.0\.1/)
 // TOC 点击跳转不报错
 await p.locator('.tocItem').first().click()
 // 日期弹层：Notion 式日历，默认选中当前日期，点选即生效
 await p.locator('.dateMention').click()
 await p.waitForSelector('.datePicker')
 assert.equal(await p.locator('.datePicker .dateDay').count(),42)
 assert.equal(await p.locator('.datePicker .dateSelected').innerText(),'29')
 assert.match(await p.locator('.dateQuick').innerText(),/昨天[\s\S]*今天[\s\S]*明天/)
 await p.locator('.dateQuick button',{hasText:'明天'}).click()
 await p.waitForTimeout(200)
 assert.equal(await p.locator('.datePicker').count(),0)
 assert.match(await p.locator('.dateMention').innerText(),/明天|12月30日/)
 // 斜杠菜单新项 + 选中行撑满
 await p.locator('.ProseMirror>p',{hasText:'结尾'}).click()
 await p.keyboard.press('End');await p.keyboard.type(' /video',{delay:60})
 await p.waitForSelector('#slash:not([hidden])')
 assert.match(await p.locator('#slash').innerText(),/视频/)
 const widths=await p.evaluate(()=>{const m=document.querySelector('#slash').getBoundingClientRect(),b=document.querySelector('#slash button.active').getBoundingClientRect();return[m.width,b.width]})
 assert.ok(widths[0]-widths[1]<=12,'slash active row should fill menu width '+widths)
 await p.keyboard.press('Escape')
 if(process.env.SHOT)await p.screenshot({path:process.env.SHOT,fullPage:true})
 assert.deepEqual(errors,[])
 console.log('notion.test.mjs: all assertions passed')
}finally{
 await browser?.close();s.kill()
}
