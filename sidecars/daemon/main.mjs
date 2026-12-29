import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CdpClient,
  discoverCdpPort,
  listForeignWebTargets,
  listPageTargets,
} from '../../src/cdp.mjs';
import { buildClientScript, RUNTIME_VERSION } from '../../src/client-runtime.mjs';
import { extractCascadeIdFromUrl, fetchTelemetrySnapshot } from '../../src/telemetry.mjs';
import {
  applyLedgerOps,
  loadLedger,
  saveLedger,
  upsertAccountFromSnapshot,
} from '../../src/account-ledger.mjs';
import {
  clearCloudConfig,
  getPublicCloudStatus,
  loadCloudConfig,
  saveCloudConfig,
  syncLedgerWithCloud,
} from '../../src/cloud-sync.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_PATH = path.resolve(__dirname, '../../package.json');
const INITIAL_PKG_MTIME = (() => {
  try {
    return fs.statSync(PKG_PATH).mtimeMs;
  } catch {
    return 0;
  }
})();

const POLL_MS = 2000;
const CLOUD_SYNC_INTERVAL_MS = 120000;
const injectedTargets = new Set();
const cleanedForeignIds = new Set();
let stopping = false;
let syncing = false;
let timer = null;
let lastCloudSyncAt = 0;
let cloudRuntimeState = getPublicCloudStatus();

function hasDiskUpdate() {
  if (!INITIAL_PKG_MTIME) return false;
  try {
    return fs.statSync(PKG_PATH).mtimeMs !== INITIAL_PKG_MTIME;
  } catch {
    return false;
  }
}

async function runCloudSyncNow(ledger) {
  const cfg = loadCloudConfig();
  if (!cfg) {
    cloudRuntimeState = getPublicCloudStatus();
    return { ok: false, skipped: true };
  }
  lastCloudSyncAt = Date.now();
  try {
    const synced = await syncLedgerWithCloud(ledger, { config: cfg });
    if (synced?.changedLocal) {
      saveLedger(ledger);
    }
    cloudRuntimeState = getPublicCloudStatus({
      state: 'ok',
      lastSyncAt: synced.updatedAt || new Date().toISOString(),
      lastError: null,
      accountCount: synced.accountCount,
    });
    return { ok: true, synced };
  } catch (err) {
    cloudRuntimeState = getPublicCloudStatus({
      state: 'error',
      lastSyncAt: cloudRuntimeState.lastSyncAt,
      lastError: err?.message || '连接失败',
      accountCount: (ledger.accounts || []).length,
    });
    return { ok: false, error: err?.message || '连接失败' };
  }
}

async function processCloudActions(ledger, actions) {
  if (!Array.isArray(actions) || actions.length === 0) return false;
  let forcePushStatus = false;
  for (const act of actions) {
    if (!act || typeof act.action !== 'string') continue;
    forcePushStatus = true;
    try {
      if (act.action === 'save') {
        saveCloudConfig({ url: act.url, token: act.token });
        await runCloudSyncNow(ledger);
      } else if (act.action === 'sync') {
        await runCloudSyncNow(ledger);
      } else if (act.action === 'clear') {
        clearCloudConfig();
        cloudRuntimeState = getPublicCloudStatus();
      }
    } catch (err) {
      cloudRuntimeState = getPublicCloudStatus({
        state: 'error',
        lastSyncAt: cloudRuntimeState.lastSyncAt,
        lastError: err?.message || '配置无效',
        accountCount: (ledger.accounts || []).length,
      });
    }
  }
  return forcePushStatus;
}

async function cleanupForeignWebTargets(port) {
  let foreign = [];
  try {
    foreign = await listForeignWebTargets(port);
  } catch {
    return;
  }
  const liveIds = new Set(foreign.map((t) => t.id));
  for (const id of cleanedForeignIds) {
    if (!liveIds.has(id)) cleanedForeignIds.delete(id);
  }
  for (const target of foreign) {
    if (cleanedForeignIds.has(target.id)) continue;
    cleanedForeignIds.add(target.id);
    const client = new CdpClient(target.webSocketDebuggerUrl);
    try {
      await client.connect();
      const hasLegacy = await client.evaluate(
        'Boolean(window.__AGY_ZH__ || window.__AGY_ZH_PERSIST_ID__)',
      );
      if (hasLegacy) {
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
      }
    } catch {
      // Ignore unreachable external webview
    } finally {
      client.close();
    }
  }
}

