import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {exportMarkdown} from './markdown.js'
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try{
 const p=await browser.newPage()
 p.setDefaultTimeout(4500)
 const old='a'.repeat(32),fresh='b'.repeat(32),deleted=[]
 let state={rev:1,body:{pages:[{id:'demo',icon:'',title:'附件测试',attachments:[{id:old,name:'old.txt',size:3}],doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'正文'},{type:'attachRef',attrs:{aid:old}}]}]}}]}}
 await p.route('http://localhost:18671/**',r=>{
  const req=r.request(),path=new URL(req.url()).pathname
  if(path==='/api'){
   if(req.method()==='PUT')state={rev:state.rev+1,body:req.postDataJSON().body}
   return r.fulfill({json:state})
  }
  if(path.startsWith('/attachments')){
   if(req.method()==='DELETE')deleted.push(path)
   return r.fulfill({json:{id:fresh,name:'new.txt',mime:'text/plain',size:3}})
  }
  if(!['/','/app.js','/style.css','/katex/katex.min.css'].includes(path))return r.abort()
  return r.fulfill({path:'public'+(path==='/'?'/index.html':path)})
 })
 const open=async()=>{await p.click('#rows button');await p.waitForSelector('#attachments .attachRow')}
 await p.goto('http://localhost:18671/');await open()
 const editor=p.locator('.ProseMirror')
 assert.equal((await editor.innerText()).trim(),'正文')
 await p.click('#more');const choose=p.waitForEvent('filechooser');await p.click('#insertAttach')
 await (await choose).setFiles({name:'new.txt',mimeType:'text/plain',buffer:Buffer.from('abc')})
 await p.waitForSelector('#attachments .attachLink[download="new.txt"]')
 assert.equal((await editor.innerText()).trim(),'正文')
 await editor.click();await p.keyboard.press('End');await p.keyboard.insertText('继续')
 await p.waitForFunction(()=>document.querySelector('#save').textContent==='已保存')
 const page=state.body.pages[0]
 assert.equal(page.attachments.length,2)
 assert(!JSON.stringify(page.doc).includes(fresh))
 assert.equal(exportMarkdown(page,[page]).split('old.txt').length,2)
 await p.reload();await open()
 assert.equal(await p.locator('.attachLink').count(),2)
 assert.equal((await editor.innerText()).trim(),'正文继续')
 assert.deepEqual(deleted,[])
 p.once('dialog',d=>d.accept())
 await p.locator('.attachDel').first().click()
 await p.waitForFunction(()=>document.querySelectorAll('.attachRow').length===1)
 assert.equal((await editor.innerText()).trim(),'正文继续')
 assert.deepEqual(deleted,['/attachments/'+old])
 console.log('PASS footer-only attachments: legacy, upload, editing, export, reload, explicit removal')
}finally{await browser.close()}
