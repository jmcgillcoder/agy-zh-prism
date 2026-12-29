import {
  CdpClient,
  discoverCdpPort,
  isAntigravityProcessRunning,
  listForeignWebTargets,
  listPageTargets,
} from './cdp.mjs';
import { buildClientScript, RUNTIME_VERSION } from './client-runtime.mjs';
import { extractCascadeIdFromUrl, fetchTelemetrySnapshot } from './telemetry.mjs';
import {
  applyLedgerOps,
  loadLedger,
  saveLedger,
  upsertAccountFromSnapshot,
} from './account-ledger.mjs';
import {
  clearCloudConfig,
  getPublicCloudStatus,
  loadCloudConfig,
  saveCloudConfig,
  syncLedgerWithCloud,
} from './cloud-sync.mjs';
import {
  findWindowsAntigravityShortcuts,
  updateAntigravityShortcuts,
} from './shortcut-win.mjs';

function parseArgs(argv) {
  const args = argv.slice(2);
  let command = 'status';
  let port = null;
  let intervalMs = 2500;
  let cloudUrl = null;
  let cloudToken = null;

  for (const arg of args) {
    if (!arg.startsWith('-') && command === 'status' && args[0] === arg) {
      command = arg;
    } else if (arg.startsWith('--port=')) {
      port = arg.slice('--port='.length);
    } else if (arg.startsWith('--interval=')) {
      const n = Number.parseInt(arg.slice('--interval='.length), 10);
      if (Number.isInteger(n) && n >= 500) intervalMs = n;
    } else if (arg.startsWith('--url=')) {
      cloudUrl = arg.slice('--url='.length);
    } else if (arg.startsWith('--token=')) {
      cloudToken = arg.slice('--token='.length);
    }
  }
  return { command, port, intervalMs, cloudUrl, cloudToken };
}

function printPortNotFoundGuide() {
  const running = isAntigravityProcessRunning();
  console.log('未检测到开启本地调试端口的 Antigravity 实例。');
  if (running) {
    console.log('检测到 Antigravity 正在运行，但未携带 --remote-debugging-port=0 参数。');
  }
  console.log('');
  console.log('首次使用步骤（请在外部终端运行，不要让 Antigravity 自己重启自己）：');
  console.log('  1. 给 Antigravity 快捷方式添加调试参数：npm run patch-shortcut');
  console.log('  2. 完全关闭并重新通过桌面/开始菜单快捷方式打开 Antigravity');
  console.log('  3. 执行注入：npm run inject   （或前台守护：npm run watch）');
}

async function runOnTargets(port, fn) {
  const targets = await listPageTargets(port);
  const results = [];

  for (const target of targets) {
    const client = new CdpClient(target.webSocketDebuggerUrl);
    try {
      await client.connect();
      const data = await fn(client, target);
      results.push({ ok: true, target, data });
    } catch (err) {
      results.push({ ok: false, target, error: err.message });
    } finally {
      client.close();
    }
  }
  return results;
}

async function cleanupStrayForeignTargets(port) {
  let foreign = [];
  try {
    foreign = await listForeignWebTargets(port);
  } catch {
    return;
  }
  for (const target of foreign) {
    const client = new CdpClient(target.webSocketDebuggerUrl);
    try {
      await client.connect();
      const hasLegacy = await client.evaluate(
        'Boolean(window.__AGY_ZH__ || window.__AGY_ZH_PERSIST_ID__)',
      );
      if (!hasLegacy) continue;
      await client.send('Page.enable');
      const prevId = await client.evaluate('window.__AGY_ZH_PERSIST_ID__ || null');
      if (typeof prevId === 'string' && prevId) {
        try {
          await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: prevId });
        } catch {}
      }
      await client.evaluate(`(() => {
        try { window.__AGY_ZH__?.dispose?.(); } catch {}
        delete window.__AGY_ZH_PERSIST_ID__;
      })()`);
    } catch {
      // Ignore
    } finally {
      client.close();
    }
  }
}

