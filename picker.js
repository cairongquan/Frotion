import {icons as lines,Star as PinStar} from 'lucide'
import solid from 'folio:solid'
import emoji from 'emojibase-data/zh/compact.json'
import {createElement,Search,Shuffle,Book,BookOpen,BookMarked,Notebook,NotebookPen,Library,Bookmark,FileText,Files,Folder,FolderOpen,Archive,Inbox,Paperclip,PenLine,Feather,ClipboardList,ListChecks,SquareCheck,Calendar,CalendarDays,Clock,AlarmClock,Timer,Hourglass,Target,Flag,Milestone,Map,MapPin,Compass,Globe,Plane,Car,Bike,Ship,Train,House,Building,Briefcase,Presentation,ChartPie,ChartColumn,TrendingUp,Wallet,CreditCard,Coins,Calculator,Database,Table,Columns3,LayoutGrid,Layers,Box,Package,Tag,Tags,Star,Heart,ThumbsUp,Smile,User,Users,Contact,MessageCircle,MessagesSquare,Mail,Send,Phone,Bell,AtSign,Hash,Link,Lightbulb,Zap,Flame,Rocket,Brain,GraduationCap,School,Palette,Brush,Camera,Image as Picture,Video,Music,Headphones,Mic,Film,Gamepad2,Trophy,Crown,Medal,Gift,Cake,Coffee,Utensils,Apple,Pizza,Sun,Moon,Cloud,Rainbow,Snowflake,Umbrella,Mountain,Trees,Leaf,Sprout,Flower,Dog,Cat,Bird,Fish,PawPrint,Monitor,Laptop,Smartphone,Keyboard,Code,Terminal,Cpu,Settings,Wrench,Hammer,Key,Lock,Shield,Eye,Trash2,RefreshCw,ArrowRight,Check,Circle,Square,Triangle,Diamond,Sparkles} from 'lucide'
const groups=[
 ['学习 笔记 书 文档 文件夹',{Book,BookOpen,BookMarked,Notebook,NotebookPen,Library,Bookmark,FileText,Files,Folder,FolderOpen,Archive,Inbox,Paperclip,PenLine,Feather}],
 ['计划 日历 时间 任务',{ClipboardList,ListChecks,SquareCheck,Calendar,CalendarDays,Clock,AlarmClock,Timer,Hourglass,Target,Flag,Milestone}],
 ['地图 旅行 交通 指南针',{Map,MapPin,Compass,Globe,Plane,Car,Bike,Ship,Train}],
 ['家 工作 财务 统计',{House,Building,Briefcase,Presentation,ChartPie,ChartColumn,TrendingUp,Wallet,CreditCard,Coins,Calculator}],
 ['数据 表格 标签 分类',{Database,Table,Columns3,LayoutGrid,Layers,Box,Package,Tag,Tags}],
 ['星 收藏 心 爱 用户 联系 消息',{Star,Heart,ThumbsUp,Smile,User,Users,Contact,MessageCircle,MessagesSquare,Mail,Send,Phone,Bell,AtSign,Hash,Link}],
 ['灵感 灯泡 火箭 教育 创意',{Lightbulb,Zap,Flame,Rocket,Brain,GraduationCap,School,Palette,Brush}],
 ['摄影 图片 视频 音乐 娱乐',{Camera,Picture,Video,Music,Headphones,Mic,Film,Gamepad2,Trophy,Crown,Medal}],
 ['生活 礼物 美食 咖啡',{Gift,Cake,Coffee,Utensils,Apple,Pizza}],
 ['天气 自然 植物 动物',{Sun,Moon,Cloud,Rainbow,Snowflake,Umbrella,Mountain,Trees,Leaf,Sprout,Flower,Dog,Cat,Bird,Fish,PawPrint}],
 ['电脑 代码 科技 设置 工具',{Monitor,Laptop,Smartphone,Keyboard,Code,Terminal,Cpu,Settings,Wrench,Hammer,Key,Lock,Shield,Eye,Trash2}],
 ['形状 符号',{RefreshCw,ArrowRight,Check,Circle,Square,Triangle,Diamond,Sparkles}]
]
const vectors=new globalThis.Map(groups.flatMap(([,items])=>Object.entries(items)))
for(const [name,icon] of Object.entries(lines))if(!vectors.has(name))vectors.set(name,icon)
// Avoid displaying the system missing-glyph rectangle on older platforms.
const probe=document.createElement('canvas')
probe.width=40;probe.height=38
const ctx=probe.getContext('2d',{willReadFrequently:true})
function stamp(value){
 ctx.clearRect(0,0,40,38)
 ctx.font='24px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'
 ctx.fillText(value,1,28)
 return probe.toDataURL()
}
const missing=stamp(String.fromCodePoint(0x10ffff))
const support=new globalThis.Map()
function supported(value){
 if(!support.has(value))support.set(value,stamp(value)!==missing)
 return support.get(value)
}
const categories=['表情','人物','肤色','动物自然','食物','旅行','活动','物品','符号','旗帜']
const faces=emoji.filter(e=>e.group!=null&&e.group!==2).sort((a,b)=>a.order-b.order).map(e=>[e.unicode,e.label,[categories[e.group],e.label,...e.tags||[]].join(' ')])
const shapes=groups.flatMap(([category,items])=>Object.keys(items).map(name=>['icon:'+name,name,category+' '+name.toLowerCase()]))
const common=new Set(shapes.map(x=>x[0]))
const keywords=new globalThis.Map()
const normalized=s=>s.replace(/([a-z])([A-Z])/g,'$1-$2').toLowerCase()
for(const [key,label,tags] of shapes)keywords.set(normalized(label),tags)
const vocabulary={book:'书 读 阅读',note:'笔记 记录',file:'文件 文档',folder:'文件夹 目录',house:'主页 首页 房子',home:'主页 首页 家',money:'钱 账单',lock:'锁 私人',star:'星标 最爱 收藏',clock:'时间 时钟 最近',user:'用户 人',heart:'心 喜欢',calendar:'日历 日期',chat:'聊天 消息',sun:'太阳 日',moon:'月亮 夜',arrow:'方向 箭头',circle:'圆形',check:'勾 完成 待办',cloud:'云',image:'图片',camera:'相机',car:'汽车',pen:'笔',music:'音乐',search:'搜索',magnifying:'搜索 放大镜',gear:'设置',bell:'提醒',map:'地图',code:'代码',desktop:'电脑 显示器',game:'游戏',coffee:'咖啡',shopping:'购物',plane:'飞机 旅行',tree:'树',cat:'猫',dog:'狗',phone:'手机 电话',mail:'邮件',lightbulb:'灯泡 创意',flag:'旗帜',flower:'花',apple:'苹果',rocket:'火箭',database:'数据库',gift:'礼物',smile:'笑脸'}
function tagsFor(key){
 const name=normalized(key)
 return [name,keywords.get(name),...name.split('-').map(k=>vocabulary[k])].join(' ')
}
for(const name of vectors.keys())if(!common.has('icon:'+name))shapes.push(['icon:'+name,name,tagsFor(name)])
for(const item of shapes)item[2]+=' '+tagsFor(item[1])
// Merge aliases without breaking icons already stored by their old keys.
const unique=new globalThis.Map()
for(const row of shapes){
 const fingerprint=JSON.stringify(vectors.get(row[1]))
 const previous=unique.get(fingerprint)
 if(previous)previous[2]+=' '+row[1].toLowerCase()
 else unique.set(fingerprint,row)
}
shapes.splice(0,shapes.length,...unique.values())
const filled=Object.keys(solid).map(k=>['ph:'+k,k,tagsFor(k)])
export function findEmoji(term){
 const matches=[]
 for(const [face,label,tags] of faces){
  if(tags.includes(term)&&supported(face))matches.push([face,label])
  if(matches.length===16)break
 }
 return matches
}
const colors=['#37352f','#898780','#a16c4e','#d87925','#cf9a28','#44866d','#377abb','#9060bd','#c15189','#c74646']
const make=(tag,txt='')=>{const x=document.createElement(tag);x.textContent=txt;return x}
export function glyph(value){
 const [,key,tint,width]=value.split(':')
 if(value.startsWith('ph:')&&Object.hasOwn(solid,key)){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.setAttribute('viewBox','0 0 256 256');svg.setAttribute('fill','currentColor')
  svg.style.stroke='none';svg.style.color=colors[Number(tint)]||colors[0]
  if(!Number(tint))svg.dataset.neutral=''
  for(const d of solid[key]){
   const path=document.createElementNS(svg.namespaceURI,'path')
   path.setAttribute('d',d);svg.append(path)
  }
  return svg
 }
 if(value.startsWith('icon:')&&vectors.has(key)){
  const node=createElement(vectors.get(key))
  node.style.strokeWidth=['1.4','1.8','2.4'].includes(width)?width:'1.8'
  if(!Number(tint))node.dataset.neutral=""
  node.style.color=colors[Number(tint)]||colors[0]
  return node
 }
 if(/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(value)){
  const img=make('img');img.alt='自定义图标';img.src=value;return img
 }
 return document.createTextNode(value)
}
export function setupPicker(root,trigger,commit){
 let mode=0,tint=0,width='1.8',marking=false
 const getList=key=>{try{return JSON.parse(localStorage.getItem(key)||'[]').filter(v=>typeof v==='string')}catch{return []}}
 let recent=getList('folio.recent'),stars=getList('folio.stars')
 function saveList(key,list){try{localStorage.setItem(key,JSON.stringify(list))}catch{}}
 const variant=make('div'),stroke=make('div'),info=make('div')
 variant.className='variant';stroke.className='stroke';info.className='pickerInfo'
 const bookmark=make('button','收藏图标');bookmark.title='进入收藏模式'
 bookmark.onclick=()=>{marking=!marking;render()}
 const remove=make('button','移除');remove.onclick=()=>{root.hidden=true;commit('')}
 const byName=new globalThis.Map([...shapes,...filled,...faces].map(row=>[row[0],row]))
 function history(list){return list.map(value=>{
  const base=value.split(':').slice(0,2).join(':')
  const row=byName.get(base)
  return [value,row?.[1]||value,row?.[2]||'']
 })}
 function paint(key){
  if(mode===1)return key+':'+tint+(width==='1.8'?'':':'+width)
  return mode===2?key+':'+tint:key
 }
 const tabs=make('div'),query=make('input'),grid=make('div'),palette=make('div'),file=make('input')
 tabs.className='tabs';grid.className='grid';palette.className='swatches'
 file.type='file';file.hidden=true;file.accept='image/png,image/jpeg,image/webp,image/svg+xml'
 query.type='search';query.placeholder='搜索表情或图标';query.autocomplete='off'
 function choose(value){
  if(!value.startsWith('data:')){
   if(marking){
    stars=stars.includes(value)?stars.filter(x=>x!==value):[value,...stars].slice(0,120)
    saveList('folio.stars',stars);render();return
   }
   recent=[value,...recent.filter(k=>k!==value)].slice(0,36)
   saveList('folio.recent',recent)
  }
  root.hidden=true;commit(value)
 }
 function render(){
  const data=mode===1?shapes:mode===2?filled:mode===3?history(recent):mode===4?history(stars):faces
  const vector=mode===1||mode===2
  variant.hidden=!vector;stroke.hidden=mode!==1
  bookmark.classList.toggle('selected',marking)
  bookmark.textContent=marking?'完成收藏':'收藏图标'
  info.textContent=marking?'点选图标收藏或取消收藏':mode===1?'Lucide · '+shapes.length:mode===2?'Phosphor · '+filled.length:mode===3?'最近使用 · 本机':mode===4?'我的收藏 · 本机':'表情 · 设备字体'
  Array.from(variant.children).forEach((b,i)=>b.classList.toggle('selected',i===mode-1))
  Array.from(stroke.children).forEach(b=>b.classList.toggle('selected',b.dataset.width===width))
  Array.from(palette.children).forEach((b,i)=>b.classList.toggle('chosen',i===tint))
  const list=data.filter(x=>x.join(' ').toLowerCase().includes(query.value.trim().toLowerCase()))
  grid.replaceChildren();grid.scrollTop=0;palette.hidden=!vector;shortcuts.hidden=!!mode
  let count=0
  function more(){
   let added=0
   while(count<list.length&&added<112){
    const [key,label]=list[count++]
    if(!mode&&!supported(key))continue
    added++
    const b=make('button');b.title=b.ariaLabel=label
    const value=paint(key)
    b.classList.toggle('pinned',stars.includes(value))
    b.append(glyph(value));b.onclick=()=>choose(value);grid.append(b)
   }

  }
  more()
  grid.onscroll=()=>{if(count<list.length&&grid.scrollTop+grid.clientHeight>=grid.scrollHeight-160)more()}
  if(!grid.childElementCount)grid.append(make('p',!data.length?(mode===4?'点「收藏图标」，再选择想保留的图标':'还没有使用记录'):'没有匹配项'))
  random.onclick=()=>{const pool=Array.from(grid.querySelectorAll('button'));pool[Math.floor(Math.random()*pool.length)]?.click()}
  tabs.children[0].classList.toggle('selected',!mode);tabs.children[1].classList.toggle('selected',vector)
  tabs.children[3].classList.toggle('selected',mode===3)
  tabs.children[4].classList.toggle('selected',mode===4)
 }
 for(const [i,label] of ['表情','图标','上传'].entries()){
  const b=make('button',label);tabs.append(b)
  b.onclick=()=>{if(i===2)return file.click();mode=i;query.value='';render()}
 }
 for(const [i,name] of ['最近','收藏'].entries()){
  const b=make('button');b.title=name;b.append(createElement(i?PinStar:Clock))
  b.onclick=()=>{mode=i+3;query.value='';render()};tabs.append(b)
 }
 for(const [i,label] of ['线性','实心'].entries()){
  const b=make('button',label);b.onclick=()=>{mode=i+1;render()};variant.append(b)
 }
 for(const [i,label] of ['细','常规','粗'].entries()){
  const b=make('button',label);b.dataset.width=['1.4','1.8','2.4'][i]
  b.onclick=()=>{width=b.dataset.width;render()};stroke.append(b)
 }
 const random=make('button');random.title='随机选择';random.append(createElement(Shuffle));tabs.append(random)
 colors.forEach((color,i)=>{
  const b=make('button');b.title='颜色 '+color;b.style.background=color
  b.onclick=()=>{tint=i;render()};palette.append(b)
 })
 file.onchange=async()=>{
  const f=file.files[0];file.value='';if(!f)return
  try{
   if(f.size>2000000)throw Error()
   const img=new Image(),reader=new FileReader()
   img.src=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(f)})
   await img.decode()
   const canvas=make('canvas');canvas.width=canvas.height=160
   const k=160/Math.max(img.width,img.height),w=k*img.width,h=k*img.height
   canvas.getContext('2d').drawImage(img,(160-w)/2,(160-h)/2,w,h)
   choose(canvas.toDataURL())
  }catch{alert('请选择 2 MB 以内的 PNG、JPEG、WebP 或 SVG')}
 }
 const shortcuts=make('div');shortcuts.className='categories'
 for(const group of [0,1,3,4,5,6,7,8,9]){
  const b=make('button',['😀','👋','','🐻','🍎','🚗','⚽','💡','💛','🏁'][group])
  b.title=categories[group];b.onclick=()=>{query.value=query.value===b.title?'':b.title;render()}
  shortcuts.append(b)
 }
 const styles=make('div'),foot=make('div')
 styles.className='styles';styles.append(variant,stroke)
 foot.className='pickerFoot';foot.append(info,bookmark,remove)
 root.append(tabs,query,shortcuts,styles,palette,grid,foot,file);query.oninput=render
 trigger.onclick=()=>{root.hidden=!root.hidden;if(!root.hidden){marking=false;query.value='';render();root.scrollIntoView({block:'nearest'})}}
 root.onkeydown=e=>{if(e.key==='Escape'){root.hidden=true;trigger.focus()}}
}
