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
  const cleanToken = String(token || '').trim();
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

export async function syncLedgerWithCloud(ledger, { config = loadCloudConfig(), fetchImpl = globalThis.fetch } = {}) {
  if (!config || typeof fetchImpl !== 'function') {
    return { skipped: true, ok: false };
  }

  const localExtras = new Map();
  const outgoing = (ledger.accounts || []).map((a) => {
    if (a?.id) {
      localExtras.set(a.id, {
        sessionMap: a.sessionMap || null,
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
    body: JSON.stringify({ accounts: outgoing }),
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) {
    throw new Error(`云端同步失败 HTTP ${res.status}`);
  }
  const data = await res.json();
  if (!data?.ok || !Array.isArray(data.accounts)) {
    throw new Error('云端返回数据异常');
  }

  const mergedLocal = data.accounts.map((a) => {
    const ex = localExtras.get(a.id);
    if (!ex) return a;
    return {
      ...a,
      ...('groupName' in a ? {} : ex.groupName ? { groupName: ex.groupName } : {}),
      ...(a.tokenStats ? {} : ex.tokenStats ? { tokenStats: ex.tokenStats } : {}),
      ...(ex.sessionMap ? { sessionMap: ex.sessionMap } : {}),
    };
  });

  const before = JSON.stringify(ledger.accounts || []);
  const after = JSON.stringify(mergedLocal);
  if (before !== after) {
    ledger.accounts = mergedLocal;
  }

  return {
    skipped: false,
    ok: true,
    changedLocal: before !== after,
    accountCount: data.accounts.length,
    updatedAt: data.updatedAt || new Date().toISOString(),
  };
}
