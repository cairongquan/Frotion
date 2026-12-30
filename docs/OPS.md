# Frotion 运维手册

当前版本 **v1.1.0**，功能清单见 [README「功能计划（对标 Notion）」](../README.md#功能计划对标-notion)。
生产部署在一台 iPad mini 5（J210，A12，Debian 13 aarch64）上，整机息屏待机功耗实测约 **1.36 W**（全年约 12 度电）。

> ⚠️ 本文档严禁写入任何 token、密钥、密码和家庭宽带 IPv6 地址原文。凭据只存部署机 root-only 文件（600 权限），不入 git、不贴聊天；贴过的 token 要轮换作废。

## 访问地址

| 入口 | 地址 | 说明 |
| --- | --- | --- |
| 公网（推荐） | https://frotion.top | 安全上下文，录音/定位可用 |
| 公网备用 | https://frotion.top:8443 | 绕过 Cloudflare 代理直连源站 |
| 局域网 | http://\<局域网IP\>:8787 | http 非安全上下文，浏览器禁麦克风/定位 |
| 本机 | http://127.0.0.1:8787 | 桌面 F 图标走此入口，算安全上下文 |

应用默认免登录：知道地址的人可读写全部页面、上传任意大小附件。风险已知并接受，不要把地址公开扩散。

## 架构

```
浏览器 ──https──> Cloudflare 边缘（橙云代理，SSL Full Strict）
                    │  Origin Rule: 回源端口改 8443
                    ▼
              J210 宿主机 Caddy（监听 80/443/8443，绑小核，MemoryMax 192M）
                    │  反向代理
                    ▼
              Docker 容器 folio（127.0.0.1:8787，镜像 folio-local:lan）
                    │
                    ├─ 数据 volume: folio_notes → /app/data（sqlite + 附件）
                    └─ ASR: /app/asr（sherpa-onnx + Paraformer，镜像内）
```

### 域名与 DNS

- 域名 `frotion.top` 在**阿里云**注册，DNS 托管转到 **Cloudflare**（免费版）。
- 权威 NS：`marvin.ns.cloudflare.com`、`zainab.ns.cloudflare.com`（在阿里云「修改 DNS 服务器」里设置，不是在解析记录里加 NS 记录）。
- Cloudflare 记录：`@` 与 `www` 两条 AAAA 指向 J210 全球 IPv6，TTL 120，**橙云代理开启**。
- SSL/TLS 加密模式 **Full (Strict)**；Rules → Origin Rules 有一条规则：hostname 为 `frotion.top`/`www.frotion.top` 时 Destination Port Override = **8443**。
- 为什么绕 8443：家里宽带 IPv6 入站 80/443 被过滤，8787/8443 可达。Cloudflare 代理负责对外 443，回源走 8443。

### HTTPS 证书

- Let's Encrypt 证书覆盖 `frotion.top` + `www.frotion.top`，当前到期 **2027-03-30**。
- 因 80/443 入站被过滤，HTTP/TLS-ALPN challenge 走不通，改用 **DNS challenge**：certbot + Cloudflare 插件，凭据文件在部署机 `/etc/frotion/cloudflare.ini`（root 600）。
- `certbot.timer` 自动续期，deploy hook 自动把新证书同步给 Caddy 并 reload。续期失败先查该凭据文件里的 token 是否被轮换/过期。

### DDNS

- 家里 IPv6 是动态的。`frotion-ddns.timer` 每 5 分钟跑 `/usr/local/sbin/frotion-ddns.py`：检测 wlan0 全球 IPv6（优先 /128 地址），变化时用 Cloudflare API 更新 `@`/`www` AAAA 记录（保持 proxied 状态）。
- Token 存 `/etc/frotion/ddns.env`（root 600）。脚本日志看 `journalctl -u frotion-ddns`。
- 地址变了但域名打不开：先看 timer 是否在跑、脚本是否报错，再看 Cloudflare 记录值。

### 应用层

- 后端纯 Python 3.13 标准库 + sqlite，整工作区 JSON 存储（rev 乐观锁），前端原生 JS + TipTap，构建产物 `public/app.js`。
- 容器只重建 folio 一个；同机还有其他业务容器，不要动。
- folio 绑三个地址：局域网 IPv4、127.0.0.1、全球 IPv6（compose.lan.yaml + 部署机本地改动）。改绑定前先备份 compose 文件。
- PWA：manifest + service worker 只缓存静态壳，`/api`、媒体、附件永不缓存。改静态资源后 SW 缓存版本要升，否则旧缓存可能毒化页面。

### 录音转写

- 前端 MediaRecorder 录音（实时波纹图），转 16 kHz mono WAV，上传前峰值归一化到 -3 dB；录完点「生成文字」才转写，不自动转。
- 转写在 **J210 服务端**完成：sherpa-onnx（linux-aarch64 静态二进制）+ Paraformer-zh-small int8 模型（约 79 MB）+ Silero VAD 分段，文件在镜像 `/app/asr/`，**不入 git**（放置方式见 `asr/README.md`）。
- 按需起进程、用完释放、单并发排队；56 秒音频约 3 秒转完，内存峰值约 200 MB。模型缺失时接口报 503，录音功能不受影响。
- Paraformer 小模型无标点输出；标点恢复、上传音频转文字在待实现清单里。
- 麦克风：J210 内置麦 Linux 下未通（整条录音通路未接，排在 AGX/H11P 之后）。现用拓展坞 USB 音频输入 + 带麦耳机插坞 3.5mm 孔；输入音量已拉 150%（运行时设置，重启可能回 100%，归一化兜底）。
- 浏览器录音需安全上下文：https 域名或 127.0.0.1 可用，http 的 IP 地址会被浏览器禁麦克风。

## 部署流程

1. 本地改代码，先 `git pull`，改完跑测试：`node markdown.test.mjs`、`node attach.test.mjs`、`node notion.test.mjs`、`node record.test.mjs`，`npm run build` 构建。
2. **真渲染验证**：合成工作区真开浏览器截图看各状态，深/浅色都看。只验 API 状态码不够——曾因此漏掉前端 bug 导致「工作区加载失败」。
3. 同步源码到部署机 `~/Frotion-src/`，部署目录 `~/folio/`。
4. 备份：`~/folio/before-<本次改动>/` 目录 + 镜像 tag `folio-local:before-<本次改动>`。
5. 构建新镜像并 retag `folio-local:lan`，**只重建 folio 容器**，业务容器不动。
6. 验证：局域网/本机/https 三路 200、页面显示版本号、数据页数/rev 完好、容器日志无报错、业务容器仍 healthy。
7. commit + push 到 GitHub（remote 为 SSH，push 需走代理 ProxyCommand）。

文件权限注意：scp 传文件权限会飘（曾传成 660 导致容器用户读不了 style.css）。Dockerfile.lan 的 COPY 已统一 `--chown`、构建期 `chmod -R a+rX`，不要去掉。

## 数据、备份与回退

- 数据在 Docker volume `folio_notes`（容器内 `/app/data`）：sqlite 工作区 + 附件文件本体。附件元数据随工作区 JSON，文件本体不进导出 JSON。
- 导出：侧栏「导出工作区」JSON（含引用图片 base64、回收站）。导入为追加不覆盖。
- 回退应用：`docker tag folio-local:before-<改动> folio-local:lan` 后在 `~/folio` 执行 `docker compose -f compose.lan.yaml up -d --no-build --force-recreate folio`。回退前先导出最新工作区，旧版不识别新节点格式。
- 不要 `docker compose down -v`，会删 volume。
- 编辑只留一个标签页：局域网与 https 双开同时编辑会互顶 rev，报保存冲突/图片缺失。刷新前先确认已保存。

## 常见故障

| 现象 | 根因与处理 |
| --- | --- |
| 页面全裸 HTML +「工作区加载失败」 | 多半是 style.css 权限飘了容器读不了，数据没事。查容器日志 PermissionError，修权限重建；构建期 chmod 已治本 |
| 工作区加载失败但样式正常 | 查 `/api` 状态、容器日志、SW 旧缓存（升缓存版本）；编辑器创建抛错也会显示这句 |
| 保存失败/图片缺失 | 双标签互顶 rev。别关报错标签，先重试导出，之后只留一个标签 |
| https://frotion.top 超时，:8443 正常 | Cloudflare 橙云/Full Strict/Origin Rule 三处有一处被改。逐项核对上文配置 |
| 域名解析到旧地址 | DDNS timer 没跑或 token 失效。查 `journalctl -u frotion-ddns` |
| 证书过期 | certbot 续期失败，多半 Cloudflare token 被轮换。更新 `/etc/frotion/cloudflare.ini` 后手动 `certbot renew` |
| 录音提示浏览器不支持 | 非安全上下文。用 https 域名或本机 127.0.0.1 打开，不要用 http IP |
| 录音没声/电平低 | 拓展坞 USB 链断了或默认输入源不对。查 `lsusb`、`arecord -l`、PulseAudio 默认源；耳机插坞 3.5mm 孔 |
| 拓展坞/外屏/充电全没了 | Lightning 转接头物理断开（发生过多次）。重新插拔插紧，Hub/DisplayLink/充电会一起回来，不用重启 |
| 强制放电测功耗后不充电 | SMC 锁存不充电状态，软件开关切不回。重新插拔 Lightning 让充电协商重走；满电约撑 13 小时，别拖 |
| 443 直连不通 | 家里入站过滤，属正常。走 Cloudflare 代理回源 8443，不要试图直连 443 |
| emoji 是单色怪符号 | 系统缺彩色 emoji 字体。已装 fonts-noto-color-emoji 并配 fontconfig 回退；已开着的浏览器重启一次 |

## 凭据清单（只记位置，不记值）

| 凭据 | 存放 | 用途 |
| --- | --- | --- |
| Cloudflare API Token（Edit zone DNS） | 部署机 `/etc/frotion/ddns.env`、`/etc/frotion/cloudflare.ini`（root 600） | DDNS 更新、证书 DNS challenge |
| GitHub SSH 公钥 | 已加到 GitHub 账号，私钥在开发机 | push Frotion 仓库 |
| qBittorrent WebUI 密码 | 部署机用户目录 600 文件 | 本机 WebUI |

Token 轮换流程：Cloudflare 后台建新 token → 更新部署机两个文件 → 验证 DDNS 与 `certbot renew --dry-run` → 作废旧 token。**在聊天里贴过的 token 必须轮换。**

## 待办（运维相关）

- [ ] Cloudflare token 轮换（曾在聊天中明文出现）
- [ ] folio 容器加内存限额并绑小核（整机内存约 2.6 GB，偏紧）
- [ ] 业务容器端口是否外放 IPv6 未定，默认不外放
- [ ] 录音标点恢复、上传音频转文字（功能清单待实现）
- [ ] 内置麦克风驱动（排 AGX/H11P 之后，需 DT 实验+DFU）
