# agy-zh-prism

Antigravity 光学主题、代码审阅优化、实时吞吐监控、多账号额度管理与云端手机看板插件（`v1.0.0`）。

- **原生插件形态**：标准 `plugin.json` + `sidecars/daemon/sidecar.json` 架构，**零第三方依赖**、**不修改 `app.asar`**、不污染官方安装包，卸载后 100% 无损恢复。
- **可选全界面中文汉化**：内置 5,095 条精确词条与 544 条动态正则；如未来官方支持中文，可在「外观」页签一键关闭汉化（关闭后零 DOM 监听开销），监控、多号、主题与审阅优化照常可用。
- **私有化多端同步**：所有数据仅保存在本机或你自己部署的免费 Cloudflare Worker（支持 D1 / KV），不经过任何第三方服务器。

---

## 功能总览

| 模块 | 核心能力 |
| :--- | :--- |
| 聊天框内嵌监控条 | 默认内嵌在聊天框底栏发送按钮左侧（支持窄窗 4 级自适应），实时显示 `5H/周` 剩余配额、输出速度 `t/s`、缓存命中率与上下文进度条；也可在「外观」切至聊天框上方或顶部标题栏，绝不渗入内置浏览器网页。 |
| 实时监控浮卡 | 紧凑 4 列实时仪表条（速度 / 首字延迟 TTFT / 缓存命中 / 本轮输出）、上下文窗口水位、会话累计 Token 以及当前账号 Gemini / Claude & GPT 双池 `5H` 与 `周限` 进度条。 |
| 多账号记账与切号助手 | 切号自动入库并实时推算恢复倒计时；按真实可用额度高亮「最优可用 / 建议切号」并一键复制邮箱；支持 v2 对话增量水位线精准记账（回看旧对话绝不重复统计）；插件内直接分组、备注、置顶、搜索、隐邮与双向墓碑删除。 |
| 插件内图形化云同步 | 无需敲命令，在「云同步」页签填入 Cloudflare Worker 地址与 `SYNC_TOKEN` 即可保存并同步，支持手动立即同步、一键打开手机看板与断开切换纯本地模式。 |
| Cloudflare 手机 PWA 看板 | 单文件 [cloud/worker.js](./cloud/worker.js)，兼容 D1 (`DB`) 或 KV (`LEDGER_KV`)，支持添加到手机主屏幕、7 天按小时配额折线图、JSON 导出，以及配合 Cron 在**电脑关机时**推送恢复提醒（Bark / Telegram / 企业微信 / 飞书 / 钉钉 / 通用 Webhook）。 |
| 光学主题与代码审阅 | 4 套无损光学主题（深空黑曜 / 暖炭玄岩 / 白昼冷晶 / 暖白画册）+ 5 组强调色；翡翠/玫瑰左轨清爽行内 Diff；`>= 24` 行长代码块吸顶折叠栏；流式输出防抢输入框焦点。 |

---

## 快速安装

### 环境要求

- **Node.js `>= 22.0.0`**（零 `npm install` 依赖，下载即装）：<https://nodejs.org/>
- 已安装桌面版 Antigravity

### Windows 安装（推荐：一键双击）

