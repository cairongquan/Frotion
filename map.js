// 地图与编辑地点记录：浏览器定位（安全上下文）+ Mapbox 逆地理编码 + 全屏地图页 + 内嵌地图块。
// token 由服务端 /map-config 下发（服务端配置，不入 git）；无 token 时静默降级。
import {Node} from '@tiptap/core'
import {createElement,Search,LocateFixed,Plus,Minus,Trash2} from 'lucide'
const el=t=>document.createElement(t)
// 瓦片/样式/字体经本站服务端代理，设备直连 Mapbox 不通也能加载
const proxyRequest=dark=>url=>{
 if(url.startsWith('https://api.mapbox.com/'))
  return {url:'/mapbox-api/'+url.slice('https://api.mapbox.com/'.length)}
 if(url.startsWith('https://events.mapbox.com/'))
  return {url:'/mapbox-api/styles/v1/mapbox/'+(dark?'dark-v11':'light-v11')}
 return {url}
}
async function reverseName(lat,lng){
 try{
  const r=await fetch(`/mapbox-api/geocoding/v5/mapbox.places/${lng},${lat}.json?language=zh&limit=1&types=district,locality,place`)
  if(!r.ok)return ''
  const f=(await r.json()).features?.[0];if(!f)return ''
  const ctx=f.context||[]
  const city=ctx.find(c=>c.id?.startsWith('place'))?.text||ctx.find(c=>c.id?.startsWith('region'))?.text||''
  const district=(f.place_type?.some(t=>['district','locality'].includes(t))?f.text:'')
   ||ctx.find(c=>c.id?.startsWith('district')||c.id?.startsWith('locality'))?.text||''
  return [city,district].filter(Boolean).join(' ')||f.text||''
 }catch{return ''}
}
export function distanceM(a,b){
 const R=6371000,toRad=d=>d*Math.PI/180
 const dLat=toRad(b.lat-a.lat),dLng=toRad(b.lng-a.lng)
 const s=Math.sin(dLat/2)**2+Math.cos(toRad(a.lat))*Math.cos(toRad(b.lat))*Math.sin(dLng/2)**2
 return 2*R*Math.asin(Math.sqrt(s))
}
// 是否应记一条新历史：无历史、移动 >500m、或城市变化
export function shouldRecord(history,next){
 if(!Array.isArray(history)||!history.length)return true
 const last=history[history.length-1]
 if(next.city&&last.city&&next.city!==last.city)return true
 return distanceM(last,next)>500
}
export function placeLabel(place){
 if(!place)return ''
 return place.name||place.city||(place.lat?.toFixed?.(3)+', '+place.lng?.toFixed?.(3))||''
}

let tokenPromise=null
export function mapToken(){
 tokenPromise??=fetch('/map-config').then(r=>r.ok?r.json():{}).then(x=>x.token||'').catch(()=>'')
 return tokenPromise
}

let locating=false,lastCheck=0
// 编辑保存时调用：定位成功且地点变化才追加历史并触发 onRecord（标记保存）。
// 拒绝/失败/非安全上下文一律静默，绝不阻塞编辑。
export async function recordEditPlace(page,onRecord){
 if(!page||locating||!window.isSecureContext||!navigator.geolocation)return
 const now=Date.now()
 if(now-lastCheck<60000)return
 lastCheck=now;locating=true
 try{
  const pos=await new Promise((resolve,reject)=>
   navigator.geolocation.getCurrentPosition(resolve,reject,{timeout:8000,maximumAge:300000}))
  const lat=pos.coords.latitude,lng=pos.coords.longitude
  if(!Number.isFinite(lat)||!Number.isFinite(lng))return
  const name=await reverseName(lat,lng)
  const city=name.split(' ')[0]||''
  const next={t:Date.now(),lat:+lat.toFixed(6),lng:+lng.toFixed(6),name,city}
  page.places=Array.isArray(page.places)?page.places:[]
  if(shouldRecord(page.places,next)){
   page.places.push(next)
   if(page.places.length>200)page.places=page.places.slice(-200)
   onRecord?.()
  }
 }catch{}finally{locating=false}
}

