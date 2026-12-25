import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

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

export function loadLedger(ledgerPath = getDefaultLedgerPath()) {
  try {
    if (!fs.existsSync(ledgerPath)) return { version: 1, accounts: [] };
    const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    if (!parsed || !Array.isArray(parsed.accounts)) return { version: 1, accounts: [] };
    return { version: 1, accounts: parsed.accounts };
  } catch {
    return { version: 1, accounts: [] };
  }
}

export function saveLedger(ledger, ledgerPath = getDefaultLedgerPath()) {
  const dir = path.dirname(ledgerPath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = `${ledgerPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ version: 1, accounts: ledger.accounts || [] }, null, 2), 'utf8');
  fs.renameSync(tmp, ledgerPath);
}

function toPosInt(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

function summarizeSessionMap(sessionMap, prevStats = null, latestUsage = null) {
  const entries = Object.values(sessionMap || {});
  if (entries.length === 0) {
    return prevStats || null;
  }

  let calls = 0;
  let inputTokens = 0;
  let cacheReadTokens = 0;
  let outputTokens = 0;
  let thinkingTokens = 0;
  let speedOut = 0;
  let speedSec = 0;

  for (const s of entries) {
    calls += toPosInt(s.calls);
    inputTokens += toPosInt(s.inputTokens);
    cacheReadTokens += toPosInt(s.cacheReadTokens);
    outputTokens += toPosInt(s.outputTokens);
    thinkingTokens += toPosInt(s.thinkingTokens);
    speedOut += toPosInt(s.speedOutput);
    speedSec += Number.isFinite(Number(s.speedSec)) && Number(s.speedSec) > 0 ? Number(s.speedSec) : 0;
  }

  const totalTokens = inputTokens + cacheReadTokens + outputTokens;
  const cacheDenom = inputTokens + cacheReadTokens;
  const avgCacheHitRate =
    cacheDenom > 0 ? Number(((cacheReadTokens / cacheDenom) * 100).toFixed(1)) : null;
  const avgTokPerSec =
    speedOut > 0 && speedSec > 0.05 ? Number((speedOut / speedSec).toFixed(1)) : prevStats?.avgTokPerSec ?? null;

  return {
    sessions: entries.length,
    calls,
    inputTokens,
    cacheReadTokens,
    outputTokens,
    thinkingTokens,
    totalTokens,
    avgCacheHitRate,
    avgTokPerSec,
    lastTokPerSec:
      latestUsage?.lastTokPerSec !== null && latestUsage?.lastTokPerSec !== undefined
        ? latestUsage.lastTokPerSec
        : prevStats?.lastTokPerSec ?? null,
    lastModel: latestUsage?.modelDisplayName || prevStats?.lastModel || null,
  };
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

  const observedAt = new Date(snapshot.updatedAt || Date.now()).toISOString();
  const nextGroups = groups.map((g) => ({
    id: g.id,
    label: g.label,
    fiveHour: g.fiveHour ? { ...g.fiveHour } : null,
    weekly: g.weekly ? { ...g.weekly } : null,
  }));

  const idx = ledger.accounts.findIndex((a) => a.id === id);
  const existing = idx >= 0 ? ledger.accounts[idx] : null;

  const sessionMap = { ...(existing?.sessionMap || {}) };
  const u = snapshot?.usage;
  const cid = typeof snapshot?.cascadeId === 'string' && snapshot.cascadeId.trim() ? snapshot.cascadeId.trim() : null;
  if (cid && u && toPosInt(u.calls) > 0) {
    sessionMap[cid] = {
      calls: toPosInt(u.calls),
      inputTokens: toPosInt(u.totalInputTokens),
      cacheReadTokens: toPosInt(u.totalCacheReadTokens),
      outputTokens: toPosInt(u.totalOutputTokens),
      thinkingTokens: toPosInt(u.totalThinkingTokens),
      speedOutput: toPosInt(u.totalSpeedOutput),
      speedSec: Number.isFinite(Number(u.totalSpeedSec)) && Number(u.totalSpeedSec) > 0 ? Number(u.totalSpeedSec) : 0,
      updatedAt: observedAt,
    };
    const keys = Object.keys(sessionMap);
    if (keys.length > 50) {
      keys.sort((a, b) => (Date.parse(sessionMap[b].updatedAt || '') || 0) - (Date.parse(sessionMap[a].updatedAt || '') || 0));
      for (const dropKey of keys.slice(50)) delete sessionMap[dropKey];
    }
  }

  const tokenStats = summarizeSessionMap(sessionMap, existing?.tokenStats || null, u || null);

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
    sessionMap,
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
    } else if (op.op === 'delete') {
      ledger.accounts.splice(idx, 1);
      changed = true;
    }
  }
  return changed;
}
