import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

export const LEDGER_SCHEMA_VERSION = 2;

export function getDefaultLedgerPath() {
  if (process.env.AGY_LEDGER_PATH) {
    return path.resolve(process.env.AGY_LEDGER_PATH);
  }
  return path.join(
    os.homedir(),
    '.gemini',
    'config',
    'plugins',
    'agy-zh-prism',
    'account-ledger.json',
  );
}

export function accountIdForEmail(email) {
  const norm = String(email || '').trim().toLowerCase();
  if (!norm) return null;
  return crypto.createHash('sha256').update(norm).digest('hex').slice(0, 16);
}

export function maskEmail(email) {
  const s = String(email || '').trim();
  const at = s.indexOf('@');
  if (at <= 0) return s || '未命名账号';
  const local = s.slice(0, at);
  const domain = s.slice(at + 1);
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`;
}

function toPosInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function toPosNum(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function emptyTokenTotals() {
  return {
    v: LEDGER_SCHEMA_VERSION,
    sessions: 0,
    calls: 0,
    inputTokens: 0,
    cacheReadTokens: 0,
    outputTokens: 0,
    thinkingTokens: 0,
    totalTokens: 0,
    speedOutput: 0,
    speedSec: 0,
    avgCacheHitRate: null,
    avgTokPerSec: null,
    lastTokPerSec: null,
    lastModel: null,
  };
}

function finalizeTokenStats(raw) {
  if (!raw) return null;
  const calls = toPosInt(raw.calls);
  const inputTokens = toPosInt(raw.inputTokens);
  const cacheReadTokens = toPosInt(raw.cacheReadTokens);
  const outputTokens = toPosInt(raw.outputTokens);
  const thinkingTokens = toPosInt(raw.thinkingTokens);
  const totalTokens = inputTokens + cacheReadTokens + outputTokens;
  if (calls === 0 && totalTokens === 0) return null;
  const speedOutput = toPosInt(raw.speedOutput);
  const speedSec = Number(toPosNum(raw.speedSec).toFixed(3));
  const cacheDenom = inputTokens + cacheReadTokens;
  return {
    v: LEDGER_SCHEMA_VERSION,
    sessions: Math.max(1, toPosInt(raw.sessions)),
    calls,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    totalTokens,
    speedOutput,
    speedSec,
    avgCacheHitRate:
      cacheDenom > 0 ? Number(((cacheReadTokens / cacheDenom) * 100).toFixed(1)) : null,
    avgTokPerSec:
      speedOutput > 0 && speedSec > 0.05
        ? Number((speedOutput / speedSec).toFixed(1))
        : raw.avgTokPerSec ?? null,
    lastTokPerSec:
      typeof raw.lastTokPerSec === 'number' && Number.isFinite(raw.lastTokPerSec)
        ? Number(raw.lastTokPerSec.toFixed(1))
        : null,
    lastModel: typeof raw.lastModel === 'string' && raw.lastModel.trim() ? raw.lastModel.trim() : null,
  };
}

/**
 * Derive live projected state for a single quota bucket without mutating
 * the original observed snapshot.
 */
export function deriveBucketState(bucket, observedAtIso, nowMs = Date.now()) {
  if (!bucket || typeof bucket.remainingPct !== 'number') {
    return { state: 'missing', effectivePct: null, recordedPct: null, resetAtMs: null };
  }
  const recordedPct = Number(Math.max(0, Math.min(100, bucket.remainingPct)).toFixed(1));
  const resetAtMs = bucket.resetTime ? Date.parse(bucket.resetTime) : NaN;
  const observedAtMs = observedAtIso ? Date.parse(observedAtIso) : NaN;

  if (!Number.isFinite(resetAtMs)) {
    return {
      state: recordedPct >= 99.9 ? 'full' : 'recorded',
      effectivePct: recordedPct,
      recordedPct,
      resetAtMs: null,
    };
  }

  if (Number.isFinite(observedAtMs) && resetAtMs <= observedAtMs) {
    return {
      state: 'expired_at_capture',
      effectivePct: recordedPct,
      recordedPct,
      resetAtMs,
    };
  }

  if (resetAtMs <= nowMs) {
    return {
      state: 'recovered',
      effectivePct: 100,
      recordedPct,
      resetAtMs,
    };
  }

  return {
    state: 'active',
    effectivePct: recordedPct,
    recordedPct,
    resetAtMs,
  };
}

/**
 * Compute real-time usable score for a family (bottleneck of 5h and weekly).
 */
export function computeFamilyUsablePct(group, observedAtIso, nowMs = Date.now()) {
  if (!group) return -1;
  const fh = deriveBucketState(group.fiveHour, observedAtIso, nowMs);
  const wk = deriveBucketState(group.weekly, observedAtIso, nowMs);
  const vals = [fh.effectivePct, wk.effectivePct].filter((v) => typeof v === 'number');
  if (vals.length === 0) return -1;
  return Math.min(...vals);
}

export function pickBestAccount(accounts, focus = 'all', nowMs = Date.now()) {
  if (!Array.isArray(accounts) || accounts.length === 0) return null;
  const famScore = (acc, famId) =>
    computeFamilyUsablePct(
      (acc.groups || []).find((g) => g.id === famId),
      acc.observedAt,
      nowMs,
    );
  const primaryOf = (acc) => {
    const g = famScore(acc, 'gemini');
    const c = famScore(acc, 'claude_gpt');
    if (focus === 'gemini') return g;
    if (focus === 'claude_gpt') return c;
    const vals = [g, c].filter((v) => v >= 0);
    return vals.length ? Math.max(...vals) : -1;
  };
  const secondaryOf = (acc) => {
    const g = famScore(acc, 'gemini');
    const c = famScore(acc, 'claude_gpt');
    if (focus === 'gemini') return c;
    if (focus === 'claude_gpt') return g;
    const vals = [g, c].filter((v) => v >= 0);
    return vals.length ? Math.min(...vals) : -1;
  };
  const sorted = [...accounts].sort((a, b) => {
    const d1 = primaryOf(b) - primaryOf(a);
    if (Math.abs(d1) > 0.05) return d1;
    const d2 = secondaryOf(b) - secondaryOf(a);
    if (Math.abs(d2) > 0.05) return d2;
    return (Date.parse(b.observedAt || '') || 0) - (Date.parse(a.observedAt || '') || 0);
  });
  return sorted[0] || null;
}

export function rankAccounts(accounts, focus = 'all', nowMs = Date.now()) {
  const scoreOf = (acc) => {
    const groups = Array.isArray(acc.groups) ? acc.groups : [];
    const gem = groups.find((g) => g.id === 'gemini');
    const claude = groups.find((g) => g.id === 'claude_gpt');
    const gemScore = computeFamilyUsablePct(gem, acc.observedAt, nowMs);
    const claudeScore = computeFamilyUsablePct(claude, acc.observedAt, nowMs);
    if (focus === 'gemini') return gemScore;
    if (focus === 'claude_gpt') return claudeScore;
    const valid = [gemScore, claudeScore].filter((v) => v >= 0);
    return valid.length ? Math.max(...valid) : -1;
  };

  return [...accounts].sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    const scoreDiff = scoreOf(b) - scoreOf(a);
    if (Math.abs(scoreDiff) > 0.05) return scoreDiff;
    return (Date.parse(b.observedAt || '') || 0) - (Date.parse(a.observedAt || '') || 0);
  });
}

export function collectUpcomingResets(accounts, nowMs = Date.now(), horizonMs = 86400000) {
  const items = [];
  for (const acc of accounts) {
    for (const g of acc.groups || []) {
      for (const [winKey, winLabel] of [
        ['fiveHour', '5H'],
        ['weekly', '周限'],
      ]) {
        const b = g?.[winKey];
        const d = deriveBucketState(b, acc.observedAt, nowMs);
        if (
          d.state === 'active' &&
          d.recordedPct !== null &&
          d.recordedPct < 99.9 &&
          d.resetAtMs &&
          d.resetAtMs > nowMs &&
          d.resetAtMs <= nowMs + horizonMs
        ) {
          items.push({
            accountId: acc.id,
            email: acc.email,
            groupLabel: g.label,
            windowLabel: winLabel,
            recordedPct: d.recordedPct,
            resetAtMs: d.resetAtMs,
            resetTime: b.resetTime,
          });
        }
      }
    }
  }
  return items.sort((a, b) => a.resetAtMs - b.resetAtMs);
}

/**
 * Migrate v1 ledger (where shared cascadeIds were double-counted across accounts)
 * into v2 with global per-conversation watermarks and deduplicated delta totals.
 */
export function migrateV1ToV2(raw) {
  const accounts = Array.isArray(raw?.accounts) ? raw.accounts : [];
  const watermarks = {};
  const cidRecords = new Map();

  for (const acc of accounts) {
    const sm = acc?.sessionMap;
    if (!sm || typeof sm !== 'object') continue;
    for (const [cid, s] of Object.entries(sm)) {
      if (!s || typeof s !== 'object') continue;
      if (!cidRecords.has(cid)) cidRecords.set(cid, []);
      cidRecords.get(cid).push({
        accountId: acc.id,
        calls: toPosInt(s.calls),
        inputTokens: toPosInt(s.inputTokens),
        cacheReadTokens: toPosInt(s.cacheReadTokens),
        outputTokens: toPosInt(s.outputTokens),
        thinkingTokens: toPosInt(s.thinkingTokens),
        speedOutput: toPosInt(s.speedOutput),
        speedSec: toPosNum(s.speedSec),
        updatedAt: s.updatedAt || acc.observedAt || '',
      });
    }
  }

  const accTotals = new Map();
  const accSessionSets = new Map();
  for (const acc of accounts) {
    const init = emptyTokenTotals();
    init.lastTokPerSec = acc?.tokenStats?.lastTokPerSec ?? null;
    init.lastModel = acc?.tokenStats?.lastModel ?? null;
    accTotals.set(acc.id, init);
    accSessionSets.set(acc.id, new Set());
  }

  for (const [cid, list] of cidRecords.entries()) {
    list.sort(
      (a, b) =>
        a.calls - b.calls ||
        (Date.parse(a.updatedAt || '') || 0) - (Date.parse(b.updatedAt || '') || 0),
    );
    let prev = {
      calls: 0,
      inputTokens: 0,
      cacheReadTokens: 0,
      outputTokens: 0,
      thinkingTokens: 0,
      speedOutput: 0,
      speedSec: 0,
    };
    let lastRec = null;
    for (const rec of list) {
      const dCalls = Math.max(0, rec.calls - prev.calls);
      if (dCalls > 0) {
        const t = accTotals.get(rec.accountId);
        if (t) {
          t.calls += dCalls;
          t.inputTokens += Math.max(0, rec.inputTokens - prev.inputTokens);
          t.cacheReadTokens += Math.max(0, rec.cacheReadTokens - prev.cacheReadTokens);
          t.outputTokens += Math.max(0, rec.outputTokens - prev.outputTokens);
          t.thinkingTokens += Math.max(0, rec.thinkingTokens - prev.thinkingTokens);
          t.speedOutput += Math.max(0, rec.speedOutput - prev.speedOutput);
          t.speedSec += Math.max(0, rec.speedSec - prev.speedSec);
          accSessionSets.get(rec.accountId)?.add(cid);
        }
        prev = {
          calls: rec.calls,
          inputTokens: Math.max(prev.inputTokens, rec.inputTokens),
          cacheReadTokens: Math.max(prev.cacheReadTokens, rec.cacheReadTokens),
          outputTokens: Math.max(prev.outputTokens, rec.outputTokens),
          thinkingTokens: Math.max(prev.thinkingTokens, rec.thinkingTokens),
          speedOutput: Math.max(prev.speedOutput, rec.speedOutput),
          speedSec: Math.max(prev.speedSec, rec.speedSec),
        };
      }
      lastRec = rec;
    }
    if (lastRec) {
      watermarks[cid] = {
        ...prev,
        lastAccountId: lastRec.accountId,
        updatedAt: lastRec.updatedAt,
      };
    }
  }

  const migratedAccounts = accounts.map((acc) => {
    const { sessionMap: _drop, ...rest } = acc || {};
    const t = accTotals.get(acc.id);
    if (t) {
      t.sessions = accSessionSets.get(acc.id)?.size || 0;
    }
    return {
      ...rest,
      groupName: String(rest.groupName || '').slice(0, 30),
      note: String(rest.note || '').slice(0, 60),
      tokenStats: finalizeTokenStats(t),
    };
  });

  return {
    version: LEDGER_SCHEMA_VERSION,
    accounts: migratedAccounts,
    deleted: raw?.deleted && typeof raw.deleted === 'object' ? { ...raw.deleted } : {},
    watermarks,
  };
}

export function loadLedger(ledgerPath = getDefaultLedgerPath()) {
  try {
    if (!fs.existsSync(ledgerPath)) {
      return { version: LEDGER_SCHEMA_VERSION, accounts: [], deleted: {}, watermarks: {} };
    }
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    if (!parsed || !Array.isArray(parsed.accounts)) {
      return { version: LEDGER_SCHEMA_VERSION, accounts: [], deleted: {}, watermarks: {} };
    }
    if ((parsed.version || 1) < LEDGER_SCHEMA_VERSION) {
      const migrated = migrateV1ToV2(parsed);
      try {
        saveLedger(migrated, ledgerPath);
      } catch {
        // Ignore migration write failure on read-only path
      }
      return migrated;
    }
    return {
      version: LEDGER_SCHEMA_VERSION,
      accounts: parsed.accounts,
      deleted: parsed.deleted && typeof parsed.deleted === 'object' ? parsed.deleted : {},
      watermarks: parsed.watermarks && typeof parsed.watermarks === 'object' ? parsed.watermarks : {},
    };
  } catch {
    return { version: LEDGER_SCHEMA_VERSION, accounts: [], deleted: {}, watermarks: {} };
  }
}

function pruneDeletedMap(deleted) {
  if (!deleted || typeof deleted !== 'object') return {};
  const keys = Object.keys(deleted);
  if (keys.length <= 256) return deleted;
  keys.sort((a, b) => (Date.parse(deleted[b] || '') || 0) - (Date.parse(deleted[a] || '') || 0));
  const kept = {};
  for (const k of keys.slice(0, 256)) kept[k] = deleted[k];
  return kept;
}

export function saveLedger(ledger, ledgerPath = getDefaultLedgerPath()) {
  const dir = path.dirname(ledgerPath);
  fs.mkdirSync(dir, { recursive: true });
  const rand = crypto.randomBytes(4).toString('hex');
  const tmp = `${ledgerPath}.${process.pid}.${rand}.tmp`;
  const payload = {
    version: LEDGER_SCHEMA_VERSION,
    accounts: ledger.accounts || [],
    deleted: pruneDeletedMap(ledger.deleted || {}),
    watermarks: ledger.watermarks || {},
  };
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  try {
    fs.renameSync(tmp, ledgerPath);
  } catch {
    fs.copyFileSync(tmp, ledgerPath);
    fs.rmSync(tmp, { force: true });
  }
}

function pruneWatermarks(watermarks) {
  const keys = Object.keys(watermarks);
  if (keys.length <= 200) return;
  keys.sort(
    (a, b) =>
      (Date.parse(watermarks[b]?.updatedAt || '') || 0) -
      (Date.parse(watermarks[a]?.updatedAt || '') || 0),
  );
  for (const drop of keys.slice(200)) delete watermarks[drop];
}

export function upsertAccountFromSnapshot(ledger, snapshot) {
  const email = String(snapshot?.account?.email || '').trim();
  const id = accountIdForEmail(email);
  const groups = snapshot?.quota?.groups;
  if (!id || !Array.isArray(groups) || groups.length === 0) {
    return { changed: false, activeAccountId: id };
  }
  const hasRealBuckets = groups.some((g) => g && (g.fiveHour || g.weekly));
  if (!hasRealBuckets) {
    return { changed: false, activeAccountId: id };
  }

  if (!ledger.watermarks || typeof ledger.watermarks !== 'object') {
    ledger.watermarks = {};
  }
  if (!ledger.deleted || typeof ledger.deleted !== 'object') {
    ledger.deleted = {};
  }

  const observedAt = new Date(snapshot.updatedAt || Date.now()).toISOString();
  if (ledger.deleted[id] && Date.parse(observedAt) > Date.parse(ledger.deleted[id])) {
    delete ledger.deleted[id];
  }

  const nextGroups = groups.map((g) => ({
    id: g.id,
    label: g.label,
    fiveHour: g.fiveHour ? { ...g.fiveHour } : null,
    weekly: g.weekly ? { ...g.weekly } : null,
  }));

  const idx = ledger.accounts.findIndex((a) => a.id === id);
  const existing = idx >= 0 ? ledger.accounts[idx] : null;
  const curStats = existing?.tokenStats ? { ...emptyTokenTotals(), ...existing.tokenStats } : emptyTokenTotals();

  const u = snapshot?.usage;
  const cid =
    typeof snapshot?.cascadeId === 'string' && snapshot.cascadeId.trim()
      ? snapshot.cascadeId.trim()
      : null;

  let statsTouched = false;
  if (cid && u && toPosInt(u.calls) > 0) {
    const curCallCount = toPosInt(u.calls);
    const curSnap = {
      calls: curCallCount,
      inputTokens: toPosInt(u.totalInputTokens),
      cacheReadTokens: toPosInt(u.totalCacheReadTokens),
      outputTokens: toPosInt(u.totalOutputTokens),
      thinkingTokens: toPosInt(u.totalThinkingTokens),
      speedOutput: toPosInt(u.totalSpeedOutput),
      speedSec: toPosNum(u.totalSpeedSec),
    };
    const wm = ledger.watermarks[cid];
    if (!wm) {
      // First time seeing this conversation globally:
      // attribute full usage if it's a fresh conversation or the user's first account;
      // otherwise set a clean baseline so switching accounts to view old chats never inflates counts.
      const shouldCreditInitial = curCallCount <= 5 || ledger.accounts.length <= 1;
      if (shouldCreditInitial) {
        curStats.sessions += 1;
        curStats.calls += curSnap.calls;
        curStats.inputTokens += curSnap.inputTokens;
        curStats.cacheReadTokens += curSnap.cacheReadTokens;
        curStats.outputTokens += curSnap.outputTokens;
        curStats.thinkingTokens += curSnap.thinkingTokens;
        curStats.speedOutput += curSnap.speedOutput;
        curStats.speedSec += curSnap.speedSec;
        statsTouched = true;
      }
      ledger.watermarks[cid] = { ...curSnap, lastAccountId: id, updatedAt: observedAt };
      pruneWatermarks(ledger.watermarks);
    } else if (curSnap.calls > wm.calls) {
      const dCalls = curSnap.calls - wm.calls;
      if (wm.lastAccountId !== id) {
        curStats.sessions += 1;
      }
      curStats.calls += dCalls;
      curStats.inputTokens += Math.max(0, curSnap.inputTokens - toPosInt(wm.inputTokens));
      curStats.cacheReadTokens += Math.max(0, curSnap.cacheReadTokens - toPosInt(wm.cacheReadTokens));
      curStats.outputTokens += Math.max(0, curSnap.outputTokens - toPosInt(wm.outputTokens));
      curStats.thinkingTokens += Math.max(0, curSnap.thinkingTokens - toPosInt(wm.thinkingTokens));
      curStats.speedOutput += Math.max(0, curSnap.speedOutput - toPosInt(wm.speedOutput));
      curStats.speedSec += Math.max(0, curSnap.speedSec - toPosNum(wm.speedSec));
      ledger.watermarks[cid] = { ...curSnap, lastAccountId: id, updatedAt: observedAt };
      statsTouched = true;
    } else if (curSnap.calls < wm.calls) {
      // Conversation rewound/undone; reset watermark cleanly without negative delta
      ledger.watermarks[cid] = { ...curSnap, lastAccountId: id, updatedAt: observedAt };
    }

    if (statsTouched) {
      if (typeof u.lastTokPerSec === 'number') curStats.lastTokPerSec = u.lastTokPerSec;
      if (u.modelDisplayName) curStats.lastModel = u.modelDisplayName;
    }
  }

  const tokenStats = finalizeTokenStats(curStats);

  const nextRecord = {
    id,
    email,
    name: String(snapshot?.account?.name || existing?.name || '').trim() || null,
    planName: snapshot?.quota?.planName || existing?.planName || null,
    observedAt,
    metaUpdatedAt: existing?.metaUpdatedAt || null,
    pinned: Boolean(existing?.pinned),
    groupName: String(existing?.groupName || '').slice(0, 30),
    note: String(existing?.note || '').slice(0, 60),
    groups: nextGroups,
    tokenStats,
  };

  const prevDigest = existing
    ? JSON.stringify({ p: existing.planName, g: existing.groups, n: existing.name, t: existing.tokenStats })
    : '';
  const nextDigest = JSON.stringify({
    p: nextRecord.planName,
    g: nextRecord.groups,
    n: nextRecord.name,
    t: nextRecord.tokenStats,
  });

  const ageMs = existing ? Date.now() - (Date.parse(existing.observedAt) || 0) : Infinity;
  if (idx >= 0) {
    ledger.accounts[idx] = nextRecord;
  } else {
    ledger.accounts.push(nextRecord);
  }

  return { changed: prevDigest !== nextDigest || ageMs > 60000, activeAccountId: id };
}

export function applyLedgerOps(ledger, ops) {
  if (!Array.isArray(ops) || ops.length === 0) return false;
  if (!ledger.deleted || typeof ledger.deleted !== 'object') ledger.deleted = {};
  let changed = false;
  for (const op of ops) {
    if (!op || typeof op.id !== 'string') continue;
    const idx = ledger.accounts.findIndex((a) => a.id === op.id);
    if (idx < 0) continue;
    const nowIso = new Date().toISOString();
    if (op.op === 'pin') {
      ledger.accounts[idx].pinned = Boolean(op.value);
      ledger.accounts[idx].metaUpdatedAt = nowIso;
      changed = true;
    } else if (op.op === 'note') {
      ledger.accounts[idx].note = String(op.value || '')
        .replace(/[\x00-\x1f\x7f]/g, '')
        .trim()
        .slice(0, 60);
      ledger.accounts[idx].metaUpdatedAt = nowIso;
      changed = true;
    } else if (op.op === 'group') {
      ledger.accounts[idx].groupName = String(op.value || '')
        .replace(/[\x00-\x1f\x7f]/g, '')
        .trim()
        .slice(0, 30);
      ledger.accounts[idx].metaUpdatedAt = nowIso;
      changed = true;
    } else if (op.op === 'meta' && op.value && typeof op.value === 'object') {
      ledger.accounts[idx].pinned = Boolean(op.value.pinned);
      ledger.accounts[idx].groupName = String(op.value.groupName || '')
        .replace(/[\x00-\x1f\x7f]/g, '')
        .trim()
        .slice(0, 30);
      ledger.accounts[idx].note = String(op.value.note || '')
        .replace(/[\x00-\x1f\x7f]/g, '')
        .trim()
        .slice(0, 60);
      ledger.accounts[idx].metaUpdatedAt = nowIso;
      changed = true;
    } else if (op.op === 'delete') {
      ledger.accounts.splice(idx, 1);
      ledger.deleted[op.id] = nowIso;
      changed = true;
    }
  }
  return changed;
}
