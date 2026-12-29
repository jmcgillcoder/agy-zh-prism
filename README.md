# agy-zh-prism

给 Antigravity 用的轻量插件：把实时速度与配额放进聊天框底栏，顺手解决多号切着看额度、换深浅配色、中文界面以及云端看板查额度这几件事。

以 Antigravity 原生插件方式运行，**不改 `app.asar`**、**零 npm 运行依赖**，卸载就能恢复原样。

| 实时监控 | 多账号管理 | 主题与开关 |
| :---: | :---: | :---: |
| ![监控面板](./docs/preview-monitor.png) | ![多号面板](./docs/preview-accounts.png) | ![外观设置](./docs/preview-appearance.png) |

## 主要功能

- **聊天框底栏监控条**：默认嵌在聊天输入框底栏发送按钮左侧（窗口拉窄会自动精简，也可在「外观」切到聊天框上方或顶栏），直接看 5H/周剩余、输出速度和上下文占用，不会串到内置浏览器里的网页。
- **实时监控面板**：点开监控条可看当前模型、输出速度、首字延迟、缓存命中率、上下文进度、本会话累计消耗，以及当前账号 Gemini 和 Claude / GPT 各自的 `5H`、`周限` 与重置时间。
- **多账号额度与切号助手**：
  - 切号用过一次就会自动记下来，后台按重置时间推算哪些号已经恢复；
  - 顶部直接标出当前剩余额度最多的账号，点一下复制邮箱；
  - 支持按 Gemini / Claude 切换排序、搜索、一键打码邮箱、置顶、分组、备注和删除；
  - 切号回看旧对话时不会重复计算 Token；删掉的账号同步后也不会再冒出来。
- **可选中文界面**：覆盖日常菜单、按钮、状态提示和设置项，快捷键 `Alt + Shift + Z` 随时切回英文；如果以后官方自带中文，可以在「外观」里直接关掉汉化，其余功能照常使用。
- **主题配色与编辑体验**：内置 4 套深/浅色主题和 5 组强调色，附带更清晰的增删行对比色、超过 24 行的代码块一键折叠、回复生成时不抢输入框光标。
- **自建云端看板与恢复提醒（可选）**：自带单文件 [cloud/worker.js](./cloud/worker.js)，免费部署到你自己的 Cloudflare Worker 后，在插件「云同步」里填好地址和密钥就能自动同步；电脑和手机浏览器都能直接打开（支持添加主屏幕），配合 Cloudflare Cron 电脑关机也能在额度恢复时推通知。

---

## 安装

