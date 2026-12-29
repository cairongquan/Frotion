// Recording block: capture in browser, transcribe on the Frotion server.
import {Node} from '@tiptap/core'
import {createElement,Mic,Square,Pause,Play,Download,Trash2,Copy,RotateCcw,FileText,TriangleAlert,Check,ChevronDown,ChevronUp} from 'lucide'
import {validAttach,fmtSize,uploadAttachmentFile,registerAttachment,replaceAttachment} from './attach.js'
const el=t=>document.createElement(t)
const fmtTime=s=>{s=Math.max(0,Math.round(s||0));return String(Math.floor(s/60)).padStart(2,'0')+':'+String(s%60).padStart(2,'0')}
function patchNode(editor,getPos,node,attrs){
 if(editor.isDestroyed)return
 const pos=getPos()
 if(pos!=null&&editor.state.doc.nodeAt(pos)===node)
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,null,{...node.attrs,...attrs}))
}
export const parseSegments=v=>{
 try{const x=typeof v==='string'?JSON.parse(v||'[]'):v;return Array.isArray(x)?x.filter(s=>s&&typeof s.text==='string'):[]}catch{return[]}
}
export function encodeWav16k(buffer){
 const rate=16000,len=Math.floor(buffer.duration*rate),pcm=new Float32Array(len)
 const chans=[];for(let c=0;c<buffer.numberOfChannels;c++)chans.push(buffer.getChannelData(c))
 for(let i=0;i<len;i++){
  const at=i*buffer.sampleRate/rate,i0=Math.floor(at),frac=at-i0
  let v=0
  for(const ch of chans)v+=(ch[i0]+((ch[i0+1]||ch[i0])-ch[i0])*frac)/chans.length
  pcm[i]=v
 }
 // Loudness normalize before upload: peak to -3dB, gain capped at +24dB so
 // near-silent takes don't turn room noise into the signal. Already-loud
 // recordings are left untouched (no attenuation, no clipping).
 let peak=0;for(let i=0;i<len;i++)peak=Math.max(peak,Math.abs(pcm[i]))
 const target=Math.pow(10,-3/20)
 const gain=peak>0.001&&peak<target?Math.min(target/peak,Math.pow(10,24/20)):1
 if(gain>1)for(let i=0;i<len;i++)pcm[i]*=gain
 const out=new DataView(new ArrayBuffer(44+len*2)),str=(o,s)=>{for(let i=0;i<s.length;i++)out.setUint8(o+i,s.charCodeAt(i))}
 str(0,'RIFF');out.setUint32(4,36+len*2,true);str(8,'WAVEfmt ');out.setUint32(16,16,true)
 out.setUint16(20,1,true);out.setUint16(22,1,true);out.setUint32(24,rate,true);out.setUint32(28,rate*2,true)
 out.setUint16(32,2,true);out.setUint16(34,16,true);str(36,'data');out.setUint32(40,len*2,true)
 for(let i=0;i<len;i++)out.setInt16(44+i*2,Math.max(-1,Math.min(1,pcm[i]))*32767,true)
 const peaks=[];const bucket=Math.max(1,Math.floor(len/72))
 for(let i=0;i<len;i+=bucket){let m=0;for(let j=i;j<Math.min(len,i+bucket);j++)m=Math.max(m,Math.abs(pcm[j]));peaks.push(Math.round(m*100)/100)}
 return {blob:new Blob([out.buffer],{type:'audio/wav'}),peaks,duration:buffer.duration,gainDb:Math.round(20*Math.log10(gain)*10)/10}
}

