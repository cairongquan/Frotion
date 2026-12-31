// Heavy picker data (emoji table, all Lucide + Phosphor icons) split into a
// lazy chunk so first paint does not download/parse it. Loaded on demand by
// picker.js when the icon picker opens, an emoji search runs, or a page icon
// needs a non-common glyph.
import {icons as lines} from 'lucide'
import solid from 'folio:solid'
import emoji from 'emojibase-data/zh/compact.json'
export function buildData(groups,commonVectors){
const vectors=new globalThis.Map(commonVectors)
for(const [name,icon] of Object.entries(lines))if(!vectors.has(name))vectors.set(name,icon)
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
return {faces,shapes,filled,vectors,solid,categories,version:2}
}
