const themes=[
 ['琥珀','fff0cb f6c889 e48157 a94239 552a39'],
 ['深海','d8f9ef 80d4db 3694b9 1a537d 132841'],
 ['青瓷','faf3ce c9ddb2 75b29a 357766 1c403e'],
 ['星夜','fff4d8 d6b6fa 9379cb 474583 171935'],
 ['蔷薇','fff1e9 f8c9c1 e78a97 9f5179 48284e']
]
const names=['潮汐','环形山','雨林','城市剪影','轨道','风之丘','拱廊','浮岛','织锦','北极光']
export const scenes=names.flatMap(name=>themes.map(([tone])=>[tone+' · '+name]))
export function illustrate(i,thumb){
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
 if(!thumb)svg.id='land'
 svg.setAttribute('viewBox','0 0 1400 250');svg.setAttribute('preserveAspectRatio','xMidYMid slice')
 svg.setAttribute('aria-hidden','true')
 const colors=themes[i%5][1].split(' ').map(c=>'#'+c)
 let seed=119+i*317
 const random=n=>Math.floor(((seed=seed*16807%2147483647)/2147483647)*n)
 const kind=Math.floor(i/5),x=350+random(690),id=thumb?'mini'+i:'vista'+i
 const repeat=(n,fn)=>Array.from({length:n},(_,j)=>fn(j)).join('')
 const dot=(x,y,r,c)=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+colors[c]+'"/>'
 const path=(d,c)=>'<path d="'+d+'" fill="'+colors[c]+'"/>'
 const dark=kind===4||kind===9
 let art='<defs><linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="'+colors[dark?4:1]+'"/><stop offset="1" stop-color="'+colors[dark?3:0]+'"/></linearGradient></defs><rect width="1400" height="250" fill="url(#'+id+')"/>'
 if(dark)art+=repeat(128,()=>dot(random(1400),random(250),[.6,1,1.5][random(3)],0))
 const wave=(j,h)=>'M0 '+h+repeat(14,k=>' L'+(k+1)*100+' '+(h+Math.round(Math.sin(k*1.25+j+i)*25)+random(18)))+' V260H0Z'
 switch(kind){
  case 0:
   art+=dot(x,104,58,0)+repeat(6,j=>path('M0 '+(116+23*j)+' q90 '+(30+random(55))+' 180 0'+repeat(7,()=>' t180 0')+' V280H0Z',1+Math.floor(j/2)))
   art+=repeat(12,()=>path('M'+(x-70+random(120))+' '+(130+random(100))+'h'+(10+random(52))+'v2h-30Z',0));break
  case 1:
   art+=repeat(9,j=>dot(x,254,408-43*j,(j+1)%5))+path(wave(1,205),4);break
  case 2:
   art+=dot(x,80,46,0)+repeat(3,j=>path(wave(j,135+40*j),j+2)+repeat(90,()=>{
    const a=random(1400),b=130+j*42+random(65),h=28+random(112)
    return path('M'+a+' '+b+'l22 -'+h+' 22 '+h+'Z',j+2)
   }));break
  case 3:
   art+=dot(x,82,48,0)+repeat(3,j=>repeat(42,k=>{
    const h=20+random(180-j*44),a=k*35,b=250-h
    return path('M'+a+' '+b+'h42v'+h+'h-42Z',j+2)+repeat(Math.floor(h/18),l=>dot(a+9+random(3)*9,b+l*17+10,2,0))
   }));break
  case 4:
   art+='<g transform="rotate(-12 '+x+' 120)">'+dot(x,120,86,2)+repeat(7,j=>'<ellipse cx="'+x+'" cy="120" rx="'+(124+j*38)+'" ry="'+(13+j*6)+'" fill="none" stroke="'+colors[j%3]+'" stroke-width="2"/>')+'</g>'+dot(x-300,94,20,1);break
  case 5:
   art+=dot(x,68,40,0)+repeat(4,j=>path('M0 '+(90+j*40)+' C400 '+random(330)+' 800 '+random(230)+' 1400 '+(80+j*50)+'V270H0Z',j+1));break
  case 6:
   art+=repeat(9,j=>repeat(4,k=>path('M'+(j*175+16*k)+' 250v-120a'+(88-k*16)+' '+(105-k*16)+' 0 0 1 '+(176-32*k)+' 0v120Z',(j+k+i)%5)));break
  case 7:
   art+=repeat(20,()=>{const a=random(1400),b=36+random(160),w=46+random(135)
    return path('M'+a+' '+b+'l'+w+' 0 -'+Math.floor(w*.6)+' '+random(80)+'Z',3)+path('M'+a+' '+b+'l35 -'+random(55)+' '+(w-35)+' '+0+'Z',2)
   });break
  case 8:
   art+=repeat(22,j=>repeat(5,k=>path('M'+j*68+' '+k*60+'l68 60h-68Z',random(5))+path('M'+j*68+' '+k*60+'h68v60Z',random(5))));break
  case 9:
   art+=repeat(115,j=>'<path d="M0 '+(j-50)+' Q400 '+(j*2+100)+' 690 '+(j-30)+'T1400 '+(j+20)+'" stroke="'+colors[Math.floor(j/40)]+'" fill="none" opacity=".32"/>')+path(wave(i,186),4);break
 }
 // Only numeric geometry and fixed local palettes are used here.
 svg.innerHTML=art
 return svg
}
