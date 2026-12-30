// 地图与编辑地点回归：距离/记录判定单测 + 合成多地点真渲染。
import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {mkdtempSync,copyFileSync,cpSync,readdirSync,existsSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir,homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {distanceM,shouldRecord,placeLabel} from './map.js'

const shenzhen={lat:22.5431,lng:114.0577,city:'深圳市',name:'深圳市 福田区'}
const near={lat:22.5450,lng:114.0590,city:'深圳市',name:'深圳市 福田区'}
const guangzhou={lat:23.1291,lng:113.2644,city:'广州市',name:'广州市 天河区'}
assert.ok(distanceM(shenzhen,near)<500)
assert.ok(distanceM(shenzhen,guangzhou)>50000)
assert.equal(shouldRecord([],shenzhen),true)
assert.equal(shouldRecord([{...shenzhen,t:1}],near),false)
assert.equal(shouldRecord([{...shenzhen,t:1}],guangzhou),true)
assert.equal(placeLabel(shenzhen),'深圳市 福田区')

const dir=mkdtempSync(join(tmpdir(),'folio-map-')),url='http://127.0.0.1:18790'
copyFileSync('server.py',join(dir,'server.py'))
cpSync('public',join(dir,'public'),{recursive:true})
mkdirSync(join(dir,'data'),{recursive:true})
// 测试用假 token：/map-config 应下发；地图瓦片加载失败也要有降级不崩
writeFileSync(join(dir,'data','mapbox_token'),process.env.MAPBOX_TOKEN||'pk.test-token')
const s=spawn('python3',['server.py'],{cwd:dir,env:{...process.env,BIND:'127.0.0.1',PORT:'18790'},stdio:'ignore'})
const cache=join(homedir(),'.cache/ms-playwright')
const exe=readdirSync(cache).filter(d=>d.startsWith('chromium')).sort()
 .map(d=>[join(cache,d,'chrome-linux/chrome'),join(cache,d,'chrome-linux/headless_shell')]).flat().find(existsSync)
let browser
try{
 for(let i=0;i<50;i++){
  try{assert.equal((await fetch(url+'/api')).status,200);break}
  catch(e){if(i===49)throw e;await new Promise(r=>setTimeout(r,100))}
 }
 const cfg=await (await fetch(url+'/map-config')).json()
 assert.ok(cfg.token.startsWith('pk.'))
 const doc=t=>({type:'doc',content:[{type:'paragraph',content:[{type:'text',text:t}]}]})
 const now=Date.now()
 const pages=[
  {id:'p1',parent:null,title:'深圳手记',icon:'',doc:doc('在深圳写的一页'),edited:now,
   places:[{t:now-86400000,...guangzhou},{t:now,...shenzhen}]},
  {id:'p2',parent:null,title:'广州出差记录',icon:'',doc:doc('广州一页'),edited:now-3600000,
   places:[{t:now-3600000,...guangzhou}]},
  {id:'p3',parent:null,title:'没有地点的页面',icon:'',doc:doc('无地点'),edited:now-7200000},
  {id:'p4',parent:null,title:'地图块页面',icon:'',edited:now-1000,
   doc:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'集合地点'}]},
    {type:'mapBlock',attrs:{lat:22.5431,lng:114.0577,name:'深圳市 福田区',title:'公司楼下',zoom:14}},
    {type:'paragraph'}]}}]
 const put=await fetch(url+'/api',{method:'PUT',headers:{'Content-Type':'application/json','X-Folio-Format':'2'},
  body:JSON.stringify({rev:0,body:{pages}})})
 assert.equal(put.status,200)
 browser=await chromium.launch({...(exe?{executablePath:exe}:{}),...(process.env.https_proxy?{proxy:{server:process.env.https_proxy,bypass:'127.0.0.1,localhost'}}:{})})
 const ctx=await browser.newContext({viewport:{width:1100,height:900},
  permissions:['geolocation'],geolocation:{latitude:22.5431,longitude:114.0577}})
 const p=await ctx.newPage()
 const errors=[];p.on('pageerror',e=>errors.push(String(e)));p.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text())});p.on('requestfailed',r=>console.log('REQFAIL',r.url().slice(0,120),r.failure()?.errorText))
 await p.goto(url)
 await p.waitForSelector('#library:not([hidden])')
 await p.click('#all');await p.waitForSelector('#rows button')
 await p.locator('#rows button',{hasText:'深圳手记'}).first().click()
 await p.waitForSelector('#placeStamp:not([hidden])')
 assert.match(await p.locator('#placeStamp').innerText(),/深圳市/)
 // 地点历史列表
 await p.click('#placeStamp')
 await p.waitForSelector('#placeHistory:not([hidden]) .placeRow')
 assert.equal(await p.locator('.placeRow').count(),2)
 assert.match(await p.locator('#placeHistory').innerText(),/广州市/)
 await p.screenshot({path:process.env.MAP_SHOT_PLACE||join(dir,'map-place.png')})
 await p.keyboard.press('Escape')
 // 编辑触发定位记录：同地点不重复记（<500m 同城市）
 await p.locator('#edit .tiptap, #edit [contenteditable]').first().click()
 await p.keyboard.type('补一句。')
 await p.waitForTimeout(2500)
 const after=await (await fetch(url+'/api')).json()
 const p1=after.body.pages.find(x=>x.id==='p1')
 assert.equal(p1.places.length,2,'same place must not duplicate history')
 // 内嵌地图块：标题/工具栏/高度
 await p.evaluate(()=>document.querySelector('#rows button[data-page-id="p4"]')?.click())
 await p.waitForSelector('.mapBlockFrame')
 assert.equal(await p.locator('.mapBlockCaption').inputValue(),'公司楼下')
 assert.equal(await p.locator('.mapBlockBar button').count(),6)
 assert.equal(await p.locator('.mapStaticImg').count(),1,'static map default')
 const frameH=await p.locator('.mapBlockFrame').evaluate(e=>e.clientHeight)
 assert.ok(frameH>=260&&frameH<=340,'map block height '+frameH)
 await p.hover('.mapBlockFrame')
 await p.screenshot({path:process.env.MAP_SHOT_BLOCK||join(dir,'map-block.png')})
 // 地图页（假 token 瓦片会失败，验证外壳/标记逻辑不崩；真 token 部署后验）
 await p.click('#mapView')
 await p.waitForSelector('#mapPage:not([hidden]) .mapHead')
 assert.match(await p.locator('.mapSub').innerText(),/3 个页面有编辑地点/)
 await p.waitForTimeout(process.env.MAPBOX_TOKEN?6000:1500)
 if(process.env.MAPBOX_TOKEN)assert.equal(await p.locator('#mapPage .mapPin').count(),3,'map pins incl block')
 await p.screenshot({path:process.env.MAP_SHOT||join(dir,'map-page.png')})
 // 浅色 + 窄屏
 await p.click('.mapClose')
 await p.click('#theme')
 await p.setViewportSize({width:390,height:800})
 await p.waitForTimeout(400)
 await p.screenshot({path:process.env.MAP_SHOT_NARROW||join(dir,'map-narrow.png')})
 assert.deepEqual(errors,[],'page errors: '+errors.join('; '))
 console.log('map.test.mjs OK')
}finally{
 await browser?.close();s.kill()
}