需要 **Node.js 22 及以上**（[nodejs.org](https://nodejs.org/)），不需要 `npm install`。

> 平台说明：Windows 10 / 11 已完整实测；macOS / Linux 提供安装脚本，暂未实机逐项验证。

### Windows（推荐）

1. 去 [Releases](https://github.com/jmcgillcoder/agy-zh-prism/releases/latest) 下载 `agy-zh-prism-v1.0.0.zip` 并解压到任意目录。
2. 双击根目录里的 **`install.cmd`**。脚本会把插件复制到 `%USERPROFILE%\.gemini\config\plugins\agy-zh-prism`，并给桌面和开始菜单的 Antigravity 快捷方式加上 `--remote-debugging-port=0`。
3. **首次安装必须彻底退出一次 Antigravity**（确认托盘里也没残留），再通过桌面或开始菜单快捷方式重新打开。
4. 打开后 2 秒内，聊天框底栏会出现 `中文 | 监控` 状态条，就说明装好了。

### macOS / Linux

```bash
git clone https://github.com/jmcgillcoder/agy-zh-prism.git
cd agy-zh-prism
chmod +x install.sh uninstall.sh
./install.sh
```

首次启动 Antigravity 时请带上调试端口参数：

```bash
antigravity --remote-debugging-port=0
```

### 常用命令

```bash
npm run install:plugin   # 安装或覆盖升级
npm run inject           # 立即刷新当前打开的窗口（升级后后台 2 秒内也会自动重启）
npm run status           # 查看插件、CDP 端口和云同步状态
npm test                 # 运行测试
```

---

## 使用说明

装好后看聊天框底栏发送按钮左侧：

- 点 **`中文` / `EN`**（或按 **`Alt + Shift + Z`**）：随时在中英文界面之间切换。
- 点右侧 **速度 / 额度数值**：打开主面板，可以用左右方向键切页签，按 `Esc` 收起。

面板有 4 个页签：

1. **监控**：看当前模型的速度、首字延迟、缓存命中、上下文占用和本账号的 Gemini / Claude 双池配额。
2. **多号**：切号自动入库。顶部绿色条可以直接点一下复制当前最优账号的邮箱；点卡片右下角「详情」展开该账号的详细额度条和 Token 统计；鼠标移到卡片右上角可置顶、编辑分组/备注或删除；截屏前可以点工具栏的「隐邮」把邮箱打码。
3. **云同步**：填入自己部署的 Cloudflare Worker 地址和 `SYNC_TOKEN`，点「保存并同步」即可开始自动同步（切号或配额变化时会立即同步，其余每 2 分钟同步一次）。
4. **外观**：切换主题、强调色、信息条停靠位置（聊天框内 / 聊天框上方 / 顶部标题栏），以及单独开关中文汉化、Diff 样式、代码块折叠和焦点保护。

---

## 自建云端看板（Cloudflare Workers，免费）

如果只在本机用，这一节可以跳过；想在任意浏览器随时查多号额度，或者电脑关机时收恢复通知，按下面 3 步部署即可：

### 1. 部署 Worker 代码

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)，进入 **Workers & Pages**，新建一个 Worker。
2. 点「编辑代码」，把本仓库 [cloud/worker.js](./cloud/worker.js) 里的全部代码粘贴覆盖进去，点「部署」。

（习惯命令行的话，也可以改一下 `cloud/wrangler.toml` 后运行 `wrangler deploy -c cloud/wrangler.toml`。）

### 2. 绑定存储和设置密码

进入刚才那个 Worker 的 **设置（Settings）**：

1. **绑定存储（二选一，推荐 D1）**：
   - **D1 数据库**：先在左侧 **存储和数据库 -> D1** 新建一个库，再回到 Worker「设置 -> 绑定 -> 添加 -> D1 数据库」，把变量名填成 `DB` 并选中刚才的库保存（首次访问会自动建表）。
   - **KV**：新建一个 KV 命名空间，在 Worker「绑定」里把变量名填成 `LEDGER_KV` 保存。
2. **添加机密变量**（「设置 -> 变量和机密 -> 添加」，类型选 Secret）：
   - `SYNC_TOKEN`：给桌面插件写入数据用的密钥，随便生成一串 16 位以上的字符。
   - `VIEW_PASSWORD`：你自己登录网页看板用的密码（8 位以上）。
3. **（可选）开启关机恢复推送**：
   - 在「触发器 -> Cron 触发器」加一条 `*/15 * * * *`（每 15 分钟检查一次有没有到点恢复的账号）。
   - 国内访问 `*.workers.dev` 不太稳定，建议在「域和路由」里绑一个自己的域名，访问会顺很多。

### 3. 在插件里连上云端

1. 打开 Antigravity，点开底栏监控条切到 **「云同步」**，填入 Worker 网址和 `SYNC_TOKEN`，点 **「保存并同步」**。
2. 用浏览器打开你的 Worker 网址，输入 `VIEW_PASSWORD` 登录（电脑和手机都能看，手机端也可以直接「添加到主屏幕」）。
3. 需要恢复推送的话，在网页右上角点 **「恢复提醒」**，填好通知地址并点一次「测试发送」即可。支持的通道：
   - **Bark（iOS）**：`https://api.day.app/你的Key`
   - **Telegram**：`https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>`
   - **企业微信 / 飞书 / 钉钉**：直接粘贴群机器人 Webhook 地址
   - **通用 Webhook**：接收 JSON POST 请求

---

## 升级与卸载

- **升级**：下载新版压缩包覆盖解压，Windows 重新双击 `install.cmd`（macOS / Linux 运行 `./install.sh`）。本机多号历史和云同步配置都会保留。如果新版改了 `cloud/worker.js`，重新粘贴部署到 Cloudflare Worker 即可。
- **卸载**：Windows 直接双击 **`uninstall.cmd`**（macOS / Linux 运行 `./uninstall.sh`），会自动清理插件目录并还原 Antigravity 快捷方式参数。

---

## 常见问题

**装完打开 Antigravity 没看到底栏状态条？**
检查是不是没有彻底退出原进程，或者点的是任务栏里旧的固定图标。Windows 任务栏固定图标和桌面快捷方式是分开的：建议取消固定任务栏图标，先从桌面/开始菜单快捷方式启动一次，再重新固定。也可以运行 `npm run status` 看看 `cdpPort` 是否已读到。

**只想用监控、多号和主题，不想汉化界面？**
点一下底栏的 `中文` 切到 `EN`，或者在「外观」里关掉「界面中文汉化」就行，其他功能不受影响。

**云同步提示 401 或 500？**
- `401`：插件里填的 `SYNC_TOKEN` 和 Cloudflare Worker 里配的不一致，注意检查首尾空格。
- `500`：大概率是没绑定 `DB`（D1）或 `LEDGER_KV`（KV），或者绑定完忘了重新点一次部署。

**数据存在哪？安全吗？**
本机账本和云同步密钥只保存在 `~/.gemini/config/plugins/agy-zh-prism/` 下，不会上传到任何作者服务器或第三方服务；配了云同步也只会发往你自己填的 Cloudflare Worker 地址。网页看板底部提供一键导出 JSON 备份。

---

## 致谢与开源许可

- 界面主题思路、底栏信息条布局与部分中文词条来自 [RMvdesi/obsidian-prism](https://github.com/RMvdesi/obsidian-prism)（GPL-3.0-only）和 [yiheng8023/antigravity-chinese](https://github.com/yiheng8023/antigravity-chinese)（MIT）。
- 本项目以不修改 `app.asar` 的原生插件方式重新实现，专注中文体验，并独立开发了多账号额度追踪、Token 统计和自建 Cloudflare 云端看板。
- 许可协议：[GPL-3.0-only](./LICENSE)，完整署名见 [NOTICE](./NOTICE)。
- 友情链接：[Linux Do 开源社区](https://linux.do)
