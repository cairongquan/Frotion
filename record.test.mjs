// 录音块回归：WAV 编码、未录/录音波形/播放/转写加载/文本状态真渲染。
import {chromium} from 'playwright-core'
import {spawn} from 'node:child_process'
import {mkdtempSync,copyFileSync,cpSync,readdirSync,existsSync} from 'node:fs'
import {tmpdir,homedir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {encodeWav16k,parseSegments} from './record.js'
import {exportMarkdown} from './markdown.js'

// unit: wav encode + segments parse + markdown export
const fake={duration:1,sampleRate:48000,numberOfChannels:1,getChannelData:()=>Float32Array.from({length:48000},(_,i)=>Math.sin(i/20)*.5)}
const {blob,peaks}=encodeWav16k(fake)
assert.equal(blob.type,'audio/wav');assert.equal(blob.size,44+32000);assert.ok(peaks.length>60)
// loudness normalize: quiet take (peak -26dB) boosted to -3dB peak
const quiet={duration:1,sampleRate:48000,numberOfChannels:1,getChannelData:()=>Float32Array.from({length:48000},(_,i)=>Math.sin(i/20)*.05)}
const q=encodeWav16k(quiet)
assert.ok(q.gainDb>20&&q.gainDb<=24,'gain '+q.gainDb)
assert.ok(Math.max(...q.peaks)>.65&&Math.max(...q.peaks)<=.72,'peak '+Math.max(...q.peaks))
// already-loud take untouched; near-silence not amplified into noise
const loud={duration:1,sampleRate:48000,numberOfChannels:1,getChannelData:()=>Float32Array.from({length:48000},(_,i)=>Math.sin(i/20)*.9)}
assert.equal(encodeWav16k(loud).gainDb,0)
const silent={duration:1,sampleRate:48000,numberOfChannels:1,getChannelData:()=>new Float32Array(48000)}
assert.equal(encodeWav16k(silent).gainDb,0)
assert.equal(parseSegments('[{"start":0,"end":1,"text":"你好"}]')[0].text,'你好')
assert.deepEqual(parseSegments('bad'),[])
const md=exportMarkdown({title:'t',doc:{type:'doc',content:[
 {type:'recordBlock',attrs:{aid:'a'.repeat(32),name:'录音.wav',segments:'[{"start":0,"end":2,"text":"你好世界"}]'}}]}})
assert.match(md,/录音\.wav/);assert.match(md,/你好世界/)

const dir=mkdtempSync(join(tmpdir(),'folio-record-')),url='http://127.0.0.1:18789'
copyFileSync('server.py',join(dir,'server.py'))
cpSync('public',join(dir,'public'),{recursive:true})
const s=spawn('python3',['server.py'],{cwd:dir,env:{...process.env,BIND:'127.0.0.1',PORT:'18789'},stdio:'ignore'})
const cache=join(homedir(),'.cache/ms-playwright')
const exe=readdirSync(cache).filter(d=>d.startsWith('chromium')).sort()
 .map(d=>[join(cache,d,'chrome-linux/chrome'),join(cache,d,'chrome-linux/headless_shell')]).flat().find(existsSync)
let browser
try{
 for(let i=0;i<50;i++){
  try{assert.equal((await fetch(url+'/api')).status,200);break}
  catch(e){if(i===49)throw e;await new Promise(r=>setTimeout(r,100))}
 }
 const wav=Buffer.from(await blob.arrayBuffer())
 const up=await fetch(url+'/attachments?name='+encodeURIComponent('录音.wav'),
  {method:'POST',headers:{'X-Folio-Format':'2','Content-Type':'audio/wav'},body:wav})
 assert.equal(up.status,200);const rec=await up.json()
 // transcribe without model deployed -> clear 503, not crash
 const noModel=await fetch(url+'/transcribe',{method:'POST',headers:{'X-Folio-Format':'2','Content-Type':'application/json'},body:JSON.stringify({aid:rec.id})})
 assert.equal(noModel.status,503)
 const P=(...content)=>({type:'paragraph',content})
 const T=text=>({type:'text',text})
 const segments=JSON.stringify([{start:0,end:.5,text:'你好，这是第一句'},{start:.5,end:1,text:'第二句在底部展示'}])
 const doc={type:'doc',content:[
  {type:'heading',attrs:{level:1},content:[T('录音测试')]},
  {type:'recordBlock',attrs:{aid:rec.id,name:rec.name,size:rec.size,duration:1,peaks:JSON.stringify(peaks),segments,status:'done'}},
  {type:'recordBlock',attrs:{}},
  P(T('结尾'))]}
 const pages=[{id:'main1',parent:null,title:'录音页',icon:'',doc,
  attachments:[{...rec,kind:'record'}]}]
 const put=await fetch(url+'/api',{method:'PUT',headers:{'Content-Type':'application/json','X-Folio-Format':'2'},
  body:JSON.stringify({rev:0,body:{pages}})})
 assert.equal(put.status,200)
 browser=await chromium.launch({...(exe?{executablePath:exe}:{}),
  args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']})
 const ctx=await browser.newContext({viewport:{width:1100,height:900},permissions:['microphone']})
 const p=await ctx.newPage()
 const errors=[];p.on('pageerror',e=>errors.push(String(e)))
 await p.goto(url)
 await p.waitForSelector('#library:not([hidden])')
 await p.click('#all');await p.waitForSelector('#rows button')
 await p.locator('#rows button',{hasText:'录音页'}).first().click()
 await p.waitForSelector('.recordBlock .recSegment')
 assert.equal(await p.locator('.recSegment').count(),2)
 assert.match(await p.locator('.recTranscript').innerText(),/你好，这是第一句/)
 assert.equal(await p.locator('.recStart').count(),1)
 await p.screenshot({path:process.env.RECORD_SHOT||join(dir,'record-done.png')})
 // collapse/expand transcript: toggle is rightmost, hides segments, persists attr
 const headBtns=await p.locator('.recTranscriptHead button').evaluateAll(bs=>bs.map(b=>b.getAttribute('aria-label')))
 assert.deepEqual(headBtns,['复制文本','重新转写','收起文本'])
 await p.locator('.recToggle').click()
 await p.waitForFunction(()=>document.querySelectorAll('.recSegment').length===0)
 assert.equal(await p.locator('.recToggle').getAttribute('aria-expanded'),'false')
 assert.match(await p.locator('.recTranscriptHead').innerText(),/转写文本/)
 await p.screenshot({path:process.env.RECORD_SHOT_COLLAPSED||join(dir,'record-collapsed.png')})
 await p.locator('.recToggle').click()
 await p.waitForSelector('.recSegment')
 assert.equal(await p.locator('.recSegment').count(),2)
 // loading state via route interception on re-transcribe
 await p.route('**/transcribe**',async route=>{
  if(route.request().method()==='POST')
   return route.fulfill({status:202,contentType:'application/json',body:JSON.stringify({state:'running',progress:.4})})
  return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({state:'running',progress:.55,segments:[]})})
 })
 await p.locator('.recTranscriptHead button').nth(1).click()
 await p.waitForSelector('.recSkeleton')
 assert.match(await p.locator('.recLoadingText').innerText(),/正在转文字/)
 await p.screenshot({path:process.env.RECORD_SHOT_LOADING||join(dir,'record-loading.png')})
 await p.unroute('**/transcribe**')
 // fake mic recording with live waveform
 let transcribeCalls=0
 await p.route('**/transcribe**',async route=>{if(route.request().method()==='POST')transcribeCalls++;return route.fulfill({status:503,contentType:'application/json',body:'{}'})})
 await p.locator('.recStart').click()
 await p.waitForSelector('.recDot')
 const btnSizes=await p.evaluate(()=>[...document.querySelectorAll('.recActions button')].map(b=>[b.textContent.trim(),b.offsetWidth,b.offsetHeight]))
 assert.equal(btnSizes[0][1],btnSizes[1][1],'pause/stop width '+JSON.stringify(btnSizes))
 assert.equal(btnSizes[0][2],btnSizes[1][2],'pause/stop height')
 assert.equal(btnSizes[1][0],'停止')
 const centered=await p.evaluate(()=>{const a=document.querySelector('.recActions').getBoundingClientRect(),bs=[...document.querySelectorAll('.recActions button')].map(b=>b.getBoundingClientRect());return Math.abs((bs[0].left+bs.at(-1).right)/2-(a.left+a.right)/2)})
 assert.ok(centered<2,'actions centered offset '+centered)
 await p.waitForTimeout(900)
 assert.match(await p.locator('.recHead').innerText(),/正在录音/)
 await p.screenshot({path:process.env.RECORD_SHOT_REC||join(dir,'record-recording.png')})
 await p.locator('.recStop').click()
 await p.waitForFunction(()=>document.querySelectorAll('.recordBlock .recPlayer').length>=2,{timeout:15000})
 // no auto-transcribe: 生成文字 button shown, zero transcribe calls
 await p.waitForSelector('.recTranscribe')
 assert.match(await p.locator('.recTranscribe').innerText(),/生成文字/)
 assert.equal(transcribeCalls,0)
 await p.screenshot({path:process.env.RECORD_SHOT_READY||join(dir,'record-ready.png')})
 assert.deepEqual(errors,[])
 console.log('record.test.mjs: all assertions passed')
}finally{
 await browser?.close();s.kill()
}
