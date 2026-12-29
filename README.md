# agy-zh-prism · Antigravity 光学主题、代码审阅与多号云端额度插件（v0.8.1）

标准 Antigravity 原生插件（`plugin.json` + `sidecars/daemon/sidecar.json`），零第三方运行依赖、不修改 `app.asar`、不污染官方安装包。

## 核心功能

- **4 套光学主题 + 5 组强调色**：支持跟随原生、深空黑曜、暖炭玄岩、白昼冷晶、暖白画册，顶栏与浮卡自动跟随宿主亮/暗模式自适应。
- **代码审阅与交互优化**：翡翠/玫瑰左轨清爽行内 Diff、`>= 24` 行长代码块吸顶折叠栏、流式输出防抢输入框焦点。
- **可选全界面中文汉化**：内置 5,095 条精确词条 + 544 条正则模式；如官方未来原生支持中文，可一键关闭汉化（0 DOM 监听开销），其余全部功能照常使用。
- **聊天框上方实时吞吐与双池额度条**：默认紧贴聊天输入框上方展示（原版 `obsidian-prism` 风格，窄屏自适应，也可在「外观」切回顶部标题栏），实时显示 `tok/s`、首字延迟（TTFT）、上下文微型进度条、缓存命中率，以及 `Gemini` / `Claude & GPT` 的 `5H` 与 `周限` 双窗口（精确本地恢复时刻与倒计时），绝不渗入内置浏览器网页。
- **多账号精准记账与插件内联编辑**：
  - 按对话增量水位线（v2 Delta Accounting）统计每个账号真实 Token 消耗与均速，切号回看旧对话不会重复记账；
  - 插件内直接支持分组、备注、置顶、搜索与二次确认删除，双向同步删除墓碑，不在桌面或手机端反复复活。
- **插件内图形化「云同步」配置页**：无需敲命令，直接在 Antigravity 顶栏弹窗里填写 Cloudflare Worker 地址与 `SYNC_TOKEN`，一键保存同步、查看实时连接状态与打开手机看板。
- **单文件 Cloudflare Worker 云端 PWA 看板（`cloud/worker.js`）**：
  - 兼容 Cloudflare **D1 (`DB`)** 与 **KV (`LEDGER_KV`)**，支持添加到手机主屏幕（PWA）；
  - 顶部总览 KPI、首选可用账号高亮、上下堆叠 `Gemini` / `Claude & GPT` 双窗口进度条、Token 消耗明细、JSON 备份导出；
  - 内置 **7 天按小时额度趋势折线图** 与 **关机恢复提醒**（Bark / Telegram / 企业微信 / 飞书 / 钉钉 / 通用 Webhook，配合 Cloudflare Cron 电脑关机也能准时推手机）。

## 快速安装

环境要求：Node.js `>= 22.0.0`（零 `npm install` 依赖）。

### 方式一：Windows 一键脚本（推荐）

1. 下载或克隆本仓库到本地任意目录。
2. 双击运行根目录下的 **`install.cmd`**（自动复制到 `~/.gemini/config/plugins/agy-zh-prism` 并为桌面/开始菜单快捷方式补齐 `--remote-debugging-port=0`）。
3. **首次安装**请手动彻底退出一次 Antigravity，再通过桌面或开始菜单快捷方式重新打开，插件后台会自动随宿主启动。

### 方式二：命令行安装（Windows / macOS / Linux）

```powershell
# 1. 安装/升级原生插件（Windows 自动补齐快捷方式调试参数）
npm run install:plugin

# 2. 首次需彻底退出并重开一次 Antigravity；升级后后台 2 秒内自动热重启，也可立即刷新当前窗口：
npm run inject

# 3. 查看插件与实时遥测状态
npm run status
```

> macOS / Linux 用户首次启动 Antigravity 时请附加启动参数 `--remote-debugging-port=0`。

## 配置 Cloudflare Worker 云端看板与关机提醒

### 第一步：部署免费 Cloudflare Worker

1. 登录 Cloudflare Dashboard，新建一个 Worker，将仓库中的 [cloud/worker.js](./cloud/worker.js) 全文粘贴并部署（或使用 `wrangler deploy -c cloud/wrangler.toml`）。
2. 在 Worker 设置中绑定存储（二选一，推荐 D1）：
   - **D1 数据库**：绑定名称设为 `DB`（首次运行自动建表，无需手动执行 SQL）；
   - **或 KV 命名空间**：绑定名称设为 `LEDGER_KV`。
3. 在 Worker「变量与机密」中添加两个加密变量：
   - `SYNC_TOKEN`：插件写入凭证（建议 `>= 16` 位随机字符串）；
   - `VIEW_PASSWORD`：手机/网页查看密码（`>= 8` 位）。
4. （可选）如需电脑关机后也能收到额度恢复通知，在 Worker「触发器 -> Cron 触发器」添加 `*/15 * * * *`，登录看板点击「恢复提醒」填入 Bark / Telegram / 企业微信 / 飞书 / 钉钉 / Webhook 地址并发送测试消息。

### 第二步：在插件内直接连接云端

1. 打开 Antigravity，点击右上角顶栏的额度监控胶囊，切到 **`云同步`** 标签页。
2. 填入你的 Worker 地址（如 `https://你的域名` 或 `https://xxx.workers.dev`）和 `SYNC_TOKEN`。
3. 点击 **`保存并同步`**，状态变为「已连接」后即可自动每分钟增量同步，切号时也会即时同步。

> 如偏好命令行配置，同样支持：
> ```powershell
> npm run cloud:config -- --url=https://你的worker.workers.dev --token=你的SYNC_TOKEN
> ```

## 隐私与安全说明

- 所有账号额度、备注与 Token 统计仅保存在本机 `~/.gemini/config/plugins/agy-zh-prism/` 以及你自己部署的 Cloudflare Worker 中，不经过任何第三方服务器。
- `SYNC_TOKEN` 仅保存在本机配置文件（`cloud-sync.json`，`0600` 权限），不会回传到 Antigravity 渲染页 DOM；云端看板 Cookie 采用 `HttpOnly` + `Secure` + `SameSite=Lax` + HMAC-SHA256 签名。
- 注入脚本零 `innerHTML`、零 `window.prompt/confirm`，卸载即可 100% 无损恢复界面。

## 常用命令与卸载

```powershell
# 运行自动化测试
npm test

# 立即刷新当前已打开的 Antigravity 窗口
npm run inject

# 临时移除当前窗口注入界面
npm run remove

# 卸载插件并还原 Windows 快捷方式参数（Windows 也可直接双击 uninstall.cmd）
npm run uninstall:plugin
```

## 开源许可

本项目采用 [GPL-3.0-only](./LICENSE) 许可协议，上游词库归属声明见 [NOTICE](./NOTICE)。
