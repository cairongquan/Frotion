# Frotion · 自托管块编辑器

用于可信局域网的个人笔记应用。默认免登录，可连接服务的设备均可读写。Windows 本地预览：Node 20、Python 3.10+、Edge，运行 preview.cmd，直接进入工作区；仅监听回环。关闭窗口停止，数据保留在 data/folio.sqlite。改前端后重新 npm run build。

## Docker Compose（未实机验证）
在项目根目录执行（Linux，首次运行，需有 Docker Compose）：

```sh
docker compose up -d --build
docker compose ps
```

使用 http://主机地址:8787 ，无需登录，任何能连接服务的人都可以查看、导出和修改全部页面。仅限可信内网，HTTP 不加密，不向公网转发。一个共享工作区，建议仅向受信设备开放端口。构建需要联网，运行不依赖第三方 CDN。服务端为 Python 标准库原型，正式使用前需加 TLS、限流和请求超时。未实测 ARM64。镜像目前按系列标签，发布前锁定架构摘要。

## 迁移和停止
侧栏导出 JSON（含页面图标、富文本结构和布局），导入为追加，不覆盖已有页面。工作区请求上限 8 MB。多端编辑采用工作区修订号，冲突时先导出，再刷新并手工合并。非实时同步。完整迁移先停止写入，执行 docker compose stop，再 docker compose cp folio:/app/data/folio.sqlite ./folio.sqlite，妥善存于仓库外；新机用相同结构恢复，核对数据后再切换。docker compose down 保留卷，不加 -v。预览数据和 Docker 数据分离。

## 本地复核
npm ci、npm run build、node test.mjs。测试创建临时目录，启动临时服务并用 Edge 无头验证。依赖见 package-lock.json；Tiptap、esbuild、Playwright Core、Lucide 的许可证以锁文件和各包 LICENSE 为准。没有使用 Notion 的专有图标或资源。

## 页面图标与输入
点标题上方的图标切换表情、线性图标或上传（PNG、JPEG、WebP、SVG，2 MB 以内，转为 160×160 PNG，计入工作区大小）。图标由 Lucide 绘制，非 Notion 官方原件。表情数据来自 emojibase-data 的中文索引，呈现依赖设备字体。图标会随页面导出。

在段首或空格后输入 / 或 ／，输入关键词筛选，方向键切换，回车或 Tab 确认，Esc 退出。例：/h2、/待办、/折叠、/提示。输入 :苹果 可插入行内表情。选中文字出现格式条，调色板可改文字或背景。顶层块左侧 + 在下方插入，六点手柄拖动排序。系统开启减少动态效果时停用过渡。

新增节点需要当前编辑器读取，切换旧版前先导出，避免旧版丢弃未知格式。升级后运行 npm ci、npm run build，重启预览；容器需重建。

## 库与局域网部署
默认深色库，侧栏太阳/月亮切换，偏好仅保存在当前浏览器。最近按编辑时间取前 20 项，旧页未记录时间时显示破折号。最爱即星标。没有用户隔离。笔记留在部署主机的独立卷，电脑预览可用导出/导入迁移，重复导入会追加副本。

默认 compose.yaml 用于联网构建。另提供已在 Debian 系 ARM64 Python 3.13 主机验证的离线部署流程，仅限该设备本机使用，勿分发运行库。先在开发机 npm ci 和 npm run build，将 server.py、public 下的 index.html、style.css、app.js、runtime.sh（LF）、Dockerfile.lan 和 compose.lan.yaml 放入设备独立空目录，保留 public 层级，不复制项目根的 .dockerignore。目录权限 700。在该目录运行 sh runtime.sh 生成运行库归档；.env 设置 FOLIO_IP 为固定局域网 IPv4，在 .dockerignore 中排除 .env。执行 docker compose -f compose.lan.yaml build 后执行 docker compose -f compose.lan.yaml up -d --no-build。以 docker compose -f compose.lan.yaml ps 检查。停止用 docker compose -f compose.lan.yaml down，不加 -v。更新前先导出数据；系统更新后重新制作运行库。仅绑定所设地址，地址变化需更新配置。无登录、无 TLS，勿开放公网。

## P0 交互
新建页面默认没有图标和封面，标题上方可分别添加。选择器的「图标」可切换线性、实心，线性有三档粗细。点「收藏图标」，选择要收藏或取消收藏的图标，点「完成收藏」，再点星标查看；时钟查看最近使用。收藏和最近记录仅在本浏览器存储（最多 120 / 36 条，不含上传图片）。已选页面图标随工作区同步。搜索覆盖英文名、部分中文关键词。线性图标按绘图数据合并别名，实心图标取自 @phosphor-icons/core 2.1.1（MIT）。构建工具 build.mjs 将两套图标及声明打包，不需要运行时访问图标站。编辑时点击六点手柄打开菜单，拖动则排序。顶层文本块支持转换，复杂容器保留原结构。

