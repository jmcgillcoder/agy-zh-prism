// agy-zh-prism Cloud v1.0.0 — 多号额度与 Token 云端看板（单文件 Cloudflare Worker）
// 环境变量：SYNC_TOKEN (>=16位) · VIEW_PASSWORD (>=8位) · 可选 ALERT_WEBHOOK_URL · 绑定 DB (D1) 或 LEDGER_KV (KV)

const COOKIE = '__Host-agy_qm';
const TTL_SEC = 7 * 86400;
const MAX_HISTORY_HOURS = 168;
const enc = new TextEncoder();

const SEC_HEADERS = {
  'Cache-Control': 'no-store, private',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
};

const resp = (body, status = 200, extra = {}) =>
  new Response(body, { status, headers: { ...SEC_HEADERS, ...extra } });
const json = (data, status = 200, extra = {}) =>
  resp(JSON.stringify(data), status, { 'Content-Type': 'application/json; charset=utf-8', ...extra });
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

async function eqSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(a)),
    crypto.subtle.digest('SHA-256', enc.encode(b)),
  ]);
  const ax = new Uint8Array(x), ay = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < 32; i += 1) diff |= ax[i] ^ ay[i];
  return diff === 0;
}

async function sign(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}

async function issueCookie(pw, secret) {
  const exp = Math.floor(Date.now() / 1000) + TTL_SEC;
  const nonce = hex(crypto.getRandomValues(new Uint8Array(12)));
  const sig = await sign(secret, `v1:${pw}:${exp}.${nonce}`);
  return `${COOKIE}=${exp}.${nonce}.${sig}; Path=/; Max-Age=${TTL_SEC}; HttpOnly; Secure; SameSite=Lax`;
}

async function hasAuthCookie(req, pw, secret) {
  const raw = (req.headers.get('cookie') || '')
    .split(';')
    .map((s) => s.trim())
    .find((s) => s.startsWith(`${COOKIE}=`));
  if (!raw) return false;
  const parts = raw.slice(COOKIE.length + 1).split('.');
  if (parts.length !== 3) return false;
  const exp = Number(parts[0]);
  if (!Number.isSafeInteger(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  return eqSecret(parts[2], await sign(secret, `v1:${pw}:${parts[0]}.${parts[1]}`));
}

async function readState(env) {
  const empty = {
    version: 1,
    accounts: [],
    deleted: {},
    history: {},
    alert: { enabled: false, url: '', on5h: true, onWeekly: true },
    notified: {},
    updatedAt: null,
  };
  if (env.LEDGER_KV) {
    const raw = await env.LEDGER_KV.get('agy_ledger_v1');
    return raw ? { ...empty, ...JSON.parse(raw) } : empty;
  }
  if (env.DB) {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS agy_ledger_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
    const row = await env.DB.prepare('SELECT payload FROM agy_ledger_state WHERE id=1').first();
    return row?.payload ? { ...empty, ...JSON.parse(row.payload) } : empty;
  }
  throw new Error('Missing DB or LEDGER_KV binding');
}

async function writeState(env, state) {
  const payload = JSON.stringify({ ...state, updatedAt: new Date().toISOString() });
  if (env.LEDGER_KV) {
    await env.LEDGER_KV.put('agy_ledger_v1', payload);
    return;
  }
  if (env.DB) {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS agy_ledger_state (id INTEGER PRIMARY KEY CHECK(id=1), payload TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
    await env.DB.prepare('INSERT INTO agy_ledger_state(id,payload,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at')
      .bind(payload, new Date().toISOString())
      .run();
    return;
  }
  throw new Error('Missing DB or LEDGER_KV binding');
}

function cleanTokenStats(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  const optNum = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Number(v.toFixed(1)) : null);
  const calls = Math.round(num(raw.calls));
  const inputTokens = Math.round(num(raw.inputTokens));
  const cacheReadTokens = Math.round(num(raw.cacheReadTokens));
  const outputTokens = Math.round(num(raw.outputTokens));
  const thinkingTokens = Math.round(num(raw.thinkingTokens));
  const totalTokens = Math.round(num(raw.totalTokens)) || inputTokens + cacheReadTokens + outputTokens;
  if (calls === 0 && totalTokens === 0) return null;
  return {
    v: Number(raw.v) >= 2 ? 2 : 1,
    sessions: Math.max(1, Math.round(num(raw.sessions))),
    calls,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    totalTokens,
    speedOutput: Math.round(num(raw.speedOutput)),
    speedSec: Number(num(raw.speedSec).toFixed(3)),
    avgCacheHitRate: optNum(raw.avgCacheHitRate),
    avgTokPerSec: optNum(raw.avgTokPerSec),
    lastTokPerSec: optNum(raw.lastTokPerSec),
    lastModel: typeof raw.lastModel === 'string' ? raw.lastModel.trim().slice(0, 64) : null,
  };
}

function cleanAccount(a) {
  if (!a || typeof a.id !== 'string' || !/^[a-f0-9]{8,64}$/i.test(a.id)) return null;
  if (typeof a.email !== 'string' || !a.email.includes('@')) return null;
  const groups = (Array.isArray(a.groups) ? a.groups : [])
    .filter((g) => g && (g.id === 'gemini' || g.id === 'claude_gpt'))
    .map((g) => ({
      id: g.id,
      label: g.id === 'gemini' ? 'Gemini' : 'Claude / GPT',
      fiveHour: g.fiveHour && typeof g.fiveHour.remainingPct === 'number'
        ? { remainingPct: Math.max(0, Math.min(100, Number(g.fiveHour.remainingPct))), resetTime: g.fiveHour.resetTime || null }
        : null,
      weekly: g.weekly && typeof g.weekly.remainingPct === 'number'
        ? { remainingPct: Math.max(0, Math.min(100, Number(g.weekly.remainingPct))), resetTime: g.weekly.resetTime || null }
        : null,
    }));
  if (!groups.length) return null;
  return {
    id: a.id,
    email: a.email.trim().slice(0, 128),
    name: typeof a.name === 'string' ? a.name.trim().slice(0, 64) : null,
    planName: typeof a.planName === 'string' ? a.planName.trim().slice(0, 40) : null,
    observedAt: typeof a.observedAt === 'string' ? a.observedAt : new Date().toISOString(),
    metaUpdatedAt: typeof a.metaUpdatedAt === 'string' ? a.metaUpdatedAt : null,
    pinned: Boolean(a.pinned),
    groupName: typeof a.groupName === 'string' ? a.groupName.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 30) : '',
    note: typeof a.note === 'string' ? a.note.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60) : '',
    groups,
    tokenStats: cleanTokenStats(a.tokenStats),
  };
}

export function recordHourlyHistory(historyMap, accounts, nowMs = Date.now()) {
  const next = { ...(historyMap || {}) };
  const cutoffIso = new Date(nowMs - 7 * 86400000).toISOString().slice(0, 13);
  for (const acc of accounts || []) {
    const obs = typeof acc.observedAt === 'string' && acc.observedAt.length >= 13 ? acc.observedAt : new Date(nowMs).toISOString();
    const hour = obs.slice(0, 13);
    if (hour < cutoffIso) continue;
    const gem = (acc.groups || []).find((g) => g.id === 'gemini');
    const cl = (acc.groups || []).find((g) => g.id === 'claude_gpt');
    const pt = {
      h: hour,
      g5: gem?.fiveHour ? Number(gem.fiveHour.remainingPct.toFixed(1)) : null,
      gw: gem?.weekly ? Number(gem.weekly.remainingPct.toFixed(1)) : null,
      c5: cl?.fiveHour ? Number(cl.fiveHour.remainingPct.toFixed(1)) : null,
      cw: cl?.weekly ? Number(cl.weekly.remainingPct.toFixed(1)) : null,
    };
    const arr = Array.isArray(next[acc.id]) ? next[acc.id].filter((x) => x && x.h >= cutoffIso) : [];
    const idx = arr.findIndex((x) => x.h === hour);
    if (idx >= 0) arr[idx] = pt;
    else arr.push(pt);
    arr.sort((a, b) => a.h.localeCompare(b.h));
    next[acc.id] = arr.slice(-MAX_HISTORY_HOURS);
  }
  return next;
}

export function mergeLedgerStates(remote, incomingAccounts = [], incomingDeleted = {}, incomingSchemaVersion = 1) {
  const deleted = { ...(remote.deleted || {}) };
  if (incomingDeleted && typeof incomingDeleted === 'object') {
    for (const [id, iso] of Object.entries(incomingDeleted)) {
      if (!/^[a-f0-9]{8,64}$/i.test(id) || typeof iso !== 'string' || !Number.isFinite(Date.parse(iso))) continue;
      if (!deleted[id] || Date.parse(iso) > Date.parse(deleted[id])) {
        deleted[id] = iso;
      }
    }
  }

  const map = new Map();
  for (const a of remote.accounts || []) {
    const delAt = deleted[a.id];
    if (delAt && (Date.parse(a.observedAt || '') || 0) <= Date.parse(delAt)) continue;
    map.set(a.id, a);
  }

  for (const raw of (incomingAccounts || []).slice(0, 200)) {
    const inc = cleanAccount(raw);
    if (!inc) continue;
    const delAt = deleted[inc.id];
    if (delAt && Date.parse(inc.observedAt) <= Date.parse(delAt)) continue;
    if (delAt && Date.parse(inc.observedAt) > Date.parse(delAt)) delete deleted[inc.id];

    const cur = map.get(inc.id);
    if (!cur) {
      map.set(inc.id, inc);
      continue;
    }
    const useIncQuota = (Date.parse(inc.observedAt) || 0) >= (Date.parse(cur.observedAt) || 0);
    const useIncMeta = (Date.parse(inc.metaUpdatedAt || '') || 0) >= (Date.parse(cur.metaUpdatedAt || '') || 0);

    // Accurate v2 deduplicated stats always supersede inflated v1 stats
    let mergedTokenStats = cur.tokenStats || null;
    if (inc.tokenStats && cur.tokenStats) {
      const incV = Number(inc.tokenStats.v) || 1;
      const curV = Number(cur.tokenStats.v) || 1;
      if (incV > curV) mergedTokenStats = inc.tokenStats;
      else if (curV > incV) mergedTokenStats = cur.tokenStats;
      else mergedTokenStats = useIncQuota || inc.tokenStats.totalTokens >= cur.tokenStats.totalTokens ? inc.tokenStats : cur.tokenStats;
    } else if (inc.tokenStats) {
      mergedTokenStats = inc.tokenStats;
    } else if (Number(incomingSchemaVersion) >= 2 && cur.tokenStats && (Number(cur.tokenStats.v) || 1) < 2) {
      // v2 client migrated an account whose v1 tokens were purely double-counted from other accounts
      mergedTokenStats = null;
    }

    map.set(inc.id, {
      ...(useIncQuota ? inc : cur),
      pinned: useIncMeta ? inc.pinned : cur.pinned,
      groupName: useIncMeta ? inc.groupName : cur.groupName || '',
      note: useIncMeta ? inc.note : cur.note,
      metaUpdatedAt: useIncMeta ? inc.metaUpdatedAt : cur.metaUpdatedAt,
      tokenStats: mergedTokenStats,
    });
  }

  const delKeys = Object.keys(deleted);
  if (delKeys.length > 256) {
    delKeys.sort((a, b) => (Date.parse(deleted[b] || '') || 0) - (Date.parse(deleted[a] || '') || 0));
    for (const drop of delKeys.slice(256)) delete deleted[drop];
  }
  const accounts = [...map.values()].slice(0, 128);
  const history = recordHourlyHistory(remote.history, accounts);
  return { ...remote, version: 1, accounts, deleted, history };
}

