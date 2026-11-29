# automation-demos

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)
[![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)
[![Tests](https://img.shields.io/badge/tests-7%20passing-brightgreen.svg)](test/)

一组**可以直接跑**的自动化小工具，零依赖、Node 18+。

第 1 个 demo：**请求签名封装 + 批量接口探测分级**。

> **一句话**：把「前端 bundle 里那套请求签名」拆成一份 JSON 配置，然后一条命令并发跑完整批接口、自动分级，输出可直接贴进工单的 Markdown 报告。换站点只改 JSON，不改代码。

很多 App 的 H5 / 小程序端会把请求签名算法打包进前端 bundle，接口一多，手测就变成纯体力活。
这个 demo 把它拆成两件事，各自可复用：

1. **签名信封**（`src/sign/`）—— 把「随机对称密钥 + RSA 包裹密钥 + 摘要签名」这套模式做成配置驱动的模块，换一个站点只改 JSON 不改代码；
2. **批量探测**（`src/probe/`）—— 并发跑一批接口，按规则表自动分级（公开 / 需登录 / 签名错 / 网络错），输出 JSON + Markdown 报告。

## 30 秒速览

```text
$ npm run dry-run      # 不联网，先看将要发出的请求长什么样
currentTime : 1795872256222
signPlain   : 1795872256222YWFhYWFh        # 待签名串：时间戳 + base64url(参数序列化)
headers     : aesKey=Qk3****  sign=6f1c****  # 密钥与签名已打码

$ npm run probe        # 真跑：并发 + 超时 + 规则表分级
[public      ] 200 412ms  health
[needs-auth  ] 200 386ms  user-info
[public      ] 200 501ms  share-detail
[sign-error  ] 403 233ms  create-task
→ 报告落盘：output/probe-2026-11-29T02-10-33.json 与 .md
```

- **你会用到它**：有一批接口要反复手测；接口需要签名或加密，Postman 里每次都要重算；探测结果要整理成文档给人看。
- **它不做**：不绕过登录、不破解授权、不批量注册。仓库里的域名、公钥、字段名全部是 `example.com` 与本地生成的示例值。
- **可靠程度**：`npm test` 覆盖签名复算、私钥解出 AES key、加解密可逆、分级规则、本地 mock 端到端、白名单越界拒绝（7 个用例全通过）。

## 它解决什么

| 手工做法 | 这个工具 |
| --- | --- |
| 每个接口在 Postman 里点一遍，改时间戳、改 sign | 一次配置，一条命令跑完全部 |
| 响应是加密的，得回浏览器里断点看明文 | 用本次请求的 key 自动解密并落盘 |
| 结果散在截图和聊天记录里 | 统一输出报告，可直接贴进工单 |
| 跑到一半被 WAF 拦了不知道是谁的问题 | 分级里单独区分 `sign-error` / `network-error` |

## 快速开始

```bash
# 1) 生成一对示例 RSA 密钥（公钥入库，私钥只在本地）
npm run genkey

# 2) 看一眼将要发出的请求，不联网
npm run dry-run

# 3) 复制一份本地配置，改成你自己的目标
npm run init

# 4) 真跑（默认只允许 config 里白名单的主机）
npm run probe

# 5) 可选：跑自测（不需要联网，不需要配置）
npm test
```

输出在 `output/probe-<时间>.json` 与 `.md`。

## 目录结构

```
automation-demos/
├─ src/
│  ├─ cli.js                 入口：init / probe
│  ├─ sign/
│  │  ├─ canonical.js        参数序列化（排序方向、数组写法可配）
│  │  └─ envelope.js         随机密钥 + RSA 包裹 + AES/MD5 摘要 + 响应解密
│  └─ probe/
│     ├─ runner.js           并发池 / 超时 / 重试 / 限速 / 主机白名单
│     ├─ classify.js         规则表分级
│     └─ report.js           JSON + Markdown 报告
├─ config/
│  ├─ config.example.json    脱敏后的完整示例
│  └─ public_key.example.pem 示例公钥（仅跑通流程用）
├─ scripts/genkey.mjs        生成本地密钥对
├─ test/                     签名与分级的自测（node --test）
└─ docs/sign-scheme.md       这套签名模式的原理与排查思路
```

## 配置说明（`config/config.json`）

| 字段 | 作用 |
| --- | --- |
| `baseUrl` | 目标根地址 |
| `scope.allowedHosts` | 主机白名单。**不在列表内的目标会直接报错退出**，防止误扫 |
| `request.headers` | 每个请求都带的固定头（UA、lang、clientType…） |
| `request.auth` | 登录态类头（token / uid）。空着就是未登录探测 |
| `sign.publicKeyFile` | RSA 公钥文件，相对配置文件目录 |
| `sign.fields` | 三个签名字段在请求头里的名字（`keyField`/`timeField`/`signField`） |
| `sign.canonical` | 序列化规则：`order` = desc/asc/none，`arrayStyle` = indexed/repeated |
| `sign.responseEncryptedHeader` | 响应头里标记「body 已加密」的字段名 |
| `probe` | `concurrency` 并发数、`timeoutMs` 超时、`retries` 重试、`delayMs` 间隔 |
| `classify` | 分级规则表，从上到下第一个命中生效 |
| `targets` | 接口清单：`name` / `method` / `path` / `params` |

`config/config.json` 已加入 `.gitignore`：里面是你的真实目标和登录态，**不要提交**。

## 输出示例

```
[public      ] 200 412ms  health
[needs-auth  ] 200 386ms  user-info
[public      ] 200 501ms  share-detail
[sign-error  ] 403 233ms  create-task
```

报告里的 `decryptedPreview` 是「用本次请求随机生成的 key 解出来的明文」，不需要再去浏览器断点。

## 设计上的两点取舍

**为什么把公钥做成文件而不是写死？**
写死就意味着这段代码只能服务一个站点。做成文件后，这个仓库对任何使用者都是干净的，也不携带任何第三方资产信息。

**为什么要做主机白名单？**
批量请求天然像扫描器。加一层显式白名单，误操作最多是报错，不会真的打到别人机器上。

## 合规边界

本工具用于**自有系统、或已获得书面授权的系统**的接口测试与自动化。不提供绕过登录、破解授权、批量注册等能力；请勿用于未授权目标。仓库里的域名、公钥、字段名全部是 `example.com` 与本地生成的示例值。

## 后续 demo

- [x] demo-01 签名封装 + 批量探测
- [ ] demo-02 公开数据采集导出 Excel（含分页、去重、断点续跑）
- [ ] demo-03 浏览器扩展：把当前页面表格一键存成 CSV
- [ ] demo-04 定时任务 + 微信/邮件通知（Docker 一键起）

## License

MIT
