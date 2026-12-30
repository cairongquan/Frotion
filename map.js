// 地图与编辑地点记录：浏览器定位（安全上下文）+ Mapbox 逆地理编码 + 全屏地图页。
// token 由服务端 /map-config 下发（服务端配置，不入 git）；无 token 时静默降级。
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
  let name='',city=''
  const token=await mapToken()
  if(token){
   try{
    const r=await fetch(`https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${encodeURIComponent(token)}&language=zh&limit=1&types=place,locality,district,address,poi`)
    if(r.ok){
     const f=(await r.json()).features?.[0]
     if(f){
      const ctx=f.context||[]
      city=ctx.find(c=>c.id?.startsWith('place'))?.text||ctx.find(c=>c.id?.startsWith('region'))?.text||''
      const district=ctx.find(c=>c.id?.startsWith('district'))?.text||''
      name=[city,district].filter(Boolean).join(' ')||f.text||''
      if(!city)city=name
     }
    }
   }catch{}
  }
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
  const dark=document.body.classList.contains('dark')
  map=new mapboxgl.Map({
   container:canvas,
   style:'mapbox://styles/mapbox/'+(dark?'dark-v11':'light-v11'),
   center:points.length?[points[0].place.lng,points[0].place.lat]:[114.06,22.55],
   zoom:points.length?11:4,attributionControl:true})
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
 }catch{
  canvas.innerHTML='<div class="mapEmpty">地图加载失败，检查网络后重试。</div>'
 }
 return cleanup
}
