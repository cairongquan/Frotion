import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
const browser=await chromium.launch({channel:process.env.BROWSER||'msedge'})
const errors=[]
const base=process.env.UI_BASE||'http://localhost:18669'
const metrics=!!process.env.UI_MEASURE
try{
 for(const width of [1366,820,390]){
  const p=await browser.newPage({viewport:{width,height:820},hasTouch:width<=850,reducedMotion:'no-preference'})
  p.setDefaultTimeout(4500)
  p.on('pageerror',e=>errors.push(String(e)))
  const pages=Array.from({length:100},(_,i)=>({id:'p'+i,title:'画室手记 '+i,icon:'',doc:{type:'doc',content:[{type:'paragraph'}]}}))
  if(!process.env.UI_BASE)await p.route(base+'/**',r=>{
   const path=new URL(r.request().url()).pathname
   if(!['/','/style.css','/app.js'].includes(path))return r.abort()
   return r.fulfill({path:'public'+(path==='/'?'/index.html':path)})
  })
  await p.route('**/api',r=>r.fulfill({json:{rev:1,body:{pages}}}))
  await p.addInitScript(light=>{localStorage.appearance=light?'light':'dark'},width===820)
  await p.goto(base)
  const click=s=>p.locator(s).first().click(),key=k=>p.keyboard.press(k)
  const within=async s=>{
   await p.waitForSelector(s)
   const box=await p.locator(s).first().boundingBox()
   if(!metrics)assert(box.x>=-1&&box.x+box.width<=width+1&&box.y>=-1&&box.y+box.height<=821,s+JSON.stringify(box))
  }
  await click('#create');await p.waitForSelector('#title')
  if(!metrics){
   assert.equal(await p.locator('body.dark').count(),width===820?0:1)
   const count=await p.evaluate(()=>{
    const entries=document.querySelectorAll('nav .pageEntry')
    entries[0].click();document.querySelectorAll('nav .pageEntry')[1].click()
    return document.querySelector('#scroll').getAnimations().length
   })
   assert.equal(count,1,'page transitions must replace rather than stack')
  }
  const result=await p.evaluate(()=>{
   const nav=document.querySelector('nav'),title=document.querySelector('#title')
   title.value=''
   const obs=new MutationObserver(()=>{})
   obs.observe(nav,{childList:true})
   const t=performance.now()
   for(let i=0;i<12;i++){
    title.value+='春';title.dispatchEvent(new Event('input',{bubbles:true}))
   }
   return [obs.takeRecords().length,Math.round(performance.now()-t),document.querySelector('header').scrollWidth-document.querySelector('header').clientWidth]
  })
  console.log(width,'nav mutations, sync ms, header overrun:',result)
  if(!metrics){assert.equal(result[0],0);assert(result[2]<=1)}
  if(!metrics){
   await p.waitForTimeout(250)
   assert.equal(await p.locator('#crumb span').innerText(),'春'.repeat(12))
   assert.equal(await p.locator('nav .pageEntry span').nth(1).textContent(),'春'.repeat(12))
   await click('#addIcon');await within('#icons');await key('Escape')
   await click('#more');await click('#insertImage');await within('.imagePanel');await key('Escape')
  }
  await click('#more');await within('#options')
  const motion=await p.locator('#options').evaluate(n=>getComputedStyle(n).animationName)
  assert.notEqual(motion,'none')
  if(!metrics){
   const heights=await p.locator('#options>button:visible').evaluateAll(nodes=>nodes.map(n=>n.offsetHeight))
   assert.equal(new Set(heights).size,1,'settings row alignment: '+heights)
  }
  await key('Escape')
  if(metrics){await p.close();continue}
  assert(await p.locator('#options').isHidden())
  await click('#more');await click('#gallery');await within('.coverGallery')
  await key('Escape');await click('#more');await click('#insertPage');await within('.jumpPicker')
  await key('Escape');await click('#more');await click('#insertBookmark');await click('.webEmpty');await within('.webForm')
  await key('Escape');await click('#more');await click('#insertTable');await p.waitForSelector('.sheet td')
  await click('.gridMore');await within('.sheetMenu');if(process.env.SHOT){await p.waitForTimeout(250);await p.screenshot({path:process.env.SHOT+width+'.png'})};await key('Escape')
  await click('#toggle');await p.waitForTimeout(260)
  if(width<=850)await p.mouse.click(width-16,135)
  else await click('#toggle')
  await p.waitForTimeout(260)
  assert.equal(await p.locator('body.open,body.closed').count(),0)
  await click('.sheet td');await p.keyboard.insertText('/');await within('#slash');await key('Escape')
  await p.emulateMedia({reducedMotion:'reduce'})
  await click('#more')
  assert.equal(await p.locator('#options').evaluate(n=>getComputedStyle(n).animationName),'none')
  await p.close()
 }
 assert.deepEqual(errors,[])
 console.log('PASS UI')
}finally{await browser.close()}
