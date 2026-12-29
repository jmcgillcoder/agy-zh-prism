import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function getCloudConfigPath() {
  if (process.env.AGY_CLOUD_CONFIG_PATH) {
    return path.resolve(process.env.AGY_CLOUD_CONFIG_PATH);
  }
  return path.join(
    os.homedir(),
    '.gemini',
    'config',
    'plugins',
    'agy-zh-prism',
    'cloud-sync.json',
  );
}

export function loadCloudConfig(cfgPath = getCloudConfigPath()) {
  try {
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (!raw || typeof raw.url !== 'string' || typeof raw.token !== 'string') return null;
    const url = raw.url.trim().replace(/\/+$/, '');
    const token = raw.token.trim();
    if (!/^https?:\/\/.+/.test(url) || token.length < 16) return null;
    return { url, token };
  } catch {
    return null;
  }
}

export function saveCloudConfig({ url, token }, cfgPath = getCloudConfigPath()) {
  const cleanUrl = String(url || '').trim().replace(/\/+$/, '');
  let cleanToken = String(token || '').trim();
  if (!cleanToken) {
    const existing = loadCloudConfig(cfgPath);
    if (existing?.token) cleanToken = existing.token;
  }
  if (!/^https?:\/\/.+/.test(cleanUrl)) {
    throw new Error('云端地址必须以 https:// 或 http:// 开头');
  }
  if (cleanToken.length < 16) {
    throw new Error('SYNC_TOKEN 长度至少为 16 位');
  }
  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({ url: cleanUrl, token: cleanToken }, null, 2),
    { encoding: 'utf8', mode: 0o600 },
  );
  return { url: cleanUrl, path: cfgPath };
}

export function clearCloudConfig(cfgPath = getCloudConfigPath()) {
  if (fs.existsSync(cfgPath)) {
    fs.rmSync(cfgPath, { force: true });
    return true;
  }
  return false;
}

export function getPublicCloudStatus(extra = {}, cfgPath = getCloudConfigPath()) {
  const cfg = loadCloudConfig(cfgPath);
  if (!cfg) {
    return {
      configured: false,
      url: '',
      state: 'unconfigured',
      lastSyncAt: null,
      lastError: null,
      accountCount: 0,
      ...extra,
    };
  }
  return {
    configured: true,
    url: cfg.url,
    state: extra.state || 'idle',
    lastSyncAt: extra.lastSyncAt || null,
    lastError: extra.lastError || null,
    accountCount: typeof extra.accountCount === 'number' ? extra.accountCount : 0,
  };
}

export async function syncLedgerWithCloud(ledger, { config = loadCloudConfig(), fetchImpl = globalThis.fetch } = {}) {
  if (!config || typeof fetchImpl !== 'function') {
    return { skipped: true, ok: false };
  }

  const localExtras = new Map();
  const outgoing = (ledger.accounts || []).map((a) => {
    if (a?.id) {
      localExtras.set(a.id, {
        tokenStats: a.tokenStats || null,
        groupName: a.groupName || '',
      });
    }
    const { sessionMap: _omit, ...rest } = a || {};
    return rest;
  });

  const res = await fetchImpl(`${config.url}/api/sync`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.token}`,
    },
    body: JSON.stringify({
      schemaVersion: ledger.version || 2,
      accounts: outgoing,
      deleted: ledger.deleted || {},
    }),
    signal: AbortSignal.timeout(7000),
  });

  if (res.status === 401) {
    throw new Error('SYNC_TOKEN 校验失败 (HTTP 401)');
  }
  if (!res.ok) {
    throw new Error(`云端同步失败 HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data?.ok || !Array.isArray(data.accounts)) {
    throw new Error('云端返回数据异常');
  }

  const localIsV2 = (ledger.version || 1) >= 2;
  const mergedLocal = data.accounts.map((a) => {
    const ex = localExtras.get(a.id);
    if (!ex) return a;
    let tokenStats = a.tokenStats || null;
    if (localIsV2) {
      const remoteV = Number(tokenStats?.v) || 1;
      if (!tokenStats || remoteV < 2) {
        // Never let an older v1 Worker overwrite local v2 deduplicated stats
        tokenStats = ex.tokenStats || null;
      } else if (ex.tokenStats && !tokenStats.speedSec && ex.tokenStats.speedSec) {
        tokenStats = {
          ...tokenStats,
          speedOutput: ex.tokenStats.speedOutput || 0,
          speedSec: ex.tokenStats.speedSec || 0,
        };
      }
    } else if (!tokenStats && ex.tokenStats) {
      tokenStats = ex.tokenStats;
    }
    return {
      ...a,
      ...('groupName' in a ? {} : ex.groupName ? { groupName: ex.groupName } : {}),
      tokenStats,
    };
  });

  const nextDeleted =
    data.deleted && typeof data.deleted === 'object' ? data.deleted : ledger.deleted || {};

  const before = JSON.stringify({ a: ledger.accounts || [], d: ledger.deleted || {} });
  const after = JSON.stringify({ a: mergedLocal, d: nextDeleted });
  if (before !== after) {
    ledger.accounts = mergedLocal;
    ledger.deleted = nextDeleted;
  }

  return {
    skipped: false,
    ok: true,
    changedLocal: before !== after,
    accountCount: data.accounts.length,
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}
