// agy-zh-prism Cloud v0.5.0 — 极简多号额度云端看板（单文件 Cloudflare Worker，支持 D1 或 KV）
// 环境变量：SYNC_TOKEN (32-128位) · VIEW_PASSWORD (8-128位) · 绑定 DB (D1) 或 LEDGER_KV (KV)

const COOKIE = '__Host-agy_qm';
const TTL_SEC = 7 * 86400;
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
  const ax = new Uint8Array(x);
  const ay = new Uint8Array(y);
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
  const val = raw.slice(COOKIE.length + 1);
  const parts = val.split('.');
  if (parts.length !== 3) return false;
  const exp = Number(parts[0]);
  if (!Number.isSafeInteger(exp) || exp <= Math.floor(Date.now() / 1000)) return false;
  const expect = await sign(secret, `v1:${pw}:${parts[0]}.${parts[1]}`);
  return eqSecret(parts[2], expect);
}

// 统一存储层：自动兼容已有 D1 (env.DB) 或 KV (env.LEDGER_KV)
async function readState(env) {
  const empty = { version: 1, accounts: [], deleted: {}, updatedAt: null };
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
    sessions: Math.max(1, Math.round(num(raw.sessions))),
    calls,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    totalTokens,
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
    note: typeof a.note === 'string' ? a.note.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 60) : '',
    groups,
    tokenStats: cleanTokenStats(a.tokenStats),
  };
}

export function mergeLedgerStates(remote, incomingAccounts = []) {
  const deleted = { ...(remote.deleted || {}) };
  const map = new Map();
  for (const a of remote.accounts || []) map.set(a.id, a);

  for (const raw of incomingAccounts) {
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
    const mergedTokenStats =
      inc.tokenStats && cur.tokenStats
        ? inc.tokenStats.totalTokens >= cur.tokenStats.totalTokens || useIncQuota
          ? inc.tokenStats
          : cur.tokenStats
        : inc.tokenStats || cur.tokenStats || null;
    map.set(inc.id, {
      ...(useIncQuota ? inc : cur),
      pinned: useIncMeta ? inc.pinned : cur.pinned,
      note: useIncMeta ? inc.note : cur.note,
      metaUpdatedAt: useIncMeta ? inc.metaUpdatedAt : cur.metaUpdatedAt,
      tokenStats: mergedTokenStats,
    });
  }

  return { version: 1, accounts: [...map.values()].slice(0, 128), deleted };
}

