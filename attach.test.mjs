import assert from 'node:assert'
import {syncAttachments,initAttachments} from './attach.js'
const A='a'.repeat(32),B='b'.repeat(32)
let page
initAttachments({page:()=>page,editor:()=>null,change:()=>{}})
const ed=refs=>({isDestroyed:false,state:{doc:{descendants(fn){for(const aid of refs)fn({type:{name:'pdfBlock'},attrs:{aid}},0)}}}})
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
// Ordinary files require no references and never participate in embedded media cleanup.
page={attachments:[{id:A,name:'a.txt'},{id:B,name:'b.zip'}]}
syncAttachments(ed([]),page,5)
await sleep(15)
assert.deepEqual(page.attachments.map(a=>a.id),[A,B])
// Embedded PDF references still follow deletion and undo.
page={attachments:[{id:A,name:'a.pdf',kind:'pdf'},{id:B,name:'b.pdf',kind:'pdf'}]}
syncAttachments(ed([B]),page,50)
assert.deepEqual(page.attachments.map(x=>x.id),[B],'single ref deleted removes from list')
// 宽限期内撤销恢复 -> 原位回来
syncAttachments(ed([A,B]),page,50)
assert.deepEqual(page.attachments.map(x=>x.id),[A,B],'undo within grace restores at index')
// 多引用删一处不删，删光才删
syncAttachments(ed([A,A,B]),page,50); assert.equal(page.attachments.length,2)
syncAttachments(ed([A,B]),page,50); assert.equal(page.attachments.length,2,'one of multi refs left keeps')
syncAttachments(ed([B]),page,30); assert.deepEqual(page.attachments.map(x=>x.id),[B],'last ref deleted removes')
// 过期后撤销不恢复（文件已真删，角标失效）
await sleep(60)
syncAttachments(ed([A,B]),page,30)
assert.deepEqual(page.attachments.map(x=>x.id),[B],'after grace, no restore')
// 上传中条目不误杀
page={attachments:[{id:'uploading-x',name:'u',uploading:0.5},{id:B,name:'b.pdf',kind:'pdf'}]}
syncAttachments(ed([]),page,30)
assert.deepEqual(page.attachments.map(x=>x.id),['uploading-x'],'uploading kept, orphan removed')
console.log('attach sync tests ok')
