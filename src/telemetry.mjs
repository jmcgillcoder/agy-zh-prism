const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

export function parseDurationSec(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw >= 0 ? raw : 0;
  }
  if (typeof raw !== 'string') return 0;
  const s = raw.trim();
  const msMatch = s.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (msMatch) return Number(msMatch[1]) / 1000;
  const secMatch = s.match(/^(\d+(?:\.\d+)?)s$/i);
  if (secMatch) return Number(secMatch[1]);
  return 0;
}

function toInt(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function extractCascadeIdFromUrl(url) {
  if (typeof url !== 'string') return null;
  const m = url.match(/\/c\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
  if (m) return m[1];
  const any = url.match(UUID_RE);
  return any ? any[0] : null;
}

export function summarizeGeneratorMetadata(list) {
  if (!Array.isArray(list) || list.length === 0) {
    return {
      calls: 0,
      modelDisplayName: null,
      responseModel: null,
      modelEnum: null,
      lastTokPerSec: null,
      avgTokPerSec: null,
      lastTtftSec: null,
      lastStreamSec: null,
      lastOutputTokens: 0,
      lastThinkingTokens: 0,
      lastResponseTokens: 0,
      lastCacheHitRate: null,
      contextUsed: 0,
      contextMax: 0,
      contextPct: null,
      totalInputTokens: 0,
      totalCacheReadTokens: 0,
      totalOutputTokens: 0,
      totalThinkingTokens: 0,
      totalResponseTokens: 0,
      avgCacheHitRate: null,
    };
  }

  let calls = 0;
  let totalInput = 0;
  let totalCacheRead = 0;
  let totalOutput = 0;
  let totalThinking = 0;
  let totalResponse = 0;
  let totalSpeedOutput = 0;
  let totalSpeedSec = 0;

  let last = null;
  let lastTimed = null;
  for (const item of list) {
    const cm = item?.chatModel;
    const usage = cm?.usage;
    if (!cm || !usage) continue;
    calls += 1;

    const inp = toInt(usage.inputTokens);
    const cacheRead = toInt(usage.cacheReadTokens);
    const out = toInt(usage.outputTokens);
    const think = toInt(usage.thinkingOutputTokens);
    const resp = toInt(usage.responseOutputTokens);
    const streamSec = parseDurationSec(cm.streamingDuration);
    const ttftSec = parseDurationSec(cm.timeToFirstToken);

    totalInput += inp;
    totalCacheRead += cacheRead;
    totalOutput += out;
    totalThinking += think;
    totalResponse += resp;

    if (out > 0 && streamSec > 0.05) {
      totalSpeedOutput += out;
      totalSpeedSec += streamSec;
      lastTimed = { out, think, resp, streamSec, ttftSec };
    }

    const ctxMeta = cm.chatStartMetadata?.contextWindowMetadata;
    const ctxUsed = toInt(ctxMeta?.estimatedTokensUsed);
    const ctxMax = toInt(ctxMeta?.maxContextTokens);

    last = {
      modelDisplayName: cm.modelDisplayName || null,
      responseModel: cm.responseModel || null,
      modelEnum: cm.model || usage.model || null,
      inp,
      cacheRead,
      out,
      think,
      resp,
      streamSec,
      ttftSec,
      ctxUsed,
      ctxMax,
    };
  }

  const speedSrc = last && last.out > 0 && last.streamSec > 0.05 ? last : lastTimed;
  const lastTokPerSec =
    speedSrc && speedSrc.out > 0 && speedSrc.streamSec > 0.05
      ? Number((speedSrc.out / speedSrc.streamSec).toFixed(1))
      : null;
  const avgTokPerSec =
    totalSpeedOutput > 0 && totalSpeedSec > 0.05
      ? Number((totalSpeedOutput / totalSpeedSec).toFixed(1))
      : null;

  const lastInDenom = last ? last.inp + last.cacheRead : 0;
  const lastCacheHitRate =
    lastInDenom > 0 ? Number(((last.cacheRead / lastInDenom) * 100).toFixed(1)) : null;

  const avgInDenom = totalInput + totalCacheRead;
  const avgCacheHitRate =
    avgInDenom > 0 ? Number(((totalCacheRead / avgInDenom) * 100).toFixed(1)) : null;

  const contextUsed = last?.ctxUsed || (last ? last.inp + last.cacheRead : 0);
  const contextMax = last?.ctxMax || 0;
  const contextPct =
    contextMax > 0 && contextUsed > 0
      ? Number(Math.min(100, (contextUsed / contextMax) * 100).toFixed(1))
      : null;

  return {
    calls,
    modelDisplayName: last?.modelDisplayName || null,
    responseModel: last?.responseModel || null,
    modelEnum: last?.modelEnum || null,
    lastTokPerSec,
    avgTokPerSec,
    totalSpeedOutput,
    totalSpeedSec: Number(totalSpeedSec.toFixed(3)),
    lastTtftSec: speedSrc && speedSrc.ttftSec > 0 ? Number(speedSrc.ttftSec.toFixed(2)) : null,
    lastStreamSec: speedSrc && speedSrc.streamSec > 0 ? Number(speedSrc.streamSec.toFixed(2)) : null,
    lastOutputTokens: speedSrc?.out || last?.out || 0,
    lastThinkingTokens: speedSrc?.think || last?.think || 0,
    lastResponseTokens: speedSrc?.resp || last?.resp || 0,
    lastCacheHitRate,
    contextUsed,
    contextMax,
    contextPct,
    totalInputTokens: totalInput,
    totalCacheReadTokens: totalCacheRead,
    totalOutputTokens: totalOutput,
    totalThinkingTokens: totalThinking,
    totalResponseTokens: totalResponse,
    avgCacheHitRate,
  };
}

function classifyModelFamily(text) {
  const s = String(text || '').toLowerCase();
  if (/claude|anthropic|sonnet|opus|haiku|gpt|openai|3p/.test(s)) {
    return { id: 'claude_gpt', label: 'Claude / GPT' };
  }
  return { id: 'gemini', label: 'Gemini' };
}

function normalizeBucket(bucket) {
  if (!bucket || typeof bucket.remainingFraction !== 'number') return null;
  return {
    remainingPct: Number((Math.max(0, Math.min(1, bucket.remainingFraction)) * 100).toFixed(1)),
    resetTime: typeof bucket.resetTime === 'string' && bucket.resetTime ? bucket.resetTime : null,
  };
}

export function summarizeQuotaSummary(quotaSummaryResp, userStatusResp, activeModelHint = null) {
  const planName = userStatusResp?.userStatus?.planStatus?.planInfo?.planName || null;
  const activeFam = classifyModelFamily(activeModelHint);
  const rawGroups = quotaSummaryResp?.response?.groups;

  const byId = new Map();

  if (Array.isArray(rawGroups) && rawGroups.length > 0) {
    for (const grp of rawGroups) {
      const buckets = Array.isArray(grp?.buckets) ? grp.buckets : [];
      const famHint = [grp?.displayName, grp?.description, ...buckets.map((b) => b?.bucketId)].join(' ');
      const fam = classifyModelFamily(famHint);
      let entry = byId.get(fam.id);
      if (!entry) {
        entry = { id: fam.id, label: fam.label, fiveHour: null, weekly: null };
        byId.set(fam.id, entry);
      }
      for (const b of buckets) {
        const norm = normalizeBucket(b);
        if (!norm) continue;
        const winKey = String(b?.window || b?.bucketId || b?.displayName || '').toLowerCase();
        if (winKey.includes('week')) {
          entry.weekly = norm;
        } else if (winKey.includes('5h') || winKey.includes('five')) {
          entry.fiveHour = norm;
        }
      }
    }
  } else {
    const configs = userStatusResp?.userStatus?.cascadeModelConfigData?.clientModelConfigs || [];
    for (const cfg of configs) {
      const norm = normalizeBucket(cfg?.quotaInfo);
      if (!norm) continue;
      const fam = classifyModelFamily(`${cfg.label || ''} ${cfg.modelOrAlias?.model || ''}`);
      if (!byId.has(fam.id)) {
        byId.set(fam.id, { id: fam.id, label: fam.label, fiveHour: norm, weekly: null });
      }
    }
  }

  const order = ['gemini', 'claude_gpt'];
  const groups = order.map((id) => byId.get(id)).filter(Boolean);
  const activeQuota = byId.get(activeFam.id) || groups[0] || null;

  return {
    planName,
    activeFamily: activeQuota?.id || activeFam.id,
    activeQuota,
    groups,
  };
}

export function summarizeQuotaFromUserStatus(userStatusResp, activeModelHint = null) {
  return summarizeQuotaSummary(null, userStatusResp, activeModelHint);
}

async function callLsRpc(lsAddr, csrfToken, method, body = {}) {
  const res = await fetch(
    `http://${lsAddr}/exa.language_server_pb.LanguageServerService/${method}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-codeium-csrf-token': csrfToken,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    },
  );
  if (!res.ok) {
    throw new Error(`LS RPC ${method} HTTP ${res.status}`);
  }
  return res.json();
}

export async function fetchTelemetrySnapshot({
  lsAddr = process.env.ANTIGRAVITY_LS_ADDRESS,
  csrfToken = process.env.ANTIGRAVITY_CSRF_TOKEN,
  cascadeId = null,
} = {}) {
  if (!lsAddr || !csrfToken) {
    return null;
  }

  let resolvedCascadeId = cascadeId;
  if (!resolvedCascadeId) {
    const all = await callLsRpc(lsAddr, csrfToken, 'GetAllCascadeTrajectories', {}).catch(() => null);
    const summaries = all?.trajectorySummaries || {};
    let bestId = null;
    let bestMs = -1;
    for (const [id, info] of Object.entries(summaries)) {
      const ms = Date.parse(info?.lastModifiedTime || '') || 0;
      if (ms > bestMs) {
        bestMs = ms;
        bestId = id;
      }
    }
    resolvedCascadeId = bestId;
  }

  const [userStatusRes, quotaSummaryRes, gmRes] = await Promise.all([
    callLsRpc(lsAddr, csrfToken, 'GetUserStatus', {}).catch(() => null),
    callLsRpc(lsAddr, csrfToken, 'RetrieveUserQuotaSummary', {}).catch(() => null),
    resolvedCascadeId
      ? callLsRpc(lsAddr, csrfToken, 'GetCascadeTrajectoryGeneratorMetadata', {
          cascadeId: resolvedCascadeId,
        }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const usage = summarizeGeneratorMetadata(gmRes?.generatorMetadata || []);
  const activeHint = [usage.modelDisplayName, usage.responseModel, usage.modelEnum]
    .filter(Boolean)
    .join(' ');
  const quota = summarizeQuotaSummary(quotaSummaryRes, userStatusRes, activeHint);
  const rawEmail = userStatusRes?.userStatus?.email;
  const rawName = userStatusRes?.userStatus?.name;
  const account =
    typeof rawEmail === 'string' && rawEmail.trim()
      ? {
          email: rawEmail.trim(),
          name: typeof rawName === 'string' && rawName.trim() ? rawName.trim() : null,
        }
      : null;

  return {
    ok: true,
    updatedAt: Date.now(),
    cascadeId: resolvedCascadeId,
    account,
    usage,
    quota,
  };
}