export function isSafeWebhookUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host === '::1' || host.endsWith('.local') || host.endsWith('.internal')) {
    return false;
  }
  if (/^127\.|^10\.|^0\.|^169\.254\.|^192\.168\.|^172\.(?:1[6-9]|2\d|3[01])\./.test(host)) {
    return false;
  }
  if (/^(?:fc|fd|fe80:)/i.test(host)) return false;
  return true;
}

export function buildAlertRequest(webhookUrl, title, body, items = []) {
  const cleanUrl = String(webhookUrl || '').trim();
  const parsed = new URL(cleanUrl);
  const host = parsed.hostname.toLowerCase();
  const content = `${title}\n${body}`;

  if (host.includes('api.day.app') || parsed.pathname.includes('/push')) {
    return {
      url: cleanUrl.replace(/\/+$/, ''),
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ title, body, group: 'Antigravity' }),
      },
    };
  }
  if (host === 'api.telegram.org') {
    const chatId = parsed.searchParams.get('chat_id') || '';
    return {
      url: `${parsed.origin}${parsed.pathname}`,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ chat_id: chatId, text: content }),
      },
    };
  }
  if (host.includes('qyapi.weixin.qq.com') || host.includes('oapi.dingtalk.com')) {
    return {
      url: cleanUrl,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ msgtype: 'text', text: { content } }),
      },
    };
  }
  if (host.includes('open.feishu.cn') || host.includes('open.larksuite.com')) {
    return {
      url: cleanUrl,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ msg_type: 'text', content: { text: content } }),
      },
    };
  }
  return {
    url: cleanUrl,
    init: {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ event: 'quota_recovered', title, body, items, timestamp: new Date().toISOString() }),
    },
  };
}