async function syncOnce() {
  if (stopping || syncing) return;
  syncing = true;
  try {
    await runSyncCycle();
  } finally {
    syncing = false;
  }
}

async function runSyncCycle() {
  if (stopping) return;
  if (hasDiskUpdate()) {
    stopping = true;
    if (timer) clearInterval(timer);
    process.exit(0);
    return;
  }
  const found = await discoverCdpPort();
  if (!found) {
    injectedTargets.clear();
    return;
  }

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

  await cleanupForeignWebTargets(found.port);

  const ledger = loadLedger();
  let ledgerDirty = false;

  for (const target of targets) {
    if (stopping) continue;
    const cascadeId = extractCascadeIdFromUrl(target.url);
    const snapshot = await fetchTelemetrySnapshot({ cascadeId }).catch(() => null);
    let activeAccountId = null;

    if (snapshot) {
      const up = upsertAccountFromSnapshot(ledger, snapshot);
      activeAccountId = up.activeAccountId;
      if (up.changed) ledgerDirty = true;
    }

    const client = new CdpClient(target.webSocketDebuggerUrl);
    try {
      await client.connect();
      const pendingOps = await client
        .evaluate('window.__AGY_ZH__?.drainLedgerOps ? window.__AGY_ZH__.drainLedgerOps() : []')
        .catch(() => []);
      if (Array.isArray(pendingOps) && pendingOps.length > 0) {
        if (applyLedgerOps(ledger, pendingOps)) {
          ledgerDirty = true;
        }
      }

      if (ledgerDirty) {
        saveLedger(ledger);
        ledgerDirty = false;
        lastCloudSyncAt = 0;
      }

      const pendingCloud = await client
        .evaluate('window.__AGY_ZH__?.drainCloudActions ? window.__AGY_ZH__.drainCloudActions() : []')
        .catch(() => []);
      const handledCloudAction = await processCloudActions(ledger, pendingCloud);

      if (!handledCloudAction && Date.now() - lastCloudSyncAt >= CLOUD_SYNC_INTERVAL_MS) {
        await runCloudSyncNow(ledger);
      }

      const ledgerPayload = {
        activeAccountId,
        accounts: ledger.accounts,
      };
      const cloudStatus = {
        ...getPublicCloudStatus(cloudRuntimeState),
      };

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
            await client.send('Page.removeScriptToEvaluateOnNewDocument', {
              identifier: prevId,
            });
          } catch {
            // Ignore stale persisted script id
          }
        }
        const persisted = await client.send('Page.addScriptToEvaluateOnNewDocument', {
          source: script,
        });
        await client.evaluate(script);
        if (persisted?.identifier) {
          await client.evaluate(
            `window.__AGY_ZH_PERSIST_ID__ = ${JSON.stringify(persisted.identifier)};`,
          );
        }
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
      // Retry on next poll cycle
    } finally {
      client.close();
    }
  }

  if (ledgerDirty) {
    saveLedger(ledger);
  }
}

async function cleanupOnShutdown() {
  if (stopping) return;
  stopping = true;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }

  try {
    const found = await discoverCdpPort();
    if (found) {
      const targets = await listPageTargets(found.port);
      for (const target of targets) {
        const client = new CdpClient(target.webSocketDebuggerUrl);
        try {
          await client.connect(1500);
          await client.send('Page.enable');
          const prevId = await client.evaluate('window.__AGY_ZH_PERSIST_ID__ || null');
          if (typeof prevId === 'string' && prevId) {
            await client
              .send('Page.removeScriptToEvaluateOnNewDocument', { identifier: prevId })
              .catch(() => {});
          }
          await client.evaluate(
            'if (window.__AGY_ZH__?.dispose) window.__AGY_ZH__.dispose(); delete window.__AGY_ZH_PERSIST_ID__;',
          );
        } catch {
          // Ignore target teardown errors during shutdown
        } finally {
          client.close();
        }
      }
    }
  } catch {
    // Ignore shutdown errors
  } finally {
    process.exit(0);
  }
}

process.on('SIGTERM', cleanupOnShutdown);
process.on('SIGINT', cleanupOnShutdown);

await syncOnce();
timer = setInterval(() => {
  syncOnce().catch(() => {});
}, POLL_MS);