let glPromise=null
function loadMapbox(){
 glPromise??=new Promise((resolve,reject)=>{
  if(window.mapboxgl)return resolve(window.mapboxgl)
  const css=document.createElement('link')
  css.rel='stylesheet';css.href='/mapbox/mapbox-gl.css'
  document.head.append(css)
  const s=document.createElement('script')
  s.src='/mapbox/mapbox-gl.js'
  s.onload=()=>resolve(window.mapboxgl);s.onerror=reject
  document.head.append(s)
 })
 return glPromise
}

// 全屏地图页：所有页面最新地点打点，点标记弹卡片跳页面。返回关闭函数。
export async function openMapPage({pages,openPage,container,onClose}){
 const token=await mapToken()
 const points=[]
 for(const p of pages){
  const last=Array.isArray(p.places)&&p.places[p.places.length-1]
  if(last&&Number.isFinite(last.lat)&&Number.isFinite(last.lng))points.push({page:p,place:last})
  // 页面内地图块也打点（标题优先块标题）
  const walk=n=>{if(!n||typeof n!=='object')return
   if(n.type==='mapBlock'&&Number.isFinite(n.attrs?.lat)&&Number.isFinite(n.attrs?.lng)&&n.attrs.lat)
    points.push({page:p,place:{lat:n.attrs.lat,lng:n.attrs.lng,name:n.attrs.title||n.attrs.name||'',t:p.edited||Date.now()},block:true})
   ;(n.content||[]).forEach(walk)}
  walk(p.doc)
 }
 container.replaceChildren()
 const head=document.createElement('div');head.className='mapHead'
 const title=document.createElement('h2');title.textContent='地图'
 const sub=document.createElement('span');sub.className='mapSub'
 sub.textContent=points.length?points.length+' 个页面有编辑地点':'暂无编辑地点，编辑页面时会自动记录'
 const close=document.createElement('button');close.className='mapClose';close.textContent='关闭'
 close.setAttribute('aria-label','关闭地图')
 head.append(title,sub,close);container.append(head)
 const canvas=document.createElement('div');canvas.className='mapCanvas';container.append(canvas)
 let map=null
 const cleanup=()=>{map?.remove();map=null;onClose?.()}
 close.onclick=cleanup
 if(!token){
  canvas.innerHTML='<div class="mapEmpty">地图未配置 Mapbox token，见 README 配置说明。</div>'
  return cleanup
 }
 if(!points.length){
  canvas.innerHTML='<div class="mapEmpty">还没有地点记录。在 https 打开并编辑任意页面，允许定位后这里会出现标记。</div>'
 }
 try{
  const mapboxgl=await loadMapbox()
  mapboxgl.accessToken=token
  if(mapboxgl.supported&&!mapboxgl.supported())
   throw new Error('当前浏览器不支持 WebGL，地图无法渲染')
  const dark=document.body.classList.contains('dark')
  map=new mapboxgl.Map({
   container:canvas,
   // 瓦片/样式/字体经本站服务端代理，设备直连 Mapbox 不通也能加载
   transformRequest:proxyRequest(dark),
   style:'mapbox://styles/mapbox/'+(dark?'dark-v11':'light-v11'),
   center:points.length?[points[0].place.lng,points[0].place.lat]:[114.06,22.55],
   zoom:points.length?12.5:4,attributionControl:true,
   failIfMajorPerformanceCaveat:false,collectResourceTiming:false})
  map.on('error',e=>console.warn('map error',e?.error?.message||e))
  map.addControl(new mapboxgl.NavigationControl({showCompass:false}),'top-right')
  const bounds=new mapboxgl.LngLatBounds()
  for(const {page:p,place} of points){
   bounds.extend([place.lng,place.lat])
   const el=document.createElement('button');el.className='mapPin'
   el.setAttribute('aria-label',(p.title||'无标题')+' · '+placeLabel(place))
   const when=new Date(place.t).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
   const card=document.createElement('div');card.className='mapCard'
   const t=document.createElement('strong');t.textContent=p.title||'无标题'
   const meta=document.createElement('span');meta.textContent='📍 '+placeLabel(place)+' · '+when+' 编辑'
   const go=document.createElement('button');go.textContent='打开页面'
   go.onclick=()=>{cleanup();openPage(p)}
   card.append(t,meta,go)
   new mapboxgl.Marker({element:el,anchor:'bottom'}).setLngLat([place.lng,place.lat])
    .setPopup(new mapboxgl.Popup({offset:18,closeButton:false}).setDOMContent(card)).addTo(map)
  }
  if(points.length>1)map.fitBounds(bounds,{padding:60,maxZoom:13})
  container._setMapTheme=d=>map?.setStyle('mapbox://styles/mapbox/'+(d?'dark-v11':'light-v11'))
 }catch(e){
  canvas.innerHTML='<div class="mapEmpty">地图加载失败：'+(e?.message||e||'未知错误')+'<br>刷新页面重试，仍失败把这行字发我。</div>'
 }
 return cleanup
}