1. 前往本仓库 [Releases](https://github.com/jmcgillcoder/agy-zh-prism/releases/latest) 下载 `agy-zh-prism-v1.0.0.zip` 并解压到任意目录（或使用 `git clone https://github.com/jmcgillcoder/agy-zh-prism.git`）。
2. 双击运行根目录下的 **`install.cmd`**。
   - 自动将插件安装到 `%USERPROFILE%\.gemini\config\plugins\agy-zh-prism`；
   - 自动为桌面与开始菜单的 Antigravity 快捷方式补齐 `--remote-debugging-port=0` 参数。
3. **首次安装必做一步**：请**彻底退出**当前正在运行的 Antigravity（确认任务栏托盘无残留），然后通过**桌面或开始菜单快捷方式**重新打开 Antigravity。
4. 重新打开后 2 秒内，聊天输入框底栏会出现 `中文 | 监控` 状态条，表示插件已生效。

### macOS / Linux 安装

```bash
git clone https://github.com/jmcgillcoder/agy-zh-prism.git
cd agy-zh-prism
chmod +x install.sh uninstall.sh
./install.sh
```

> macOS / Linux 首次启动 Antigravity 时请附加调试端口参数 `--remote-debugging-port=0`（例如 `antigravity --remote-debugging-port=0`）。

### 命令行安装与常用指令（全平台）

```bash
# 安装或升级插件
npm run install:plugin

# 立即刷新当前已打开的 Antigravity 窗口（升级后后台 2 秒内也会自动热重启）
npm run inject

# 查看插件运行状态、CDP 端口与云同步状态
npm run status

# 运行全套自动化测试（16 项）
npm test
```

---

## 日常使用教程

安装生效后，在聊天框底栏发送按钮左侧会看到轻量状态条：

- 点击左侧 **`中文` / `EN`**（或按快捷键 **`Alt + Shift + Z`**）：随时一键无损切换中文界面与原版英文界面。
- 点击右侧 **额度与速度数值**：向上展开主面板，包含 4 个功能页签（支持键盘 `Left` / `Right` 方向键切换，`Escape` 关闭）。

### 1. 「监控」页签

- 顶部展示当前活跃模型名称与套餐标识（如 `Pro`）。
- 4 列紧凑指标条：实时输出速度（`t/s` 及会话均值）、首字延迟（`TTFT` 及生成耗时）、缓存命中率（本轮及会话累计）、本轮输出 Token（思考与正文拆解）；鼠标悬停可看完整说明。
- 中部展示上下文窗口占用进度条与当前会话累计消耗。
- 下方展示当前账号 **Gemini** 与 **Claude / GPT** 双池的 `5H` 和 `周限` 剩余额度与预计重置时间（悬停显示精确倒计时）。

### 2. 「多号」页签

- **自动入库**：无需手动录入，只要你在 Antigravity 中切换账号并发送过请求，后台守护进程会自动抓取该账号的邮箱、套餐、双池配额与重置时刻并记录到本地账本。
- **单行总览与智能推荐**：顶部一眼看到 Gemini / Claude 满血账号数量、全部账号去重后的累计 Token，以及「恢复 (N)」24 小时倒计时抽屉；绿色/琥珀色推荐条会自动挑出当前真实可用度最高的账号，点击直接复制邮箱。
- **筛选与视图控制**：支持按 `综合 / Gemini / Claude` 聚焦打分，按 `可用 / 恢复时间 / Token 用量` 排序，点击 `展开` 切换全览模式，点击 `隐邮` 一键打码邮箱方便截屏分享，点击 `搜` 按邮箱/分组/备注实时筛选。
- **内联管理**：点击任意账号卡的 `详情` 查看完整 4 条额度进度与 4 列 Token 统计；悬停卡片顶部可一键 `置顶`、`编辑`（设置分组、备注与置顶，按 `Enter` 保存）或二次确认 `删`（同步写入删除墓碑，防止云端同步后复活）。

### 3. 「云同步」页签

- 填入自建 Cloudflare Worker 地址（如 `https://your-worker.workers.dev` 或自定义域名）和 `SYNC_TOKEN`，点击 **`保存并同步`** 即可启用后台自动同步。
- 同步策略：切号或配额变化时即时同步，其余时间每 2 分钟自动双向合并一次；点击 **`立即同步`** 可手动触发，点击 **`打开看板`** 一键复制地址并在浏览器打开手机看板，点击 **`断开`** 切回纯本地模式。
- 密钥安全：`SYNC_TOKEN` 仅保存在本机 `0600` 权限配置文件中，不会回传到页面 DOM；修改地址时留空密钥框将自动保留原密钥。

### 4. 「外观」页签

- **光学主题**：原生（自动跟随宿主明暗）、深空黑曜、暖炭玄岩、白昼冷晶、暖白画册，即时生效无闪烁。
- **强调色**：跟随主题、天空蓝、翡翠绿、紫罗兰、琥珀金。
- **用量信息条位置**：支持切换「聊天框内（原版）」「聊天框上方」「顶部标题栏」3 种停靠位置。
- **体验开关**：可独立开关界面中文汉化、精简信息条、清爽行内 Diff、`>= 24` 行代码块吸顶折叠与防流式抢输入框焦点。

---

## 3 步免费自建 Cloudflare 手机看板与关机恢复提醒

只需一个免费 Cloudflare 账号，即可在手机随时查看所有账号的实时额度、7 天趋势曲线，并在电脑关机后到点收到恢复推送。

### 第一步：部署 Worker 代码

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) -> 左侧进入 **Workers & Pages** -> 点击 **创建 Worker**，起一个名字（如 `agy-quota`）并点击部署。
2. 点击 **编辑代码**，将本仓库 [cloud/worker.js](./cloud/worker.js) 的全部内容完整粘贴覆盖原有代码，点击右上角 **部署**。

> 如习惯命令行部署，也可在 `cloud/` 目录修改 [cloud/wrangler.toml](./cloud/wrangler.toml) 后执行 `wrangler deploy -c cloud/wrangler.toml`。

### 第二步：绑定数据库与配置密钥

在刚创建的 Worker 页面进入 **设置（Settings）**：

1. **绑定存储（二选一，推荐 D1）**：
   - **方案 A（推荐 D1）**：在 Cloudflare 左侧 **存储和数据库 -> D1 SQL 数据库** 新建一个库（名称随意），回到 Worker「设置 -> 绑定 -> 添加 -> D1 数据库」，将**变量名称**填为 `DB`，选中刚才新建的库并保存（首次运行会自动建表，无需手动建表）。
   - **方案 B（KV）**：在 **KV** 新建命名空间，在 Worker「绑定」中将**变量名称**填为 `LEDGER_KV` 并保存。
