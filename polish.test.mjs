import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'

const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
try{
 const p=await browser.newPage({viewport:{width:1240,height:850}})
 p.setDefaultTimeout(4500)
 const errors=[]
 p.on('pageerror',e=>errors.push(String(e)))
 const shot=async name=>{if(process.env.SHOT)await p.screenshot({path:process.env.SHOT+name+'.png'})}
 let ready,fail=false
 const gate=new Promise(r=>{ready=r})
 const text=value=>({type:'text',text:value})
 const content=[
  {type:'paragraph',content:[{type:'dateMention',attrs:{date:'2026-12-29'}},text('项目进度')]},
  {type:'paragraph'}, {type:'paragraph',content:[text('本周安排')]},
  {type:'picture',attrs:{id:'a'.repeat(64),align:'center',width:24,caption:'山景'}},
  {type:'paragraph',content:[text('下一步')]}
 ]
 await p.route('http://localhost:18670/**',async r=>{
  const path=new URL(r.request().url()).pathname
  if(path==='/api'){
   await gate
   if(fail)return r.fulfill({status:503,body:'offline'})
   return r.fulfill({json:{rev:2,body:{pages:[{title:'项目计划',id:'1',icon:'',doc:{type:'doc',content}}]}}})
  }
  if(path.startsWith('/media/'))return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="200" height="135"><path fill="#648096" d="M0 0H200V135H0z"/><path fill="#334454" d="M0 35L190 130H0Z"/></svg>'})
  if(!['/','/app.js','/style.css','/katex/katex.min.css'].includes(path))return r.abort()
  return r.fulfill({path:'public'+(path==='/'?'/index.html':path)})
 })
 await p.goto('http://localhost:18670/')
 await p.waitForSelector('#boot')
 assert(await p.locator('#boot i').first().evaluate(n=>getComputedStyle(n).animationName!=='none'))
 await shot('loading');ready()
 await p.click('#rows button');await p.waitForSelector('.dateMention')
 await p.waitForTimeout(250)
 const gap=await p.locator('.dateMention').evaluate(n=>{
  const range=document.createRange();range.selectNodeContents(n.nextSibling)
  return range.getBoundingClientRect().left-n.getBoundingClientRect().right
 })
 assert(gap>=4,'date gap '+gap)
 await p.click('.picCaption')
 const bounds=sel=>p.locator(sel).first().boundingBox()
 const cap=await bounds('.picCaption'),frame=await bounds('.picFrame')
 assert(cap.y-frame.y-frame.height>=4)
 assert(Math.abs(cap.width-(await bounds('.ProseMirror')).width)<2)
 await shot('caption')
 const root=await bounds('.ProseMirror'),title=await bounds('#title')
 const x=root.x-45,y=title.y+3,end=root.y+root.height+20
 async function sweep(ax,ay,bx,by){
  await p.mouse.move(ax,ay);await p.mouse.down();await p.mouse.move(bx,by,{steps:8});await p.mouse.up()
 }
 await sweep(x,y,x+15,end);assert.equal(await p.locator('.picked').count(),0)
 await sweep(root.x+root.width+20,end,x,y);assert.equal(await p.locator('.picked').count(),5)
 await p.keyboard.press('Escape')
 await sweep(x,y,root.x+root.width+15,end)
 await p.waitForTimeout(180)
 assert.equal(await p.locator('.picked').count(),5)
 await p.keyboard.press('Escape')
 await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(root.x+root.width+15,end,{steps:8})
 await p.waitForSelector('.picked');await shot('selection')
 await p.keyboard.press('Escape');await p.mouse.up()
 assert.equal(await p.locator('.picked').count(),0)
 assert(await p.locator('#marquee').isHidden())
 fail=true;await p.reload();await p.waitForSelector('#error')
 assert.equal(await p.locator('#boot').count(),0)
 assert.deepEqual(errors,[])
 console.log('PASS skeleton, failure exit, date gap, caption, blank blocks, two-axis selection, reverse drag, Esc')
}finally{await browser.close()}