export async function dispatchRecoveryAlerts(state, env, { fetchImpl = globalThis.fetch, nowMs = Date.now() } = {}) {
  const cfg = state.alert || { enabled: false, url: '', on5h: true, onWeekly: true };
  const targetUrl = (cfg.enabled && cfg.url) || env?.ALERT_WEBHOOK_URL || '';
  if (!targetUrl || !isSafeWebhookUrl(targetUrl) || typeof fetchImpl !== 'function') {
    return { sent: 0, items: [] };
  }

  const notified = { ...(state.notified || {}) };
  const due = [];
  for (const acc of state.accounts || []) {
    const obsMs = Date.parse(acc.observedAt || '');
    for (const g of acc.groups || []) {
      for (const [wk, label, allow] of [
        ['fiveHour', '5H 限额', cfg.on5h !== false],
        ['weekly', '周限额', cfg.onWeekly !== false],
      ]) {
        if (!allow) continue;
        const b = g?.[wk];
        if (!b || typeof b.remainingPct !== 'number' || b.remainingPct >= 99.9 || !b.resetTime) continue;
        const resetMs = Date.parse(b.resetTime);
        if (!Number.isFinite(resetMs)) continue;
        if (Number.isFinite(obsMs) && resetMs <= obsMs) continue;
        if (resetMs <= nowMs && nowMs - resetMs <= 48 * 3600000) {
          const key = `${acc.id}|${g.id}|${wk}|${b.resetTime}`;
          if (notified[key]) continue;
          due.push({ key, email: acc.email, group: g.label, window: label, recordedPct: b.remainingPct });
        }
      }
    }
  }

  if (due.length === 0) return { sent: 0, items: [] };

  const title = `Antigravity 额度预计恢复（${due.length} 项）`;
  const body = due.map((x) => `${x.email} · ${x.group} ${x.window}（原 ${x.recordedPct}% -> 预计 100%）`).join('\n');
  const req = buildAlertRequest(targetUrl, title, body, due);
  const res = await fetchImpl(req.url, { ...req.init, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`Alert HTTP ${res.status}`);

  const stamp = new Date(nowMs).toISOString();
  for (const item of due) notified[item.key] = stamp;
  const keys = Object.keys(notified);
  if (keys.length > 200) {
    keys.sort((a, b) => String(notified[b]).localeCompare(String(notified[a])));
    for (const drop of keys.slice(200)) delete notified[drop];
  }
  state.notified = notified;
  return { sent: due.length, items: due };
}

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#2563eb"/></linearGradient></defs><rect width="128" height="128" rx="30" fill="url(#g)"/><text x="64" y="79" text-anchor="middle" fill="#fff" font-family="system-ui,-apple-system,sans-serif" font-size="48" font-weight="700">QM</text></svg>`;

const MANIFEST_JSON = JSON.stringify({
  name: 'Antigravity 多号额度看板',
  short_name: '多号额度',
  start_url: '/',
  display: 'standalone',
  background_color: '#090b10',
  theme_color: '#2563eb',
  icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
});

const SW_JS = `self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));self.addEventListener('fetch',e=>e.respondWith(fetch(e.request)));`;

function loginHtml(err = '') {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="theme-color" content="#2563eb"><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg"><title>登录 · 多号额度看板</title><style>
:root{color-scheme:light dark;--bg:#f4f7fc;--card:rgba(255,255,255,.94);--ink:#0f172a;--mut:#64748b;--line:rgba(15,23,42,.12);--acc:#2563eb;--acc-soft:rgba(37,99,235,.12);--shadow:0 24px 60px rgba(15,23,42,.1),0 2px 6px rgba(15,23,42,.04);accent-color:var(--acc)}
@media(prefers-color-scheme:dark){:root{--bg:#080a0f;--card:rgba(17,22,34,.94);--ink:#f8fafc;--mut:#94a3b8;--line:rgba(148,163,184,.18);--acc:#38bdf8;--acc-soft:rgba(56,189,248,.16);--shadow:0 28px 70px rgba(0,0,0,.55)}}
*{box-sizing:border-box}
.visually-hidden:where(:not(:focus-within,:active)){position:absolute!important;clip-path:inset(50%)!important;overflow:hidden!important;width:1px!important;height:1px!important;margin:-1px!important;padding:0!important;border:0!important;white-space:nowrap!important}
body{margin:0;min-block-size:100dvh;display:grid;place-items:center;padding:20px;background:radial-gradient(ellipse 80% 50% at 50% -10%,var(--acc-soft),transparent),var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
main{inline-size:min(100%,380px);padding:32px 28px 26px;border-radius:20px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);backdrop-filter:blur(16px)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:22px}
.mark{inline-size:40px;block-size:40px;border-radius:12px;display:grid;place-items:center;background:linear-gradient(135deg,#0f172a,#2563eb);color:#fff;font-weight:700;font-size:15px;letter-spacing:-.5px;box-shadow:0 8px 20px rgba(37,99,235,.28)}
h1{margin:0;font-size:18px;font-weight:680;letter-spacing:-.2px}p{margin:2px 0 0;font-size:12.5px;color:var(--mut)}
input,button{inline-size:100%;min-block-size:44px;border-radius:11px;font:inherit;transition:border-color .16s ease,filter .16s ease,scale .12s ease}
input{padding:0 13px;border:1px solid var(--line);background:transparent;color:inherit}
input:focus-visible,button:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
button{margin-top:12px;border:0;background:linear-gradient(135deg,#2563eb,#0284c7);color:#fff;font-weight:600;cursor:pointer;box-shadow:0 6px 18px rgba(37,99,235,.25)}
button:hover{filter:brightness(1.06)}
@media(prefers-reduced-motion:no-preference){button:active{scale:.98}}
.err{margin-top:10px;padding:8px 11px;border-radius:9px;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.24);color:#ef4444;font-size:12.5px}
@media(forced-colors:active){main,input,button{border:1px solid CanvasText}}
</style></head><body><main><div class="brand"><div class="mark" aria-hidden="true">QM</div><div><h1>Antigravity 多号额度</h1><p>关机随时查 5H / 周限、Token 与预计恢复</p></div></div><form method="post" action="/login"><label for="pw" class="visually-hidden">看板访问密码</label><input id="pw" type="password" name="password" placeholder="输入看板访问密码" autocomplete="current-password" required autofocus maxlength="128"><button type="submit">进入看板</button>${err ? `<div class="err" role="alert">${err}</div>` : ''}</form></main></body></html>`;
}

const APP_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="light dark"><meta name="theme-color" content="#2563eb"><meta name="apple-mobile-web-app-capable" content="yes"><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon.svg"><link rel="apple-touch-icon" href="/icon.svg"><title>多号额度看板 · Antigravity</title><style>
:root{
  color-scheme:light dark;
  --bg:#f2f5fb;--bg-glow:rgba(37,99,235,.09);--head-bg:rgba(242,245,251,.86);
  --card:#ffffff;--sub:#f7f9fc;--sub-hover:#eef2f8;
  --ink:#0f172a;--ink-2:#334155;--mut:#64748b;--line:rgba(15,23,42,.09);--line-strong:rgba(15,23,42,.17);
  --acc:#2563eb;--acc-soft:rgba(37,99,235,.1);--good:#16a34a;--good-soft:rgba(22,163,74,.1);
  --rec:#059669;--warn:#d97706;--bad:#dc2626;--pin:#d97706;--pin-soft:rgba(245,158,11,.13);
  --grp:#7c3aed;--grp-soft:rgba(124,58,237,.12);--sb-thumb:#94a3b8;--sb-track:transparent;
  --shadow:0 1px 2px rgba(15,23,42,.04),0 10px 26px rgba(15,23,42,.045);
  --shadow-hover:0 4px 14px rgba(15,23,42,.07),0 18px 38px rgba(15,23,42,.08);
  --track:rgba(15,23,42,.08);
  accent-color:var(--acc);
  scrollbar-color:var(--sb-thumb) var(--sb-track);
  scrollbar-width:thin;
}
:root[data-theme="light"]{color-scheme:light}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){
  --bg:#080a0f;--bg-glow:rgba(56,189,248,.12);--head-bg:rgba(8,10,15,.84);
  --card:#111622;--sub:#171d2c;--sub-hover:#1f273a;
  --ink:#f8fafc;--ink-2:#cbd5e1;--mut:#94a3b8;--line:rgba(148,163,184,.15);--line-strong:rgba(148,163,184,.26);
  --acc:#38bdf8;--acc-soft:rgba(56,189,248,.16);--good:#22c55e;--good-soft:rgba(34,197,94,.13);
  --rec:#34d399;--warn:#fbbf24;--bad:#f87171;--pin:#fbbf24;--pin-soft:rgba(251,191,36,.15);
  --grp:#c084fc;--grp-soft:rgba(192,132,252,.15);--sb-thumb:#475569;
  --shadow:0 2px 6px rgba(0,0,0,.35),0 14px 32px rgba(0,0,0,.35);
  --shadow-hover:0 6px 18px rgba(0,0,0,.45),0 20px 44px rgba(0,0,0,.45);
  --track:rgba(148,163,184,.16);
}}
:root[data-theme="dark"]{
  color-scheme:dark;
  --bg:#080a0f;--bg-glow:rgba(56,189,248,.12);--head-bg:rgba(8,10,15,.84);
  --card:#111622;--sub:#171d2c;--sub-hover:#1f273a;
  --ink:#f8fafc;--ink-2:#cbd5e1;--mut:#94a3b8;--line:rgba(148,163,184,.15);--line-strong:rgba(148,163,184,.26);
  --acc:#38bdf8;--acc-soft:rgba(56,189,248,.16);--good:#22c55e;--good-soft:rgba(34,197,94,.13);
  --rec:#34d399;--warn:#fbbf24;--bad:#f87171;--pin:#fbbf24;--pin-soft:rgba(251,191,36,.15);
  --grp:#c084fc;--grp-soft:rgba(192,132,252,.15);--sb-thumb:#475569;
  --shadow:0 2px 6px rgba(0,0,0,.35),0 14px 32px rgba(0,0,0,.35);
  --shadow-hover:0 6px 18px rgba(0,0,0,.45),0 20px 44px rgba(0,0,0,.45);
  --track:rgba(148,163,184,.16);
}
@supports not (scrollbar-color:auto){:root{scrollbar-width:auto}::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{background:var(--sb-thumb);border-radius:999px}}
html{container-type:scroll-state}
*{box-sizing:border-box}
.visually-hidden:where(:not(:focus-within,:active)){position:absolute!important;clip-path:inset(50%)!important;overflow:hidden!important;width:1px!important;height:1px!important;margin:-1px!important;padding:0!important;border:0!important;white-space:nowrap!important}
.skip-link:focus-visible{position:fixed;inset-block-start:10px;inset-inline-start:12px;z-index:100;padding:8px 14px;border-radius:10px;background:var(--acc);color:#fff;font-weight:600;text-decoration:none}
:where(a,button,input,select,summary,[tabindex]):focus-visible{outline:2px solid var(--acc);outline-offset:2px}
body{margin:0;min-block-size:100dvh;background:radial-gradient(ellipse 90% 45% at 50% -12%,var(--bg-glow),transparent 65%),var(--bg);color:var(--ink);font:13.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
.topbar-wrap{position:sticky;inset-block-start:0;z-index:20;background:var(--head-bg);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);border-bottom:1px solid var(--line);transition:transform .22s ease}
@container scroll-state((scrolled:bottom) and (scrollable:top)){.topbar-wrap:not(:focus-within){transform:translateY(-100%)}}
.topbar{max-inline-size:1200px;margin:0 auto;padding:11px 20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px}
.wrap{max-inline-size:1200px;margin:0 auto;padding:18px 20px calc(56px + env(safe-area-inset-bottom))}
.brand{display:flex;align-items:center;gap:11px}
.mark{inline-size:36px;block-size:36px;border-radius:11px;display:grid;place-items:center;background:linear-gradient(135deg,#0f172a,#2563eb);color:#fff;font-weight:700;font-size:13.5px;letter-spacing:-.5px;box-shadow:0 6px 16px rgba(37,99,235,.25)}
h1{margin:0;font-size:17px;font-weight:680;letter-spacing:-.3px}
.sub{font-size:11.5px;color:var(--mut);margin-top:1px;display:flex;align-items:center;gap:6px}
.live-dot{inline-size:7px;block-size:7px;border-radius:50%;background:var(--good);box-shadow:0 0 0 3px var(--good-soft);display:inline-block}
.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.seg{display:inline-flex;padding:3px;border-radius:10px;background:var(--card);border:1px solid var(--line)}
.seg button{border:0;background:transparent;min-block-size:28px;padding:4px 10px;border-radius:7px;font-size:12px;font-weight:500;color:var(--mut);cursor:pointer;transition:background .14s ease,color .14s ease,scale .12s ease}
.seg button:hover{color:var(--ink)}
.seg button.on{background:var(--acc-soft);color:var(--acc);font-weight:600}
.btn,select,input[type="search"]{font:inherit;min-block-size:32px;border-radius:9px;border:1px solid var(--line);background:var(--card);color:var(--ink-2);padding:5px 10px;font-size:12px;transition:border-color .14s ease,color .14s ease,background .14s ease,scale .12s ease}
.btn{font-weight:500;cursor:pointer}.btn:hover{border-color:var(--line-strong);color:var(--ink)}
.btn.on{border-color:var(--acc);background:var(--acc-soft);color:var(--acc)}
@media(prefers-reduced-motion:no-preference){:is(.btn,.mini,.gchip,.seg button):active{scale:.97}}
.kpi-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:14px}
.kpi{position:relative;overflow:clip;padding:13px 15px;border-radius:14px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
.kpi::before{content:"";position:absolute;inset:0 0 auto 0;block-size:2.5px;background:var(--kpi-c,var(--acc));opacity:.75}
.kpi-k{font-size:11.5px;color:var(--mut);display:flex;align-items:center;gap:6px}
.dot{inline-size:7px;block-size:7px;border-radius:50%;display:inline-block}
.kpi-v{font-size:21px;font-weight:720;margin-top:4px;letter-spacing:-.5px;font-variant-numeric:tabular-nums}
.kpi-s{font-size:11.5px;color:var(--mut);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.best{inline-size:100%;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-radius:14px;background:linear-gradient(90deg,var(--good-soft),color-mix(in oklab,var(--acc) 8%,transparent));border:1px solid rgba(34,197,94,.3);margin-bottom:16px;cursor:pointer;font:inherit;color:inherit;text-align:left;transition:border-color .14s ease,transform .14s ease}
@media(prefers-reduced-motion:no-preference){.best:hover{transform:translateY(-1px)}}
.best-l{display:flex;align-items:center;gap:10px;min-inline-size:0}
.best-tag{font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px;background:var(--good);color:#fff;flex-shrink:0}
.best-mail{font-size:14px;font-weight:680;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.best-r{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:var(--rec);font-variant-numeric:tabular-nums}
.filter-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:16px}
.filter-row input[type="search"]{flex:1 1 200px;min-inline-size:0;color:var(--ink)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,355px),1fr));gap:16px;align-items:stretch}
.grid.compact{grid-template-columns:1fr;gap:9px}
.card{container:acc-card / inline-size;display:flex;flex-direction:column;padding:16px;border-radius:16px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);transition:border-color .16s ease,box-shadow .16s ease,transform .16s ease}
@media(prefers-reduced-motion:no-preference){.card:hover{transform:translateY(-2px);box-shadow:var(--shadow-hover);border-color:var(--line-strong)}}
.card.pin{border-color:rgba(245,158,11,.42)}
.card.top1{box-shadow:0 0 0 1px rgba(34,197,94,.28),var(--shadow)}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.head-l{display:flex;align-items:center;gap:7px;min-inline-size:0}
.avatar{inline-size:29px;block-size:29px;border-radius:9px;display:grid;place-items:center;background:var(--acc-soft);color:var(--acc);font-size:12.5px;font-weight:700;flex-shrink:0}
.mail{padding:0;border:0;background:transparent;font:660 14px/1.3 inherit;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;cursor:pointer;text-align:left;min-inline-size:0}
.mail:hover{color:var(--acc)}
.badge{font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--acc-soft);color:var(--acc);flex-shrink:0}
.pin-b{font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:6px;background:var(--pin-soft);color:var(--pin);flex-shrink:0}
.grp-b{font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:6px;background:var(--grp-soft);color:var(--grp);flex-shrink:0}
.top-b{font-size:10.5px;font-weight:650;padding:1px 6px;border-radius:6px;background:var(--good-soft);color:var(--rec);flex-shrink:0}
.hb{font-size:10.5px;font-weight:650;padding:2px 7px;border-radius:999px;flex-shrink:0}
.hb.good{background:var(--good-soft);color:var(--good)}.hb.rec{background:var(--good-soft);color:var(--rec)}.hb.ok{background:var(--acc-soft);color:var(--acc)}.hb.warn{background:var(--pin-soft);color:var(--warn)}.hb.bad{background:rgba(239,68,68,.13);color:var(--bad)}
.grp-chips{display:flex;flex-wrap:wrap;flex-wrap:balance;gap:6px;margin:-6px 0 14px}
.gchip{min-block-size:28px;padding:4px 10px;border-radius:999px;border:1px solid var(--line);background:var(--card);color:var(--mut);font-size:11.5px;cursor:pointer;transition:border-color .14s ease,color .14s ease,background .14s ease}
.gchip:hover{color:var(--ink);border-color:var(--line-strong)}
.gchip.on{border-color:var(--acc);background:var(--acc-soft);color:var(--acc);font-weight:600}
.mini.pin-on{color:var(--pin);border-color:rgba(245,158,11,.45);background:var(--pin-soft)}
.mini.del.arm{color:#fff;background:var(--bad);border-color:var(--bad)}
.note{margin:8px 0 0;padding:6px 10px;border-radius:8px;background:var(--sub);font-size:11.5px;color:var(--ink-2)}
.q-stack{display:flex;flex-direction:column;gap:10px;margin-top:12px;flex:1}
.q-box{padding:11px 12px;border-radius:12px;background:var(--sub);border:1px solid var(--line);display:flex;flex-direction:column;gap:8px}
.fam{display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:650;color:var(--ink)}
.fam-l{display:flex;align-items:center;gap:7px}
.fam-dot{inline-size:7px;block-size:7px;border-radius:50%}
.win{display:flex;flex-direction:column;gap:4px}
.win-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.win-r{display:flex;align-items:baseline;gap:6px;white-space:nowrap}
.k{font-size:11.5px;font-weight:600;color:var(--mut)}
.pct{font-size:14px;font-weight:720;font-variant-numeric:tabular-nums;color:var(--ink)}
.pct.low{color:var(--bad)}.pct.mid{color:var(--warn)}.pct.rec{color:var(--rec)}
.win-eta{font-size:11px;color:var(--mut);font-variant-numeric:tabular-nums}
.win-eta.rec{color:var(--rec);font-weight:600}
.bar{block-size:6px;border-radius:999px;background:var(--track);overflow:clip}
.fill{block-size:100%;border-radius:999px;transition:width .35s cubic-bezier(.22,1,.36,1)}
.tok-box{margin-top:10px;padding:9px 11px;border-radius:11px;background:var(--sub);border:1px solid var(--line)}
.tok-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--mut);margin-bottom:6px;gap:6px}
.tok-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
@container acc-card (inline-size < 320px){.tok-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.tok-cell{display:flex;flex-direction:column;gap:1px;padding-inline-start:6px;border-inline-start:1px solid var(--line)}
.tok-cell:first-child{padding-inline-start:0;border-inline-start:none}
.tok-k{font-size:10.5px;color:var(--mut)}
.tok-v{font-size:12.5px;font-weight:680;color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.tok-v.spd{color:var(--acc)}.tok-v.cache{color:var(--good)}
.tok-empty{font-size:11px;color:var(--mut)}
.meta{margin-top:12px;padding-top:10px;border-top:1px solid var(--line);font-size:11.5px;color:var(--mut);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.acts{display:flex;flex-wrap:wrap;gap:5px}
.mini{min-block-size:26px;padding:3px 8px;font-size:11px;border-radius:7px;border:1px solid var(--line);background:transparent;color:var(--mut);cursor:pointer;transition:border-color .12s ease,color .12s ease,background .12s ease}
.mini:hover{border-color:var(--line-strong);color:var(--ink);background:var(--sub-hover)}
.mini.del:hover{color:var(--bad);border-color:rgba(239,68,68,.4);background:rgba(239,68,68,.08)}
.c-row{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;padding:11px 14px;border-radius:13px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
.c-stats{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:12px;font-variant-numeric:tabular-nums}
.c-pill{padding:3px 8px;border-radius:7px;background:var(--sub);border:1px solid var(--line)}
.up{interpolate-size:allow-keywords;margin-top:18px;padding:14px 18px;border-radius:16px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
.up-head{list-style:none;display:flex;align-items:center;justify-content:space-between;cursor:pointer;font-size:13.5px;font-weight:650;color:var(--ink)}
.up-head-l{display:inline-flex;align-items:center;gap:7px}
.up-head-l::before{content:"▸";display:inline-block;transition:rotate .18s ease}
.up[open]>.up-head .up-head-l::before{rotate:90deg}
.up::details-content{overflow:clip;contain:layout}
.up:not([open])::details-content{block-size:0}
.up[open]::details-content{block-size:auto}
@media(prefers-reduced-motion:no-preference){.up::details-content{transition:block-size .24s ease,content-visibility .24s ease;transition-behavior:allow-discrete}}
.up-list{margin-top:10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,300px),1fr));gap:8px}
.up-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-radius:10px;background:var(--sub);border:1px solid var(--line);font-size:12px}
.up-l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-2)}
.up-r{font-weight:600;color:var(--acc);flex-shrink:0;font-variant-numeric:tabular-nums}
dialog{border:1px solid var(--line-strong);border-radius:16px;background:var(--card);color:var(--ink);padding:20px;inline-size:min(94vw,460px);box-shadow:0 24px 60px rgba(0,0,0,.4);opacity:0;transition-property:opacity,transform,display,overlay;transition-duration:.22s;transition-timing-function:ease-out;transition-behavior:allow-discrete}
dialog.wide{inline-size:min(96vw,680px)}
dialog:modal{overscroll-behavior:contain}
dialog[open]{opacity:1}
@starting-style{dialog[open]{opacity:0}}
@media(prefers-reduced-motion:no-preference){dialog{transform:scale(.95)}dialog[open]{transform:scale(1)}@starting-style{dialog[open]{transform:scale(.95)}}}
@media(prefers-reduced-motion:reduce){dialog{transition-duration:.1s}}
dialog::backdrop{overflow:hidden;overscroll-behavior:contain;background:rgba(0,0,0,0);backdrop-filter:blur(0);transition-property:background-color,backdrop-filter,display,overlay;transition-duration:.22s;transition-timing-function:ease-out;transition-behavior:allow-discrete}
dialog[open]::backdrop{background:rgba(0,0,0,.5);backdrop-filter:blur(4px)}
@starting-style{dialog[open]::backdrop{background:rgba(0,0,0,0);backdrop-filter:blur(0)}}
dialog h1{margin:0 0 4px;font-size:15.5px;font-weight:680}
.d-sub{font-size:12px;color:var(--mut);margin:0 0 14px}
.field{display:block;margin-bottom:11px;font-size:12px;color:var(--ink-2)}
.field input[type="text"],.field input[type="url"]{inline-size:100%;margin-top:5px;min-block-size:36px;padding:8px 10px;border-radius:9px;border:1px solid var(--line-strong);background:var(--sub);color:var(--ink);font:inherit}
.chk-row{display:flex;align-items:center;gap:8px;min-block-size:32px;margin-bottom:6px;font-size:12.5px;cursor:pointer}
.d-acts{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
.btn-pri{background:var(--acc);color:#fff;border-color:var(--acc)}
.chart-wrap{margin-top:10px;padding:12px;border-radius:12px;background:var(--sub);border:1px solid var(--line)}
.chart-wrap svg{inline-size:100%;block-size:auto;display:block}
.toast{position:fixed;inset:auto auto 22px 50%;margin:0;transform:translateX(-50%) translateY(10px);border:1px solid var(--line);padding:8px 16px;border-radius:999px;background:var(--ink);color:var(--card);font-size:12.5px;font-weight:500;opacity:0;pointer-events:none;transition:opacity .18s ease,transform .18s ease,display .18s ease,overlay .18s ease;transition-behavior:allow-discrete;z-index:999}
.toast.show,.toast:popover-open{opacity:1;transform:translateX(-50%) translateY(0)}
@media(pointer:coarse){.btn,.mini,.gchip,.seg button{min-block-size:38px}}
@media(forced-colors:active){.card,.kpi,.q-box,.tok-box,.btn,.mini,.gchip,dialog{border:1px solid CanvasText;box-shadow:none}.btn.on,.gchip.on,.seg button.on{outline:2px solid Highlight}}
@media(max-width:780px){
  .topbar{padding:10px 12px}
  .wrap{padding:14px 12px calc(44px + env(safe-area-inset-bottom))}
  .kpi-row{grid-template-columns:repeat(2,minmax(0,1fr))}
  .grid{grid-template-columns:1fr}
}
</style></head><body>
<a href="#main-content" class="skip-link visually-hidden">跳转到主内容</a>
<div class="topbar-wrap"><header class="topbar">
  <div class="brand">
    <div class="mark" aria-hidden="true">QM</div>
    <div><h1>Antigravity 多号额度</h1><div class="sub"><span class="live-dot" aria-hidden="true"></span><span id="sync">正在载入云端快照…</span></div></div>
  </div>
  <div class="toolbar">
    <div class="seg" role="group" aria-label="模型池筛选"><button id="f-all" class="on" aria-pressed="true">推荐</button><button id="f-gem" aria-pressed="false">Gemini</button><button id="f-cl" aria-pressed="false">Claude / GPT</button></div>
    <button id="b-alert" class="btn" aria-pressed="false">恢复提醒</button>
    <button id="b-view" class="btn" aria-pressed="false">紧凑</button>
    <button id="b-theme" class="btn">主题：自动</button>
    <button id="b-mask" class="btn" aria-pressed="false">隐邮</button>
    <button id="b-exp" class="btn">导出</button>
    <button id="b-ref" class="btn">刷新</button>
    <form method="post" action="/logout" style="margin:0"><button type="submit" class="btn">退出</button></form>
  </div>
</header></div>
<main id="main-content" class="wrap" tabindex="-1">
<section class="kpi-row" aria-label="关键指标总览">
  <div class="kpi" style="--kpi-c:var(--acc)"><div class="kpi-k"><span class="dot" aria-hidden="true" style="background:var(--acc)"></span>已记录账号</div><div id="k-total" class="kpi-v">-</div><div class="kpi-s">切号自动同步入库</div></div>
  <div class="kpi" style="--kpi-c:#0ea5e9"><div class="kpi-k"><span class="dot" aria-hidden="true" style="background:#0ea5e9"></span>累计 Token 用量</div><div id="k-tok" class="kpi-v">-</div><div id="k-tok-s" class="kpi-s">按账号增量去重统计</div></div>
  <div class="kpi" style="--kpi-c:var(--good)"><div class="kpi-k"><span class="dot" aria-hidden="true" style="background:var(--good)"></span>满血可用池</div><div id="k-ready" class="kpi-v">-</div><div id="k-ready-s" class="kpi-s">5H 与周限均 >= 80%</div></div>
  <div class="kpi" style="--kpi-c:var(--warn)"><div class="kpi-k"><span class="dot" aria-hidden="true" style="background:var(--warn)"></span>24h 内恢复</div><div id="k-up" class="kpi-v">-</div><div id="k-up-s" class="kpi-s">等待即将重置池</div></div>
</section>
<button id="best" type="button" class="best" hidden title="点击复制最优账号邮箱"><span class="best-l"><span class="best-tag">首选推荐</span><span id="best-mail" class="best-mail"></span></span><span class="best-r"><span id="best-stat"></span><span class="mini">点击复制</span></span></button>
<div class="filter-row">
  <input id="q-search" type="search" aria-label="搜索账号" placeholder="搜索邮箱、分组、备注或套餐…">
  <select id="q-group" aria-label="按分组筛选"><option value="">全部分组</option></select>
  <select id="q-sort" aria-label="排序方式">
    <option value="usable">按最优可用排序</option>
    <option value="reset">按最快恢复排序</option>
    <option value="tokens">按 Token 消耗排序</option>
    <option value="recent">按最近更新排序</option>
    <option value="email">按邮箱排序</option>
  </select>
</div>
<div id="grp-chips" class="grp-chips" hidden></div>
<div id="grid" class="grid"></div>
<details id="up" class="up" open hidden><summary class="up-head"><span class="up-head-l">24 小时内预计恢复</span><span id="up-cnt" class="badge"></span></summary><div id="up-list" class="up-list"></div></details>
</main>

<dialog id="dlg-edit" closedby="any" aria-labelledby="ed-title">
  <h1 id="ed-title">编辑账号标签</h1><p id="ed-mail" class="d-sub"></p>
  <label class="field">分组标签（如：主力 / 备用 / 团队）<input id="ed-grp" type="text" maxlength="30" placeholder="留空表示未分组" autofocus></label>
  <label class="field">备注说明<input id="ed-note" type="text" maxlength="60" placeholder="例如：主力 Pro 号"></label>
  <label class="chk-row"><input id="ed-pin" type="checkbox"><span>置顶此账号</span></label>
  <div class="d-acts"><button id="ed-cancel" class="btn" type="button">取消</button><button id="ed-save" class="btn btn-pri" type="button">保存</button></div>
</dialog>

<dialog id="dlg-hist" class="wide" closedby="any" aria-labelledby="h-title">
  <div class="row"><div><h1 id="h-title">7 天额度消耗趋势</h1><p id="h-mail" class="d-sub"></p></div>
    <div class="toolbar"><select id="h-fam" aria-label="选择模型池"><option value="g">Gemini</option><option value="c">Claude / GPT</option></select><select id="h-win" aria-label="选择时间窗口"><option value="5">5H 限额</option><option value="w">周限额</option></select></div>
  </div>
  <div id="h-chart" class="chart-wrap"></div>
  <div class="d-acts"><button id="h-close" class="btn" type="button" autofocus>关闭</button></div>
</dialog>

<dialog id="dlg-alert" closedby="any" aria-labelledby="al-title">
  <h1 id="al-title">额度恢复推送提醒</h1>
  <p class="d-sub">支持 Bark（https://api.day.app/你的Key）、Telegram Bot、企业微信、飞书、钉钉或通用 Webhook；配合 Cron 关机也能自动提醒。</p>
  <label class="chk-row"><input id="al-en" type="checkbox"><span>启用自动恢复提醒</span></label>
  <label class="field">推送地址 (URL)<input id="al-url" type="url" placeholder="https://api.day.app/your_key 或 Webhook URL" autofocus></label>
  <label class="chk-row"><input id="al-5h" type="checkbox"><span>5H 限额恢复时推送</span></label>
  <label class="chk-row"><input id="al-wk" type="checkbox"><span>周限额恢复时推送</span></label>
  <div class="d-acts">
    <button id="al-test" class="btn" type="button">发送测试</button>
    <button id="al-cancel" class="btn" type="button">关闭</button>
    <button id="al-save" class="btn btn-pri" type="button">保存设置</button>
  </div>
</dialog>

<div id="toast" class="toast" popover="manual" role="status" aria-live="polite"></div>
<script>
if('serviceWorker'in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
let accounts=[],alertCfg={enabled:false,url:'',on5h:true,onWeekly:true},focus='all',sortMode=localStorage.getItem('agy_c_sort')||'usable',grpFilter='',searchQ='';
let hideMail=localStorage.getItem('agy_c_mask')==='1',compact=localStorage.getItem('agy_c_compact')==='1',theme=localStorage.getItem('agy_c_theme')||'auto',updatedAt=null;
let editAccId=null,histAccId=null,histPoints=[],toastT=null,delArmId=null,delArmAt=0;
const $=id=>document.getElementById(id);
const mk=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e};
const mask=m=>{const i=m.indexOf('@');return i>0?m.slice(0,Math.min(2,i))+'***@'+m.slice(i+1):m};
const fmtTok=n=>{const v=Number(n)||0;if(v>=1e9)return(v/1e9).toFixed(2).replace(/\\.00$/,'')+'B';if(v>=1e6)return(v/1e6).toFixed(2).replace(/\\.00$/,'')+'M';if(v>=1e3)return(v/1e3).toFixed(1).replace(/\\.0$/,'')+'k';return String(Math.round(v));};
const fmtClock=iso=>{if(!iso)return'';const d=new Date(iso),p=x=>String(x).padStart(2,'0'),n=new Date();const same=d.getFullYear()===n.getFullYear()&&d.getMonth()===n.getMonth()&&d.getDate()===n.getDate();return same?p(d.getHours())+':'+p(d.getMinutes()):(d.getMonth()+1)+'/'+d.getDate()+' '+p(d.getHours())+':'+p(d.getMinutes());};
const eta=iso=>{if(!iso)return'';const s=Math.round((Date.parse(iso)-Date.now())/1000);if(s<=0)return'即将重置';const d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60),sec=s%60;return d>0?d+'天 '+h+'时':h>0?h+'时 '+m+'分':m>=5?m+'分钟':m+'分'+String(sec).padStart(2,'0')+'秒'};
const age=iso=>{if(!iso)return'未知';const m=Math.floor((Date.now()-Date.parse(iso))/60000);return m<1?'刚刚更新':m<60?m+' 分钟前':m<1440?Math.floor(m/60)+' 小时前':Math.floor(m/1440)+' 天前'};
function toast(msg){const t=$('toast');t.textContent=msg;if(typeof t.showPopover==='function'){try{t.showPopover();}catch{}}t.className='toast show';clearTimeout(toastT);toastT=setTimeout(()=>{t.className='toast';if(typeof t.hidePopover==='function'){try{t.hidePopover();}catch{}}},2200);}
function copyEmail(mail){if(!mail)return;if(navigator.clipboard?.writeText)navigator.clipboard.writeText(mail).then(()=>toast('已复制 '+mail),()=>toast('复制失败'));else toast(mail);}
function applyTheme(){const r=document.documentElement;if(theme==='light'||theme==='dark')r.dataset.theme=theme;else delete r.dataset.theme;$('b-theme').textContent='主题：'+(theme==='dark'?'深色':theme==='light'?'浅色':'自动');localStorage.setItem('agy_c_theme',theme);}
function derive(b,obs,now){
  if(!b||typeof b.remainingPct!=='number')return{state:'missing',eff:null,rec:null,ms:null};
  const rec=Number(b.remainingPct.toFixed(1)),ms=b.resetTime?Date.parse(b.resetTime):NaN,om=obs?Date.parse(obs):NaN;
  if(!Number.isFinite(ms))return{state:rec>=99.9?'full':'recorded',eff:rec,rec,ms:null};
  if(Number.isFinite(om)&&ms<=om)return{state:'expired',eff:rec,rec,ms};
  if(ms<=now)return{state:'recovered',eff:100,rec,ms};
  return{state:'active',eff:rec,rec,ms};
}
const usable=(g,obs,now)=>{if(!g)return-1;const v=[derive(g.fiveHour,obs,now).eff,derive(g.weekly,obs,now).eff].filter(x=>typeof x==='number');return v.length?Math.min(...v):-1};
const score=(a,now)=>{const g=usable((a.groups||[]).find(x=>x.id==='gemini'),a.observedAt,now),c=usable((a.groups||[]).find(x=>x.id==='claude_gpt'),a.observedAt,now);return focus==='gemini'?g:focus==='claude_gpt'?c:Math.max(g,c)};
const secScore=(a,now)=>{const g=usable((a.groups||[]).find(x=>x.id==='gemini'),a.observedAt,now),c=usable((a.groups||[]).find(x=>x.id==='claude_gpt'),a.observedAt,now);return focus==='gemini'?c:focus==='claude_gpt'?g:Math.min(g,c)};
const healthOf=(a,now)=>{let rec=false;for(const g of a.groups||[]){if(focus!=='all'&&g.id!==focus)continue;for(const wk of['fiveHour','weekly'])if(derive(g[wk],a.observedAt,now).state==='recovered')rec=true;}const s=score(a,now);if(s<0)return null;if(rec&&s>=80)return{l:'已恢复',c:'rec'};if(s>=80)return{l:'满血',c:'good'};if(s>=40)return{l:'充裕',c:'ok'};if(s>=15)return{l:'偏低',c:'warn'};return{l:s<=.1?'耗尽':'告急',c:'bad'};};
const nextResetMs=(a,now)=>{let m=Infinity;for(const g of a.groups||[])for(const wk of['fiveHour','weekly']){const d=derive(g[wk],a.observedAt,now);if(d.state==='active'&&d.rec<99.9&&d.ms>now&&d.ms<m)m=d.ms;}return m;};
async function postJson(path,payload){const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});if(r.status===401){location.replace('/login');return null;}return r.json();}
async function op(payload){const d=await postJson('/api/op',payload);if(d&&d.ok){accounts=d.accounts;updatedAt=d.updatedAt;render();}}

function syncGroupOptions(){
  const sel=$('q-group'),chips=$('grp-chips');
  const gs=[...new Set(accounts.map(a=>a.groupName).filter(Boolean))].sort();
  if(grpFilter&&grpFilter!=='__none'&&!gs.includes(grpFilter))grpFilter='';
  sel.replaceChildren(new Option('全部分组',''),new Option('未分组','__none'),...gs.map(x=>new Option(x,x)));
  sel.value=grpFilter;
  chips.replaceChildren();
  if(!gs.length){chips.hidden=true;return;}
  chips.hidden=false;
  const addC=(v,l)=>{const b=mk('button','gchip'+(grpFilter===v?' on':''),l);b.onclick=()=>{grpFilter=v;render();};chips.append(b);};
  addC('','全部 ('+accounts.length+')');
  for(const g of gs)addC(g,g+' ('+accounts.filter(a=>a.groupName===g).length+')');
  const un=accounts.filter(a=>!a.groupName).length;
  if(un)addC('__none','未分组 ('+un+')');
}

function render(){
  const now=Date.now();
  $('b-mask').className='btn'+(hideMail?' on':'');$('b-mask').setAttribute('aria-pressed',hideMail?'true':'false');
  $('b-view').className='btn'+(compact?' on':'');$('b-view').setAttribute('aria-pressed',compact?'true':'false');
  $('b-alert').className='btn'+(alertCfg?.enabled?' on':'');$('b-alert').setAttribute('aria-pressed',alertCfg?.enabled?'true':'false');
  $('q-sort').value=sortMode;
  syncGroupOptions();
  $('sync').textContent=(updatedAt?'云端更新：'+new Date(updatedAt).toLocaleString('zh-CN',{hour12:false}):'等待电脑同步')+' · 实时倒计时';

  let gemGood=0,clGood=0,ups=[],sumTok=0,sumOut=0,sumCalls=0;
  for(const a of accounts){
    const g=usable((a.groups||[]).find(x=>x.id==='gemini'),a.observedAt,now);
    const c=usable((a.groups||[]).find(x=>x.id==='claude_gpt'),a.observedAt,now);
    if(g>=80)gemGood++;if(c>=80)clGood++;
    if(a.tokenStats){sumTok+=Number(a.tokenStats.totalTokens)||0;sumOut+=Number(a.tokenStats.outputTokens)||0;sumCalls+=Number(a.tokenStats.calls)||0;}
    for(const grp of a.groups||[])for(const[wk,wl]of[['fiveHour','5H'],['weekly','周限']]){
      const d=derive(grp[wk],a.observedAt,now);
      if(d.state==='active'&&d.rec<99.9&&d.ms>now&&d.ms<=now+86400000){
        ups.push({ms:d.ms,l:(hideMail?mask(a.email):a.email)+' · '+grp.label+' '+wl,r:fmtClock(grp[wk].resetTime)+' · '+eta(grp[wk].resetTime)+'后'});
      }
    }
  }
  ups.sort((a,b)=>a.ms-b.ms);
  $('k-total').textContent=accounts.length+' 个';
  $('k-tok').textContent=sumTok>0?fmtTok(sumTok):'待同步';
  $('k-tok-s').textContent=sumCalls>0?'输出 '+fmtTok(sumOut)+' · 共 '+sumCalls+' 次请求':'本机使用后自动增量汇总';
  $('k-ready').textContent='G '+gemGood+' · C '+clGood;
  $('k-ready-s').textContent='Gemini '+gemGood+'/'+accounts.length+' · Claude '+clGood+'/'+accounts.length;
  $('k-up').textContent=ups.length+' 项';
  $('k-up-s').textContent=ups.length?'最近：'+ups[0].r:'未来 24h 无待重置项';

  const topBest=[...accounts].sort((a,b)=>score(b,now)-score(a,now)||secScore(b,now)-secScore(a,now)||(Date.parse(b.observedAt||'')||0)-(Date.parse(a.observedAt||'')||0))[0];
  const bestEl=$('best');
  if(topBest){
    const g=usable((topBest.groups||[]).find(x=>x.id==='gemini'),topBest.observedAt,now),c=usable((topBest.groups||[]).find(x=>x.id==='claude_gpt'),topBest.observedAt,now);
    const p=[];if(g>=0)p.push('Gemini '+Math.round(g)+'%');if(c>=0)p.push('Claude / GPT '+Math.round(c)+'%');
    bestEl.hidden=false;$('best-mail').textContent=hideMail?mask(topBest.email):topBest.email;$('best-stat').textContent=p.join(' · ');
    bestEl.onclick=()=>copyEmail(topBest.email);
  }else bestEl.hidden=true;

  let list=accounts.filter(a=>{
    if(grpFilter==='__none'&&a.groupName)return false;
    if(grpFilter&&grpFilter!=='__none'&&a.groupName!==grpFilter)return false;
    if(searchQ){
      const hay=[a.email,a.groupName,a.note,a.planName].filter(Boolean).join(' ').toLowerCase();
      if(!hay.includes(searchQ.toLowerCase()))return false;
    }
    return true;
  });

  list.sort((a,b)=>{
    const pin=(b.pinned?1:0)-(a.pinned?1:0);
    if(pin)return pin;
    if(sortMode==='reset')return nextResetMs(a,now)-nextResetMs(b,now);
    if(sortMode==='tokens')return(b.tokenStats?.totalTokens||0)-(a.tokenStats?.totalTokens||0);
    if(sortMode==='recent')return(Date.parse(b.observedAt||'')||0)-(Date.parse(a.observedAt||'')||0);
    if(sortMode==='email')return a.email.localeCompare(b.email);
    return score(b,now)-score(a,now)||secScore(b,now)-secScore(a,now)||(Date.parse(b.observedAt||'')||0)-(Date.parse(a.observedAt||'')||0);
  });

  const grid=$('grid');grid.className='grid'+(compact?' compact':'');grid.replaceChildren();
  if(!list.length)grid.append(mk('div','sub',accounts.length?'没有符合筛选条件的账号。':'暂无账号快照，在电脑端插件「云同步」填入本网址与密钥即可自动同步。'));
  for(const a of list){
    const isTop1=Boolean(topBest&&a.id===topBest.id&&accounts.length>1);
    const hb=healthOf(a,now);
    if(compact){
      const row=mk('div','c-row');
      const hl=mk('div','head-l');
      hl.append(mk('div','avatar',(a.email||'?').slice(0,1).toUpperCase()));
      if(isTop1)hl.append(mk('span','top-b','首选'));
      if(a.pinned)hl.append(mk('span','pin-b','顶'));
      if(a.groupName)hl.append(mk('span','grp-b',a.groupName));
      const ml=mk('button','mail',hideMail?mask(a.email):a.email);ml.type='button';ml.title='点击复制邮箱';ml.setAttribute('aria-label','复制邮箱 '+a.email);ml.onclick=()=>copyEmail(a.email);
      hl.append(ml);
      if(hb)hl.append(mk('span','hb '+hb.c,hb.l));
      if(a.planName)hl.append(mk('span','badge',a.planName));
      const st=mk('div','c-stats');
      for(const[fid,lbl]of[['gemini','G'],['claude_gpt','C']]){
        const g=(a.groups||[]).find(x=>x.id===fid);if(!g)continue;
        const f5=derive(g.fiveHour,a.observedAt,now),fw=derive(g.weekly,a.observedAt,now);
        st.append(mk('span','c-pill',lbl+' 5H '+(f5.eff??'-')+'% / 周 '+(fw.eff??'-')+'%'));
      }
      if(a.tokenStats?.totalTokens)st.append(mk('span','c-pill','Tok '+fmtTok(a.tokenStats.totalTokens)));
      const bC=mk('button','mini','复制');bC.type='button';bC.onclick=()=>copyEmail(a.email);
      const bH=mk('button','mini','趋势');bH.type='button';bH.onclick=()=>openHistory(a);
      const bE=mk('button','mini','编辑');bE.type='button';bE.onclick=()=>openEdit(a);
      st.append(bC,bH,bE);row.append(hl,st);grid.append(row);continue;
    }

    const card=mk('article','card'+(a.pinned?' pin':'')+(isTop1?' top1':''));
    const head=mk('div','row');
    const hl=mk('div','head-l');
    hl.append(mk('div','avatar',(a.email||'?').slice(0,1).toUpperCase()));
    if(isTop1)hl.append(mk('span','top-b','首选'));
    if(a.pinned)hl.append(mk('span','pin-b','置顶'));
    if(a.groupName)hl.append(mk('span','grp-b',a.groupName));
    const ml=mk('button','mail',hideMail?mask(a.email):a.email);ml.type='button';ml.title='点击复制邮箱';ml.setAttribute('aria-label','复制邮箱 '+a.email);ml.onclick=()=>copyEmail(a.email);
    hl.append(ml);head.append(hl);
    const hr=mk('div','acts');
    if(hb)hr.append(mk('span','hb '+hb.c,hb.l));
    if(a.planName)hr.append(mk('span','badge',a.planName));
    head.append(hr);
    card.append(head);
    if(a.note)card.append(mk('div','note','备注：'+a.note));

    const qStack=mk('div','q-stack');
    for(const[fid,dotColor]of[['gemini','#38bdf8'],['claude_gpt','#a855f7']]){
      const g=(a.groups||[]).find(x=>x.id===fid);if(!g)continue;
      const box=mk('div','q-box');
      const fh=mk('div','fam');const fl=mk('div','fam-l');const fdot=mk('span','fam-dot');fdot.style.background=dotColor;
      fl.append(fdot,mk('span','',g.label));
      const uVal=usable(g,a.observedAt,now);
      fh.append(fl,mk('span','k',uVal>=0?'可用 '+Math.round(uVal)+'%':''));box.append(fh);
      for(const[wk,wl]of[['fiveHour','5H 限额'],['weekly','周限额']]){
        const d=derive(g[wk],a.observedAt,now);if(d.state==='missing')continue;
        const w=mk('div','win'),top=mk('div','win-top'),wr=mk('div','win-r');
        const pCls='pct'+(d.state==='recovered'?' rec':d.eff<=15?' low':d.eff<=40?' mid':'');
        let etaTxt='满额可用',eCls='win-eta';
        if(d.state==='recovered'){etaTxt='预计已恢复 (原 '+d.rec+'%)';eCls='win-eta rec';}
        else if((d.eff??0)>=99.9){etaTxt='满额可用';}
        else if(d.state==='active'&&g[wk].resetTime)etaTxt=fmtClock(g[wk].resetTime)+' ('+eta(g[wk].resetTime)+'后)';
        else if(d.state==='expired')etaTxt='已过重置';
        else if(d.state==='recorded')etaTxt='无重置时间';
        wr.append(mk('span',pCls,(d.eff??0)+'%'),mk('span',eCls,'· '+etaTxt));
        top.append(mk('span','k',wl),wr);w.append(top);
        const bar=mk('div','bar'),fill=mk('div','fill');
        fill.style.width=Math.max(0,Math.min(100,d.eff??0))+'%';
        fill.style.background=d.state==='recovered'?'linear-gradient(90deg,#10b981,#34d399)':d.eff<=15?'var(--bad)':d.eff<=40?'var(--warn)':'linear-gradient(90deg,#16a34a,#22c55e)';
        bar.append(fill);w.append(bar);box.append(w);
      }
      qStack.append(box);
    }
    card.append(qStack);

    const ts=a.tokenStats,tokBox=mk('div','tok-box'),th=mk('div','tok-head');
    th.append(mk('span','','Token 用量'+(ts?.calls?'（'+ts.calls+' 次请求）':'')),mk('span','',ts?.lastModel||''));
    tokBox.append(th);
    if(ts&&ts.totalTokens>0){
      const tg=mk('div','tok-grid');
      const addT=(k,v,c)=>{const cell=mk('div','tok-cell');cell.append(mk('span','tok-k',k),mk('span','tok-v'+(c?' '+c:''),v));tg.append(cell);};
      addT('总计',fmtTok(ts.totalTokens),'');addT('输出',fmtTok(ts.outputTokens),'');
      addT('缓存命中',ts.avgCacheHitRate!=null?ts.avgCacheHitRate+'%':'--','cache');
      addT('均速',ts.avgTokPerSec!=null?ts.avgTokPerSec+' t/s':'--','spd');
      tokBox.append(tg);
    }else tokBox.append(mk('div','tok-empty','切到此号对话后自动增量记录 Token 与速度'));
    card.append(tokBox);

    const meta=mk('footer','meta');meta.append(mk('span','',age(a.observedAt)));
    const acts=mk('div','acts');
    const bCp=mk('button','mini','复制');bCp.type='button';bCp.setAttribute('aria-label','复制 '+a.email);bCp.onclick=()=>copyEmail(a.email);
    const bPn=mk('button','mini'+(a.pinned?' pin-on':''),a.pinned?'已置顶':'置顶');bPn.type='button';bPn.setAttribute('aria-pressed',a.pinned?'true':'false');bPn.setAttribute('aria-label',(a.pinned?'取消置顶 ':'置顶 ')+a.email);bPn.onclick=()=>op({op:'pin',id:a.id,value:!a.pinned});
    const bHi=mk('button','mini','趋势');bHi.type='button';bHi.setAttribute('aria-label','查看 7 天趋势 '+a.email);bHi.onclick=()=>openHistory(a);
    const bEd=mk('button','mini','编辑');bEd.type='button';bEd.setAttribute('aria-label','编辑 '+a.email);bEd.onclick=()=>openEdit(a);
    const armed=delArmId===a.id&&Date.now()-delArmAt<3500;
    const bDl=mk('button','mini del'+(armed?' arm':''),armed?'确认删?':'删');bDl.type='button';bDl.setAttribute('aria-label','删除 '+a.email);
    bDl.onclick=()=>{if(delArmId===a.id&&Date.now()-delArmAt<3500){delArmId=null;op({op:'delete',id:a.id});toast('已删除账号记录');}else{delArmId=a.id;delArmAt=Date.now();render();}};
    acts.append(bCp,bPn,bHi,bEd,bDl);meta.append(acts);card.append(meta);grid.append(card);
  }
  const upEl=$('up'),ul=$('up-list');ul.replaceChildren();upEl.hidden=!ups.length;$('up-cnt').textContent=ups.length+' 项';
  for(const u of ups.slice(0,12)){const r=mk('div','up-item');r.append(mk('span','up-l',u.l),mk('span','up-r',u.r));ul.append(r);}
}

function openEdit(a){
  editAccId=a.id;$('ed-mail').textContent=a.email;$('ed-grp').value=a.groupName||'';$('ed-note').value=a.note||'';$('ed-pin').checked=!!a.pinned;
  $('dlg-edit').showModal();
}
$('ed-cancel').onclick=()=>$('dlg-edit').close();
$('ed-save').onclick=async()=>{
  if(!editAccId)return;
  await op({op:'meta',id:editAccId,groupName:$('ed-grp').value,note:$('ed-note').value,pinned:$('ed-pin').checked});
  $('dlg-edit').close();toast('已保存账号标签');
};
for(const id of['ed-grp','ed-note'])$(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('ed-save').click();}});

async function openHistory(a){
  histAccId=a.id;$('h-mail').textContent=hideMail?mask(a.email):a.email;
  $('h-chart').replaceChildren(mk('div','sub','正在读取 7 天趋势…'));
  $('dlg-hist').showModal();
  const r=await fetch('/api/history?id='+encodeURIComponent(a.id),{cache:'no-store'});
  if(r.status===401)return location.replace('/login');
  const d=await r.json();histPoints=Array.isArray(d?.points)?d.points:[];drawChart();
}
function drawChart(){
  const box=$('h-chart');box.replaceChildren();
  const key=$('h-fam').value+$('h-win').value;
  const pts=histPoints.filter(p=>typeof p[key]==='number').map(p=>({t:Date.parse(p.h+':00:00Z'),h:p.h,v:p[key]}));
  if(!pts.length){box.append(mk('div','sub','该维度暂无 7 天历史记录，随日常同步按小时自动积累。'));return;}
  const W=620,H=220,L=40,R=16,T=14,B=28,now=Date.now(),start=now-7*86400000;
  const ns='http://www.w3.org/2000/svg';
  const sEl=(tag,attrs,txt)=>{const e=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(txt!=null)e.textContent=txt;return e;};
  const x=t=>L+Math.max(0,Math.min(1,(t-start)/(now-start)))*(W-L-R);
  const y=v=>T+(1-v/100)*(H-T-B);
  const svg=sEl('svg',{viewBox:'0 0 '+W+' '+H,role:'img','aria-label':'7 天额度变化折线图'});
  svg.append(sEl('title',{},'7 天额度变化趋势，最新 '+pts[pts.length-1].v+'%'));
  for(const f of[0,25,50,75,100]){
    svg.append(sEl('line',{x1:L,x2:W-R,y1:y(f),y2:y(f),stroke:'currentColor','stroke-opacity':'.12'}));
    svg.append(sEl('text',{x:L-6,y:y(f)+4,'text-anchor':'end',fill:'currentColor',opacity:'.55','font-size':'10'},f+'%'));
  }
  for(let i=0;i<=4;i++){
    const t=start+i*(now-start)/4;
    svg.append(sEl('text',{x:x(t),y:H-8,'text-anchor':i===0?'start':i===4?'end':'middle',fill:'currentColor',opacity:'.55','font-size':'10'},new Date(t).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})));
  }
  if(pts.length>=2){
    const dLine=pts.map((p,i)=>(i===0?'M':'L')+x(p.t).toFixed(1)+' '+y(p.v).toFixed(1)).join(' ');
    const dArea=dLine+' L'+x(pts[pts.length-1].t).toFixed(1)+' '+(H-B)+' L'+x(pts[0].t).toFixed(1)+' '+(H-B)+' Z';
    svg.append(sEl('path',{d:dArea,fill:'#38bdf8','fill-opacity':'.14'}));
    svg.append(sEl('path',{d:dLine,fill:'none',stroke:'#38bdf8','stroke-width':'2.2'}));
  }
  for(const p of pts){
    const c=sEl('circle',{cx:x(p.t).toFixed(1),cy:y(p.v).toFixed(1),r:'3.2',fill:'#38bdf8'});
    c.append(sEl('title',{},new Date(p.t).toLocaleString('zh-CN',{hour12:false})+' · '+p.v+'%'));
    svg.append(c);
  }
  box.append(svg,mk('div','sub','共 '+pts.length+' 个小时采样点 · 最新 '+pts[pts.length-1].v+'%'));
}
$('h-fam').onchange=drawChart;$('h-win').onchange=drawChart;$('h-close').onclick=()=>$('dlg-hist').close();

$('b-alert').onclick=()=>{
  $('al-en').checked=!!alertCfg.enabled;$('al-url').value=alertCfg.url||'';$('al-5h').checked=alertCfg.on5h!==false;$('al-wk').checked=alertCfg.onWeekly!==false;
  $('dlg-alert').showModal();
};
$('al-cancel').onclick=()=>$('dlg-alert').close();
$('al-save').onclick=async()=>{
  const d=await postJson('/api/alert',{enabled:$('al-en').checked,url:$('al-url').value,on5h:$('al-5h').checked,onWeekly:$('al-wk').checked});
  if(d&&d.ok){alertCfg=d.alert;$('dlg-alert').close();render();toast('提醒配置已保存');}else toast(d?.error||'保存失败');
};
$('al-test').onclick=async()=>{
  const d=await postJson('/api/alert/test',{url:$('al-url').value});
  toast(d&&d.ok?'测试推送已发送，请查收通知':'发送失败：'+(d?.error||'请检查地址'));
};

$('b-exp').onclick=()=>{
  const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),accounts},null,2)],{type:'application/json'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='agy-quota-backup-'+new Date().toISOString().slice(0,10)+'.json';
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);toast('已导出 JSON 备份');
};

async function load(){
  const r=await fetch('/api/ledger',{cache:'no-store'});if(r.status===401)return location.replace('/login');
  const d=await r.json();if(d.ok){accounts=d.accounts||[];updatedAt=d.updatedAt;if(d.alert)alertCfg=d.alert;render();}
}
for(const[id,k]of[['f-all','all'],['f-gem','gemini'],['f-cl','claude_gpt']])$(id).onclick=()=>{focus=k;for(const x of['f-all','f-gem','f-cl']){$(x).className=x===id?'on':'';$(x).setAttribute('aria-pressed',x===id?'true':'false');}render();};
if(!('closedBy'in HTMLDialogElement.prototype)){
  const outside=(e,d)=>{const r=d.getBoundingClientRect();return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;};
  for(const d of document.querySelectorAll('dialog[closedby="any"]')){
    let downOut=false;
    d.addEventListener('pointerdown',e=>{downOut=outside(e,d);});
    d.addEventListener('pointerup',e=>{if(downOut&&outside(e,d))d.close();});
  }
}
$('q-search').oninput=e=>{searchQ=e.target.value.trim();render();};
$('q-group').onchange=e=>{grpFilter=e.target.value;render();};
$('q-sort').onchange=e=>{sortMode=e.target.value;localStorage.setItem('agy_c_sort',sortMode);render();};
$('b-view').onclick=()=>{compact=!compact;localStorage.setItem('agy_c_compact',compact?'1':'0');render();};
$('b-theme').onclick=()=>{theme=theme==='auto'?'dark':theme==='dark'?'light':'auto';applyTheme();};
$('b-mask').onclick=()=>{hideMail=!hideMail;localStorage.setItem('agy_c_mask',hideMail?'1':'0');render();};
$('b-ref').onclick=load;
applyTheme();load();
setInterval(()=>{if(!document.hidden&&!document.querySelector('dialog[open]'))load();},60000);
setInterval(()=>{
  if(document.hidden||!accounts.length||document.querySelector('dialog[open]'))return;
  if(delArmId&&Date.now()-delArmAt<3500)return;
  if($('grid')?.contains(document.activeElement))return;
  render();
},15000);
</script></body></html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (request.method === 'GET') {
      if (p === '/manifest.webmanifest') return resp(MANIFEST_JSON, 200, { 'Content-Type': 'application/manifest+json; charset=utf-8' });
      if (p === '/icon.svg') return resp(ICON_SVG, 200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'public, max-age=86400' });
      if (p === '/sw.js') return resp(SW_JS, 200, { 'Content-Type': 'text/javascript; charset=utf-8' });
    }

    if (!env.SYNC_TOKEN || env.SYNC_TOKEN.length < 16 || !env.VIEW_PASSWORD || env.VIEW_PASSWORD.length < 8) {
      return resp('请先在 Cloudflare Worker「设置 -> 变量和机密」中配置 SYNC_TOKEN（>=16位）与 VIEW_PASSWORD（>=8位），然后重新部署。', 503, { 'Content-Type': 'text/plain; charset=utf-8' });
    }
    if (!env.DB && !env.LEDGER_KV) {
      return resp('请先在 Cloudflare Worker「设置 -> 绑定」中添加 D1 数据库（变量名 DB）或 KV 命名空间（变量名 LEDGER_KV），然后重新部署。', 503, { 'Content-Type': 'text/plain; charset=utf-8' });
    }

    if (p === '/api/sync') {
      if (request.method !== 'POST') return resp('Method Not Allowed', 405);
      if (!(await eqSecret(request.headers.get('authorization') || '', `Bearer ${env.SYNC_TOKEN}`))) {
        return json({ ok: false, error: 'unauthorized' }, 401);
      }
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid json' }, 400); }
      const cur = await readState(env);
      const merged = mergeLedgerStates(
        cur,
        Array.isArray(body?.accounts) ? body.accounts : [],
        body?.deleted || {},
        Number(body?.schemaVersion) || 1,
      );
      await dispatchRecoveryAlerts(merged, env).catch(() => {});
      await writeState(env, merged);
      return json({ ok: true, accounts: merged.accounts, deleted: merged.deleted, updatedAt: new Date().toISOString() });
    }

    if (p === '/login') {
      if (request.method === 'GET') {
        if (await hasAuthCookie(request, env.VIEW_PASSWORD, env.SYNC_TOKEN)) return resp(null, 303, { Location: '/' });
        return resp(loginHtml(), 200, { 'Content-Type': 'text/html; charset=utf-8' });
      }
      if (request.method !== 'POST') return resp('Method Not Allowed', 405);
      const form = new URLSearchParams(await request.text());
      if (!(await eqSecret(form.get('password') || '', env.VIEW_PASSWORD))) {
        return resp(loginHtml('密码错误，请重试。'), 401, { 'Content-Type': 'text/html; charset=utf-8' });
      }
      return resp(null, 303, { Location: '/', 'Set-Cookie': await issueCookie(env.VIEW_PASSWORD, env.SYNC_TOKEN) });
    }

    if (p === '/logout' && request.method === 'POST') {
      return resp(null, 303, { Location: '/login', 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax` });
    }

    if (!(await hasAuthCookie(request, env.VIEW_PASSWORD, env.SYNC_TOKEN))) {
      return p === '/' && request.method === 'GET' ? resp(null, 303, { Location: '/login' }) : json({ ok: false, error: 'unauthorized' }, 401);
    }

    if (p === '/api/ledger' && request.method === 'GET') {
      const state = await readState(env);
      return json({ ok: true, accounts: state.accounts, alert: state.alert, updatedAt: state.updatedAt });
    }

    if (p === '/api/history' && request.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      const state = await readState(env);
      return json({ ok: true, points: state.history?.[id] || [] });
    }

    if (p === '/api/alert' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid json' }, 400); }
      const urlStr = String(body?.url || '').trim();
      if (urlStr && !isSafeWebhookUrl(urlStr)) return json({ ok: false, error: '推送地址必须是公网可访问的 http:// 或 https:// URL' }, 400);
      if (Boolean(body?.enabled) && !urlStr && !env.ALERT_WEBHOOK_URL) {
        return json({ ok: false, error: '启用提醒前请先填写推送地址' }, 400);
      }
      const state = await readState(env);
      state.alert = { enabled: Boolean(body?.enabled), url: urlStr.slice(0, 512), on5h: body?.on5h !== false, onWeekly: body?.onWeekly !== false };
      await writeState(env, state);
      return json({ ok: true, alert: state.alert });
    }

    if (p === '/api/alert/test' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid json' }, 400); }
      const state = await readState(env);
      const targetUrl = String(body?.url || state.alert?.url || env.ALERT_WEBHOOK_URL || '').trim();
      if (!isSafeWebhookUrl(targetUrl)) return json({ ok: false, error: '请填写有效的公网 http:// 或 https:// 推送 URL' }, 400);
      try {
        const req = buildAlertRequest(targetUrl, 'Antigravity 额度提醒测试', '推送通道已联通，账号 5H 或周限额恢复时将自动通知。');
        const r = await fetch(req.url, { ...req.init, signal: AbortSignal.timeout(6000) });
        if (!r.ok) return json({ ok: false, error: `HTTP ${r.status}` }, 502);
        return json({ ok: true });
      } catch (err) {
        return json({ ok: false, error: err?.message || '请求失败' }, 502);
      }
    }

    if (p === '/api/op' && request.method === 'POST') {
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: 'invalid json' }, 400); }
      const state = await readState(env);
      const idx = state.accounts.findIndex((a) => a.id === body?.id);
      const nowIso = new Date().toISOString();
      if (idx >= 0) {
        if (body.op === 'pin') {
          state.accounts[idx].pinned = Boolean(body.value);
          state.accounts[idx].metaUpdatedAt = nowIso;
        } else if (body.op === 'note') {
          state.accounts[idx].note = String(body.value || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60);
          state.accounts[idx].metaUpdatedAt = nowIso;
        } else if (body.op === 'meta') {
          state.accounts[idx].pinned = Boolean(body.pinned);
          state.accounts[idx].groupName = String(body.groupName || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 30);
          state.accounts[idx].note = String(body.note || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60);
          state.accounts[idx].metaUpdatedAt = nowIso;
        } else if (body.op === 'delete') {
          state.accounts.splice(idx, 1);
          state.deleted = { ...(state.deleted || {}), [body.id]: nowIso };
          if (state.history) delete state.history[body.id];
        }
        await writeState(env, state);
      }
      return json({ ok: true, accounts: state.accounts, updatedAt: nowIso });
    }

    if (p === '/' && request.method === 'GET') {
      return resp(APP_HTML, 200, { 'Content-Type': 'text/html; charset=utf-8' });
    }

    return resp('Not Found', 404);
  },

  async scheduled(_event, env) {
    if (!env.SYNC_TOKEN || !env.VIEW_PASSWORD) return;
    const state = await readState(env);
    const res = await dispatchRecoveryAlerts(state, env);
    if (res.sent > 0) await writeState(env, state);
  },
};