async function cmdInject(explicitPort, { silent = false } = {}) {
  const found = await discoverCdpPort(explicitPort);
  if (!found) {
    if (!silent) printPortNotFoundGuide();
    return { ok: false, injectedCount: 0 };
  }

  await cleanupStrayForeignTargets(found.port);

  const ledger = loadLedger();
  const results = await runOnTargets(found.port, async (client, target) => {
    const cascadeId = extractCascadeIdFromUrl(target.url);
    const initialMetrics = await fetchTelemetrySnapshot({ cascadeId }).catch(() => null);
    let activeAccountId = null;
    if (initialMetrics) {
      const up = upsertAccountFromSnapshot(ledger, initialMetrics);
      activeAccountId = up.activeAccountId;
      if (up.changed) saveLedger(ledger);
    }
    const initialLedger = { activeAccountId, accounts: ledger.accounts };
    const initialCloudStatus = getPublicCloudStatus({
      accountCount: ledger.accounts.length,
    });
    const script = buildClientScript({
      defaultEnabled: true,
      showToggle: true,
      initialMetrics,
      initialLedger,
      initialCloudStatus,
    });
    await client.send('Page.enable');
    const prevId = await client.evaluate('window.__AGY_ZH_PERSIST_ID__ || null');
    if (typeof prevId === 'string' && prevId) {
      try {
        await client.send('Page.removeScriptToEvaluateOnNewDocument', {
          identifier: prevId,
        });
      } catch {
        // Ignore stale script id
      }
    }
    const persisted = await client.send('Page.addScriptToEvaluateOnNewDocument', {
      source: script,
    });
    const evalRes = await client.evaluate(script);
    if (persisted?.identifier) {
      await client.evaluate(
        `window.__AGY_ZH_PERSIST_ID__ = ${JSON.stringify(persisted.identifier)};`,
      );
    }
    return evalRes;
  });

  const okList = results.filter((r) => r.ok);
  if (!silent) {
    console.log(
      `已连接 CDP 端口 ${found.port}（来源：${found.source}），命中 ${results.length} 个页面窗口：`,
    );
    for (const item of results) {
      const title = item.target.title || item.target.url;
      if (item.ok) {
        const stats = item.data?.stats;
        const speedStr = stats?.lastTokPerSec != null ? ` · ${stats.lastTokPerSec} tok/s` : '';
        const ctxStr = stats?.contextPct != null ? ` · 上下文 ${stats.contextPct}%` : '';
        console.log(
          `  [成功] ${title} -> 已翻译 ${stats?.totalTranslated ?? 0} 处${speedStr}${ctxStr}（快捷键 Alt+Shift+Z 切换中/英）`,
        );
      } else {
        console.log(`  [失败] ${title} -> ${item.error}`);
      }
    }
  }
  return { ok: okList.length > 0, injectedCount: okList.length, port: found.port };
}

async function cmdRemove(explicitPort) {
  const found = await discoverCdpPort(explicitPort);
  if (!found) {
    printPortNotFoundGuide();
    return;
  }

  await cleanupStrayForeignTargets(found.port);
  const results = await runOnTargets(found.port, async (client) => {
    await client.send('Page.enable');
    const prevId = await client.evaluate('window.__AGY_ZH_PERSIST_ID__ || null');
    if (typeof prevId === 'string' && prevId) {
      try {
        await client.send('Page.removeScriptToEvaluateOnNewDocument', {
          identifier: prevId,
        });
      } catch {
        // Ignore missing persisted script
      }
    }
    return client.evaluate(`(() => {
      const had = Boolean(window.__AGY_ZH__);
      if (window.__AGY_ZH__ && typeof window.__AGY_ZH__.dispose === 'function') {
        window.__AGY_ZH__.dispose();
      }
      delete window.__AGY_ZH_PERSIST_ID__;
      return { restored: had };
    })()`);
  });

  console.log(`已连接 CDP 端口 ${found.port}，执行无损卸载：`);
  for (const item of results) {
    const title = item.target.title || item.target.url;
    if (item.ok) {
      console.log(
        `  [完成] ${title} -> ${item.data?.restored ? '已无损还原原版界面' : '未挂载汉化'}`,
      );
    } else {
      console.log(`  [失败] ${title} -> ${item.error}`);
    }
  }
}

