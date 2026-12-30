// 编辑地点记录：浏览器定位（安全上下文）+ Mapbox 逆地理编码（经本站代理）。
// 无全屏地图页/地图块；旧文档里的 mapBlock 只渲染为一行地点占位，数据不丢、可删除。
import {Node} from '@tiptap/core'
import {createElement,Trash2} from 'lucide'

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

/* 旧地图块兼容：不再插入、不加载地图，只显示地点占位行（可删除，attrs 原样保留） */
export const MapBlock=Node.create({
 name:'mapBlock',group:'block',atom:true,draggable:true,selectable:true,
 addAttributes:()=>({lat:{default:0},lng:{default:0},name:{default:''},title:{default:''},zoom:{default:13}}),
 parseHTML:()=>[{tag:'div[data-map-block]',getAttrs:e=>({lat:Number(e.dataset.lat)||0,lng:Number(e.dataset.lng)||0,name:e.dataset.name||'',title:e.dataset.title||'',zoom:Number(e.dataset.zoom)||13})}],
 renderHTML:({node})=>['div',{'data-map-block':'','data-lat':node.attrs.lat,'data-lng':node.attrs.lng,'data-name':node.attrs.name,'data-title':node.attrs.title,'data-zoom':node.attrs.zoom,class:'mapBlockLegacy'},'📍 '+(node.attrs.title||node.attrs.name||'地点')],
 renderText:({node})=>'📍 '+(node.attrs.title||node.attrs.name||'地点'),
 addNodeView(){return ({node,editor,getPos})=>{
  let current=node
  const dom=document.createElement('div');dom.className='mapBlockLegacy';dom.contentEditable='false'
  const label=document.createElement('span');label.className='mapBlockLegacyLabel'
  const del=document.createElement('button');del.type='button';del.title=del.ariaLabel='删除地点'
  del.append(createElement(Trash2))
  del.onclick=e=>{
   e.preventDefault()
   const pos=getPos();if(pos==null)return
   editor.view.dispatch(editor.state.tr.delete(pos,pos+current.nodeSize))
  }
  const sync=()=>{
   const place=current.attrs.title||current.attrs.name
   const coords=current.attrs.lat&&current.attrs.lng
    ?current.attrs.lat.toFixed(4)+', '+current.attrs.lng.toFixed(4):''
   label.textContent='📍 '+(place||'地点')+(coords?' · '+coords:'')
  }
  dom.append(label,del);sync()
  return {dom,stopEvent:()=>true,ignoreMutation:()=>true,
   update(next){if(next.type!==current.type)return false;current=next;sync();return true}}
 }}
})