/* ---------- 内嵌地图块 ---------- */
function patchMap(editor,getPos,node,attrs){
 if(editor.isDestroyed)return
 const pos=getPos()
 if(pos!=null&&editor.state.doc.nodeAt(pos)===node)
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos,null,{...node.attrs,...attrs}))
}
export const MapBlock=Node.create({
 name:'mapBlock',group:'block',atom:true,draggable:true,selectable:true,
 addAttributes:()=>({lat:{default:0},lng:{default:0},name:{default:''},title:{default:''},zoom:{default:13}}),
 parseHTML:()=>[{tag:'div[data-map-block]',getAttrs:e=>({lat:Number(e.dataset.lat)||0,lng:Number(e.dataset.lng)||0,name:e.dataset.name||'',title:e.dataset.title||'',zoom:Number(e.dataset.zoom)||13})}],
 renderHTML:({node})=>['div',{'data-map-block':'','data-lat':node.attrs.lat,'data-lng':node.attrs.lng,'data-name':node.attrs.name,'data-title':node.attrs.title,'data-zoom':node.attrs.zoom,class:'mapBlock'},node.attrs.title||node.attrs.name||'地图'],
 renderText:({node})=>node.attrs.title||node.attrs.name||'地图',
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node,dead=false,map=null,marker=null,searchOpen=false
  const dom=el('div');dom.className='mapBlock';dom.contentEditable='false'
  const frame=el('div');frame.className='mapBlockFrame'
  const canvas=el('div');canvas.className='mapBlockCanvas'
  const bar=el('div');bar.className='mapBlockBar'
  const caption=el('input');caption.className='mapBlockCaption'
  caption.placeholder='添加标题…';caption.value=current.attrs.title||''
  caption.setAttribute('aria-label','地图标题')
  caption.onchange=()=>patchMap(editor,getPos,current,{title:caption.value.trim()})
  caption.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')caption.blur()}
  frame.append(canvas,bar);dom.append(frame,caption)
  const tool=(icon,label,fn)=>{
   const b=el('button');b.type='button';b.title=b.ariaLabel=label
   b.append(createElement(icon));b.onclick=e=>{e.preventDefault();fn()};return b
  }
  async function setPlace(lat,lng,name){
   const placeName=name||await reverseName(lat,lng)
   patchMap(editor,getPos,current,{lat:+lat.toFixed(6),lng:+lng.toFixed(6),name:placeName,
    title:current.attrs.title||placeName,zoom:Math.round(map?.getZoom()||current.attrs.zoom||13)})
  }
  function locate(){
   if(!window.isSecureContext||!navigator.geolocation)return
   navigator.geolocation.getCurrentPosition(async pos=>{
    const {latitude:lat,longitude:lng}=pos.coords
    map?.flyTo({center:[lng,lat],zoom:14})
    await setPlace(lat,lng)
   },()=>{},{timeout:8000,maximumAge:300000})
  }
  function renderBar(){
   bar.replaceChildren()
   if(searchOpen){
    const input=el('input');input.className='mapBlockSearch'
    input.placeholder='搜索地点…';input.setAttribute('aria-label','搜索地点')
    const go=async()=>{
     const q=input.value.trim();if(!q)return
     try{
      const r=await fetch(`/mapbox-api/geocoding/v5/mapbox.places/${encodeURIComponent(q)}.json?language=zh&limit=1`)
      const f=(await r.json()).features?.[0]
      if(f){const[lng,lat]=f.center;map?.flyTo({center:[lng,lat],zoom:14});searchOpen=false;await setPlace(lat,lng,f.text||q)}
      else input.value='';input.placeholder='没找到，换个关键词'
     }catch{input.placeholder='搜索失败，检查网络'}
    }
    input.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')go();if(e.key==='Escape'){searchOpen=false;renderBar()}}
    bar.append(input);requestAnimationFrame(()=>input.focus());return
   }
   bar.append(
    tool(Search,'搜索地点',()=>{searchOpen=true;renderBar()}),
    tool(LocateFixed,'定位当前',locate),
    tool(Plus,'放大',()=>map?.zoomIn()),
    tool(Minus,'缩小',()=>map?.zoomOut()),
    tool(Trash2,'删除地图',()=>{
     const pos=getPos();if(pos==null)return
     editor.view.dispatch(editor.state.tr.delete(pos,pos+current.nodeSize))
    }))
  }
  async function init(){
   renderBar()
   const token=await mapToken()
   if(dead)return
   if(!token){canvas.innerHTML='<div class="mapEmpty">地图未配置 Mapbox token，见 README 配置说明。</div>';return}
   try{
    const mapboxgl=await loadMapbox();if(dead)return
    mapboxgl.accessToken=token
    if(mapboxgl.supported&&!mapboxgl.supported())throw new Error('当前浏览器不支持 WebGL')
    const dark=document.body.classList.contains('dark')
    const has=current.attrs.lat&&current.attrs.lng
    map=new mapboxgl.Map({container:canvas,
     transformRequest:proxyRequest(dark),
     style:'mapbox://styles/mapbox/'+(dark?'dark-v11':'light-v11'),
     center:has?[current.attrs.lng,current.attrs.lat]:[114.0577,22.5431],
     zoom:current.attrs.zoom||13,attributionControl:true,
     failIfMajorPerformanceCaveat:false,collectResourceTiming:false})
    map.on('error',e=>console.warn('map block error',e?.error?.message||e))
    map.scrollZoom.disable()
    const pin=el('div');pin.className='mapPin'
    marker=new mapboxgl.Marker({element:pin,anchor:'bottom',draggable:true})
     .setLngLat(map.getCenter()).addTo(map)
    marker.on('dragend',()=>{const p=marker.getLngLat();setPlace(p.lat,p.lng)})
    map.on('click',e=>{marker.setLngLat(e.lngLat);setPlace(e.lngLat.lat,e.lngLat.lng)})
    map.on('zoomend',()=>patchMap(editor,getPos,current,{zoom:Math.round(map.getZoom())}))
    if(!has)locate()
   }catch(e){
    canvas.innerHTML='<div class="mapEmpty">地图加载失败：'+(e?.message||e)+'</div>'
   }
  }
  init()
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
   update(next){
    if(next.type!==current.type)return false
    const moved=next.attrs.lat!==current.attrs.lat||next.attrs.lng!==current.attrs.lng
    current=next
    if(document.activeElement!==caption)caption.value=current.attrs.title||''
    if(map&&moved&&current.attrs.lat){
     marker?.setLngLat([current.attrs.lng,current.attrs.lat])
     map.easeTo({center:[current.attrs.lng,current.attrs.lat]})
    }
    return true
   },
   destroy(){dead=true;map?.remove();map=null}}
 }}
})
export const insertMapBlock=ed=>ed.chain().focus().insertContent([{type:'mapBlock'},{type:'paragraph'}]).run()