更新服务端与前端后重启容器或预览以刷新内存中的 gzip 脚本。升级前做工作区备份；本次设备另存同卷升级前快照和旧镜像，不等于异机备份。仅需应用回退时，在部署目录核对旧镜像 folio-local:before-p0 后重新标记为 folio-local:lan，配合 docker compose -f compose.lan.yaml up -d --no-build --force-recreate folio，不自动覆盖笔记。旧界面不识别新图标编码，回退前请先导出最新工作区。

## 工作区编辑与回收站
- 侧栏 + 新建子页，箭头展开，拖到另一页中部成为子页，顶边插到前面，拖到「我的页面」移回顶层。正文输入 @ 或 [[ 搜索标题。页面关联使用稳定 ID，导入追加时重映射。
- 库、侧栏右键或点 ⋯，正文空选区右键块菜单。移入回收站连带子页，点回收站中的页面恢复同批页面。无永久删除，回收站包含在完整备份中。共享工作区内所有访问者均可操作。
- 图像：粘贴、拖入或 /图片，滑杆调整宽度，工具栏设置对齐。单次取首张；最长边缩到 2200px 以内，静态图，原文件上限 20 MB，转换后 6 MB。右上角 ⋯ 上传封面、字体、小字号；调整位置时拖动封面。媒体表同卷去重，累计上限 90 MB，删除引用暂不清理媒体。正文请求上限 8 MB。导出格式 2 含引用图片和回收站，兼容导入格式 1。上传后等「已保存」再离开。
- 顶层六点拖到另一块左右边缘中央，蓝色竖线表示分栏（2–4 栏），块菜单可以取消分栏。窄屏上下排列。从正文左右空白或 Alt+拖动框选相邻顶层块，可原位复制、上下移、删除。Ctrl/Cmd+D 创建副本，Ctrl/Cmd+Alt+0–3 切换标题级别，Ctrl/Cmd+S 保存。中文输入法组合期间跳过命令键。
- 复核 node test.mjs 和 node features.mjs，只用临时库。旧标签页写入会收到 409，先导出未保存内容再刷新。升级前快照 before-workspace.sqlite 同卷，旧镜像 folio-local:before-workspace。禁止用旧编辑器直接打开包含新节点的库。恢复时保留新库，副本验证后再切换。

## 图片与代码块
图片悬停或轻点后，拖动两侧手柄调宽（10%–100%），双击手柄恢复满宽。图片右键或省略号可搜索操作、替换、拷贝、下载、编辑图注、复制或删除。双击图片放大。非安全浏览器环境下如无法写入图片剪贴板，改在预览图中使用系统拷贝。插入与替换支持本地上传、允许跨域读取的 HTTPS 图片链接，浏览器读取后存入本地媒体表，不提供服务器代理。未接入图库服务。

/code 或 /代码块 新建，右上角选择语言或纯文本、复制和换行。语言与换行随节点保存；纯文本为默认。低亮度主题与浅色主题分别着色。更新后所有客户端需先确认保存再刷新，旧版不识别新图注及换行属性。设备同卷升级前快照 before-photo.sqlite，保留镜像 folio-local:before-photo，恢复时勿覆盖更新后的修订。

普通表格：输入 /表格 或 /table，Tab 换格，拖动六点手柄换行列，拖边界改宽，右键设置标题行列、适应宽度或导出 CSV。Ctrl+Shift+L 切换侧栏，支持网页全屏的浏览器可用 Ctrl+Shift+F 切换全屏。升级后先刷新所有已打开的标签页再编辑。

## 页面跳转与内置封面

- 输入 `/页面引用` 或 `/page`，也可从页面菜单选择「链接到页面」。按标题搜索，选择已有页面。独立块显示目标图标和标题；点击或聚焦后按 Enter 跳转。目标改名后重新打开来源页会显示新标题。行内引用仍用 @ 和 [[。
- 通过「… → 封面图库」或「更换封面」选择六款离线山景或上传图片。
- 常用命令不再显示提示框。旧提示框依然可编辑，完整输入 `/callout` 可创建。
- Windows PowerShell 专项回归：构建后运行 `$env:FOCUS_TEST='1'; node features.mjs; Remove-Item Env:FOCUS_TEST`。使用临时数据库，不访问个人笔记。

## 页面树、分页图库与 Web 书签

页面引用选择器支持逐级折叠，搜索保留命中页面的祖先。封面图库含原有 6 款与新绘的 10 组 × 5 种配色，每页最多 6 张。

输入 /bookmark 或 /书签 后点击「添加 Web 书签」。Esc 或点击外部保留占位块。创建时先保存链接，再由服务端尝试读取公开 HTTP(S) 站点元数据及预览图，图片存入工作区媒体库。内网、非标准端口、超时或读取受限时仍可通过域名卡片跳转。不执行目标网站脚本。公开站点可看到部署端发出的请求，不要粘贴带访问凭据的地址。

运行 npm run build 后，在 PowerShell 执行：
```powershell
$env:BOOKMARK_TEST='1'
node features.mjs
Remove-Item Env:BOOKMARK_TEST
```
使用精简 ARM64 镜像时请用更新后的 runtime.sh 重新生成包含 CA 根证书的 runtime.tar。

界面开发与动效验收见 [style.agent](style.agent)，构建后运行 node ui.mjs 检查跨尺寸交互。
