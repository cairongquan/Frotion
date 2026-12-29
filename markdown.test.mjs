import assert from 'node:assert'
import {parseMarkdown} from './markdown.js'

const types=doc=>doc.content.map(n=>n.type)
const textOf=n=>n.content?.map(c=>c.text||textOf(c)).join('')||''

// Front matter title + headings + inline marks
let r=parseMarkdown('---\ntitle: 我的笔记\n---\n# 一级\n\n正文 **粗** *斜* ~~删~~ `code` [链接](https://example.com) [坏链](javascript:alert(1))\n\n## 二级\n')
assert.equal(r.title,'我的笔记')
assert.deepEqual(types(r.doc),['heading','paragraph','heading'])
const marks=r.doc.content[1].content.flatMap(n=>n.marks?.map(m=>m.type)||[])
assert.ok(marks.includes('bold')&&marks.includes('italic')&&marks.includes('strike')&&marks.includes('code')&&marks.includes('link'))
assert.equal(r.doc.content[1].content.filter(n=>n.marks?.some(m=>m.type==='link')).length,1)

// H1 becomes title and leaves the body; filename fallback
r=parseMarkdown('# 标题页\n\n内容\n','x.md')
assert.equal(r.title,'标题页');assert.deepEqual(types(r.doc),['paragraph'])
r=parseMarkdown('只有正文\n','随手记.md')
assert.equal(r.title,'随手记')

// Lists: nested bullet, ordered start, tasks
r=parseMarkdown('- 甲\n  - 乙\n- 丙\n\n3. 三\n4. 四\n\n- [x] 完成\n- [ ] 待办\n')
assert.deepEqual(types(r.doc),['bulletList','orderedList','taskList'])
assert.equal(r.doc.content[0].content[0].content[1].type,'bulletList')
assert.equal(r.doc.content[1].attrs.start,3)
assert.equal(r.doc.content[2].content[0].attrs.checked,true)
assert.equal(r.doc.content[2].content[1].attrs.checked,false)

// Quote, rule, code fence language mapping
r=parseMarkdown('> 引用 **粗**\n\n---\n\n```js\nconst a=1\n```\n\n```unknownlang\nx\n```\n')
assert.deepEqual(types(r.doc),['blockquote','horizontalRule','codeBlock','codeBlock'])
assert.equal(r.doc.content[2].attrs.language,'javascript')
assert.equal(r.doc.content[2].content[0].text,'const a=1')
assert.equal(r.doc.content[3].attrs.language,'plaintext')

// GFM table with header row and ragged rows
r=parseMarkdown('| 名 | 值 |\n| --- | ---: |\n| a | **1** |\n| b |\n')
const table=r.doc.content[0]
assert.equal(table.type,'table')
assert.equal(table.content[0].content[0].type,'tableHeader')
assert.equal(table.content[1].content[1].type,'tableCell')
assert.equal(table.content[2].content.length,2)
assert.equal(textOf(table.content[1].content[1]),'1')

// Images: remote/data become placeholders, local becomes placeholder text
r=parseMarkdown('![远程](https://example.com/a.png)\n\n![本地](img/b.png)\n\n![内嵌](data:image/png;base64,iVBORw0KGgo=)\n')
assert.deepEqual(types(r.doc),['picture','paragraph','picture'])
assert.equal(r.images.length,3)
assert.equal(r.images[1].local,true)
assert.ok(textOf(r.doc.content[1]).includes('img/b.png'))

// HTML stays inert text; empty input still yields a valid doc
r=parseMarkdown('<script>alert(1)</script>\n')
assert.equal(r.doc.content[0].type,'paragraph')
assert.ok(textOf(r.doc.content[0]).includes('<script>'))
r=parseMarkdown('','空.md')
assert.deepEqual(types(r.doc),['paragraph'])

console.log('markdown.test.mjs: all assertions passed')
