# agy-zh-prism · Antigravity 纯中文汉化、实时吞吐与多号云端额度插件（v0.6.0）

标准 Antigravity 原生插件（`plugin.json` + `sidecars/daemon/sidecar.json`），零第三方依赖、不修改 `app.asar`。

## 核心功能
- **全界面纯中文无损汉化**：内置 5,095 条精确词条 + 544 条动态正则，支持代码块/聊天正文隔离与 `Alt+Shift+Z` / 顶栏开关一键 100% 还原。
- **顶栏实时吞吐与双池额度监控**：实时展示 `tok/s`、首字延迟（TTFT）、上下文窗口占用、缓存命中率，以及 `Gemini` / `Claude & GPT` 的 `5H` 与 `周限` 双窗口进度条。
- **多账号本地记账与自动恢复推算**：切号自动记录邮箱、套餐、双池配额与分账号累计 Token 用量（总计 / 输出 / 缓存命中 / 加权均速），离线过重置时间自动推算「预计恢复」且不覆写原记录。
- **单文件云端手机看板（`cloud/worker.js`）**：零依赖 Cloudflare Worker，同时兼容 **D1 (`DB`)** 与 **KV (`LEDGER_KV`)**，电脑关机后手机随时查看多号额度与 Token 用量。

## 本地插件安装与使用

```powershell
# 1. 部署为 Antigravity 原生插件并补齐快捷方式调试参数
npm run install:plugin

# 2. 首次需手动彻底退出并重开一次 Antigravity，之后随宿主自动运行；也可热注入：
npm run inject

# 3. 检查运行状态
npm run status
```

## 启用 Cloudflare Worker 云端看板

1. 将 `cloud/worker.js` 部署到 Cloudflare Workers，绑定 `DB`（D1）或 `LEDGER_KV`（KV），并设置环境变量 `SYNC_TOKEN`（>=16 位）与 `VIEW_PASSWORD`（>=8 位）。
2. 在本机执行一条命令即可开启自动双向同步：

```powershell
npm run cloud:config -- --url=https://你的worker.workers.dev --token=你的SYNC_TOKEN
```

手动同步：`npm run cloud:sync`；切回纯本地：`npm run cloud:clear`。

## 测试与卸载

```powershell
npm test
npm run remove
npm run uninstall:plugin
```

## 开源许可

本项目采用 [GPL-3.0-only](./LICENSE) 许可协议，上游词库归属声明见 [NOTICE](./NOTICE)。