export const RecordBlock=Node.create({
 name:'recordBlock',group:'block',atom:true,draggable:true,selectable:true,
 addAttributes:()=>({aid:{default:''},name:{default:''},size:{default:0},duration:{default:0},peaks:{default:'[]'},segments:{default:'[]'},status:{default:''},collapsed:{default:false}}),
 parseHTML:()=>[{tag:'div[data-record]',getAttrs:e=>({aid:validAttach(e.dataset.aid)?e.dataset.aid:'',name:e.dataset.name||'',duration:Number(e.dataset.duration)||0,segments:e.dataset.segments||'[]',collapsed:e.dataset.collapsed==='1'})}],
 renderHTML:({node})=>['div',{'data-record':'','data-aid':node.attrs.aid,'data-name':node.attrs.name,'data-duration':node.attrs.duration,'data-segments':node.attrs.segments,'data-collapsed':node.attrs.collapsed?'1':'',class:'recordBlock'},node.attrs.name||'录音'],
 renderText:({node})=>parseSegments(node.attrs.segments).map(s=>s.text).join(' ')||node.attrs.name||'录音',
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node,dead=false,state='idle',error='',progress=null
  let stream=null,recorder=null,chunks=[],audioCtx=null,analyser=null,raf=0,startedAt=0,elapsed=0,timer=0,levels=[]
  let player=null,pollTimer=0
  const dom=el('div');dom.className='recordBlock';dom.contentEditable='false'
  const segments=()=>parseSegments(current.attrs.segments)
  const peaks=()=>{try{const p=JSON.parse(current.attrs.peaks||'[]');return Array.isArray(p)&&p.length?p:Array(72).fill(.15)}catch{return Array(72).fill(.15)}}
  function cleanupCapture(){
   cancelAnimationFrame(raf);clearInterval(timer)
   stream?.getTracks().forEach(t=>t.stop());stream=null;recorder=null;analyser=null
   audioCtx?.close().catch(()=>{});audioCtx=null
  }
  function drawWave(canvas,data,played=-1){
   const dpr=devicePixelRatio||1,w=canvas.clientWidth||480,h=canvas.clientHeight||56
   if(canvas.width!==w*dpr){canvas.width=w*dpr;canvas.height=h*dpr}
   const g=canvas.getContext('2d');g.scale(dpr,dpr);g.clearRect(0,0,w,h)
   const styles=getComputedStyle(dom),base=styles.getPropertyValue('--soft').trim()||'#888',hot='#e5484d',done=styles.getPropertyValue('--focus').trim()||'#2383e2'
   const n=data.length,bw=w/n
   data.forEach((v,i)=>{
    const bh=Math.max(3,Math.min(1,v)*h*.92)
    g.fillStyle=played>=0?(i/n<=played?done:base):hot
    g.globalAlpha=played>=0&&i/n>played?.45:1
    g.beginPath();g.roundRect(i*bw+bw*.22,(h-bh)/2,Math.max(2,bw*.56),bh,2);g.fill()
   })
   g.globalAlpha=1
  }
  async function start(){
   error=''
   if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){
    error='当前浏览器不支持录音，请换 Chrome / Safari 并通过 https 或本机地址打开';render();return
   }
   try{
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})
   }catch(e){
    error=e.name==='NotFoundError'||e.name==='OverconstrainedError'?'没有找到麦克风设备（J210 内置麦克风尚未驱动，可插 USB 麦克风）'
     :e.name==='NotAllowedError'?'麦克风权限被拒绝，请在浏览器地址栏允许麦克风后重试':'无法打开麦克风：'+(e.message||e.name)
    render();return
   }
   chunks=[];levels=[];elapsed=0;startedAt=Date.now()
   audioCtx=new (window.AudioContext||window.webkitAudioContext)()
   analyser=audioCtx.createAnalyser();analyser.fftSize=512
   audioCtx.createMediaStreamSource(stream).connect(analyser)
   recorder=new MediaRecorder(stream)
   recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)}
   recorder.onstop=finish
   recorder.start(250);state='recording';render()
   timer=setInterval(()=>{if(state==='recording'){elapsed=(Date.now()-startedAt)/1000;const t=dom.querySelector('.recTime');if(t)t.textContent=fmtTime(elapsed)}},250)
   const buf=new Uint8Array(analyser.frequencyBinCount)
   let lastLevel=0
   const tick=now=>{
    if(dead||!analyser)return
    if(state==='recording'&&now-lastLevel>80){
     lastLevel=now
     analyser.getByteTimeDomainData(buf)
     let m=0;for(const v of buf)m=Math.max(m,Math.abs(v-128)/128)
     levels.push(Math.max(.04,m));if(levels.length>72)levels.shift()
     const c=dom.querySelector('.recWave');if(c)drawWave(c,[...Array(Math.max(0,72-levels.length)).fill(.04),...levels])
    }
    raf=requestAnimationFrame(tick)
   }
   tick()
  }
  async function finish(){
   const dur=elapsed;cleanupCapture()
   if(state==='cancelled'){state='idle';render();return}
   state='uploading';progress=0;render()
   try{
    const raw=new Blob(chunks,{type:recorder?.mimeType||'audio/webm'})
    const ctx=new (window.AudioContext||window.webkitAudioContext)()
    const buffer=await ctx.decodeAudioData(await raw.arrayBuffer());ctx.close().catch(()=>{})
    const {blob,peaks:pk,duration}=encodeWav16k(buffer)
    const name='录音 '+new Date().toISOString().slice(0,16).replace('T',' ')+'.wav'
    const file=new File([blob],name,{type:'audio/wav'})
    const temp={id:'uploading-'+Math.random().toString(36).slice(2),name,size:file.size,mime:'audio/wav',kind:'record',uploading:0}
    registerAttachment(temp)
    try{
     const meta=await uploadAttachmentFile(file,r=>{temp.uploading=r;progress=r;render()})
     replaceAttachment(temp,{id:meta.id,name:meta.name,size:meta.size,mime:meta.mime,kind:'record'})
     progress=null;state='idle'
     if(!dead)patchNode(editor,getPos,current,{aid:meta.id,name:meta.name,size:meta.size,duration:Math.round((duration||dur)*10)/10,peaks:JSON.stringify(pk),segments:'[]',status:''})
     // No auto-transcribe: user taps 生成文字 when ready (update() re-renders).
    }catch(e){replaceAttachment(temp,null);throw e}
   }catch(e){progress=null;state='idle';error='录音处理失败：'+(e.message||e);render()}
  }
  async function transcribe(){
   const aid=current.attrs.aid;if(!validAttach(aid)||state==='transcribing')return
   state='transcribing';error='';render()
   try{
    const r=await fetch('/transcribe',{method:'POST',headers:{'X-Folio-Format':'2','Content-Type':'application/json'},body:JSON.stringify({aid})})
    if(!r.ok)throw Error((await r.json().catch(()=>({}))).error||'服务端无法开始转写')
    const poll=async()=>{
     if(dead)return
     try{
      const s=await (await fetch('/transcribe/'+aid)).json()
      if(s.state==='done'){
       state='idle'
       patchNode(editor,getPos,current,{segments:JSON.stringify(s.segments||[]),status:'done',collapsed:false})
       return
      }
      if(s.state==='error'){state='idle';error='转写失败：'+(s.error||'未知错误');render();return}
      const bar=dom.querySelector('.recProgressBar');if(bar)bar.style.width=Math.round((s.progress||0)*100)+'%'
      const label=dom.querySelector('.recLoadingText');if(label)label.textContent=s.state==='queued'?'排队等待转写…':'正在转文字… '+Math.round((s.progress||0)*100)+'%'
     }catch{}
     pollTimer=setTimeout(poll,1200)
    }
    poll()
   }catch(e){state='idle';error=e.message;render()}
  }
  function deleteBlock(){
   if(!confirm('删除这条录音？'))return
   const pos=getPos();if(pos==null)return
   editor.view.dispatch(editor.state.tr.delete(pos,pos+current.nodeSize))
  }
  function render(){
   dom.replaceChildren()
   const card=el('div');card.className='recCard'
   if(state==='recording'||state==='paused'){
    const head=el('div');head.className='recHead'
    const dot=el('span');dot.className='recDot'+(state==='paused'?' paused':'')
    const label=el('span');label.textContent=state==='paused'?'已暂停':'正在录音'
    const time=el('span');time.className='recTime';time.textContent=fmtTime(elapsed)
    head.append(dot,label,time)
    const canvas=el('canvas');canvas.className='recWave';canvas.setAttribute('aria-label','录音波形')
    const actions=el('div');actions.className='recActions'
    const pause=el('button');pause.append(createElement(state==='paused'?Play:Pause),state==='paused'?'继续':'暂停')
    pause.onclick=()=>{
     if(state==='recording'){recorder.pause();state='paused';elapsed=(Date.now()-startedAt)/1000}
     else{recorder.resume();state='recording';startedAt=Date.now()-elapsed*1000}
     render()
    }
    const stop=el('button');stop.className='recStop';stop.append(createElement(Square),'停止')
    stop.onclick=()=>{elapsed=state==='paused'?elapsed:(Date.now()-startedAt)/1000;recorder.stop()}
    const cancel=el('button');cancel.append(createElement(Trash2),'取消')
    cancel.onclick=()=>{state='cancelled';recorder.stop()}
    actions.append(pause,stop,cancel)
    card.append(head,canvas,actions);dom.append(card)
    requestAnimationFrame(()=>drawWave(canvas,[...Array(Math.max(0,72-levels.length)).fill(.04),...levels]))
    return
   }
   if(state==='uploading'){
    const box=el('div');box.className='recEmpty'
    box.append(createElement(Mic),'上传录音中 '+Math.round((progress||0)*100)+'%')
    const bar=el('span');bar.className='attachProgress';bar.style.setProperty('--p',((progress||0)*100)+'%')
    box.append(bar);card.append(box);dom.append(card);return
   }
   if(!validAttach(current.attrs.aid)){
    const box=el('div');box.className='recEmpty'
    const head=el('div');head.className='mediaEmptyHead';head.append(createElement(Mic),'录音')
    const hint=el('small');hint.textContent='录完点「生成文字」，在 iPad 上转成文字显示在录音下方'
    const actions=el('div');actions.className='mediaActions'
    const btn=el('button');btn.className='recStart';btn.append(createElement(Mic),'开始录音');btn.onclick=start
    actions.append(btn);box.append(head,hint,actions)
    if(error){const e=el('div');e.className='recError';e.append(createElement(TriangleAlert),error);box.append(e)}
    card.append(box);dom.append(card);return
   }
   // Ready: player + waveform seek
   const row=el('div');row.className='recPlayer'
   const play=el('button');play.className='recPlay';play.title=play.ariaLabel='播放';play.append(createElement(Play))
   const canvas=el('canvas');canvas.className='recWave recSeek';canvas.setAttribute('aria-label','录音波形，点击定位')
   const time=el('span');time.className='recTime';time.textContent='00:00 / '+fmtTime(current.attrs.duration)
   player=el('audio');player.preload='metadata';player.src='/attachments/'+current.attrs.aid+'?inline=1'
   const paint=()=>drawWave(canvas,peaks(),player.duration?player.currentTime/player.duration:0)
   player.ontimeupdate=()=>{time.textContent=fmtTime(player.currentTime)+' / '+fmtTime(player.duration||current.attrs.duration);paint()}
   player.onloadedmetadata=paint;player.onended=()=>{play.replaceChildren(createElement(Play));play.title=play.ariaLabel='播放';paint()}
   play.onclick=()=>{
    if(player.paused){player.play();play.replaceChildren(createElement(Pause));play.title=play.ariaLabel='暂停'}
    else{player.pause();play.replaceChildren(createElement(Play));play.title=play.ariaLabel='播放'}
   }
   canvas.onclick=e=>{
    const r=canvas.getBoundingClientRect(),ratio=Math.min(1,Math.max(0,(e.clientX-r.left)/r.width))
    if(player.duration){player.currentTime=ratio*player.duration;paint()}
   }
   const tools=el('div');tools.className='recTools'
   const dl=el('a');dl.href='/attachments/'+current.attrs.aid;dl.download=current.attrs.name||'录音.wav'
   dl.title=dl.ariaLabel='下载录音';dl.append(createElement(Download))
   const del=el('button');del.title=del.ariaLabel='删除录音';del.append(createElement(Trash2));del.onclick=deleteBlock
   tools.append(dl,del)
   row.append(play,canvas,time,tools,player)
   card.append(row)
   const name=el('div');name.className='recName';name.textContent=(current.attrs.name||'录音')+(current.attrs.size?' · '+fmtSize(current.attrs.size):'')
   card.append(name)
   if(error){const e=el('div');e.className='recError';e.append(createElement(TriangleAlert),error);card.append(e)}
   // Transcript area at the bottom of the card
   const foot=el('div');foot.className='recTranscript'
   if(state==='transcribing'){
    const load=el('div');load.className='recLoading'
    const label=el('div');label.className='recLoadingText';label.textContent='正在转文字…'
    const bar=el('div');bar.className='recProgress';const fill=el('span');fill.className='recProgressBar';fill.style.width='5%';bar.append(fill)
    load.append(label,bar)
    for(let i=0;i<3;i++){const sk=el('div');sk.className='recSkeleton';sk.style.width=[92,78,55][i]+'%';load.append(sk)}
    foot.append(load)
   }else if(segments().length){
    const head=el('div');head.className='recTranscriptHead'
    const title=el('span');title.append(createElement(FileText),'转写文本')
    const copy=el('button');copy.title=copy.ariaLabel='复制文本';copy.append(createElement(Copy))
    copy.onclick=async()=>{
     try{await navigator.clipboard.writeText(segments().map(s=>s.text).join('\n'));copy.replaceChildren(createElement(Check));setTimeout(()=>copy.replaceChildren(createElement(Copy)),1200)}catch{}
    }
    const again=el('button');again.title=again.ariaLabel='重新转写';again.append(createElement(RotateCcw));again.onclick=transcribe
    const collapsed=!!current.attrs.collapsed
    const toggle=el('button');toggle.className='recToggle'
    toggle.title=toggle.ariaLabel=collapsed?'展开文本':'收起文本'
    toggle.setAttribute('aria-expanded',String(!collapsed))
    toggle.append(createElement(collapsed?ChevronDown:ChevronUp))
    toggle.onclick=()=>patchNode(editor,getPos,current,{collapsed:!collapsed})
    head.append(title,copy,again,toggle);foot.append(head)
    if(collapsed)foot.classList.add('collapsed')
    else segments().forEach((seg,i)=>{
     const line=el('div');line.className='recSegment'
     const ts=el('button');ts.className='recTs';ts.textContent=fmtTime(seg.start);ts.title='跳到 '+fmtTime(seg.start)
     ts.onclick=()=>{player.currentTime=seg.start||0;player.play();play.replaceChildren(createElement(Pause))}
     const text=el('span');text.className='recSegText';text.contentEditable='true';text.spellcheck=false;text.textContent=seg.text
     text.onblur=()=>{
      const next=segments();if(next[i]&&next[i].text!==text.textContent.trim()){
       next[i]={...next[i],text:text.textContent.trim()}
       patchNode(editor,getPos,current,{segments:JSON.stringify(next)})
      }
     }
     text.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();text.blur()}e.stopPropagation()}
     line.append(ts,text);foot.append(line)
    })
   }else{
    const btn=el('button');btn.className='recTranscribe';btn.append(createElement(FileText),'生成文字')
    btn.onclick=transcribe;foot.append(btn)
    if(current.attrs.status==='done'){const e=el('div');e.className='recEmptyText';e.textContent='没有识别到语音内容';foot.append(e)}
   }
   card.append(foot);dom.append(card)
   requestAnimationFrame(paint)
  }
  render()
  // Resume polling if a transcription was running when page reopened.
  if(validAttach(current.attrs.aid)&&!segments().length&&current.attrs.status!=='done'){
   fetch('/transcribe/'+current.attrs.aid).then(r=>r.json()).then(s=>{
    if(!dead&&(s.state==='running'||s.state==='queued')){state='transcribing';render();transcribeResume()}
    else if(!dead&&s.state==='done'&&s.segments?.length)patchNode(editor,getPos,current,{segments:JSON.stringify(s.segments),status:'done',collapsed:false})
   }).catch(()=>{})
  }
  function transcribeResume(){
   const aid=current.attrs.aid
   const poll=async()=>{
    if(dead)return
    try{
     const s=await (await fetch('/transcribe/'+aid)).json()
     if(s.state==='done'){state='idle';patchNode(editor,getPos,current,{segments:JSON.stringify(s.segments||[]),status:'done',collapsed:false});return}
     if(s.state==='error'){state='idle';error='转写失败：'+(s.error||'');render();return}
     const bar=dom.querySelector('.recProgressBar');if(bar)bar.style.width=Math.round((s.progress||0)*100)+'%'
    }catch{}
    pollTimer=setTimeout(poll,1200)
   }
   poll()
  }
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
   update(next){
    if(next.type!==current.type)return false
    const changed=JSON.stringify(next.attrs)!==JSON.stringify(current.attrs)
    current=next
    if(changed&&state!=='recording'&&state!=='paused')render()
    return true
   },
   destroy(){dead=true;cleanupCapture();clearTimeout(pollTimer);player?.pause()}}
 }}
})
export const insertRecord=ed=>ed.chain().focus().insertContent([{type:'recordBlock'},{type:'paragraph'}]).run()