async function cmdStatus(explicitPort) {
  const running = isAntigravityProcessRunning();
  const shortcuts = findWindowsAntigravityShortcuts();
  const found = await discoverCdpPort(explicitPort);

  const cloudCfg = loadCloudConfig();
  const summary = {
    version: RUNTIME_VERSION,
    antigravityRunning: running,
    windowsShortcutsFound: shortcuts.length,
    cloudSyncEnabled: Boolean(cloudCfg),
    cloudSyncUrl: cloudCfg?.url ?? null,
    cdpPort: found?.port ?? null,
    cdpSource: found?.source ?? null,
    targets: [],
  };

  if (found) {
    const results = await runOnTargets(found.port, async (client) =>
      client.evaluate(
        'window.__AGY_ZH__ ? window.__AGY_ZH__.getStats() : null',
      ),
    );
    summary.targets = results.map((r) => ({
      title: r.target.title || r.target.url,
      mounted: Boolean(r.ok && r.data),
      stats: r.ok ? r.data : null,
      error: r.ok ? null : r.error,
    }));
  }

  console.log(JSON.stringify(summary, null, 2));
}

async function cmdWatch(explicitPort, intervalMs) {
  console.log(
    `前台自动注入已启动（每 ${intervalMs}ms 检查一次，按 Ctrl+C 停止）...`,
  );
  const injectedTargets = new Set();
  let ticking = false;

  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      const found = await discoverCdpPort(explicitPort);
      if (!found) {
        injectedTargets.clear();
        return;
      }
      await cleanupStrayForeignTargets(found.port);
      let targets = [];
      try {
        targets = await listPageTargets(found.port);
      } catch {
        return;
      }

      const activeIds = new Set(targets.map((t) => t.id));
      for (const id of injectedTargets) {
        if (!activeIds.has(id)) injectedTargets.delete(id);
      }

      const ledger = loadLedger();
      for (const target of targets) {
        const cascadeId = extractCascadeIdFromUrl(target.url);
        const snapshot = await fetchTelemetrySnapshot({ cascadeId }).catch(() => null);
        let activeAccountId = null;
        let dirty = false;
        if (snapshot) {
          const up = upsertAccountFromSnapshot(ledger, snapshot);
          activeAccountId = up.activeAccountId;
          if (up.changed) dirty = true;
        }
        const client = new CdpClient(target.webSocketDebuggerUrl);
        try {
          await client.connect();
          const ops = await client
            .evaluate('window.__AGY_ZH__?.drainLedgerOps ? window.__AGY_ZH__.drainLedgerOps() : []')
            .catch(() => []);
          if (Array.isArray(ops) && ops.length > 0 && applyLedgerOps(ledger, ops)) {
            dirty = true;
          }
          if (dirty) saveLedger(ledger);
          const ledgerPayload = { activeAccountId, accounts: ledger.accounts };
          const cloudStatus = getPublicCloudStatus({ accountCount: ledger.accounts.length });
          const existing = await client.evaluate(
            'window.__AGY_ZH__ ? window.__AGY_ZH__.version : null',
          );
          if (existing !== RUNTIME_VERSION) {
            const script = buildClientScript({
              defaultEnabled: true,
              showToggle: true,
              initialMetrics: snapshot,
              initialLedger: ledgerPayload,
              initialCloudStatus: cloudStatus,
            });
            await client.send('Page.enable');
            const prevId = await client.evaluate('window.__AGY_ZH_PERSIST_ID__ || null');
            if (typeof prevId === 'string' && prevId) {
              try {
                await client.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: prevId });
              } catch {}
            }
            const persisted = await client.send(
              'Page.addScriptToEvaluateOnNewDocument',
              { source: script },
            );
            const res = await client.evaluate(script);
            if (persisted?.identifier) {
              await client.evaluate(
                `window.__AGY_ZH_PERSIST_ID__ = ${JSON.stringify(persisted.identifier)};`,
              );
            }
            console.log(
              `[${new Date().toLocaleTimeString()}] 已注入窗口「${target.title || target.url}」（译 ${res?.stats?.totalTranslated ?? 0} 处）`,
            );
          } else {
            if (snapshot) {
              await client.evaluate(
                `if (window.__AGY_ZH__?.updateMetrics) window.__AGY_ZH__.updateMetrics(${JSON.stringify(snapshot)});`,
              );
            }
            await client.evaluate(
              `if (window.__AGY_ZH__?.updateLedger) window.__AGY_ZH__.updateLedger(${JSON.stringify(ledgerPayload)});`,
            );
            await client.evaluate(
              `if (window.__AGY_ZH__?.updateCloudStatus) window.__AGY_ZH__.updateCloudStatus(${JSON.stringify(cloudStatus)});`,
            );
          }
          injectedTargets.add(target.id);
        } catch {
          // Retry on next tick
        } finally {
          client.close();
        }
      }
    } finally {
      ticking = false;
    }
  };

  await tick();
  setInterval(tick, intervalMs);
}

