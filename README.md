# agy-zh-prism · Antigravity 光学主题、代码审阅与多号云端额度插件（v0.7.0）

标准 Antigravity 原生插件（`plugin.json` + `sidecars/daemon/sidecar.json`），零第三方依赖、不修改 `app.asar`。

## 核心功能
- **4 套光学主题 + 5 组强调色**：支持跟随原生、深空黑曜、暖炭玄岩、白昼冷晶、暖白画册，顶栏与浮卡自动跟随亮/暗模式自适应。
- **代码审阅与交互优化**：清爽翡翠/玫瑰左轨行内 Diff、>=24 行长代码块吸顶折叠栏、流式输出防抢输入框焦点。
- **可选全界面中文汉化**：内置 5,095 条精确词条 + 544 条正则；官方客户端更新支持中文后可一键关闭（0 DOM 监听开销）。
- **顶栏实时吞吐与双池额度监控**：实时展示 `t/s`、首字延迟（TTFT）、上下文微型进度条、缓存命中率，以及 `Gemini` / `Claude & GPT` 的 `5H` 与 `周限` 双窗口。
- **多账号本地记账与单文件云端 PWA 看板（`cloud/worker.js`）**：
  - 兼容 Cloudflare **D1 (`DB`)** 与 **KV (`LEDGER_KV`)**，支持添加到手机主屏幕（PWA）；
  - 实时倒计时推进、搜索/分组/多维排序/紧凑视图、一键复制邮箱、账号 Token 消耗与均速统计；
  - 内置 **7 天按小时额度趋势折线图** 与 **自动恢复推送提醒**（支持 Bark / Telegram / 企业微信 / 飞书 / 钉钉 / 通用 Webhook，配合 Cloudflare Cron 电脑关机也能到点推手机）。

## 本地插件安装与使用

```powershell
# 1. 部署为 Antigravity 原生插件并补齐快捷方式调试参数
npm run install:plugin

# 2. 首次需手动彻底退出并重开一次 Antigravity，之后随宿主自动运行；也可热注入：
npm run inject

# 3. 检查运行状态
npm run status
```

## 启用 Cloudflare Worker 云端看板与关机提醒

1. 将 `cloud/worker.js` 部署到 Cloudflare Workers，绑定 `DB`（D1）或 `LEDGER_KV`（KV），并设置环境变量 `SYNC_TOKEN`（>=16 位）与 `VIEW_PASSWORD`（>=8 位）。
2. 如需电脑关机时也能自动推送额度恢复提醒，在 Cloudflare Worker 触发器里启用 Cron（例如每 15 分钟 `*/15 * * * *`），然后在网页看板点击「恢复提醒」填入 Bark / Telegram / Webhook 地址并测试即可。
3. 本机连通云端同步：

```powershell
npm run cloud:config -- --url=https://你的worker.workers.dev --token=你的SYNC_TOKEN
```

## 测试与卸载

```powershell
npm test
npm run remove
npm run uninstall:plugin
```

## 开源许可

本项目采用 [GPL-3.0-only](./LICENSE) 许可协议，上游词库归属声明见 [NOTICE](./NOTICE)。
