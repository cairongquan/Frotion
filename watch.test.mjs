// Apple Watch 随时记回归：密钥校验、上传建页/子页面、重复判重、真渲染。
import {chromium} from 'playwright-core'
import {spawn,execFileSync} from 'node:child_process'
import {mkdtempSync,copyFileSync,cpSync,readdirSync,existsSync,readFileSync} from 'node:fs'
import {tmpdir,homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const dir=mkdtempSync(join(tmpdir(),'folio-watch-')),url='http://127.0.0.1:18790'
copyFileSync('server.py',join(dir,'server.py'))
cpSync('public',join(dir,'public'),{recursive:true})
let s=spawn('python3',['server.py'],{cwd:dir,env:{...process.env,BIND:'127.0.0.1',PORT:'18790'},stdio:'ignore'})
const cache=join(homedir(),'.cache/ms-playwright')
const exe=readdirSync(cache).filter(d=>d.startsWith('chromium')).sort()
 .map(d=>[join(cache,d,'chrome-linux/chrome'),join(cache,d,'chrome-linux/headless_shell')]).flat().find(existsSync)
let browser
try{
 for(let i=0;i<50;i++){
  try{assert.equal((await fetch(url+'/api')).status,200);break}
  catch(e){if(i===49)throw e;await new Promise(r=>setTimeout(r,100))}
 }
 // synthetic m4a (AAC) like a Watch recording
 const m4a=join(dir,'t.m4a')
 execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=440:duration=2','-c:a','aac',m4a,'-y'])
 const audio=readFileSync(m4a)
 const bad=await fetch(url+'/api/watch-upload',{method:'POST',headers:{'X-Watch-Key':'wrong'},body:audio})
 assert.equal(bad.status,401)
 const key=readFileSync(join(dir,'data/watch_key'),'utf8').trim()
 assert.ok(key.length>=24)
 const up=await fetch(url+'/api/watch-upload?name=watch.m4a',
  {method:'POST',headers:{'X-Watch-Key':key,'Content-Type':'audio/mp4',
   'X-Lat':'31.491','X-Lon':'120.311'},body:audio})
 assert.equal(up.status,200)
 const r1=await up.json()
 assert.equal(r1.ok,true);assert.equal(r1.page,'随时记');assert.match(r1.date,/^\d{4}-\d{2}-\d{2}$/)
 assert.equal(r1.duration,2)
 const dup=await fetch(url+'/api/watch-upload',
  {method:'POST',headers:{'Authorization':'Bearer '+key},body:audio})
 assert.equal((await dup.json()).duplicate,true)
 const ws=await (await fetch(url+'/api')).json()
 const top=ws.body.pages.find(p=>p.title==='随时记')
 const day=ws.body.pages.find(p=>p.title===r1.date)
 assert.ok(top&&day&&day.parent===top.id)
 assert.equal(day.attachments.length,1)
 assert.equal(r1.lat,31.491);assert.equal(r1.lon,120.311)
 assert.equal(day.places.length,1)
 assert.equal(day.places[0].lat,31.491);assert.equal(day.places[0].lng,120.311)
 assert.equal(day.doc.content.filter(n=>n.type==='recordBlock').length,1)
 // 健康数据：表格固定子页顶部，录音在下方；重复上传合并更新不重复建表
 const badHealth=await fetch(url+'/api/watch-health',{method:'POST',
  headers:{'X-Watch-Key':'wrong','Content-Type':'application/json'},body:'{}'})
 assert.equal(badHealth.status,401)
 const health=await fetch(url+'/api/watch-health',{method:'POST',
  headers:{'X-Watch-Key':key,'Content-Type':'application/json'},
  body:JSON.stringify({date:r1.date,steps:8432,distance_km:6.18,floors:9,
   active_energy:512,exercise_minutes:38,stand_hours:11,sleep_hours:7.4,
   resting_hr:58,hrv:46,spo2:0.98})})
 assert.equal(health.status,200)
 const hr=await health.json()
 assert.equal(hr.ok,true);assert.equal(hr.metrics,10)
 assert.match(hr.text,/步数 8432步/);assert.match(hr.text,/血氧 98%/)
 const health2=await fetch(url+'/api/watch-health',{method:'POST',
  headers:{'Authorization':'Bearer '+key,'Content-Type':'application/json'},
  body:JSON.stringify({date:r1.date,steps:9001})})
 assert.equal(health2.status,200)
 const wsH=await (await fetch(url+'/api')).json()
 const dayH=wsH.body.pages.find(p=>p.title===r1.date)
 const tables=dayH.doc.content.filter(n=>n.type==='table')
 assert.equal(tables.length,1,'repeat health upload must update one table')
 assert.equal(dayH.doc.content[0].type,'table','health table must be at top')
 const tableText=tables[0].content.map(r=>r.content.map(c=>
  (c.content[0]?.content||[]).map(t=>t.text||'').join('')).join('|')).join('\n')
 assert.match(tableText,/指标\|数值\|单位/)
 assert.match(tableText,/步数\|9001\|步/,'steps updated in place')
 assert.match(tableText,/睡眠\|7.4\|小时/,'partial update keeps other rows')
 const recIdx=dayH.doc.content.findIndex(n=>n.type==='recordBlock')
 assert.ok(recIdx>0,'record block stays below health table')
 // 存量修复：地名已解析但时间行没带地点时，重启后 backfill 补上 📍市 区
 dayH.places[0].name='无锡市 新吴区';dayH.places[0].city='无锡市'
 const put=await fetch(url+'/api',{method:'PUT',headers:{'Content-Type':'application/json','X-Folio-Format':'2'},
  body:JSON.stringify({rev:wsH.rev,body:wsH.body})})
 assert.equal(put.status,200)
 s.kill();await new Promise(r=>setTimeout(r,300))
 s=spawn('python3',['server.py'],{cwd:dir,env:{...process.env,BIND:'127.0.0.1',PORT:'18790'},stdio:'ignore'})
 let fixed=''
 for(let i=0;i<50;i++){
  try{
   const w2=await (await fetch(url+'/api')).json()
   const d2=w2.body.pages.find(p=>p.title===r1.date)
   fixed=d2.doc.content.map(n=>(n.content||[]).map(c=>c.text||'').join('')).join('|')
   if(fixed.includes('📍无锡市 新吴区'))break
  }catch{}
  await new Promise(r=>setTimeout(r,200))
 }
 assert.match(fixed,/\d{2}:\d{2}\s+📍无锡市 新吴区/,'time row must carry district place after backfill')
 // real render: open the date subpage, record block must show player
 browser=await chromium.launch({executablePath:exe,args:['--no-sandbox']})
 const page=await browser.newPage({viewport:{width:1100,height:1250}})
 const errors=[]
 page.on('pageerror',e=>errors.push(String(e)))
 await page.goto(url+'/')
 await page.waitForSelector('nav .pageEntry')
 await page.locator('nav .pageEntry',{hasText:r1.date}).first().click()
 await page.waitForSelector('.recordBlock .recPlayer')
 await page.waitForSelector('table')
 const tableBox=await page.locator('table').first().boundingBox()
 const recBox=await page.locator('.recordBlock').first().boundingBox()
 assert.ok(tableBox&&recBox&&tableBox.y<recBox.y,'health table renders above recordings')
 assert.match(await page.locator('table').first().innerText(),/步数\s+9001\s+步/)
 const title=await page.locator('#title').inputValue()
 assert.equal(title,r1.date)
 assert.deepEqual(errors,[])
 await page.screenshot({path:join(homedir(),'workspace/your_files/watch-suishiji.png')})
 console.log('watch.test ok',r1.date)
}finally{
 await browser?.close();s.kill()
}