function loginHtml(err = '') {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>登录 · 多号额度看板</title><style>
:root{color-scheme:light dark;--bg:#f5f7fb;--card:rgba(255,255,255,.92);--ink:#0f172a;--mut:#64748b;--line:rgba(15,23,42,.1);--acc:#2563eb;--acc-soft:rgba(37,99,235,.12);--shadow:0 24px 60px rgba(15,23,42,.1),0 2px 6px rgba(15,23,42,.04)}
@media(prefers-color-scheme:dark){:root{--bg:#090b10;--card:rgba(18,22,32,.9);--ink:#f8fafc;--mut:#94a3b8;--line:rgba(148,163,184,.16);--acc:#38bdf8;--acc-soft:rgba(56,189,248,.16);--shadow:0 28px 70px rgba(0,0,0,.55)}}
*{box-sizing:border-box}body{margin:0;min-height:100dvh;display:grid;place-items:center;padding:20px;background:radial-gradient(ellipse 80% 50% at 50% -10%,var(--acc-soft),transparent),var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(100%,380px);padding:32px 28px 26px;border-radius:20px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);backdrop-filter:blur(16px)}
.brand{display:flex;align-items:center;gap:12px;margin-bottom:22px}
.mark{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;background:linear-gradient(135deg,#0f172a,#2563eb);color:#fff;font-weight:700;font-size:15px;letter-spacing:-.5px;box-shadow:0 8px 20px rgba(37,99,235,.28)}
h1{margin:0;font-size:18px;font-weight:650;letter-spacing:-.2px}p{margin:2px 0 0;font-size:12.5px;color:var(--mut)}
input,button{width:100%;height:42px;border-radius:11px;font:inherit;transition:all .16s ease}
input{padding:0 13px;border:1px solid var(--line);background:transparent;color:inherit}
input:focus{outline:none;border-color:var(--acc);box-shadow:0 0 0 3px var(--acc-soft)}
button{margin-top:12px;border:0;background:linear-gradient(135deg,#2563eb,#0284c7);color:#fff;font-weight:600;cursor:pointer;box-shadow:0 6px 18px rgba(37,99,235,.25)}
button:hover{filter:brightness(1.06);transform:translateY(-1px)}
.err{margin-top:10px;padding:8px 11px;border-radius:9px;background:rgba(239,68,68,.1);border:1px solid rgba(239,68,68,.24);color:#ef4444;font-size:12.5px}
</style></head><body><main><div class="brand"><div class="mark">QM</div><div><h1>Antigravity 多号额度</h1><p>关机随时查 5H / 周限与预计恢复</p></div></div><form method="post" action="/login"><input type="password" name="password" placeholder="输入看板访问密码" required autofocus maxlength="128"><button type="submit">进入看板</button>${err ? `<div class="err">${err}</div>` : ''}</form></main></body></html>`;
}

const APP_HTML = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>多号额度看板 · Antigravity</title><style>
:root{
  color-scheme:light dark;
  --bg:#f3f6fb;--bg-glow:rgba(37,99,235,.09);--card:#ffffff;--sub:#f8fafc;--sub-hover:#f1f5f9;
  --ink:#0f172a;--ink-2:#334155;--mut:#64748b;--line:rgba(15,23,42,.08);--line-strong:rgba(15,23,42,.15);
  --acc:#2563eb;--acc-soft:rgba(37,99,235,.1);--good:#16a34a;--good-soft:rgba(22,163,74,.1);
  --rec:#059669;--warn:#d97706;--bad:#dc2626;--pin:#d97706;--pin-soft:rgba(245,158,11,.13);
  --shadow:0 1px 2px rgba(15,23,42,.04),0 10px 28px rgba(15,23,42,.05);
  --shadow-hover:0 4px 12px rgba(15,23,42,.06),0 16px 36px rgba(15,23,42,.08);
  --track:rgba(15,23,42,.08);
}
@media(prefers-color-scheme:dark){:root:not([data-theme="light"]){
  --bg:#090b10;--bg-glow:rgba(56,189,248,.11);--card:#121621;--sub:#181e2c;--sub-hover:#1e2638;
  --ink:#f8fafc;--ink-2:#cbd5e1;--mut:#94a3b8;--line:rgba(148,163,184,.14);--line-strong:rgba(148,163,184,.24);
  --acc:#38bdf8;--acc-soft:rgba(56,189,248,.16);--good:#22c55e;--good-soft:rgba(34,197,94,.13);
  --rec:#34d399;--warn:#fbbf24;--bad:#f87171;--pin:#fbbf24;--pin-soft:rgba(251,191,36,.15);
  --shadow:0 2px 6px rgba(0,0,0,.35),0 14px 32px rgba(0,0,0,.35);
  --shadow-hover:0 6px 18px rgba(0,0,0,.45),0 20px 44px rgba(0,0,0,.45);
  --track:rgba(148,163,184,.16);
}}
:root[data-theme="dark"]{
  color-scheme:dark;
  --bg:#090b10;--bg-glow:rgba(56,189,248,.11);--card:#121621;--sub:#181e2c;--sub-hover:#1e2638;
  --ink:#f8fafc;--ink-2:#cbd5e1;--mut:#94a3b8;--line:rgba(148,163,184,.14);--line-strong:rgba(148,163,184,.24);
  --acc:#38bdf8;--acc-soft:rgba(56,189,248,.16);--good:#22c55e;--good-soft:rgba(34,197,94,.13);
  --rec:#34d399;--warn:#fbbf24;--bad:#f87171;--pin:#fbbf24;--pin-soft:rgba(251,191,36,.15);
  --shadow:0 2px 6px rgba(0,0,0,.35),0 14px 32px rgba(0,0,0,.35);
  --shadow-hover:0 6px 18px rgba(0,0,0,.45),0 20px 44px rgba(0,0,0,.45);
  --track:rgba(148,163,184,.16);
}
*{box-sizing:border-box}
body{margin:0;min-height:100dvh;background:radial-gradient(ellipse 90% 45% at 50% -12%,var(--bg-glow),transparent 65%),var(--bg);color:var(--ink);font:13.5px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:1160px;margin:0 auto;padding:24px 20px 56px}
header{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;margin-bottom:18px}
.brand{display:flex;align-items:center;gap:12px}
.mark{width:38px;height:38px;border-radius:11px;display:grid;place-items:center;background:linear-gradient(135deg,#0f172a,#2563eb);color:#fff;font-weight:700;font-size:14px;letter-spacing:-.5px;box-shadow:0 6px 16px rgba(37,99,235,.25)}
h1{margin:0;font-size:18px;font-weight:680;letter-spacing:-.3px}
.sub{font-size:12px;color:var(--mut);margin-top:1px}
.toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.seg{display:inline-flex;padding:3px;border-radius:10px;background:var(--card);border:1px solid var(--line);box-shadow:0 1px 2px rgba(0,0,0,.03)}
.seg button{border:0;background:transparent;padding:5px 11px;border-radius:7px;font-size:12px;font-weight:500;color:var(--mut);cursor:pointer;transition:all .14s ease}
.seg button:hover{color:var(--ink)}
.seg button.on{background:var(--acc-soft);color:var(--acc);font-weight:600}
.btn{font:inherit;border-radius:9px;border:1px solid var(--line);background:var(--card);color:var(--ink-2);padding:6px 11px;font-size:12px;font-weight:500;cursor:pointer;transition:all .14s ease}
.btn:hover{border-color:var(--line-strong);color:var(--ink);transform:translateY(-1px)}
.btn.on{border-color:var(--acc);background:var(--acc-soft);color:var(--acc)}
.kpi-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin-bottom:16px}
.kpi{padding:12px 15px;border-radius:14px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
.kpi-k{font-size:11.5px;color:var(--mut);display:flex;align-items:center;gap:6px}
.dot{width:7px;height:7px;border-radius:50%;display:inline-block}
.kpi-v{font-size:20px;font-weight:700;margin-top:4px;letter-spacing:-.4px;font-variant-numeric:tabular-nums}
.kpi-s{font-size:11.5px;color:var(--mut);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.best{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:12px 16px;border-radius:14px;background:var(--good-soft);border:1px solid rgba(34,197,94,.26);margin-bottom:18px}
.best-l{display:flex;align-items:center;gap:10px;min-width:0}
.best-tag{font-size:11px;font-weight:650;padding:2px 8px;border-radius:999px;background:var(--good);color:#fff;flex-shrink:0}
.best-mail{font-size:13.5px;font-weight:650;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.best-r{font-size:12px;font-weight:600;color:var(--rec);font-variant-numeric:tabular-nums}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(345px,1fr));gap:16px;align-items:stretch}
.card{display:flex;flex-direction:column;padding:16px;border-radius:16px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow);transition:transform .16s ease,box-shadow .16s ease,border-color .16s ease}
.card:hover{transform:translateY(-2px);box-shadow:var(--shadow-hover);border-color:var(--line-strong)}
.card.pin{border-color:rgba(245,158,11,.42)}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px}
.head-l{display:flex;align-items:center;gap:7px;min-width:0}
.avatar{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;background:var(--acc-soft);color:var(--acc);font-size:12px;font-weight:700;flex-shrink:0}
.mail{font-weight:650;font-size:14px;color:var(--ink);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.badge{font-size:11px;font-weight:600;padding:2px 8px;border-radius:999px;background:var(--acc-soft);color:var(--acc);flex-shrink:0}
.pin-b{font-size:10.5px;font-weight:600;padding:1px 6px;border-radius:6px;background:var(--pin-soft);color:var(--pin);flex-shrink:0}
.note{margin:8px 0 0;padding:5px 9px;border-radius:8px;background:var(--sub);font-size:11.5px;color:var(--ink-2)}
.q-stack{display:flex;flex-direction:column;gap:10px;margin-top:12px;flex:1}
.q-box{padding:11px 12px;border-radius:12px;background:var(--sub);border:1px solid var(--line);display:flex;flex-direction:column;gap:8px}
.fam{display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:650;color:var(--ink)}
.fam-l{display:flex;align-items:center;gap:7px}
.fam-dot{width:7px;height:7px;border-radius:50%}
.win{display:flex;flex-direction:column;gap:4px}
.win-top{display:flex;align-items:baseline;justify-content:space-between;gap:8px}
.win-r{display:flex;align-items:baseline;gap:6px;white-space:nowrap}
.k{font-size:11.5px;font-weight:600;color:var(--mut)}
.pct{font-size:13.5px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--ink)}
.pct.low{color:var(--bad)}.pct.mid{color:var(--warn)}.pct.rec{color:var(--rec)}
.win-eta{font-size:11px;color:var(--mut);font-variant-numeric:tabular-nums}
.win-eta.rec{color:var(--rec);font-weight:500}
.bar{height:6px;border-radius:999px;background:var(--track);overflow:hidden}
.fill{height:100%;border-radius:999px;transition:width .35s cubic-bezier(.22,1,.36,1)}
.tok-box{margin-top:10px;padding:9px 11px;border-radius:10px;background:var(--sub);border:1px solid var(--line)}
.tok-head{display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--mut);margin-bottom:5px}
.tok-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}
.tok-cell{display:flex;flex-direction:column;gap:1px}
.tok-k{font-size:10.5px;color:var(--mut)}
.tok-v{font-size:12px;font-weight:650;color:var(--ink);font-variant-numeric:tabular-nums;white-space:nowrap}
.tok-v.spd{color:var(--acc)}.tok-v.cache{color:var(--good)}
.tok-empty{font-size:11px;color:var(--mut)}
.meta{margin-top:13px;padding-top:10px;border-top:1px solid var(--line);font-size:11.5px;color:var(--mut);display:flex;justify-content:space-between;align-items:center;gap:8px}
.acts{display:flex;gap:5px}
.mini{padding:3px 8px;font-size:11px;border-radius:7px;border:1px solid var(--line);background:transparent;color:var(--mut);cursor:pointer;transition:all .12s ease}
.mini:hover{border-color:var(--line-strong);color:var(--ink);background:var(--sub-hover)}
.mini.del:hover{color:var(--bad);border-color:rgba(239,68,68,.4);background:rgba(239,68,68,.08)}
.up{margin-top:18px;padding:15px 18px;border-radius:16px;background:var(--card);border:1px solid var(--line);box-shadow:var(--shadow)}
.up-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
.up h2{margin:0;font-size:13.5px;font-weight:650;color:var(--ink)}
.up-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:8px}
.up-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 11px;border-radius:10px;background:var(--sub);border:1px solid var(--line);font-size:12px}
.up-l{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ink-2)}
.up-r{font-weight:600;color:var(--acc);flex-shrink:0;font-variant-numeric:tabular-nums}
@media(max-width:780px){
  .wrap{padding:16px 12px 40px}
  .kpi-row{grid-template-columns:repeat(2,minmax(0,1fr))}
  .grid{grid-template-columns:1fr}
}
</style></head><body><div class="wrap">
<header>
  <div class="brand">
    <div class="mark">QM</div>
    <div><h1>Antigravity 多号额度</h1><div id="sync" class="sub">正在载入云端快照…</div></div>
  </div>
  <div class="toolbar">
    <div class="seg"><button id="f-all" class="on">推荐</button><button id="f-gem">Gemini</button><button id="f-cl">Claude / GPT</button></div>
    <button id="b-theme" class="btn">主题：自动</button>
    <button id="b-mask" class="btn">隐邮</button>
    <button id="b-ref" class="btn">刷新</button>
    <form method="post" action="/logout" style="margin:0"><button type="submit" class="btn">退出</button></form>
  </div>
</header>
<section class="kpi-row">
  <div class="kpi"><div class="kpi-k"><span class="dot" style="background:var(--acc)"></span>已记录账号</div><div id="k-total" class="kpi-v">-</div><div class="kpi-s">切号自动同步入库</div></div>
  <div class="kpi"><div class="kpi-k"><span class="dot" style="background:#0ea5e9"></span>累计 Token 用量</div><div id="k-tok" class="kpi-v">-</div><div id="k-tok-s" class="kpi-s">等待采集会话 Token</div></div>
  <div class="kpi"><div class="kpi-k"><span class="dot" style="background:var(--good)"></span>满血可用池</div><div id="k-ready" class="kpi-v">-</div><div id="k-ready-s" class="kpi-s">5H 与周限均 >= 80%</div></div>
  <div class="kpi"><div class="kpi-k"><span class="dot" style="background:var(--warn)"></span>24h 内恢复</div><div id="k-up" class="kpi-v">-</div><div id="k-up-s" class="kpi-s">等待即将重置池</div></div>
</section>
<div id="best" class="best" hidden><div class="best-l"><span class="best-tag">最优可用</span><span id="best-mail" class="best-mail"></span></div><span id="best-stat" class="best-r"></span></div>
<div id="grid" class="grid"></div>
<section id="up" class="up" hidden><div class="up-head"><h2>24 小时内预计恢复</h2><span id="up-cnt" class="badge"></span></div><div id="up-list" class="up-list"></div></section>
</div><script>
let accounts=[],focus='all',hideMail=localStorage.getItem('agy_c_mask')==='1',theme=localStorage.getItem('agy_c_theme')||'auto',updatedAt=null;
const $=id=>document.getElementById(id);
const mk=(t,c,txt)=>{const e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e};
const mask=m=>{const i=m.indexOf('@');return i>0?m.slice(0,Math.min(2,i))+'***@'+m.slice(i+1):m};
const fmtTok=n=>{const v=Number(n)||0;if(v>=1e9)return(v/1e9).toFixed(2).replace(/\.00$/,'')+'B';if(v>=1e6)return(v/1e6).toFixed(2).replace(/\.00$/,'')+'M';if(v>=1e3)return(v/1e3).toFixed(1).replace(/\.0$/,'')+'k';return String(Math.round(v));};
const eta=iso=>{if(!iso)return'';const s=Math.round((Date.parse(iso)-Date.now())/1000);if(s<=0)return'即将重置';const d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return d>0?d+'天 '+h+'时':h>0?h+'时 '+m+'分':Math.max(1,m)+'分钟'};
const age=iso=>{if(!iso)return'未知';const m=Math.floor((Date.now()-Date.parse(iso))/60000);return m<1?'刚刚更新':m<60?m+' 分钟前':m<1440?Math.floor(m/60)+' 小时前':Math.floor(m/1440)+' 天前'};
function applyTheme(){
  const root=document.documentElement;
  if(theme==='light'||theme==='dark')root.dataset.theme=theme;else delete root.dataset.theme;
  $('b-theme').textContent='主题：'+(theme==='dark'?'深色':theme==='light'?'浅色':'自动');
  localStorage.setItem('agy_c_theme',theme);
}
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
async function op(payload){const r=await fetch('/api/op',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});if(r.status===401)return location.replace('/login');const d=await r.json();if(d.ok){accounts=d.accounts;updatedAt=d.updatedAt;render();}}
function render(){
  const now=Date.now();
  $('b-mask').className='btn'+(hideMail?' on':'');
  $('sync').textContent=(updatedAt?'云端同步：'+new Date(updatedAt).toLocaleString('zh-CN',{hour12:false}):'等待电脑同步')+' · 每 60 秒自动刷新';
  const sorted=[...accounts].sort((a,b)=>(b.pinned?1:0)-(a.pinned?1:0)||score(b,now)-score(a,now)||(Date.parse(b.observedAt||'')||0)-(Date.parse(a.observedAt||'')||0));
  let gemGood=0,clGood=0,ups=[],sumTok=0,sumOut=0,sumCalls=0;
  for(const a of accounts){
    const g=usable((a.groups||[]).find(x=>x.id==='gemini'),a.observedAt,now);
    const c=usable((a.groups||[]).find(x=>x.id==='claude_gpt'),a.observedAt,now);
    if(g>=80)gemGood++;if(c>=80)clGood++;
    if(a.tokenStats){sumTok+=Number(a.tokenStats.totalTokens)||0;sumOut+=Number(a.tokenStats.outputTokens)||0;sumCalls+=Number(a.tokenStats.calls)||0;}
    for(const grp of a.groups||[])for(const[wk,wl]of[['fiveHour','5H'],['weekly','周限']]){
      const d=derive(grp[wk],a.observedAt,now);
      if(d.state==='active'&&d.rec<99.9&&d.ms>now&&d.ms<=now+86400000)ups.push({ms:d.ms,l:(hideMail?mask(a.email):a.email)+' · '+grp.label+' '+wl,r:eta(grp[wk].resetTime)+'后'});
    }
  }
  ups.sort((a,b)=>a.ms-b.ms);
  $('k-total').textContent=accounts.length+' 个';
  $('k-tok').textContent=sumTok>0?fmtTok(sumTok):'待同步';
  $('k-tok-s').textContent=sumCalls>0?'输出 '+fmtTok(sumOut)+' · 共 '+sumCalls+' 次请求':'本机使用后自动汇总';
  $('k-ready').textContent='G '+gemGood+' · C '+clGood;
  $('k-ready-s').textContent='Gemini '+gemGood+'/'+accounts.length+' · Claude '+clGood+'/'+accounts.length;
  $('k-up').textContent=ups.length+' 项';
  $('k-up-s').textContent=ups.length?'最近：'+ups[0].r:'未来 24h 无待重置项';

  const bestEl=$('best');
  if(sorted.length){
    const b=sorted[0],g=usable((b.groups||[]).find(x=>x.id==='gemini'),b.observedAt,now),c=usable((b.groups||[]).find(x=>x.id==='claude_gpt'),b.observedAt,now);
    const p=[];if(g>=0)p.push('Gemini '+Math.round(g)+'%');if(c>=0)p.push('Claude / GPT '+Math.round(c)+'%');
    bestEl.hidden=false;$('best-mail').textContent=hideMail?mask(b.email):b.email;$('best-stat').textContent=p.join(' · ');
  }else bestEl.hidden=true;

  const grid=$('grid');grid.replaceChildren();
  if(!sorted.length)grid.append(mk('div','sub','暂无账号快照，在电脑端开启 Antigravity 插件后自动同步。'));
  for(const a of sorted){
    const card=mk('article','card'+(a.pinned?' pin':''));
    const head=mk('div','row');
    const hl=mk('div','head-l');
    hl.append(mk('div','avatar',(a.email||'?').slice(0,1).toUpperCase()));
    if(a.pinned)hl.append(mk('span','pin-b','置顶'));
    hl.append(mk('div','mail',hideMail?mask(a.email):a.email));
    head.append(hl);
    if(a.planName)head.append(mk('span','badge',a.planName));
    card.append(head);
    if(a.note)card.append(mk('div','note','备注：'+a.note));

    const qStack=mk('div','q-stack');
    for(const[fid,dotColor]of[['gemini','#38bdf8'],['claude_gpt','#a855f7']]){
      const g=(a.groups||[]).find(x=>x.id===fid);if(!g)continue;
      const box=mk('div','q-box');
      const fh=mk('div','fam');
      const fl=mk('div','fam-l');const fdot=mk('span','fam-dot');fdot.style.background=dotColor;
      fl.append(fdot,mk('span','',g.label));
      const uVal=usable(g,a.observedAt,now);
      fh.append(fl,mk('span','k',uVal>=0?'可用 '+Math.round(uVal)+'%':''));
      box.append(fh);
      for(const[wk,wl]of[['fiveHour','5H 限额'],['weekly','周限额']]){
        const d=derive(g[wk],a.observedAt,now);if(d.state==='missing')continue;
        const w=mk('div','win');
        const top=mk('div','win-top');
        const wr=mk('div','win-r');
        const pCls='pct'+(d.state==='recovered'?' rec':d.eff<=15?' low':d.eff<=40?' mid':'');
        let etaTxt='满额可用';let eCls='win-eta';
        if(d.state==='recovered'){etaTxt='预计恢复 (原 '+d.rec+'%)';eCls='win-eta rec';}
        else if(d.state==='active'&&g[wk].resetTime){etaTxt=eta(g[wk].resetTime)+'后重置';}
        else if(d.state==='expired'){etaTxt='已过重置';}
        else if(d.state==='recorded'){etaTxt='无重置时间';}
        wr.append(mk('span',pCls,(d.eff??0)+'%'),mk('span',eCls,'· '+etaTxt));
        top.append(mk('span','k',wl),wr);
        w.append(top);
        const bar=mk('div','bar'),fill=mk('div','fill');
        fill.style.width=Math.max(0,Math.min(100,d.eff??0))+'%';
        fill.style.background=d.state==='recovered'?'var(--rec)':d.eff<=15?'var(--bad)':d.eff<=40?'var(--warn)':'var(--good)';
        bar.append(fill);w.append(bar);
        box.append(w);
      }
      qStack.append(box);
    }
    card.append(qStack);

    const ts=a.tokenStats;
    const tokBox=mk('div','tok-box');
    const th=mk('div','tok-head');
    th.append(mk('span','','Token 用量'+(ts?.calls?'（'+ts.calls+' 次请求）':'')),mk('span','',ts?.lastModel||''));
    tokBox.append(th);
    if(ts&&ts.totalTokens>0){
      const tg=mk('div','tok-grid');
      const addT=(k,v,c)=>{const cell=mk('div','tok-cell');cell.append(mk('span','tok-k',k),mk('span','tok-v'+(c?' '+c:''),v));tg.append(cell);};
      addT('总计',fmtTok(ts.totalTokens),'');
      addT('输出',fmtTok(ts.outputTokens),'');
      addT('缓存命中',ts.avgCacheHitRate!=null?ts.avgCacheHitRate+'%':'--','cache');
      addT('均速',ts.avgTokPerSec!=null?ts.avgTokPerSec+' t/s':'--','spd');
      tokBox.append(tg);
    }else{
      tokBox.append(mk('div','tok-empty','切到此号对话后自动记录 Token 消耗与速度'));
    }
    card.append(tokBox);

    const meta=mk('div','meta');
    meta.append(mk('span','',age(a.observedAt)));
    const acts=mk('div','acts');
    const bp=mk('button','mini',a.pinned?'取消置顶':'置顶');bp.onclick=()=>op({op:'pin',id:a.id,value:!a.pinned});
    const bn=mk('button','mini','备注');bn.onclick=()=>{const v=prompt('账号备注（留空清除）',a.note||'');if(v!==null)op({op:'note',id:a.id,value:v});};
    const bd=mk('button','mini del','删除');bd.onclick=()=>{if(confirm('确认删除该账号云端记录？'))op({op:'delete',id:a.id});};
    acts.append(bp,bn,bd);meta.append(acts);card.append(meta);grid.append(card);
  }
  const upEl=$('up'),ul=$('up-list');ul.replaceChildren();upEl.hidden=!ups.length;
  $('up-cnt').textContent=ups.length+' 项';
  for(const u of ups.slice(0,12)){const r=mk('div','up-item');r.append(mk('span','up-l',u.l),mk('span','up-r',u.r));ul.append(r);}
}
async function load(){const r=await fetch('/api/ledger',{cache:'no-store'});if(r.status===401)return location.replace('/login');const d=await r.json();if(d.ok){accounts=d.accounts||[];updatedAt=d.updatedAt;render();}}
for(const[id,k]of[['f-all','all'],['f-gem','gemini'],['f-cl','claude_gpt']])$(id).onclick=()=>{focus=k;for(const x of['f-all','f-gem','f-cl'])$(x).className=x===id?'on':'';render();};
$('b-theme').onclick=()=>{theme=theme==='auto'?'dark':theme==='dark'?'light':'auto';applyTheme();};
$('b-mask').onclick=()=>{hideMail=!hideMail;localStorage.setItem('agy_c_mask',hideMail?'1':'0');render();};
$('b-ref').onclick=load;
applyTheme();load();setInterval(load,60000);
</script></body></html>`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const p = url.pathname;
    if (!env.SYNC_TOKEN || env.SYNC_TOKEN.length < 16 || !env.VIEW_PASSWORD || env.VIEW_PASSWORD.length < 8) {
      return resp('请配置环境变量 SYNC_TOKEN (>=16位) 与 VIEW_PASSWORD (>=8位)，并绑定 DB 或 LEDGER_KV', 503);
    }

    if (p === '/api/sync') {
      if (request.method !== 'POST') return resp('Method Not Allowed', 405);
      if (!(await eqSecret(request.headers.get('authorization') || '', `Bearer ${env.SYNC_TOKEN}`))) {
        return json({ ok: false, error: 'unauthorized' }, 401);
      }
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: 'invalid json' }, 400);
      }
      const cur = await readState(env);
      const merged = mergeLedgerStates(cur, Array.isArray(body?.accounts) ? body.accounts : []);
      await writeState(env, merged);
      return json({ ok: true, accounts: merged.accounts, deleted: merged.deleted, updatedAt: new Date().toISOString() });
    }

    if (p === '/login') {
      if (request.method === 'GET') {
        if (await hasAuthCookie(request, env.VIEW_PASSWORD, env.SYNC_TOKEN)) {
          return resp(null, 303, { Location: '/' });
        }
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
      return json({ ok: true, accounts: state.accounts, updatedAt: state.updatedAt });
    }

    if (p === '/api/op' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: 'invalid json' }, 400);
      }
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
        } else if (body.op === 'delete') {
          state.accounts.splice(idx, 1);
          state.deleted = { ...(state.deleted || {}), [body.id]: nowIso };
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
};
