import { EXACT_MAP, PATTERN_RULES } from './zh-dict.mjs';

export const RUNTIME_VERSION = '0.6.0';

export function buildClientScript(options = {}) {
  const defaultEnabled = options.defaultEnabled !== false;
  const showToggle = options.showToggle !== false;
  const initialMetrics = options.initialMetrics || null;
  const initialLedger = options.initialLedger || { activeAccountId: null, accounts: [] };
  const configLiteral = JSON.stringify({
    version: RUNTIME_VERSION,
    defaultEnabled,
    showToggle,
    initialMetrics,
    initialLedger,
    exactMap: EXACT_MAP,
    patternRules: PATTERN_RULES,
  });

  return `(() => {
  'use strict';
  const CFG = ${configLiteral};
  const GLOBAL_KEY = '__AGY_ZH__';
  const STORAGE_KEY = 'agy_zh_enabled_v1';
  const STYLE_ID = 'agy-zh-style-v1';
  const DOCK_ID = 'agy-zh-dock-v1';
  const PILL_ID = 'agy-zh-pill-v1';
  const METRICS_BTN_ID = 'agy-zh-metrics-btn-v1';
  const POPOVER_ID = 'agy-zh-popover-v1';

  if (globalThis[GLOBAL_KEY] && typeof globalThis[GLOBAL_KEY].dispose === 'function') {
    try {
      globalThis[GLOBAL_KEY].dispose();
    } catch {
      // Ignore cleanup errors from previous instance
    }
  }

  const doc = globalThis.document;
  const win = globalThis.window || globalThis;
  if (!doc) return { ok: false, reason: 'no-document' };

  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'CODE',
    'PRE',
    'TEXTAREA',
    'INPUT',
    'KBD',
    'SAMP',
    'SVG',
    'MATH',
  ]);

  const ATTRS = ['placeholder', 'title', 'aria-label'];
  const SKIP_TEXT_RE =
    /^(?:https?:\\/\\/|file:\\/\\/|[a-zA-Z]:\\\\|\\/[\\w.-]+\\/|[\\w.-]+\\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|py|go|rs|css|html|yml|yaml|exe|dll|lnk)$)/;
  const HOTKEY_SUFFIX_RE =
    /(\\((?:Ctrl|Cmd|Alt|Shift)\\+[^\\s)]+\\)|\\b(?:Ctrl|Cmd|Alt|Shift)\\+[\\w;:,/+\\-]+)$/i;
  const TRAILING_PUNC_RE = /^([\\w\\s\\-/]+)([:：….？?!！]+)$/;
  const CJK_RE = /[\\u4e00-\\u9fff]/;

  const exactMap = Object.create(null);
  const translatedSet = Object.create(null);
  const exactKeys = Object.keys(CFG.exactMap);
  for (let i = 0; i < exactKeys.length; i += 1) {
    const k = exactKeys[i];
    const v = CFG.exactMap[k];
    exactMap[k] = v;
    translatedSet[v] = 1;
  }

  const compiledPatterns = CFG.patternRules.map((r) => ({
    regex: new RegExp(r.source, r.flags || ''),
    replace: r.replace,
  }));

  let cacheHot = Object.create(null);
  let cacheCold = Object.create(null);
  let hotSize = 0;
  function cacheGet(key) {
    if (key in cacheHot) return cacheHot[key];
    if (key in cacheCold) return cacheCold[key];
    return undefined;
  }
  function cacheSet(key, val) {
    if (hotSize >= 1024) {
      cacheCold = cacheHot;
      cacheHot = Object.create(null);
      hotSize = 0;
    }
    cacheHot[key] = val;
    hotSize += 1;
    return val;
  }

  const originalTextMap = new WeakMap();
  const originalAttrMap = new WeakMap();
  const trackedTextNodes = new Set();
  const trackedElements = new Set();
  const pendingNodes = new Set();

  let enabled = CFG.defaultEnabled;
  try {
    const saved = win.localStorage?.getItem?.(STORAGE_KEY);
    if (saved === '0') enabled = false;
    if (saved === '1') enabled = true;
  } catch {
    // Ignore storage access restrictions
  }

  let isApplying = false;
  let rafId = 0;
  let observer = null;
  let dockEl = null;
  let pillEl = null;
  let statusDotEl = null;
  let labelEl = null;
  let metricsBtnEl = null;
  let popoverEl = null;
  let popoverOpen = false;
  let disposed = false;

  let currentMetrics = CFG.initialMetrics || null;
  let currentLedger = CFG.initialLedger || { activeAccountId: null, accounts: [] };
  let activeTab = 'current';
  let ledgerFocus = 'all';
  let hideEmails = false;
  try {
    hideEmails = win.localStorage?.getItem?.('agy_zh_hide_email_v1') === '1';
  } catch {
    // Ignore storage read error
  }
  const pendingLedgerOps = [];
  let cachedCsrfToken = null;
  let origFetch = null;
  let metricsTimer = null;
  let lastQuotaFetchAt = 0;
  let lastUserStatusCache = null;
  let lastQuotaSummaryCache = null;

  function fmtTokens(n) {
    const v = Number(n) || 0;
    if (v >= 1e6) return (v / 1e6).toFixed(2).replace(/\\.00$/, '') + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\\.0$/, '') + 'k';
    return String(Math.round(v));
  }

  function fmtResetEta(isoStr) {
    if (!isoStr) return '';
    const targetMs = Date.parse(isoStr);
    if (!Number.isFinite(targetMs)) return '';
    const diffSec = Math.round((targetMs - Date.now()) / 1000);
    if (diffSec <= 0) return '即将重置';
    const d = Math.floor(diffSec / 86400);
    const h = Math.floor((diffSec % 86400) / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    if (d > 0) return d + ' 天 ' + h + ' 小时后重置';
    if (h > 0) return h + ' 小时 ' + m + ' 分后重置';
    return Math.max(1, m) + ' 分钟后重置';
  }

  function fmtClock(ts) {
    if (!ts) return '--:--:--';
    const d = new Date(ts);
    const pad = (x) => String(x).padStart(2, '0');
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function parseDurSec(raw) {
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw >= 0 ? raw : 0;
    if (typeof raw !== 'string') return 0;
    const s = raw.trim();
    const ms = s.match(/^(\\d+(?:\\.\\d+)?)ms$/i);
    if (ms) return Number(ms[1]) / 1000;
    const sec = s.match(/^(\\d+(?:\\.\\d+)?)s$/i);
    if (sec) return Number(sec[1]);
    return 0;
  }

  function toPosInt(val) {
    const n = Number(val);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  }

  function summarizeGmLocal(list) {
    if (!Array.isArray(list) || list.length === 0) return null;
    let calls = 0;
    let totalInput = 0;
    let totalCacheRead = 0;
    let totalOutput = 0;
    let totalThinking = 0;
    let totalResponse = 0;
    let spdOut = 0;
    let spdSec = 0;
    let last = null;
    let lastTimed = null;
    for (let i = 0; i < list.length; i += 1) {
      const cm = list[i]?.chatModel;
      const u = cm?.usage;
      if (!cm || !u) continue;
      calls += 1;
      const inp = toPosInt(u.inputTokens);
      const cr = toPosInt(u.cacheReadTokens);
      const out = toPosInt(u.outputTokens);
      const th = toPosInt(u.thinkingOutputTokens);
      const rp = toPosInt(u.responseOutputTokens);
      const sSec = parseDurSec(cm.streamingDuration);
      const tSec = parseDurSec(cm.timeToFirstToken);
      totalInput += inp;
      totalCacheRead += cr;
      totalOutput += out;
      totalThinking += th;
      totalResponse += rp;
      if (out > 0 && sSec > 0.05) {
        spdOut += out;
        spdSec += sSec;
        lastTimed = { out, th, rp, sSec, tSec };
      }
      const ctxMeta = cm.chatStartMetadata?.contextWindowMetadata;
      last = {
        modelDisplayName: cm.modelDisplayName || null,
        responseModel: cm.responseModel || null,
        modelEnum: cm.model || u.model || null,
        inp,
        cr,
        out,
        th,
        rp,
        sSec,
        tSec,
        ctxUsed: toPosInt(ctxMeta?.estimatedTokensUsed),
        ctxMax: toPosInt(ctxMeta?.maxContextTokens),
      };
    }
    if (!last) return null;
    const speedSrc = last.out > 0 && last.sSec > 0.05 ? last : lastTimed;
    const lastTokPerSec = speedSrc && speedSrc.out > 0 && speedSrc.sSec > 0.05 ? Number((speedSrc.out / speedSrc.sSec).toFixed(1)) : null;
    const avgTokPerSec = spdOut > 0 && spdSec > 0.05 ? Number((spdOut / spdSec).toFixed(1)) : null;
    const lastDen = last.inp + last.cr;
    const avgDen = totalInput + totalCacheRead;
    const ctxUsed = last.ctxUsed || lastDen;
    const ctxMax = last.ctxMax || 0;
    return {
      calls,
      modelDisplayName: last.modelDisplayName,
      responseModel: last.responseModel,
      modelEnum: last.modelEnum,
      lastTokPerSec,
      avgTokPerSec,
      lastTtftSec: speedSrc && speedSrc.tSec > 0 ? Number(speedSrc.tSec.toFixed(2)) : null,
      lastStreamSec: speedSrc && speedSrc.sSec > 0 ? Number(speedSrc.sSec.toFixed(2)) : null,
      lastOutputTokens: speedSrc?.out || last.out,
      lastThinkingTokens: speedSrc?.th || last.th,
      lastResponseTokens: speedSrc?.rp || last.rp,
      lastCacheHitRate: lastDen > 0 ? Number(((last.cr / lastDen) * 100).toFixed(1)) : null,
      contextUsed: ctxUsed,
      contextMax: ctxMax,
      contextPct: ctxMax > 0 && ctxUsed > 0 ? Number(Math.min(100, (ctxUsed / ctxMax) * 100).toFixed(1)) : null,
      totalInputTokens: totalInput,
      totalCacheReadTokens: totalCacheRead,
      totalOutputTokens: totalOutput,
      totalThinkingTokens: totalThinking,
      totalResponseTokens: totalResponse,
      avgCacheHitRate: avgDen > 0 ? Number(((totalCacheRead / avgDen) * 100).toFixed(1)) : null,
    };
  }

  function classifyFamilyLocal(text) {
    const s = String(text || '').toLowerCase();
    if (/claude|anthropic|sonnet|opus|haiku|gpt|openai|3p/.test(s)) {
      return { id: 'claude_gpt', label: 'Claude / GPT' };
    }
    return { id: 'gemini', label: 'Gemini' };
  }

  function normBucketLocal(b) {
    if (!b || typeof b.remainingFraction !== 'number') return null;
    return {
      remainingPct: Number((Math.max(0, Math.min(1, b.remainingFraction)) * 100).toFixed(1)),
      resetTime: typeof b.resetTime === 'string' && b.resetTime ? b.resetTime : null,
    };
  }

  function summarizeQuotaLocal(qs, us, activeHint) {
    const planName = us?.userStatus?.planStatus?.planInfo?.planName || null;
    const activeFam = classifyFamilyLocal(activeHint);
    const rawGroups = qs?.response?.groups;
    const byId = new Map();

    if (Array.isArray(rawGroups) && rawGroups.length > 0) {
      for (let i = 0; i < rawGroups.length; i += 1) {
        const grp = rawGroups[i];
        const buckets = Array.isArray(grp?.buckets) ? grp.buckets : [];
        const hint = [grp?.displayName, grp?.description, ...buckets.map((b) => b?.bucketId)].join(' ');
        const fam = classifyFamilyLocal(hint);
        let entry = byId.get(fam.id);
        if (!entry) {
          entry = { id: fam.id, label: fam.label, fiveHour: null, weekly: null };
          byId.set(fam.id, entry);
        }
        for (let j = 0; j < buckets.length; j += 1) {
          const b = buckets[j];
          const norm = normBucketLocal(b);
          if (!norm) continue;
          const wk = String(b?.window || b?.bucketId || b?.displayName || '').toLowerCase();
          if (wk.includes('week')) entry.weekly = norm;
          else if (wk.includes('5h') || wk.includes('five')) entry.fiveHour = norm;
        }
      }
    } else {
      const configs = us?.userStatus?.cascadeModelConfigData?.clientModelConfigs || [];
      for (let i = 0; i < configs.length; i += 1) {
        const cfg = configs[i];
        const norm = normBucketLocal(cfg?.quotaInfo);
        if (!norm) continue;
        const fam = classifyFamilyLocal((cfg.label || '') + ' ' + (cfg.modelOrAlias?.model || ''));
        if (!byId.has(fam.id)) {
          byId.set(fam.id, { id: fam.id, label: fam.label, fiveHour: norm, weekly: null });
        }
      }
    }

    const groups = ['gemini', 'claude_gpt'].map((id) => byId.get(id)).filter(Boolean);
    const activeQuota = byId.get(activeFam.id) || groups[0] || null;
    return { planName, activeFamily: activeQuota?.id || activeFam.id, activeQuota, groups };
  }

  function getActiveCascadeId() {
    const p = String(win.location?.pathname || '');
    const m = p.match(/\\/c\\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i);
    return m ? m[1] : currentMetrics?.cascadeId || null;
  }

  async function pollSameOriginMetrics(forceQuota = false) {
    if (disposed || !cachedCsrfToken || typeof origFetch !== 'function') return false;
    if (doc.hidden && !forceQuota) return false;
    const cid = getActiveCascadeId();
    const call = async (method, body) => {
      const r = await origFetch.call(win, '/exa.language_server_pb.LanguageServerService/' + method, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-codeium-csrf-token': cachedCsrfToken,
        },
        body: JSON.stringify(body || {}),
      });
      if (!r.ok) return null;
      return r.json();
    };

    try {
      const now = Date.now();
      const needQuota = forceQuota || !lastQuotaSummaryCache || now - lastQuotaFetchAt > 30000;
      const [gmRes, usRes, qsRes] = await Promise.all([
        cid ? call('GetCascadeTrajectoryGeneratorMetadata', { cascadeId: cid }).catch(() => null) : Promise.resolve(null),
        needQuota ? call('GetUserStatus', {}).catch(() => null) : Promise.resolve(null),
        needQuota ? call('RetrieveUserQuotaSummary', {}).catch(() => null) : Promise.resolve(null),
      ]);
      if (usRes) lastUserStatusCache = usRes;
      if (qsRes) lastQuotaSummaryCache = qsRes;
      if (usRes || qsRes) lastQuotaFetchAt = now;

      const usage = summarizeGmLocal(gmRes?.generatorMetadata) || currentMetrics?.usage || null;
      const activeHint = [usage?.modelDisplayName, usage?.responseModel, usage?.modelEnum].filter(Boolean).join(' ');
      const quota =
        lastQuotaSummaryCache || lastUserStatusCache
          ? summarizeQuotaLocal(lastQuotaSummaryCache, lastUserStatusCache, activeHint)
          : currentMetrics?.quota || null;
      if (usage || quota) {
        updateMetrics({
          ok: true,
          updatedAt: now,
          cascadeId: cid,
          usage,
          quota,
        });
        return true;
      }
    } catch {
      // Ignore transient RPC poll errors
    }
    return false;
  }

  function installPassiveFetchTap() {
    if (typeof win.fetch !== 'function' || origFetch) return;
    origFetch = win.fetch;
    win.fetch = function agyZhFetchTap(input, init) {
      try {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url && url.includes('/exa.language_server_pb.LanguageServerService/')) {
          const headers = init?.headers || (typeof input === 'object' ? input?.headers : null);
          let token = null;
          if (headers) {
            if (typeof headers.get === 'function') {
              token = headers.get('x-codeium-csrf-token');
            } else if (Array.isArray(headers)) {
              for (let i = 0; i < headers.length; i += 1) {
                if (String(headers[i][0] || '').toLowerCase() === 'x-codeium-csrf-token') {
                  token = headers[i][1];
                  break;
                }
              }
            } else if (typeof headers === 'object') {
              for (const k of Object.keys(headers)) {
                if (k.toLowerCase() === 'x-codeium-csrf-token') {
                  token = headers[k];
                  break;
                }
              }
            }
          }
          if (typeof token === 'string' && token.length >= 16) {
            const firstCapture = !cachedCsrfToken;
            cachedCsrfToken = token;
            if (firstCapture) {
              setTimeout(() => { pollSameOriginMetrics(true); }, 250);
            }
          }
        }
      } catch {
        // Never interfere with host fetch
      }
      return origFetch.apply(this, arguments);
    };
  }

  function applyPatterns(norm) {
    for (let i = 0; i < compiledPatterns.length; i += 1) {
      const rule = compiledPatterns[i];
      if (rule.regex.test(norm)) {
        return norm.replace(rule.regex, rule.replace);
      }
    }
    return null;
  }

  function translateUnit(norm) {
    if (!norm || norm.length > 512) return null;
    const hit = cacheGet(norm);
    if (hit !== undefined) return hit;

    if (norm in exactMap) return cacheSet(norm, exactMap[norm]);
    if (norm in translatedSet || !/[A-Za-z]/.test(norm) || SKIP_TEXT_RE.test(norm)) {
      return cacheSet(norm, null);
    }
    if (CJK_RE.test(norm) && !/[A-Za-z]{2,}/.test(norm)) {
      return cacheSet(norm, null);
    }

    const pat = applyPatterns(norm);
    if (pat !== null && pat !== norm) return cacheSet(norm, pat);

    const puncMatch = norm.match(TRAILING_PUNC_RE);
    if (puncMatch) {
      const base = puncMatch[1].trim();
      if (base && base in exactMap) {
        const punc = puncMatch[2] === ':' ? '：' : puncMatch[2];
        return cacheSet(norm, exactMap[base] + punc);
      }
    }

    if (norm.indexOf('+') !== -1) {
      const hm = norm.match(HOTKEY_SUFFIX_RE);
      if (hm && hm.index > 0) {
        const base = norm.slice(0, hm.index).trim();
        if (base && base in exactMap) {
          return cacheSet(norm, exactMap[base] + ' ' + hm[1].trim());
        }
      }
    }

    if (norm.indexOf('. ') !== -1 || norm.indexOf('! ') !== -1 || norm.indexOf('? ') !== -1) {
      const parts = norm.split(/([.!?]\\s+)/);
      if (parts.length >= 3) {
        let anyTranslated = false;
        const out = [];
        for (let i = 0; i < parts.length; i += 1) {
          const seg = parts[i];
          if (!seg) continue;
          if (/^[.!?]\\s+$/.test(seg)) {
            out.push(seg.charAt(0) === '.' ? '。' : seg.trim());
            continue;
          }
          const tSeg = seg.trim();
          const sub =
            (tSeg in exactMap ? exactMap[tSeg] : null) ||
            (tSeg + '.' in exactMap ? exactMap[tSeg + '.'] : null) ||
            applyPatterns(tSeg);
          if (!sub) return cacheSet(norm, null);
          anyTranslated = true;
          out.push(sub.replace(/[。.]+$/, ''));
        }
        if (anyTranslated) return cacheSet(norm, out.join('').trim());
      }
    }

    return cacheSet(norm, null);
  }

  function translateString(raw) {
    if (typeof raw !== 'string') return null;
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const norm = trimmed.replace(/\\s+/g, ' ');
    const out = translateUnit(norm);
    if (!out || out === norm) return null;
    const idx = raw.indexOf(trimmed);
    return raw.slice(0, idx) + out + raw.slice(idx + trimmed.length);
  }

  function isUiSelfOrCodeHost(el) {
    let cur = el;
    let depth = 0;
    while (cur && depth < 12) {
      if (cur.nodeType === 1) {
        if (cur.getAttribute?.('data-agy-zh-ui') === '1') return true;
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls && (cls.includes('monaco-editor') || cls.includes('xterm'))) {
          return true;
        }
      }
      cur = cur.parentNode;
      depth += 1;
    }
    return false;
  }

  function isChatProseHost(el) {
    let cur = el;
    let sawSelectText = false;
    let depth = 0;
    while (cur && depth < 10) {
      if (cur.nodeType === 1) {
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls && cls.includes('select-text')) sawSelectText = true;
        const tid = cur.getAttribute?.('data-testid');
        if (tid === 'worked-for-collapsible' || tid === 'model-selector-trigger') {
          return false;
        }
        if (sawSelectText && (tid === 'agent-response' || tid === 'user-message')) {
          return true;
        }
      }
      cur = cur.parentNode;
      depth += 1;
    }
    return false;
  }

  function isSkippedTextHost(el) {
    let cur = el;
    let depth = 0;
    while (cur && depth < 12) {
      if (cur.nodeType === 1) {
        if (SKIP_TAGS.has(cur.tagName)) return true;
        if (cur.getAttribute?.('data-agy-zh-ui') === '1') return true;
        if (cur.isContentEditable || cur.getAttribute?.('contenteditable') === 'true') {
          return true;
        }
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls && (cls.includes('monaco-editor') || cls.includes('xterm'))) {
          return true;
        }
      }
      cur = cur.parentNode;
      depth += 1;
    }
    return isChatProseHost(el);
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    const parent = node.parentNode;
    if (!parent || isSkippedTextHost(parent)) return;

    const current = node.nodeValue;
    const translated = translateString(current);
    if (!translated) return;

    if (!originalTextMap.has(node)) {
      originalTextMap.set(node, current);
    }
    trackedTextNodes.add(node);
    node.nodeValue = translated;
  }

  function processElementAttrs(el) {
    if (!el || el.nodeType !== 1 || isUiSelfOrCodeHost(el)) return;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
    for (let i = 0; i < ATTRS.length; i += 1) {
      const attr = ATTRS[i];
      const val = el.getAttribute?.(attr);
      if (!val) continue;
      const translated = translateString(val);
      if (!translated) continue;
      let saved = originalAttrMap.get(el);
      if (!saved) {
        saved = Object.create(null);
        originalAttrMap.set(el, saved);
      }
      if (!(attr in saved)) {
        saved[attr] = val;
      }
      trackedElements.add(el);
      el.setAttribute(attr, translated);
    }
  }

  function walkAndTranslate(root) {
    if (!root || !enabled || disposed) return;
    if (root.nodeType === 3) {
      processTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) {
      return;
    }
    if (root.nodeType === 1) {
      processElementAttrs(root);
      if (isSkippedTextHost(root)) return;
    }

    const stack = [root];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (cur.shadowRoot) {
        stack.push(cur.shadowRoot);
      }
      const children = cur.childNodes;
      if (!children) continue;
      for (let i = children.length - 1; i >= 0; i -= 1) {
        const child = children[i];
        if (child.nodeType === 3) {
          processTextNode(child);
        } else if (child.nodeType === 1) {
          processElementAttrs(child);
          if (!isSkippedTextHost(child) && (child.childNodes?.length > 0 || child.shadowRoot)) {
            stack.push(child);
          }
        }
      }
    }
  }

  function restoreAll() {
    isApplying = true;
    try {
      for (const node of trackedTextNodes) {
        if (originalTextMap.has(node)) {
          node.nodeValue = originalTextMap.get(node);
        }
      }
      trackedTextNodes.clear();

      for (const el of trackedElements) {
        const saved = originalAttrMap.get(el);
        if (!saved) continue;
        for (const attr of Object.keys(saved)) {
          el.setAttribute?.(attr, saved[attr]);
        }
      }
      trackedElements.clear();
    } finally {
      isApplying = false;
    }
  }

  function applyFullPass() {
    if (!enabled || disposed) return;
    isApplying = true;
    try {
      walkAndTranslate(doc.body || doc.documentElement);
    } finally {
      isApplying = false;
    }
    syncPill();
  }

  function flushPending() {
    rafId = 0;
    if (!enabled || disposed || pendingNodes.size === 0) {
      pendingNodes.clear();
      return;
    }
    isApplying = true;
    try {
      let processed = 0;
      for (const node of pendingNodes) {
        pendingNodes.delete(node);
        if (node.isConnected !== false) {
          walkAndTranslate(node);
        }
        processed += 1;
        if (processed >= 250) break;
      }
    } finally {
      isApplying = false;
    }
    syncPill();
    if (pendingNodes.size > 0) {
      scheduleFlush();
    }
  }

  function scheduleFlush() {
    if (rafId || disposed) return;
    if (typeof win.requestAnimationFrame === 'function') {
      rafId = win.requestAnimationFrame(flushPending);
    } else {
      rafId = setTimeout(flushPending, 16);
    }
  }

  function getActiveCounts() {
    let textCount = 0;
    for (const node of trackedTextNodes) {
      if (node.isConnected === false) {
        trackedTextNodes.delete(node);
      } else {
        textCount += 1;
      }
    }
    let attrCount = 0;
    for (const el of trackedElements) {
      if (el.isConnected === false) {
        trackedElements.delete(el);
      } else {
        attrCount += 1;
      }
    }
    return { textCount, attrCount, total: textCount + attrCount };
  }

  function mk(tag, cls, text) {
    const el = doc.createElement(tag);
    el.setAttribute('data-agy-zh-ui', '1');
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }

  function clearChildren(el) {
    if (!el) return;
    while (el.childNodes && el.childNodes.length > 0) {
      const ch = el.childNodes[el.childNodes.length - 1];
      if (typeof ch.remove === 'function') ch.remove();
      else break;
    }
  }

  function syncMetricsBar() {
    if (!metricsBtnEl) return;
    clearChildren(metricsBtnEl);
    const u = currentMetrics?.usage;
    const q = currentMetrics?.quota;
    if (!u && !q) {
      metricsBtnEl.appendChild(mk('span', 'agy-m-dim', '用量待同步'));
      return;
    }

    const segs = [];
    if (u?.lastTokPerSec !== null && u?.lastTokPerSec !== undefined) {
      segs.push({ cls: 'agy-m-spd', text: u.lastTokPerSec + ' tok/s' });
    } else if (u?.avgTokPerSec !== null && u?.avgTokPerSec !== undefined) {
      segs.push({ cls: 'agy-m-spd', text: '均 ' + u.avgTokPerSec + ' tok/s' });
    }
    if (u?.contextPct !== null && u?.contextPct !== undefined) {
      const cCls = u.contextPct >= 85 ? 'agy-m-red' : u.contextPct >= 60 ? 'agy-m-amber' : 'agy-m-ctx';
      segs.push({ cls: cCls, text: '上下文 ' + u.contextPct + '%' });
    }
    if (u?.lastCacheHitRate !== null && u?.lastCacheHitRate !== undefined) {
      segs.push({ cls: 'agy-m-cache', text: '缓存 ' + u.lastCacheHitRate + '%', opt: true });
    }
    if (q?.activeQuota) {
      const fh = q.activeQuota.fiveHour;
      const wk = q.activeQuota.weekly;
      if (fh && wk) {
        segs.push({
          cls: 'agy-m-quota',
          text: '5H ' + Math.round(fh.remainingPct) + '% / 周 ' + Math.round(wk.remainingPct) + '%',
          opt: true,
        });
      } else if (fh) {
        segs.push({ cls: 'agy-m-quota', text: '5H ' + Math.round(fh.remainingPct) + '%', opt: true });
      } else if (wk) {
        segs.push({ cls: 'agy-m-quota', text: '周 ' + Math.round(wk.remainingPct) + '%', opt: true });
      }
    }

    if (segs.length === 0) {
      metricsBtnEl.appendChild(mk('span', 'agy-m-dim', '查看用量'));
      return;
    }

    for (let i = 0; i < segs.length; i += 1) {
      const optCls = segs[i].opt ? ' agy-m-opt' : '';
      metricsBtnEl.appendChild(mk('span', 'agy-m-item ' + segs[i].cls + optCls, segs[i].text));
    }
  }

  function fmtAge(isoStr) {
    if (!isoStr) return '未知时间';
    const ms = Date.now() - (Date.parse(isoStr) || 0);
    if (!Number.isFinite(ms) || ms < 60000) return '刚刚记录';
    const mins = Math.floor(ms / 60000);
    if (mins < 60) return mins + ' 分钟前';
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + ' 小时前';
    return Math.floor(hrs / 24) + ' 天前';
  }

  function maskEmailLocal(email) {
    const s = String(email || '').trim();
    const at = s.indexOf('@');
    if (at <= 0) return s || '未命名账号';
    return s.slice(0, Math.min(2, at)) + '***@' + s.slice(at + 1);
  }

  function deriveBucketLocal(bucket, observedAtIso, nowMs) {
    if (!bucket || typeof bucket.remainingPct !== 'number') {
      return { state: 'missing', effectivePct: null, recordedPct: null, resetAtMs: null };
    }
    const recordedPct = Number(Math.max(0, Math.min(100, bucket.remainingPct)).toFixed(1));
    const resetAtMs = bucket.resetTime ? Date.parse(bucket.resetTime) : NaN;
    const observedAtMs = observedAtIso ? Date.parse(observedAtIso) : NaN;
    if (!Number.isFinite(resetAtMs)) {
      return { state: recordedPct >= 99.9 ? 'full' : 'recorded', effectivePct: recordedPct, recordedPct, resetAtMs: null };
    }
    if (Number.isFinite(observedAtMs) && resetAtMs <= observedAtMs) {
      return { state: 'expired_at_capture', effectivePct: recordedPct, recordedPct, resetAtMs };
    }
    if (resetAtMs <= nowMs) {
      return { state: 'recovered', effectivePct: 100, recordedPct, resetAtMs };
    }
    return { state: 'active', effectivePct: recordedPct, recordedPct, resetAtMs };
  }

  function familyUsableLocal(grp, observedAtIso, nowMs) {
    if (!grp) return -1;
    const a = deriveBucketLocal(grp.fiveHour, observedAtIso, nowMs).effectivePct;
    const b = deriveBucketLocal(grp.weekly, observedAtIso, nowMs).effectivePct;
    const vals = [a, b].filter((v) => typeof v === 'number');
    return vals.length ? Math.min(...vals) : -1;
  }

  function rankAccountsLocal(list, focus, nowMs) {
    const score = (acc) => {
      const gs = Array.isArray(acc.groups) ? acc.groups : [];
      const gem = familyUsableLocal(gs.find((g) => g.id === 'gemini'), acc.observedAt, nowMs);
      const cl = familyUsableLocal(gs.find((g) => g.id === 'claude_gpt'), acc.observedAt, nowMs);
      if (focus === 'gemini') return gem;
      if (focus === 'claude_gpt') return cl;
      const v = [gem, cl].filter((x) => x >= 0);
      return v.length ? Math.max(...v) : -1;
    };
    return [...list].sort((a, b) => {
      const p = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (p !== 0) return p;
      const s = score(b) - score(a);
      if (Math.abs(s) > 0.05) return s;
      return (Date.parse(b.observedAt || '') || 0) - (Date.parse(a.observedAt || '') || 0);
    });
  }

  function queueLedgerOp(op, id, value) {
    pendingLedgerOps.push({ op, id, value });
    const list = Array.isArray(currentLedger?.accounts) ? [...currentLedger.accounts] : [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx >= 0) {
      if (op === 'pin') list[idx] = { ...list[idx], pinned: Boolean(value) };
      else if (op === 'note') list[idx] = { ...list[idx], note: String(value || '').slice(0, 60) };
      else if (op === 'delete') list.splice(idx, 1);
      currentLedger = { ...currentLedger, accounts: list };
      if (popoverOpen) renderPopover();
    }
  }

  function renderAccountsTab(container) {
    const nowMs = Date.now();
    const rawList = Array.isArray(currentLedger?.accounts) ? currentLedger.accounts : [];
    const activeId = currentLedger?.activeAccountId || null;

    const bar = mk('div', 'agy-acc-bar');
    const pills = mk('div', 'agy-acc-pills');
    for (const [key, lbl] of [
      ['all', '推荐'],
      ['gemini', 'Gemini'],
      ['claude_gpt', 'Claude/GPT'],
    ]) {
      const b = mk('button', 'agy-acc-pill' + (ledgerFocus === key ? ' is-on' : ''), lbl);
      b.type = 'button';
      b.addEventListener('click', () => {
        ledgerFocus = key;
        renderPopover();
      });
      pills.appendChild(b);
    }
    const maskBtn = mk('button', 'agy-acc-pill' + (hideEmails ? ' is-on' : ''), hideEmails ? '已隐邮' : '隐邮');
    maskBtn.type = 'button';
    maskBtn.addEventListener('click', () => {
      hideEmails = !hideEmails;
      try { win.localStorage?.setItem?.('agy_zh_hide_email_v1', hideEmails ? '1' : '0'); } catch {}
      renderPopover();
    });
    bar.appendChild(pills);
    bar.appendChild(maskBtn);
    container.appendChild(bar);

    if (rawList.length === 0) {
      container.appendChild(mk('div', 'agy-acc-empty', '暂未记录其他账号，切号使用后自动入库并推算恢复时间。'));
      return;
    }

    const sorted = rankAccountsLocal(rawList, ledgerFocus, nowMs);
    const best = sorted[0];
    if (best) {
      const bGem = familyUsableLocal((best.groups || []).find((g) => g.id === 'gemini'), best.observedAt, nowMs);
      const bCl = familyUsableLocal((best.groups || []).find((g) => g.id === 'claude_gpt'), best.observedAt, nowMs);
      const bestName = hideEmails ? maskEmailLocal(best.email) : best.email;
      const parts = [];
      if (bGem >= 0) parts.push('Gemini ' + Math.round(bGem) + '%');
      if (bCl >= 0) parts.push('Claude ' + Math.round(bCl) + '%');
      container.appendChild(
        mk('div', 'agy-acc-best', '最优可用：' + bestName + (parts.length ? '（' + parts.join(' · ') + '）' : '')),
      );
    }

    const listEl = mk('div', 'agy-acc-list');
    for (let i = 0; i < sorted.length; i += 1) {
      const acc = sorted[i];
      const isCur = Boolean(activeId && acc.id === activeId);
      const card = mk('div', 'agy-acc-card' + (isCur ? ' is-cur' : ''));

      const top = mk('div', 'agy-p-row');
      const left = mk('div', 'agy-acc-id');
      if (isCur) left.appendChild(mk('span', 'agy-p-tag', '当前'));
      if (acc.pinned) left.appendChild(mk('span', 'agy-acc-pin-tag', '顶'));
      left.appendChild(mk('span', 'agy-acc-mail', hideEmails ? maskEmailLocal(acc.email) : acc.email));
      if (acc.planName) left.appendChild(mk('span', 'agy-p-badge', acc.planName));

      const ops = mk('div', 'agy-acc-ops');
      const pinBtn = mk('button', 'agy-mini-btn', acc.pinned ? '取顶' : '置顶');
      pinBtn.type = 'button';
      pinBtn.addEventListener('click', () => queueLedgerOp('pin', acc.id, !acc.pinned));
      const noteBtn = mk('button', 'agy-mini-btn', '备注');
      noteBtn.type = 'button';
      noteBtn.addEventListener('click', () => {
        if (typeof win.prompt === 'function') {
          const next = win.prompt('输入该账号备注（留空清除）：', acc.note || '');
          if (next !== null) queueLedgerOp('note', acc.id, next);
        }
      });
      const delBtn = mk('button', 'agy-mini-btn agy-mini-del', '删');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => queueLedgerOp('delete', acc.id, true));
      ops.appendChild(pinBtn);
      ops.appendChild(noteBtn);
      ops.appendChild(delBtn);
      top.appendChild(left);
      top.appendChild(ops);
      card.appendChild(top);

      const stack = mk('div', 'agy-acc-stack');
      for (const famId of ['gemini', 'claude_gpt']) {
        const g = (acc.groups || []).find((x) => x.id === famId);
        if (!g) continue;
        const col = mk('div', 'agy-acc-col');
        col.appendChild(mk('div', 'agy-acc-fam', g.label));
        for (const [wk, wlbl] of [['fiveHour', '5H 限额'], ['weekly', '周限额']]) {
          const d = deriveBucketLocal(g[wk], acc.observedAt, nowMs);
          if (d.state === 'missing') continue;
          const row = mk('div', 'agy-p-row agy-acc-wrow');
          row.appendChild(mk('span', 'agy-p-blbl', wlbl));
          let txt = d.effectivePct + '%';
          let vCls = 'agy-p-val-sm';
          if (d.state === 'recovered') {
            txt = '100% · 预计恢复';
            vCls = 'agy-acc-rec';
          } else if (d.state === 'full') {
            txt = '100% · 满额';
          } else if (d.state === 'active' && d.resetAtMs) {
            txt = d.recordedPct + '% · ' + fmtResetEta(g[wk].resetTime).replace(/后重置$/, '后');
          }
          const valSpan = mk('span', vCls, txt);
          if (d.state === 'recovered') valSpan.title = '原记录 ' + d.recordedPct + '%，已过预计重置时间';
          row.appendChild(valSpan);
          col.appendChild(row);
          const barEl = mk('div', 'agy-p-bar agy-bar-thin');
          const fill = mk('div', 'agy-p-fill');
          fill.style.width = Math.max(0, Math.min(100, d.effectivePct ?? 0)) + '%';
          fill.style.background =
            d.state === 'recovered' ? '#34d399'
              : (d.effectivePct ?? 0) <= 15 ? '#ef4444'
              : (d.effectivePct ?? 0) <= 40 ? '#f59e0b' : '#22c55e';
          barEl.appendChild(fill);
          col.appendChild(barEl);
        }
        stack.appendChild(col);
      }
      card.appendChild(stack);

      if (acc.tokenStats && acc.tokenStats.totalTokens > 0) {
        const ts = acc.tokenStats;
        const tParts = [
          'Token ' + fmtTokens(ts.totalTokens),
          '输出 ' + fmtTokens(ts.outputTokens || 0),
        ];
        if (ts.avgCacheHitRate != null) tParts.push('缓存 ' + ts.avgCacheHitRate + '%');
        if (ts.avgTokPerSec != null) tParts.push(ts.avgTokPerSec + ' t/s');
        card.appendChild(mk('div', 'agy-acc-tok', tParts.join(' · ')));
      }

      const metaLine = [fmtAge(acc.observedAt), acc.note ? '备注：' + acc.note : ''].filter(Boolean).join(' · ');
      card.appendChild(mk('div', 'agy-acc-meta', metaLine));
      listEl.appendChild(card);
    }
    container.appendChild(listEl);

    const upcoming = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const acc = rawList[i];
      for (const g of acc.groups || []) {
        for (const [wk, wlbl] of [['fiveHour', '5H'], ['weekly', '周限']]) {
          const b = g?.[wk];
          const d = deriveBucketLocal(b, acc.observedAt, nowMs);
          if (d.state === 'active' && d.recordedPct < 99.9 && d.resetAtMs > nowMs && d.resetAtMs <= nowMs + 86400000) {
            upcoming.push({
              mail: hideEmails ? maskEmailLocal(acc.email) : acc.email,
              tag: g.label + ' ' + wlbl,
              eta: fmtResetEta(b.resetTime),
              ms: d.resetAtMs,
            });
          }
        }
      }
    }
    upcoming.sort((a, b) => a.ms - b.ms);
    if (upcoming.length > 0) {
      const uBox = mk('div', 'agy-p-sec');
      uBox.appendChild(mk('div', 'agy-p-k', '24 小时内预计恢复（' + upcoming.length + ' 项）'));
      for (let i = 0; i < Math.min(4, upcoming.length); i += 1) {
        const it = upcoming[i];
        const r = mk('div', 'agy-p-row agy-acc-up');
        r.appendChild(mk('span', 'agy-acc-up-l', it.mail + ' · ' + it.tag));
        r.appendChild(mk('span', 'agy-p-val-sm', it.eta));
        uBox.appendChild(r);
      }
      container.appendChild(uBox);
    }
  }

  function renderPopover() {
    if (!popoverEl) return;
    popoverEl.style.display = popoverOpen ? 'block' : 'none';
    if (!popoverOpen) return;

    clearChildren(popoverEl);
    const u = currentMetrics?.usage || {};
    const q = currentMetrics?.quota || {};
    const accCount = Array.isArray(currentLedger?.accounts) ? currentLedger.accounts.length : 0;

    const tabs = mk('div', 'agy-p-tabs');
    for (const [key, lbl] of [
      ['current', '当前监控'],
      ['accounts', '多号额度 (' + accCount + ')'],
    ]) {
      const tBtn = mk('button', 'agy-p-tab' + (activeTab === key ? ' is-on' : ''), lbl);
      tBtn.type = 'button';
      tBtn.addEventListener('click', () => {
        activeTab = key;
        renderPopover();
      });
      tabs.appendChild(tBtn);
    }
    popoverEl.appendChild(tabs);

    if (activeTab === 'accounts') {
      renderAccountsTab(popoverEl);
      const footAcc = mk('div', 'agy-p-foot');
      footAcc.appendChild(mk('span', 'agy-p-s', '离线过重置自动标「预计恢复」，不覆写原记录'));
      const closeBtnAcc = mk('button', 'agy-p-btn', '收起');
      closeBtnAcc.type = 'button';
      closeBtnAcc.addEventListener('click', () => {
        popoverOpen = false;
        renderPopover();
      });
      footAcc.appendChild(closeBtnAcc);
      popoverEl.appendChild(footAcc);
      return;
    }

    const head = mk('div', 'agy-p-head');
    const titleWrap = mk('div', 'agy-p-title-wrap');
    titleWrap.appendChild(mk('span', 'agy-p-title', '用量与吞吐监控'));
    if (q.planName) titleWrap.appendChild(mk('span', 'agy-p-badge', q.planName));
    head.appendChild(titleWrap);
    const modelLine = [u.modelDisplayName, u.responseModel].filter(Boolean).join(' · ') || '等待模型数据';
    head.appendChild(mk('div', 'agy-p-sub', modelLine));
    popoverEl.appendChild(head);

    const grid = mk('div', 'agy-p-grid');
    const addCard = (lbl, mainVal, subVal, valCls) => {
      const card = mk('div', 'agy-p-card');
      card.appendChild(mk('div', 'agy-p-k', lbl));
      card.appendChild(mk('div', 'agy-p-v ' + (valCls || ''), mainVal));
      card.appendChild(mk('div', 'agy-p-s', subVal));
      grid.appendChild(card);
    };

    addCard(
      '实时输出速度',
      u.lastTokPerSec != null ? u.lastTokPerSec + ' tok/s' : '--',
      u.avgTokPerSec != null ? '会话均值 ' + u.avgTokPerSec + ' tok/s' : '尚无流式样本',
      'agy-m-spd',
    );
    addCard(
      '首字延迟 (TTFT)',
      u.lastTtftSec != null ? u.lastTtftSec + 's' : '--',
      u.lastStreamSec != null ? '生成耗时 ' + u.lastStreamSec + 's' : '等待请求',
      '',
    );
    addCard(
      '缓存命中率',
      u.lastCacheHitRate != null ? u.lastCacheHitRate + '%' : '--',
      u.avgCacheHitRate != null ? '会话累计 ' + u.avgCacheHitRate + '%' : '未命中缓存',
      'agy-m-cache',
    );
    addCard(
      '本轮输出 Token',
      u.lastOutputTokens ? fmtTokens(u.lastOutputTokens) : '--',
      '思考 ' + fmtTokens(u.lastThinkingTokens || 0) + ' · 正文 ' + fmtTokens(u.lastResponseTokens || 0),
      '',
    );
    popoverEl.appendChild(grid);

    if (u.contextMax > 0) {
      const ctxBox = mk('div', 'agy-p-sec');
      const row = mk('div', 'agy-p-row');
      row.appendChild(mk('span', 'agy-p-k', '上下文窗口占用'));
      row.appendChild(
        mk(
          'span',
          'agy-p-val-sm',
          fmtTokens(u.contextUsed || 0) + ' / ' + fmtTokens(u.contextMax) + ' (' + (u.contextPct ?? 0) + '%)',
        ),
      );
      ctxBox.appendChild(row);
      const track = mk('div', 'agy-p-bar');
      const fill = mk('div', 'agy-p-fill');
      const pct = Math.max(0, Math.min(100, Number(u.contextPct) || 0));
      fill.style.width = pct + '%';
      fill.style.background = pct >= 85 ? '#ef4444' : pct >= 60 ? '#f59e0b' : '#38bdf8';
      track.appendChild(fill);
      ctxBox.appendChild(track);
      popoverEl.appendChild(ctxBox);
    }

    const totBox = mk('div', 'agy-p-sec agy-p-totals');
    totBox.appendChild(
      mk(
        'div',
        'agy-p-k',
        '本会话累计（' + (u.calls || 0) + ' 次请求）',
      ),
    );
    totBox.appendChild(
      mk(
        'div',
        'agy-p-tot-line',
        '非缓存输入 ' +
          fmtTokens(u.totalInputTokens || 0) +
          ' · 缓存读 ' +
          fmtTokens(u.totalCacheReadTokens || 0) +
          ' · 输出 ' +
          fmtTokens(u.totalOutputTokens || 0) +
          '（思考 ' +
          fmtTokens(u.totalThinkingTokens || 0) +
          '）',
      ),
    );
    popoverEl.appendChild(totBox);

    if (Array.isArray(q.groups) && q.groups.length > 0) {
      const qBox = mk('div', 'agy-p-sec');
      qBox.appendChild(mk('div', 'agy-p-k', '模型配额余量（5H / 周限）'));
      const renderBucketLine = (container, winLabel, bucket) => {
        if (!bucket) return;
        const bWrap = mk('div', 'agy-p-bwrap');
        const top = mk('div', 'agy-p-row');
        top.appendChild(mk('span', 'agy-p-blbl', winLabel));
        const eta = bucket.resetTime ? fmtResetEta(bucket.resetTime) : bucket.remainingPct >= 99.9 ? '满额' : '';
        top.appendChild(
          mk('span', 'agy-p-val-sm', bucket.remainingPct + '%' + (eta ? ' · ' + eta : '')),
        );
        bWrap.appendChild(top);
        const bar = mk('div', 'agy-p-bar');
        const fill = mk('div', 'agy-p-fill');
        fill.style.width = Math.max(0, Math.min(100, bucket.remainingPct)) + '%';
        fill.style.background =
          bucket.remainingPct <= 15 ? '#ef4444' : bucket.remainingPct <= 40 ? '#f59e0b' : '#22c55e';
        bar.appendChild(fill);
        bWrap.appendChild(bar);
        container.appendChild(bWrap);
      };

      for (let i = 0; i < q.groups.length; i += 1) {
        const g = q.groups[i];
        const card = mk('div', 'agy-p-qcard');
        const gHead = mk('div', 'agy-p-row');
        gHead.appendChild(mk('span', 'agy-p-qname', g.label));
        if (q.activeFamily && g.id === q.activeFamily) {
          gHead.appendChild(mk('span', 'agy-p-tag', '当前'));
        }
        card.appendChild(gHead);
        renderBucketLine(card, '5H 限额', g.fiveHour);
        renderBucketLine(card, '周限额', g.weekly);
        qBox.appendChild(card);
      }
      popoverEl.appendChild(qBox);
    }

    const foot = mk('div', 'agy-p-foot');
    foot.appendChild(mk('span', 'agy-p-s', '更新于 ' + fmtClock(currentMetrics?.updatedAt)));
    const acts = mk('div', 'agy-p-acts');
    const refBtn = mk('button', 'agy-p-btn', '刷新');
    refBtn.type = 'button';
    refBtn.addEventListener('click', () => {
      pollSameOriginMetrics(true);
    });
    const closeBtn = mk('button', 'agy-p-btn', '收起');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => {
      popoverOpen = false;
      renderPopover();
    });
    acts.appendChild(refBtn);
    acts.appendChild(closeBtn);
    foot.appendChild(acts);
    popoverEl.appendChild(foot);
  }

  function isDualWindowQuota(q) {
    return Boolean(
      q &&
        Array.isArray(q.groups) &&
        q.groups.length > 0 &&
        q.groups.some((g) => g && (g.fiveHour || g.weekly)),
    );
  }

  function updateLedger(ledgerPayload) {
    if (!ledgerPayload || !Array.isArray(ledgerPayload.accounts)) return;
    currentLedger = {
      activeAccountId: ledgerPayload.activeAccountId || currentLedger?.activeAccountId || null,
      accounts: ledgerPayload.accounts,
    };
    if (popoverOpen && activeTab === 'accounts') renderPopover();
  }

  function drainLedgerOps() {
    if (pendingLedgerOps.length === 0) return [];
    return pendingLedgerOps.splice(0, pendingLedgerOps.length);
  }

  function updateMetrics(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    if (
      currentMetrics &&
      isDualWindowQuota(currentMetrics.quota) &&
      snapshot.quota &&
      !isDualWindowQuota(snapshot.quota)
    ) {
      snapshot = { ...snapshot, quota: currentMetrics.quota };
    }
    currentMetrics = snapshot;
    syncMetricsBar();
    if (popoverOpen) renderPopover();
  }

  function syncPill() {
    if (!pillEl || !labelEl || !statusDotEl) return;
    const counts = getActiveCounts();
    pillEl.setAttribute('data-enabled', enabled ? '1' : '0');
    labelEl.textContent = enabled ? '中文' : 'EN';
    statusDotEl.style.background = enabled ? '#22c55e' : '#94a3b8';
    pillEl.title = enabled
      ? 'Antigravity 汉化已开启（已译 ' + counts.total + ' 处 · 词库 ' + exactKeys.length + ' 条）· 点击或按 Alt+Shift+Z 切换原版'
      : 'Antigravity 汉化已关闭（已无损还原）· 点击或按 Alt+Shift+Z 开启中文';
  }

  function setEnabled(next) {
    const target = Boolean(next);
    if (target === enabled) {
      syncPill();
      return enabled;
    }
    enabled = target;
    try {
      win.localStorage?.setItem?.(STORAGE_KEY, enabled ? '1' : '0');
    } catch {
      // Ignore storage write error
    }
    if (enabled) {
      applyFullPass();
    } else {
      pendingNodes.clear();
      restoreAll();
      syncPill();
    }
    return enabled;
  }

  function toggle() {
    return setEnabled(!enabled);
  }

  function onDocClickOutside(ev) {
    if (!popoverOpen || !popoverEl || !dockEl) return;
    const target = ev?.target;
    if (!target) return;
    let cur = target;
    while (cur) {
      if (cur === popoverEl || cur === dockEl) return;
      cur = cur.parentNode;
    }
    popoverOpen = false;
    renderPopover();
  }

  function positionDockInTopbar() {
    if (!dockEl || !win) return;
    const vw = Number(win.innerWidth) || 0;
    let rightPx = 204;
    if (vw > 0 && typeof doc.querySelectorAll === 'function') {
      const btns = doc.querySelectorAll('button');
      let minRightClusterX = vw;
      for (let i = 0; i < btns.length; i += 1) {
        const b = btns[i];
        if (!b || b.getAttribute?.('data-agy-zh-ui') === '1') continue;
        const r = b.getBoundingClientRect?.();
        if (!r || r.width < 12 || r.height < 12) continue;
        if (r.top >= 0 && r.top <= 42 && r.left > vw * 0.58) {
          if (r.left < minRightClusterX) minRightClusterX = r.left;
        }
      }
      if (minRightClusterX < vw) {
        rightPx = Math.max(120, Math.round(vw - minRightClusterX + 8));
      }
    }
    dockEl.style.right = rightPx + 'px';
    if (popoverEl) {
      popoverEl.style.right = Math.max(16, rightPx) + 'px';
    }
  }

  function mountUi() {
    if (!CFG.showToggle || !doc.head || !doc.body) return;

    for (const id of [STYLE_ID, DOCK_ID, PILL_ID, POPOVER_ID]) {
      const old = doc.getElementById?.(id);
      if (old) old.remove();
    }

    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('data-agy-zh-ui', '1');
    style.textContent =
      '#' + DOCK_ID + '{' +
      'position:fixed;top:11px;right:204px;z-index:2147483000;' +
      '-webkit-app-region:no-drag;' +
      'display:inline-flex;align-items:center;gap:2px;' +
      'height:28px;padding:0 5px;border-radius:999px;' +
      'border:1px solid rgba(148,163,184,0.24);' +
      'background:rgba(15,23,42,0.78);color:#f1f5f9;' +
      'font:500 11.5px/1 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;' +
      'backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);' +
      'box-shadow:0 2px 10px rgba(0,0,0,0.18);user-select:none;' +
      '}' +
      '#' + PILL_ID + ',#' + METRICS_BTN_ID + '{' +
      '-webkit-app-region:no-drag;' +
      'display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 7px;' +
      'border:none;border-radius:999px;background:transparent;color:inherit;' +
      'font:inherit;cursor:pointer;transition:background .14s ease;' +
      '}' +
      '#' + PILL_ID + ':hover,#' + METRICS_BTN_ID + ':hover{background:rgba(148,163,184,0.16);}' +
      '#' + DOCK_ID + ' .agy-zh-dot{width:6px;height:6px;border-radius:50%;display:inline-block;}' +
      '#' + DOCK_ID + ' .agy-d-sep{width:1px;height:13px;background:rgba(148,163,184,0.26);margin:0 1px;}' +
      '.agy-m-item{display:inline-flex;align-items:center;gap:5px;}' +
      '.agy-m-item+.agy-m-item::before{content:"·";opacity:.42;color:#94a3b8;}' +
      '.agy-m-spd{color:#38bdf8;font-variant-numeric:tabular-nums;}' +
      '.agy-m-ctx{color:#e2e8f0;font-variant-numeric:tabular-nums;}' +
      '.agy-m-amber{color:#fbbf24;font-variant-numeric:tabular-nums;}' +
      '.agy-m-red{color:#f87171;font-variant-numeric:tabular-nums;}' +
      '.agy-m-cache{color:#4ade80;font-variant-numeric:tabular-nums;}' +
      '.agy-m-quota{color:#c084fc;font-variant-numeric:tabular-nums;}' +
      '.agy-m-dim{color:#94a3b8;}' +
      '@media (max-width:1080px){#' + DOCK_ID + ' .agy-m-opt{display:none;}}' +
      '#' + POPOVER_ID + '{' +
      'position:fixed;top:46px;right:204px;z-index:2147483001;width:368px;max-width:calc(100vw - 32px);' +
      '-webkit-app-region:no-drag;' +
      'padding:13px 14px;border-radius:14px;border:1px solid rgba(148,163,184,0.26);' +
      'background:rgba(15,23,42,0.95);color:#f1f5f9;' +
      'font:400 12px/1.45 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;' +
      'backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);' +
      'box-shadow:0 16px 40px rgba(0,0,0,0.45);display:none;' +
      '}' +
      '.agy-p-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:3px;border-radius:9px;background:rgba(30,41,59,0.75);margin-bottom:10px;}' +
      '.agy-p-tab{border:none;border-radius:7px;padding:5px 8px;background:transparent;color:#94a3b8;font:500 12px/1.2 inherit;cursor:pointer;transition:all .14s ease;}' +
      '.agy-p-tab.is-on{background:rgba(56,189,248,0.2);color:#f8fafc;}' +
      '.agy-acc-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px;}' +
      '.agy-acc-pills{display:flex;gap:4px;}' +
      '.agy-acc-pill{padding:3px 7px;border-radius:6px;border:1px solid rgba(148,163,184,0.2);background:transparent;color:#94a3b8;font-size:11px;cursor:pointer;}' +
      '.agy-acc-pill.is-on{border-color:rgba(56,189,248,0.6);background:rgba(56,189,248,0.16);color:#e0f2fe;}' +
      '.agy-acc-best{padding:6px 9px;border-radius:8px;background:rgba(34,197,94,0.12);border:1px solid rgba(34,197,94,0.25);color:#86efac;font-size:11px;margin-bottom:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.agy-acc-empty{padding:16px 8px;text-align:center;color:#94a3b8;font-size:11.5px;}' +
      '.agy-acc-list{max-height:340px;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding-right:2px;}' +
      '.agy-acc-card{padding:8px 9px;border-radius:10px;background:rgba(30,41,59,0.62);border:1px solid rgba(148,163,184,0.16);}' +
      '.agy-acc-card.is-cur{border-color:rgba(56,189,248,0.45);}' +
      '.agy-acc-id{display:flex;align-items:center;gap:5px;min-width:0;flex:1;}' +
      '.agy-acc-mail{font-size:11.5px;font-weight:600;color:#f8fafc;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.agy-acc-pin-tag{font-size:10px;padding:1px 4px;border-radius:4px;background:rgba(251,191,36,0.2);color:#fde68a;}' +
      '.agy-acc-ops{display:flex;gap:3px;flex-shrink:0;}' +
      '.agy-mini-btn{padding:1px 5px;border-radius:5px;border:1px solid rgba(148,163,184,0.2);background:transparent;color:#94a3b8;font-size:10px;cursor:pointer;}' +
      '.agy-mini-btn:hover{color:#fff;border-color:rgba(148,163,184,0.5);}' +
      '.agy-mini-del:hover{color:#fca5a5;border-color:rgba(248,113,113,0.5);}' +
      '.agy-acc-stack{display:flex;flex-direction:column;gap:6px;margin-top:6px;}' +
      '.agy-acc-col{padding:6px 8px;border-radius:7px;background:rgba(15,23,42,0.55);}' +
      '.agy-acc-tok{font-size:10.5px;color:#7dd3fc;margin-top:5px;font-variant-numeric:tabular-nums;}' +
      '.agy-acc-fam{font-size:10.5px;font-weight:600;color:#cbd5e1;margin-bottom:3px;}' +
      '.agy-acc-wrow{margin-top:3px;}' +
      '.agy-bar-thin{height:4px;margin-top:3px;}' +
      '.agy-acc-rec{font-size:10.5px;color:#34d399;font-weight:600;}' +
      '.agy-acc-meta{font-size:10.5px;color:#64748b;margin-top:5px;}' +
      '.agy-acc-up{margin-top:4px;font-size:11px;}' +
      '.agy-acc-up-l{color:#cbd5e1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:210px;}' +
      '.agy-p-head{margin-bottom:10px;}' +
      '.agy-p-title-wrap{display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
      '.agy-p-title{font-size:13px;font-weight:600;color:#f8fafc;}' +
      '.agy-p-badge{font-size:11px;padding:1px 7px;border-radius:999px;background:rgba(56,189,248,0.18);color:#7dd3fc;}' +
      '.agy-p-sub{font-size:11px;color:#94a3b8;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.agy-p-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px;}' +
      '.agy-p-card{padding:8px 10px;border-radius:10px;background:rgba(30,41,59,0.72);border:1px solid rgba(148,163,184,0.14);}' +
      '.agy-p-k{font-size:11px;color:#94a3b8;}' +
      '.agy-p-v{font-size:15px;font-weight:600;color:#f8fafc;margin-top:2px;font-variant-numeric:tabular-nums;}' +
      '.agy-p-s{font-size:11px;color:#64748b;margin-top:2px;}' +
      '.agy-p-sec{padding-top:8px;margin-top:8px;border-top:1px solid rgba(148,163,184,0.14);}' +
      '.agy-p-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
      '.agy-p-val-sm{font-size:11px;color:#cbd5e1;font-variant-numeric:tabular-nums;}' +
      '.agy-p-bar{height:5px;border-radius:999px;background:rgba(148,163,184,0.18);overflow:hidden;margin-top:5px;}' +
      '.agy-p-fill{height:100%;border-radius:999px;transition:width .25s ease;}' +
      '.agy-p-tot-line{font-size:11px;color:#cbd5e1;margin-top:3px;}' +
      '.agy-p-qcard{margin-top:7px;padding:7px 9px;border-radius:9px;background:rgba(30,41,59,0.58);border:1px solid rgba(148,163,184,0.14);}' +
      '.agy-p-qname{font-size:11.5px;color:#f8fafc;font-weight:600;}' +
      '.agy-p-tag{font-size:10px;padding:1px 6px;border-radius:999px;background:rgba(34,197,94,0.18);color:#86efac;}' +
      '.agy-p-bwrap{margin-top:5px;}' +
      '.agy-p-blbl{font-size:11px;color:#94a3b8;}' +
      '.agy-p-foot{display:flex;align-items:center;justify-content:space-between;margin-top:10px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.14);}' +
      '.agy-p-acts{display:flex;gap:6px;}' +
      '.agy-p-btn{padding:3px 9px;border-radius:6px;border:1px solid rgba(148,163,184,0.26);background:rgba(30,41,59,0.8);color:#e2e8f0;font-size:11px;cursor:pointer;}' +
      '.agy-p-btn:hover{border-color:rgba(56,189,248,0.6);color:#fff;}';
    doc.head.appendChild(style);

    const dock = mk('div');
    dock.id = DOCK_ID;

    const btn = mk('button');
    btn.id = PILL_ID;
    btn.type = 'button';

    const dot = mk('span', 'agy-zh-dot');
    const text = mk('span');
    btn.appendChild(dot);
    btn.appendChild(text);
    btn.addEventListener('click', toggle);

    const sep = mk('span', 'agy-d-sep');

    const mBtn = mk('button');
    mBtn.id = METRICS_BTN_ID;
    mBtn.type = 'button';
    mBtn.title = '点击展开/收起实时 Token 吞吐与配额详情';
    mBtn.addEventListener('click', () => {
      popoverOpen = !popoverOpen;
      renderPopover();
      if (popoverOpen) pollSameOriginMetrics(true);
    });

    dock.appendChild(btn);
    dock.appendChild(sep);
    dock.appendChild(mBtn);
    doc.body.appendChild(dock);

    const pop = mk('div');
    pop.id = POPOVER_ID;
    doc.body.appendChild(pop);

    dockEl = dock;
    pillEl = btn;
    statusDotEl = dot;
    labelEl = text;
    metricsBtnEl = mBtn;
    popoverEl = pop;

    syncPill();
    syncMetricsBar();
    positionDockInTopbar();
  }

  function onKeyDown(ev) {
    if (ev && ev.altKey && ev.shiftKey && !ev.ctrlKey && !ev.metaKey) {
      if (String(ev.key || '').toLowerCase() === 'z') {
        ev.preventDefault?.();
        toggle();
      }
    }
  }

  function startObserver() {
    if (typeof win.MutationObserver !== 'function') return;
    const root = doc.body || doc.documentElement;
    if (!root) return;

    observer = new win.MutationObserver((mutations) => {
      if (isApplying || !enabled || disposed) return;
      for (let i = 0; i < mutations.length; i += 1) {
        const m = mutations[i];
        if (m.type === 'characterData' && m.target) {
          pendingNodes.add(m.target);
        } else if (m.type === 'attributes' && m.target) {
          pendingNodes.add(m.target);
        } else if (m.type === 'childList' && m.addedNodes) {
          for (let j = 0; j < m.addedNodes.length; j += 1) {
            pendingNodes.add(m.addedNodes[j]);
          }
        }
      }
      if (pendingNodes.size > 0) {
        scheduleFlush();
      }
    });

    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ATTRS,
    });
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (metricsTimer) {
      clearInterval(metricsTimer);
      metricsTimer = null;
    }
    if (origFetch) {
      try {
        win.fetch = origFetch;
      } catch {
        // Ignore fetch restore error
      }
      origFetch = null;
    }
    cachedCsrfToken = null;
    if (rafId) {
      if (typeof win.cancelAnimationFrame === 'function') {
        win.cancelAnimationFrame(rafId);
      } else {
        clearTimeout(rafId);
      }
      rafId = 0;
    }
    pendingNodes.clear();
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    win.removeEventListener?.('keydown', onKeyDown, true);
    win.removeEventListener?.('resize', positionDockInTopbar);
    doc.removeEventListener?.('click', onDocClickOutside, true);
    restoreAll();
    if (dockEl) {
      dockEl.remove();
      dockEl = null;
    }
    if (popoverEl) {
      popoverEl.remove();
      popoverEl = null;
    }
    pillEl = null;
    metricsBtnEl = null;
    const styleEl = doc.getElementById?.(STYLE_ID);
    if (styleEl) styleEl.remove();
    if (globalThis[GLOBAL_KEY] === api) {
      delete globalThis[GLOBAL_KEY];
    }
  }

  function getStats() {
    const counts = getActiveCounts();
    return {
      version: CFG.version,
      enabled,
      dictExactCount: exactKeys.length,
      dictPatternCount: compiledPatterns.length,
      translatedTextNodes: counts.textCount,
      translatedAttrElements: counts.attrCount,
      totalTranslated: counts.total,
      hasMetrics: Boolean(currentMetrics),
      lastTokPerSec: currentMetrics?.usage?.lastTokPerSec ?? null,
      contextPct: currentMetrics?.usage?.contextPct ?? null,
      trackedAccounts: Array.isArray(currentLedger?.accounts) ? currentLedger.accounts.length : 0,
    };
  }

  const api = {
    version: CFG.version,
    isEnabled: () => enabled,
    setEnabled,
    toggle,
    updateMetrics,
    getMetrics: () => currentMetrics,
    updateLedger,
    getLedger: () => currentLedger,
    drainLedgerOps,
    getStats,
    dispose,
  };

  globalThis[GLOBAL_KEY] = api;

  function boot() {
    if (disposed) return;
    installPassiveFetchTap();
    mountUi();
    win.addEventListener?.('keydown', onKeyDown, true);
    win.addEventListener?.('resize', positionDockInTopbar);
    doc.addEventListener?.('click', onDocClickOutside, true);
    startObserver();
    if (enabled) {
      applyFullPass();
    }
    metricsTimer = setInterval(() => {
      positionDockInTopbar();
      pollSameOriginMetrics(false);
    }, 3500);
  }

  if (doc.readyState === 'loading' && typeof doc.addEventListener === 'function') {
    doc.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  return { ok: true, stats: getStats() };
})();`;
}