2. **添加机密变量**（Worker「设置 -> 变量和机密 -> 添加」，类型建议选 **机密 / Secret**）：
   - `SYNC_TOKEN`：桌面插件写入凭证，建议设置 `>= 16` 位随机字符串。
   - `VIEW_PASSWORD`：手机和浏览器登录看板的密码（建议 `>= 8` 位）。
3. **（可选）开启关机恢复提醒定时任务**：
   - 在 Worker「设置 -> 触发器 -> Cron 触发器 -> 添加」填入 `*/15 * * * *`（每 15 分钟巡检一次）。
   - 注意：部分地区访问 `*.workers.dev` 需要代理，强烈建议在 Worker「设置 -> 域和路由」绑定自己的自定义域名，手机直连更稳。

### 第三步：连接插件并登录手机看板

1. 在 Antigravity 中点击底栏监控条 -> 切到 **`云同步`** 页签 -> 填入你的 Worker 地址与 `SYNC_TOKEN` -> 点击 **`保存并同步`**。
2. 手机浏览器打开你的 Worker 网址，输入 `VIEW_PASSWORD` 登录后，可通过浏览器「添加到主屏幕」作为独立 PWA 应用使用。
3. 如需开启关机恢复通知，在网页看板右上角点击 **`恢复提醒`**，选择任意通知通道并填入地址，点「测试发送」验证后保存：
   - **Bark（iOS）**：`https://api.day.app/你的Key`
   - **Telegram**：`https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>`
   - **企业微信 / 飞书 / 钉钉**：直接粘贴群机器人 Webhook 地址即可自动识别格式
   - **通用 Webhook**：接收标准 JSON POST 载荷

---

## 升级与卸载

### 升级到新版本

1. 下载新版压缩包解压（或执行 `git pull`）。
2. Windows 重新双击 `install.cmd`（macOS / Linux 运行 `./install.sh` 或 `npm run install:plugin`）。
3. 已运行的 Antigravity 窗口会自动热更新，无需重填云同步配置，本机多号历史账本完整保留。
4. 如新版更新了 [cloud/worker.js](./cloud/worker.js)，将其全文重新粘贴部署到你的 Cloudflare Worker 即可。

### 彻底卸载

- **Windows**：双击根目录下的 **`uninstall.cmd`**，会自动清理当前窗口注入、删除插件目录并还原 Antigravity 快捷方式参数。
- **macOS / Linux**：运行 `./uninstall.sh` 或执行 `npm run remove && npm run uninstall:plugin`。

---

## 常见问题（FAQ）

1. **安装完成后打开 Antigravity 没有看到状态条？**
   - 请确认是否已**彻底退出** Antigravity 并通过被补齐 `--remote-debugging-port=0` 参数的快捷方式重新打开。可运行 `npm run status` 检查 `cdpPort` 是否已识别；如仍为 `null`，右键查看你实际使用的桌面/任务栏图标属性，确认目标末尾包含 `--remote-debugging-port=0`。
2. **任务栏固定的图标打开后不生效？**
   - Windows 任务栏固定快捷方式与桌面快捷方式是独立的。建议右键取消固定任务栏图标，先从桌面/开始菜单快捷方式启动一次，再重新固定到任务栏。
3. **只想用多号监控和主题，不想汉化界面怎么办？**
   - 打开面板切到 **`外观`** 页签，关闭 **`界面中文汉化`** 开关即可（或直接点击底栏 `中文` 切换为 `EN`），汉化监听立即归零，其余功能完全正常。
4. **云同步提示 401 / 500 怎么排查？**
   - `401`：检查插件填的 `SYNC_TOKEN` 与 Cloudflare Worker 机密变量 `SYNC_TOKEN` 是否完全一致（注意不要带多余空格）。
   - `500`：检查 Worker 是否已正确绑定变量名为 `DB`（D1）或 `LEDGER_KV`（KV）的存储，修改绑定后需重新点击一次部署。
5. **如何备份本机多号数据？**
   - 本机账本位于 `~/.gemini/config/plugins/agy-zh-prism/account-ledger.json`；如已部署云端看板，也可在网页看板底部直接点击一键导出 JSON 备份。

---

## 隐私与安全说明

- 全程零第三方上报：本地账本与云端配置仅存放于 `~/.gemini/config/plugins/agy-zh-prism/`，云同步只发往你自己填写的 Worker 域名。
- 云端看板会话 Cookie 采用 `HttpOnly` + `Secure` + `SameSite=Lax` + `HMAC-SHA256` 签名；接口采用常量时间令牌比对。
- 注入脚本严格限定仅运行在 Antigravity 本地宿主上下文，绝不注入内置浏览器外部网页；全程零 `innerHTML`、零原生 `prompt/confirm` 弹窗。

## 开源许可与致谢

本项目基于 [GPL-3.0-only](./LICENSE) 开源，上游中文字典与设计致谢见 [NOTICE](./NOTICE)。
