import {build} from 'esbuild'
import {readFileSync,readdirSync} from 'node:fs'
import {icons} from 'lucide'
const dir='node_modules/@phosphor-icons/core/assets/fill/'
const fills={}
for(const name of readdirSync(dir).sort()){
 if(!name.endsWith('-fill.svg'))continue
 const source=readFileSync(dir+name,'utf8')
 const paths=Array.from(source.matchAll(/<path [^>]*?d="([^"]+)"/g),m=>m[1])
 if(!paths.length)throw Error(name)
 fills[name.slice(0,-9)]=paths
}
const license=['lucide','@phosphor-icons/core'].map(pkg=>readFileSync('node_modules/'+pkg+'/LICENSE','utf8')).join('\n')
await build({
 entryPoints:['app.js'],bundle:true,minify:true,splitting:true,format:'esm',outdir:'public',chunkNames:'chunk-[hash]',
 banner:{js:'/*!\n'+license+'\n*/'},
 plugins:[{name:'local-icons',setup(b){
  b.onResolve({filter:/^folio:solid$/},()=>({path:'phosphor',namespace:'pack'}))
  b.onLoad({filter:/.*/,namespace:'pack'},()=>({contents:JSON.stringify(fills),loader:'json'}))
 }}]
})
console.log('Built offline:',Object.keys(icons).length,'Lucide names,',Object.keys(fills).length,'Phosphor fills')