function cmdShortcut(mode) {
  const res = updateAntigravityShortcuts(mode);
  if (!res.supported) {
    console.log(res.message);
    return;
  }
  if (res.results.length === 0) {
    console.log('未在桌面、开始菜单或任务栏找到 Antigravity 快捷方式。');
    return;
  }
  for (const item of res.results) {
    if (item.ok === false) {
      console.log(`[跳过] ${item.path} (${item.error || '无写入权限'})`);
      continue;
    }
    const tag = item.changed ? '已更新' : '无需变更';
    console.log(`[${tag}] ${item.path}`);
    console.log(`  参数: "${item.before}" -> "${item.after}"`);
  }
  if (mode === 'patch') {
    console.log('请手动完全关闭 Antigravity 后，通过快捷方式重新打开，再执行 npm run inject。');
  }
}

async function cmdCloudConfig(url, token) {
  if (!url || !token) {
    console.log('用法: npm run cloud:config -- --url=https://你的worker.workers.dev --token=你的SYNC_TOKEN');
    process.exitCode = 1;
    return;
  }
  const saved = saveCloudConfig({ url, token });
  console.log(`已保存云端同步配置 -> ${saved.url}`);
  console.log(`配置文件：${saved.path}`);
  const ledger = loadLedger();
  try {
    const res = await syncLedgerWithCloud(ledger);
    if (res.changedLocal) saveLedger(ledger);
    console.log(`首次云端同步成功，云端共 ${res.accountCount} 个账号。`);
  } catch (err) {
    console.log(`配置已保存，但测试同步暂未连通：${err.message}`);
  }
}

async function cmdCloudSync() {
  const cfg = loadCloudConfig();
  if (!cfg) {
    console.log('尚未配置云端地址，请先运行：npm run cloud:config -- --url=https://... --token=...');
    return;
  }
  const ledger = loadLedger();
  const res = await syncLedgerWithCloud(ledger);
  if (res.changedLocal) saveLedger(ledger);
  console.log(`云端同步完成（${cfg.url}），共 ${res.accountCount} 个账号，更新于 ${res.updatedAt}`);
}

function cmdCloudClear() {
  const removed = clearCloudConfig();
  console.log(removed ? '已关闭云端同步并清除本地配置（回到纯本地模式）。' : '当前未启用云端同步。');
}

function printHelp() {
  console.log(`agy-zh-prism (${RUNTIME_VERSION}) - Antigravity 主题、监控、多号额度与可选中文界面

用法:
  npm run status             检查运行状态、CDP 端口、云端同步与挂载统计
  npm run install:plugin     安装为 Antigravity 原生插件并补齐快捷方式参数
  npm run inject             向当前 Antigravity 窗口立即刷新注入
  npm run watch              前台监听新窗口并自动注入
  npm run remove             移除当前窗口注入并还原界面
  npm run cloud:config       配置 Cloudflare Worker 云端看板同步 (--url=... --token=...)
  npm run cloud:sync         立即双向同步一次本地与云端多号额度
  npm run cloud:clear        清除云端配置，切回纯本地模式`);
}

async function main() {
  const { command, port, intervalMs, cloudUrl, cloudToken } = parseArgs(process.argv);
  switch (command) {
    case 'inject':
      await cmdInject(port);
      break;
    case 'remove':
      await cmdRemove(port);
      break;
    case 'status':
      await cmdStatus(port);
      break;
    case 'watch':
      await cmdWatch(port, intervalMs);
      break;
    case 'patch-shortcut':
      cmdShortcut('patch');
      break;
    case 'restore-shortcut':
      cmdShortcut('restore');
      break;
    case 'cloud-config':
      await cmdCloudConfig(cloudUrl, cloudToken);
      break;
    case 'cloud-sync':
      await cmdCloudSync();
      break;
    case 'cloud-clear':
      cmdCloudClear();
      break;
    default:
      printHelp();
      break;
  }
}

main().catch((err) => {
  console.error(`执行失败: ${err.message}`);
  process.exitCode = 1;
});
