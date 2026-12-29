import { EXACT_MAP, PATTERN_RULES } from './zh-dict.mjs';
import { ACCENT_PRESETS, buildOpticalThemeCss, THEME_PRESETS } from './themes.mjs';

export const RUNTIME_VERSION = '1.0.0';

export function buildClientScript(options = {}) {
  const defaultEnabled = options.defaultEnabled !== false;
  const showToggle = options.showToggle !== false;
  const initialMetrics = options.initialMetrics || null;
  const initialLedger = options.initialLedger || { activeAccountId: null, accounts: [] };
  const initialCloudStatus = options.initialCloudStatus || {
    configured: false,
    url: '',
    state: 'unconfigured',
    lastSyncAt: null,
    lastError: null,
    accountCount: 0,
  };

  const themeMeta = Object.values(THEME_PRESETS).map((t) => ({
    id: t.id,
    label: t.label,
    mode: t.mode,
    swatch: t.swatch,
  }));
  const accentMeta = Object.values(ACCENT_PRESETS).map((a) => ({
    id: a.id,
    label: a.label,
    color: a.color || '#64748b',
  }));

  const configLiteral = JSON.stringify({
    version: RUNTIME_VERSION,
    defaultEnabled,
    showToggle,
    initialMetrics,
    initialLedger,
    initialCloudStatus,
    themeMeta,
    accentMeta,
    themeCss: buildOpticalThemeCss(),
    exactMap: EXACT_MAP,
    patternRules: PATTERN_RULES,
  });

  return `(() => {
  'use strict';
  const CFG = ${configLiteral};
  const GLOBAL_KEY = '__AGY_ZH__';
  const STORAGE_KEY = 'agy_zh_enabled_v1';
  const PREFS_KEY = 'agy_zh_prefs_v1';
  const STYLE_ID = 'agy-zh-style-v1';
  const THEME_STYLE_ID = 'agy-zh-theme-v1';
  const DOCK_ID = 'agy-zh-dock-v1';
  const PILL_ID = 'agy-zh-pill-v1';
  const METRICS_BTN_ID = 'agy-zh-metrics-btn-v1';
  const POPOVER_ID = 'agy-zh-popover-v1';

  if (globalThis[GLOBAL_KEY] && typeof globalThis[GLOBAL_KEY].dispose === 'function') {
    try {
      globalThis[GLOBAL_KEY].dispose();
    } catch {}
  }

  const doc = globalThis.document;
  const win = globalThis.window || globalThis;
  if (!doc) return { ok: false, reason: 'no-document' };
  const loc = win.location;
  if (loc && /^(?:http|https):$/i.test(String(loc.protocol || ''))) {
    const host = String(loc.hostname || '').toLowerCase();
    const isLoopback = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
    if (!isLoopback) return { ok: false, reason: 'foreign-origin' };
  }

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE',
    'TEXTAREA', 'INPUT', 'KBD', 'SAMP', 'SVG', 'MATH',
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

  const textStateMap = new WeakMap();
  const attrStateMap = new WeakMap();
  const trackedTextNodes = new Set();
  const trackedElements = new Set();
  const pendingNodes = new Set();

  let enabled = CFG.defaultEnabled;
  let prefs = {
    theme: 'native',
    accent: 'auto',
    dockPos: 'composer',
    compactDock: false,
    cleanDiff: true,
    codeCollapse: true,
    strictFocus: true,
    hideLangPillWhenOff: false,
  };
  try {
    const saved = win.localStorage?.getItem?.(STORAGE_KEY);
    if (saved === '0') enabled = false;
    if (saved === '1') enabled = true;
    const rawPrefs = win.localStorage?.getItem?.(PREFS_KEY);
    if (rawPrefs) {
      const parsed = JSON.parse(rawPrefs);
      if (parsed && typeof parsed === 'object') prefs = { ...prefs, ...parsed };
    }
  } catch {}

  let isApplying = false;
  let rafId = 0;
  let dockPosRafId = 0;
  let observer = null;
  let hostThemeObserver = null;
  let dockResizeObserver = null;
  let observedComposerEl = null;
  let codeTimer = null;
  let dockEl = null;
  let pillEl = null;
  let sepEl = null;
  let statusDotEl = null;
  let labelEl = null;
  let metricsBtnEl = null;
  let cloudDotEl = null;
  let ctxTrackFillEl = null;
  let popoverEl = null;
  let toastEl = null;
  let toastTimer = null;
  let popoverOpen = false;
  let disposed = false;

  let currentMetrics = CFG.initialMetrics || null;
  let currentLedger = CFG.initialLedger || { activeAccountId: null, accounts: [] };
  let currentCloudStatus = CFG.initialCloudStatus || { configured: false, url: '', state: 'unconfigured' };
  let activeTab = 'current';
  let ledgerFocus = 'all';
  let ledgerSort = 'usable';
  let ledgerGroup = '';
  let ledgerSearch = '';
  let ledgerSearchOpen = false;
  let ledgerExpandAll = false;
  let expandedAccId = null;
  let upcomingOpen = false;
  let editingAccId = null;
  let editDraft = { groupName: '', note: '', pinned: false };
  let confirmDeleteId = null;
  let confirmDeleteAt = 0;
  let confirmCloudClear = false;
  let cloudFormUrl = currentCloudStatus?.url || '';
  let cloudFormToken = '';
  let showTokenPlain = false;
  let cloudBusy = false;
  let cloudGuideOpen = null;
  let lastRenderedTab = null;
  let lastLedgerSig = '';
  let lastCloudStatusSig = '';
  let lastMetricsDataSig = '';
  let hideEmails = false;
  let accTickCounter = 0;
  try {
    hideEmails = win.localStorage?.getItem?.('agy_zh_hide_email_v1') === '1';
    ledgerExpandAll = win.localStorage?.getItem?.('agy_zh_acc_expand_v1') === '1';
    const savedSort = win.localStorage?.getItem?.('agy_zh_acc_sort_v1');
    if (savedSort === 'usable' || savedSort === 'reset' || savedSort === 'tokens') ledgerSort = savedSort;
  } catch {}
  const pendingLedgerOps = [];
  const pendingCloudActions = [];
  let cachedCsrfToken = null;
  let origFetch = null;
  let metricsTimer = null;
  let lastQuotaFetchAt = 0;
  let lastUserStatusCache = null;
  let lastQuotaSummaryCache = null;
  let lastComposerTypeAt = 0;

  function savePrefs() {
    try {
      win.localStorage?.setItem?.(PREFS_KEY, JSON.stringify(prefs));
    } catch {}
  }

  function isPopoverInputFocused() {
    const active = doc.activeElement;
    if (!active || !popoverEl) return false;
    const tag = String(active.tagName || '').toUpperCase();
    if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') return false;
    let cur = active;
    while (cur) {
      if (cur === popoverEl) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function detectHostDark() {
    const html = doc.documentElement;
    if (!html) return true;
    const inlineScheme = String(html.style?.colorScheme || '').toLowerCase();
    if (inlineScheme.includes('dark')) return true;
    if (inlineScheme.includes('light')) return false;
    if (typeof win.getComputedStyle === 'function') {
      try {
        const cs = win.getComputedStyle(html);
        const scheme = String(cs.colorScheme || '').toLowerCase();
        if (scheme.includes('dark') && !scheme.includes('light')) return true;
        if (scheme.includes('light') && !scheme.includes('dark')) return false;
        const bg = doc.body ? win.getComputedStyle(doc.body).backgroundColor : '';
        const m = bg.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/);
        if (m) {
          const lum = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]);
          return lum < 128;
        }
      } catch {}
    }
    return Boolean(win.matchMedia?.('(prefers-color-scheme: dark)')?.matches);
  }

  function resolveEffectiveMode() {
    const meta = CFG.themeMeta.find((t) => t.id === prefs.theme);
    if (meta && (meta.mode === 'dark' || meta.mode === 'light')) return meta.mode;
    return detectHostDark() ? 'dark' : 'light';
  }

  function applyThemePrefs() {
    const html = doc.documentElement;
    if (!html) return;
    const effMode = resolveEffectiveMode();
    html.setAttribute('data-agy-eff-mode', effMode);
    if (prefs.theme && prefs.theme !== 'native') html.setAttribute('data-agy-theme', prefs.theme);
    else html.removeAttribute('data-agy-theme');
    if (prefs.accent && prefs.accent !== 'auto') html.setAttribute('data-agy-accent', prefs.accent);
    else html.removeAttribute('data-agy-accent');
    if (prefs.cleanDiff) html.setAttribute('data-agy-clean-diff', '1');
    else html.removeAttribute('data-agy-clean-diff');
    if (dockEl) dockEl.setAttribute('data-mode', effMode);
    if (popoverEl) popoverEl.setAttribute('data-mode', effMode);
    if (pillEl && sepEl) {
      const hidePill = !enabled && prefs.hideLangPillWhenOff;
      pillEl.style.display = hidePill ? 'none' : '';
      sepEl.style.display = hidePill ? 'none' : '';
    }
    syncMetricsBar();
    enhanceCodeBlocks();
  }

  function showToast(msg) {
    if (!doc.body) return;
    if (!toastEl) {
      toastEl = mk('div', 'agy-toast');
      toastEl.id = 'agy-zh-toast-v1';
      toastEl.setAttribute('role', 'status');
      toastEl.setAttribute('aria-live', 'polite');
      doc.body.appendChild(toastEl);
    }
    toastEl.setAttribute('data-mode', resolveEffectiveMode());
    toastEl.textContent = msg;
    toastEl.className = 'agy-toast is-show';
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toastEl) toastEl.className = 'agy-toast';
    }, 2200);
  }

  function copyText(text, label) {
    if (!text) return;
    const nav = win.navigator;
    if (nav?.clipboard?.writeText) {
      nav.clipboard.writeText(text).then(
        () => showToast('已复制 ' + (label || text)),
        () => showToast('复制失败，请手动复制'),
      );
      return;
    }
    showToast(label || text);
  }

  function enhanceCodeBlocks() {
    if (!doc.querySelectorAll) return;
    if (!prefs.codeCollapse) {
      const bars = doc.querySelectorAll('.agy-code-bar[data-agy-zh-ui="1"]');
      for (let i = 0; i < bars.length; i += 1) bars[i].remove();
      const pres = doc.querySelectorAll('pre[data-agy-code-init="1"]');
      for (let i = 0; i < pres.length; i += 1) {
        pres[i].removeAttribute('data-agy-code-init');
        pres[i].removeAttribute('data-agy-collapsed');
      }
      return;
    }
    const pres = doc.querySelectorAll('[data-testid="agent-response"] pre');
    for (let i = 0; i < pres.length; i += 1) {
      const pre = pres[i];
      if (!pre || pre.getAttribute('data-agy-code-init') === '1') continue;
      const lineCount = String(pre.textContent || '').split('\\n').length;
      if (lineCount < 24) continue;
      pre.setAttribute('data-agy-code-init', '1');
      const bar = mk('div', 'agy-code-bar');
      const info = mk('span', '', '长代码块 · ' + lineCount + ' 行');
      const btn = mk('button', 'agy-code-btn', '收起代码');
      btn.type = 'button';
      btn.addEventListener('click', () => {
        const collapsed = pre.getAttribute('data-agy-collapsed') === '1';
        if (collapsed) {
          pre.removeAttribute('data-agy-collapsed');
          btn.textContent = '收起代码';
        } else {
          pre.setAttribute('data-agy-collapsed', '1');
          btn.textContent = '展开全部 (' + lineCount + ' 行)';
        }
      });
      bar.appendChild(info);
      bar.appendChild(btn);
      if (pre.parentNode) pre.parentNode.insertBefore(bar, pre);
    }
  }

  function onComposerKeyInput(ev) {
    scheduleDockPosition();
    if (!prefs.strictFocus) return;
    const t = ev?.target;
    if (t && t.getAttribute?.('contenteditable') === 'true') lastComposerTypeAt = Date.now();
  }

  function onComposerFocusOut(ev) {
    if (!prefs.strictFocus || disposed) return;
    if (Date.now() - lastComposerTypeAt > 1200) return;
    const t = ev?.target;
    if (!t || t.getAttribute?.('contenteditable') !== 'true') return;
    if (ev?.relatedTarget) return;
    setTimeout(() => {
      if (disposed || !prefs.strictFocus) return;
      if (doc.activeElement === doc.body && t.isConnected !== false) {
        try { t.focus?.({ preventScroll: true }); } catch {}
      }
    }, 0);
  }

  function fmtTokens(n) {
    const v = Number(n) || 0;
    if (v >= 1e9) return (v / 1e9).toFixed(2).replace(/\\.00$/, '') + 'B';
    if (v >= 1e6) return (v / 1e6).toFixed(2).replace(/\\.00$/, '') + 'M';
    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\\.0$/, '') + 'k';
    return String(Math.round(v));
  }

  function fmtResetClock(isoStr) {
    if (!isoStr) return '';
    const ms = Date.parse(isoStr);
    if (!Number.isFinite(ms)) return '';
    const d = new Date(ms);
    const pad = (x) => String(x).padStart(2, '0');
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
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
    if (d > 0) return d + '天 ' + h + '时后';
    if (h > 0) return h + '时 ' + m + '分后';
    return Math.max(1, m) + '分钟后';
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
    let calls = 0, totalInput = 0, totalCacheRead = 0, totalOutput = 0, totalThinking = 0, totalResponse = 0, spdOut = 0, spdSec = 0;
    let last = null, lastTimed = null;
    for (let i = 0; i < list.length; i += 1) {
      const cm = list[i]?.chatModel;
      const u = cm?.usage;
      if (!cm || !u) continue;
      calls += 1;
      const inp = toPosInt(u.inputTokens), cr = toPosInt(u.cacheReadTokens), out = toPosInt(u.outputTokens);
      const th = toPosInt(u.thinkingOutputTokens), rp = toPosInt(u.responseOutputTokens);
      const sSec = parseDurSec(cm.streamingDuration), tSec = parseDurSec(cm.timeToFirstToken);
      totalInput += inp; totalCacheRead += cr; totalOutput += out; totalThinking += th; totalResponse += rp;
      if (out > 0 && sSec > 0.05) { spdOut += out; spdSec += sSec; lastTimed = { out, th, rp, sSec, tSec }; }
      const ctxMeta = cm.chatStartMetadata?.contextWindowMetadata;
      last = {
        modelDisplayName: cm.modelDisplayName || null, responseModel: cm.responseModel || null,
        modelEnum: cm.model || u.model || null, inp, cr, out, th, rp, sSec, tSec,
        ctxUsed: toPosInt(ctxMeta?.estimatedTokensUsed), ctxMax: toPosInt(ctxMeta?.maxContextTokens),
      };
    }
    if (!last) return null;
    const speedSrc = last.out > 0 && last.sSec > 0.05 ? last : lastTimed;
    const lastDen = last.inp + last.cr, avgDen = totalInput + totalCacheRead;
    const ctxUsed = last.ctxUsed || lastDen, ctxMax = last.ctxMax || 0;
    return {
      calls, modelDisplayName: last.modelDisplayName, responseModel: last.responseModel, modelEnum: last.modelEnum,
      lastTokPerSec: speedSrc && speedSrc.out > 0 && speedSrc.sSec > 0.05 ? Number((speedSrc.out / speedSrc.sSec).toFixed(1)) : null,
      avgTokPerSec: spdOut > 0 && spdSec > 0.05 ? Number((spdOut / spdSec).toFixed(1)) : null,
      lastTtftSec: speedSrc && speedSrc.tSec > 0 ? Number(speedSrc.tSec.toFixed(2)) : null,
      lastStreamSec: speedSrc && speedSrc.sSec > 0 ? Number(speedSrc.sSec.toFixed(2)) : null,
      lastOutputTokens: speedSrc?.out || last.out, lastThinkingTokens: speedSrc?.th || last.th, lastResponseTokens: speedSrc?.rp || last.rp,
      lastCacheHitRate: lastDen > 0 ? Number(((last.cr / lastDen) * 100).toFixed(1)) : null,
      contextUsed: ctxUsed, contextMax: ctxMax,
      contextPct: ctxMax > 0 && ctxUsed > 0 ? Number(Math.min(100, (ctxUsed / ctxMax) * 100).toFixed(1)) : null,
      totalInputTokens: totalInput, totalCacheReadTokens: totalCacheRead, totalOutputTokens: totalOutput,
      totalThinkingTokens: totalThinking, totalResponseTokens: totalResponse,
      avgCacheHitRate: avgDen > 0 ? Number(((totalCacheRead / avgDen) * 100).toFixed(1)) : null,
    };
  }

  function classifyFamilyLocal(text) {
    const s = String(text || '').toLowerCase();
    return /claude|anthropic|sonnet|opus|haiku|gpt|openai|3p/.test(s)
      ? { id: 'claude_gpt', label: 'Claude / GPT' }
      : { id: 'gemini', label: 'Gemini' };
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
        if (!entry) { entry = { id: fam.id, label: fam.label, fiveHour: null, weekly: null }; byId.set(fam.id, entry); }
        for (let j = 0; j < buckets.length; j += 1) {
          const b = buckets[j], norm = normBucketLocal(b);
          if (!norm) continue;
          const wk = String(b?.window || b?.bucketId || b?.displayName || '').toLowerCase();
          if (wk.includes('week')) entry.weekly = norm;
          else if (wk.includes('5h') || wk.includes('five')) entry.fiveHour = norm;
        }
      }
    } else {
      const configs = us?.userStatus?.cascadeModelConfigData?.clientModelConfigs || [];
      for (let i = 0; i < configs.length; i += 1) {
        const cfg = configs[i], norm = normBucketLocal(cfg?.quotaInfo);
        if (!norm) continue;
        const fam = classifyFamilyLocal((cfg.label || '') + ' ' + (cfg.modelOrAlias?.model || ''));
        if (!byId.has(fam.id)) byId.set(fam.id, { id: fam.id, label: fam.label, fiveHour: norm, weekly: null });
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
        headers: { 'Content-Type': 'application/json', 'x-codeium-csrf-token': cachedCsrfToken },
        body: JSON.stringify(body || {}),
      });
      return r.ok ? r.json() : null;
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
      const quota = lastQuotaSummaryCache || lastUserStatusCache
        ? summarizeQuotaLocal(lastQuotaSummaryCache, lastUserStatusCache, activeHint)
        : currentMetrics?.quota || null;
      if (usage || quota) {
        updateMetrics({ ok: true, updatedAt: now, cascadeId: cid, usage, quota });
        return true;
      }
    } catch {}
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
            if (typeof headers.get === 'function') token = headers.get('x-codeium-csrf-token');
            else if (Array.isArray(headers)) {
              for (let i = 0; i < headers.length; i += 1) {
                if (String(headers[i][0] || '').toLowerCase() === 'x-codeium-csrf-token') { token = headers[i][1]; break; }
              }
            } else if (typeof headers === 'object') {
              for (const k of Object.keys(headers)) {
                if (k.toLowerCase() === 'x-codeium-csrf-token') { token = headers[k]; break; }
              }
            }
          }
          if (typeof token === 'string' && token.length >= 16) {
            const firstCapture = !cachedCsrfToken;
            cachedCsrfToken = token;
            if (firstCapture) setTimeout(() => { pollSameOriginMetrics(true); }, 250);
          }
        }
      } catch {}
      return origFetch.apply(this, arguments);
    };
  }

  function applyPatterns(norm) {
    for (let i = 0; i < compiledPatterns.length; i += 1) {
      const rule = compiledPatterns[i];
      if (rule.regex.test(norm)) return norm.replace(rule.regex, rule.replace);
    }
    return null;
  }

  function translateUnit(norm) {
    if (!norm || norm.length > 512) return null;
    const hit = cacheGet(norm);
    if (hit !== undefined) return hit;
    if (norm in exactMap) return cacheSet(norm, exactMap[norm]);
    if (norm in translatedSet || !/[A-Za-z]/.test(norm) || SKIP_TEXT_RE.test(norm)) return cacheSet(norm, null);
    if (CJK_RE.test(norm) && !/[A-Za-z]{2,}/.test(norm)) return cacheSet(norm, null);
    const pat = applyPatterns(norm);
    if (pat !== null && pat !== norm) return cacheSet(norm, pat);
    const puncMatch = norm.match(TRAILING_PUNC_RE);
    if (puncMatch) {
      const base = puncMatch[1].trim();
      if (base && base in exactMap) return cacheSet(norm, exactMap[base] + (puncMatch[2] === ':' ? '：' : puncMatch[2]));
    }
    if (norm.indexOf('+') !== -1) {
      const hm = norm.match(HOTKEY_SUFFIX_RE);
      if (hm && hm.index > 0) {
        const base = norm.slice(0, hm.index).trim();
        if (base && base in exactMap) return cacheSet(norm, exactMap[base] + ' ' + hm[1].trim());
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
          if (/^[.!?]\\s+$/.test(seg)) { out.push(seg.charAt(0) === '.' ? '。' : seg.trim()); continue; }
          const tSeg = seg.trim();
          const sub = (tSeg in exactMap ? exactMap[tSeg] : null) || (tSeg + '.' in exactMap ? exactMap[tSeg + '.'] : null) || applyPatterns(tSeg);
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
    let cur = el, depth = 0;
    while (cur && depth < 12) {
      if (cur.nodeType === 1) {
        if (cur.getAttribute?.('data-agy-zh-ui') === '1') return true;
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls && (cls.includes('monaco-editor') || cls.includes('xterm'))) return true;
      }
      cur = cur.parentNode; depth += 1;
    }
    return false;
  }

  function isChatProseHost(el) {
    let cur = el, sawSelectText = false, depth = 0;
    while (cur && depth < 10) {
      if (cur.nodeType === 1) {
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls && cls.includes('select-text')) sawSelectText = true;
        const tid = cur.getAttribute?.('data-testid');
        if (tid === 'worked-for-collapsible' || tid === 'model-selector-trigger') return false;
        if (sawSelectText && (tid === 'agent-response' || tid === 'user-message')) return true;
      }
      cur = cur.parentNode; depth += 1;
    }
    return false;
  }

  function isSkippedTextHost(el) {
    let cur = el, depth = 0;
    while (cur && depth < 12) {
      if (cur.nodeType === 1) {
        if (SKIP_TAGS.has(cur.tagName)) return true;
        if (cur.getAttribute?.('data-agy-zh-ui') === '1') return true;
        if (cur.isContentEditable || cur.getAttribute?.('contenteditable') === 'true') return true;
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls && (cls.includes('monaco-editor') || cls.includes('xterm'))) return true;
      }
      cur = cur.parentNode; depth += 1;
    }
    return isChatProseHost(el);
  }

  function processTextNode(node) {
    if (!node || node.nodeType !== 3) return;
    const parent = node.parentNode;
    if (!parent || isSkippedTextHost(parent)) return;
    const current = node.nodeValue;
    const prev = textStateMap.get(node);
    if (prev && current === prev.applied) return;
    const translated = translateString(current);
    if (!translated) {
      if (prev) {
        // Host (React) replaced text with a dynamic non-translatable value (e.g. model name); stop tracking!
        textStateMap.delete(node);
        trackedTextNodes.delete(node);
      }
      return;
    }
    textStateMap.set(node, { orig: current, applied: translated });
    trackedTextNodes.add(node);
    node.nodeValue = translated;
  }

  function processElementAttrs(el) {
    if (!el || el.nodeType !== 1 || isUiSelfOrCodeHost(el)) return;
    if (el.tagName === 'SCRIPT' || el.tagName === 'STYLE') return;
    for (let i = 0; i < ATTRS.length; i += 1) {
      const attr = ATTRS[i], val = el.getAttribute?.(attr);
      let saved = attrStateMap.get(el);
      const prev = saved ? saved[attr] : null;
      if (!val) {
        if (prev) delete saved[attr];
        continue;
      }
      if (prev && val === prev.applied) continue;
      const translated = translateString(val);
      if (!translated) {
        if (prev) delete saved[attr];
        continue;
      }
      if (!saved) { saved = Object.create(null); attrStateMap.set(el, saved); }
      saved[attr] = { orig: val, applied: translated };
      trackedElements.add(el);
      el.setAttribute(attr, translated);
    }
  }

  function walkAndTranslate(root) {
    if (!root || !enabled || disposed) return;
    if (root.nodeType === 3) { processTextNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) { processElementAttrs(root); if (isSkippedTextHost(root)) return; }
    const stack = [root];
    while (stack.length > 0) {
      const cur = stack.pop();
      if (cur.shadowRoot) stack.push(cur.shadowRoot);
      const children = cur.childNodes;
      if (!children) continue;
      for (let i = children.length - 1; i >= 0; i -= 1) {
        const child = children[i];
        if (child.nodeType === 3) processTextNode(child);
        else if (child.nodeType === 1) {
          processElementAttrs(child);
          if (!isSkippedTextHost(child) && (child.childNodes?.length > 0 || child.shadowRoot)) stack.push(child);
        }
      }
    }
  }

  function restoreAll() {
    isApplying = true;
    try {
      for (const node of trackedTextNodes) {
        const st = textStateMap.get(node);
        if (st && node.nodeValue === st.applied) node.nodeValue = st.orig;
        textStateMap.delete(node);
      }
      trackedTextNodes.clear();
      for (const el of trackedElements) {
        const saved = attrStateMap.get(el);
        if (!saved) continue;
        for (const attr of Object.keys(saved)) {
          const st = saved[attr];
          if (st && el.getAttribute?.(attr) === st.applied) el.setAttribute?.(attr, st.orig);
        }
        attrStateMap.delete(el);
      }
      trackedElements.clear();
    } finally { isApplying = false; }
  }

  function repairStuckModelLabel() {
    if (!doc.querySelectorAll) return;
    try {
      const labels = doc.querySelectorAll('[data-testid="model-selector-trigger-label"]');
      for (let i = 0; i < labels.length; i += 1) {
        const lbl = labels[i];
        const first = lbl?.firstChild;
        if (!first || first.nodeType !== 3) continue;
        const cur = String(first.nodeValue || '').trim();
        if (cur !== '未选择模型' && cur !== 'No Model Selected') continue;
        const fk = Object.keys(lbl).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactProps$'));
        if (!fk) continue;
        const props = fk.startsWith('__reactFiber$') ? lbl[fk]?.memoizedProps : lbl[fk];
        const ch = props?.children;
        const expected = typeof ch === 'string' ? ch : Array.isArray(ch) && typeof ch[0] === 'string' ? ch[0] : '';
        if (expected && expected !== 'No Model Selected' && expected !== cur) {
          isApplying = true;
          try {
            textStateMap.delete(first);
            trackedTextNodes.delete(first);
            first.nodeValue = expected;
          } finally {
            isApplying = false;
          }
        }
      }
    } catch {}
  }

  function applyFullPass() {
    if (!enabled || disposed) return;
    isApplying = true;
    try { walkAndTranslate(doc.body || doc.documentElement); } finally { isApplying = false; }
    syncPill();
  }

  function flushPending() {
    rafId = 0;
    if (!enabled || disposed || pendingNodes.size === 0) { pendingNodes.clear(); return; }
    isApplying = true;
    try {
      let processed = 0;
      for (const node of pendingNodes) {
        pendingNodes.delete(node);
        if (node.isConnected !== false) walkAndTranslate(node);
        processed += 1;
        if (processed >= 250) break;
      }
    } finally { isApplying = false; }
    syncPill();
    if (pendingNodes.size > 0) scheduleFlush();
  }

  function scheduleFlush() {
    if (rafId || disposed) return;
    if (typeof win.requestAnimationFrame === 'function') rafId = win.requestAnimationFrame(flushPending);
    else rafId = setTimeout(flushPending, 16);
  }

  function getActiveCounts() {
    let textCount = 0, attrCount = 0;
    for (const node of trackedTextNodes) { if (node.isConnected === false) trackedTextNodes.delete(node); else textCount += 1; }
    for (const el of trackedElements) { if (el.isConnected === false) trackedElements.delete(el); else attrCount += 1; }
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

  function syncCloudDot() {
    if (!cloudDotEl) return;
    const st = currentCloudStatus?.state || 'unconfigured';
    if (!currentCloudStatus?.configured) {
      cloudDotEl.style.display = 'none';
      return;
    }
    cloudDotEl.style.display = 'inline-block';
    cloudDotEl.style.background = st === 'error' ? '#f59e0b' : st === 'ok' ? '#22c55e' : '#38bdf8';
    cloudDotEl.title = st === 'error'
      ? '云端同步异常：' + (currentCloudStatus.lastError || '检查配置')
      : '云端已连接：' + currentCloudStatus.url;
  }

  function syncMetricsBar() {
    if (!metricsBtnEl) return;
    clearChildren(metricsBtnEl);
    syncCloudDot();
    const u = currentMetrics?.usage;
    const q = currentMetrics?.quota;
    if (ctxTrackFillEl) {
      const pct = Math.max(0, Math.min(100, Number(u?.contextPct) || 0));
      ctxTrackFillEl.style.width = pct + '%';
      ctxTrackFillEl.style.background = pct >= 85 ? '#ef4444' : pct >= 60 ? '#f59e0b' : 'var(--agy-acc, #38bdf8)';
    }
    if (!u && !q) {
      metricsBtnEl.appendChild(mk('span', 'agy-m-dim', '监控'));
      return;
    }

    const isInline = dockEl?.getAttribute?.('data-pos') === 'composer';
    const segs = [];
    if (q?.activeQuota && !prefs.compactDock) {
      const fh = q.activeQuota.fiveHour, wk = q.activeQuota.weekly;
      if (fh && wk) {
        segs.push({
          cls: 'agy-m-quota',
          text: isInline ? '5H ' + Math.round(fh.remainingPct) + '%/周 ' + Math.round(wk.remainingPct) + '%' : '5H ' + Math.round(fh.remainingPct) + '% / 周 ' + Math.round(wk.remainingPct) + '%',
          tier: 'sm',
        });
      } else if (fh) {
        segs.push({ cls: 'agy-m-quota', text: '5H ' + Math.round(fh.remainingPct) + '%', tier: 'sm' });
      }
    }
    if (u?.lastTokPerSec !== null && u?.lastTokPerSec !== undefined) {
      segs.push({ cls: 'agy-m-spd', text: u.lastTokPerSec + ' t/s', tier: 'xs' });
    } else if (u?.avgTokPerSec !== null && u?.avgTokPerSec !== undefined) {
      segs.push({ cls: 'agy-m-spd', text: '均 ' + u.avgTokPerSec + ' t/s', tier: 'xs' });
    }
    if (!prefs.compactDock && u?.lastCacheHitRate !== null && u?.lastCacheHitRate !== undefined) {
      segs.push({ cls: 'agy-m-cache', text: '缓存 ' + u.lastCacheHitRate + '%', tier: 'md' });
    }
    if (u?.contextPct !== null && u?.contextPct !== undefined) {
      const cCls = u.contextPct >= 85 ? 'agy-m-red' : u.contextPct >= 60 ? 'agy-m-amber' : 'agy-m-ctx';
      segs.push({ cls: cCls, text: isInline ? u.contextPct + '%' : '上下文 ' + u.contextPct + '%', tier: 'core' });
    }
    if (segs.length === 0) {
      metricsBtnEl.appendChild(mk('span', 'agy-m-dim', '监控'));
      return;
    }
    for (let i = 0; i < segs.length; i += 1) {
      const tierCls = segs[i].tier ? ' agy-t-' + segs[i].tier : '';
      metricsBtnEl.appendChild(mk('span', 'agy-m-item ' + segs[i].cls + tierCls, segs[i].text));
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
    if (resetAtMs <= nowMs) return { state: 'recovered', effectivePct: 100, recordedPct, resetAtMs };
    return { state: 'active', effectivePct: recordedPct, recordedPct, resetAtMs };
  }

  function familyUsableLocal(grp, observedAtIso, nowMs) {
    if (!grp) return -1;
    const a = deriveBucketLocal(grp.fiveHour, observedAtIso, nowMs).effectivePct;
    const b = deriveBucketLocal(grp.weekly, observedAtIso, nowMs).effectivePct;
    const vals = [a, b].filter((v) => typeof v === 'number');
    return vals.length ? Math.min(...vals) : -1;
  }

  function accountScoreLocal(acc, focus, nowMs) {
    const gs = Array.isArray(acc.groups) ? acc.groups : [];
    const gem = familyUsableLocal(gs.find((g) => g.id === 'gemini'), acc.observedAt, nowMs);
    const cl = familyUsableLocal(gs.find((g) => g.id === 'claude_gpt'), acc.observedAt, nowMs);
    if (focus === 'gemini') return { primary: gem, secondary: cl, gem, cl };
    if (focus === 'claude_gpt') return { primary: cl, secondary: gem, gem, cl };
    const v = [gem, cl].filter((x) => x >= 0);
    return { primary: v.length ? Math.max(...v) : -1, secondary: v.length ? Math.min(...v) : -1, gem, cl };
  }

  function nextResetMsLocal(acc, nowMs) {
    let best = Infinity;
    for (const g of acc.groups || []) {
      for (const wk of ['fiveHour', 'weekly']) {
        const d = deriveBucketLocal(g?.[wk], acc.observedAt, nowMs);
        if (d.state === 'active' && d.recordedPct < 99.9 && d.resetAtMs && d.resetAtMs > nowMs && d.resetAtMs < best) {
          best = d.resetAtMs;
        }
      }
    }
    return best;
  }

  function accountHealthLocal(acc, focus, nowMs) {
    let hasRec = false;
    for (const g of acc.groups || []) {
      if (focus !== 'all' && g.id !== focus) continue;
      for (const wk of ['fiveHour', 'weekly']) {
        if (deriveBucketLocal(g?.[wk], acc.observedAt, nowMs).state === 'recovered') hasRec = true;
      }
    }
    const sc = accountScoreLocal(acc, focus, nowMs).primary;
    if (sc < 0) return { label: '未知', cls: 'is-mut' };
    if (hasRec && sc >= 80) return { label: '已恢复', cls: 'is-rec' };
    if (sc >= 80) return { label: '满血', cls: 'is-good' };
    if (sc >= 40) return { label: '充裕', cls: 'is-ok' };
    if (sc >= 15) return { label: '偏低', cls: 'is-warn' };
    return { label: sc <= 0.1 ? '耗尽' : '告急', cls: 'is-bad' };
  }

  function pickBestAccountsLocal(list, focus, nowMs) {
    return [...list].sort((a, b) => {
      const sa = accountScoreLocal(a, focus, nowMs);
      const sb = accountScoreLocal(b, focus, nowMs);
      if (Math.abs(sb.primary - sa.primary) > 0.05) return sb.primary - sa.primary;
      if (Math.abs(sb.secondary - sa.secondary) > 0.05) return sb.secondary - sa.secondary;
      return (Date.parse(b.observedAt || '') || 0) - (Date.parse(a.observedAt || '') || 0);
    });
  }

  function rankAccountsLocal(list, focus, nowMs, sortBy = 'usable') {
    return [...list].sort((a, b) => {
      const p = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
      if (p !== 0) return p;
      if (sortBy === 'reset') {
        const ra = nextResetMsLocal(a, nowMs), rb = nextResetMsLocal(b, nowMs);
        if (ra !== rb) return ra - rb;
      } else if (sortBy === 'tokens') {
        const dt = (b.tokenStats?.totalTokens || 0) - (a.tokenStats?.totalTokens || 0);
        if (dt !== 0) return dt;
      }
      const sa = accountScoreLocal(a, focus, nowMs);
      const sb = accountScoreLocal(b, focus, nowMs);
      if (Math.abs(sb.primary - sa.primary) > 0.05) return sb.primary - sa.primary;
      if (Math.abs(sb.secondary - sa.secondary) > 0.05) return sb.secondary - sa.secondary;
      return (Date.parse(b.observedAt || '') || 0) - (Date.parse(a.observedAt || '') || 0);
    });
  }

  function collectUpcomingLocal(list, nowMs) {
    const out = [];
    for (const acc of list) {
      for (const g of acc.groups || []) {
        for (const [wk, wl] of [['fiveHour', '5H'], ['weekly', '周限']]) {
          const d = deriveBucketLocal(g?.[wk], acc.observedAt, nowMs);
          if (d.state === 'active' && d.recordedPct < 99.9 && d.resetAtMs && d.resetAtMs > nowMs && d.resetAtMs <= nowMs + 86400000) {
            out.push({
              email: acc.email,
              groupLabel: g.label,
              winLabel: wl,
              recordedPct: d.recordedPct,
              resetAtMs: d.resetAtMs,
              resetTime: g[wk].resetTime,
            });
          }
        }
      }
    }
    return out.sort((a, b) => a.resetAtMs - b.resetAtMs);
  }

  function queueLedgerOp(op, id, value) {
    pendingLedgerOps.push({ op, id, value });
    const list = Array.isArray(currentLedger?.accounts) ? [...currentLedger.accounts] : [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx >= 0) {
      if (op === 'pin') list[idx] = { ...list[idx], pinned: Boolean(value) };
      else if (op === 'meta' && value) {
        list[idx] = {
          ...list[idx],
          pinned: Boolean(value.pinned),
          groupName: String(value.groupName || '').trim().slice(0, 30),
          note: String(value.note || '').trim().slice(0, 60),
        };
      } else if (op === 'delete') list.splice(idx, 1);
      currentLedger = { ...currentLedger, accounts: list };
      lastLedgerSig = ledgerSigOf(currentLedger);
      if (popoverOpen) renderPopover();
    }
  }

  function queueCloudAction(payload) {
    pendingCloudActions.push(payload);
    cloudBusy = true;
    if (popoverOpen && (activeTab === 'cloud' || activeTab === 'accounts')) renderPopover();
  }

  function renderAccountsTab(container) {
    const nowMs = Date.now();
    const rawList = Array.isArray(currentLedger?.accounts) ? currentLedger.accounts : [];
    const activeId = currentLedger?.activeAccountId || null;

    if (rawList.length === 0) {
      container.appendChild(mk('div', 'agy-acc-empty', '暂未记录其他账号，切号使用后自动入库并推算恢复时间。'));
      return;
    }

    // 1. Compact 1-line summary bar (replaces 72px 3-box KPI block -> content-first noise reduction)
    let gemReady = 0, clReady = 0, sumTok = 0, sumCalls = 0;
    for (let i = 0; i < rawList.length; i += 1) {
      const a = rawList[i];
      const sc = accountScoreLocal(a, 'all', nowMs);
      if (sc.gem >= 80) gemReady += 1;
      if (sc.cl >= 80) clReady += 1;
      if (a.tokenStats) {
        sumTok += Number(a.tokenStats.totalTokens) || 0;
        sumCalls += Number(a.tokenStats.calls) || 0;
      }
    }
    const upcoming = collectUpcomingLocal(rawList, nowMs);

    const sumBar = mk('div', 'agy-sum-bar');
    const sumL = mk('div', 'agy-sum-stats');
    sumL.appendChild(mk('span', 'agy-sum-chip', '满血 G ' + gemReady + '/' + rawList.length + ' · C ' + clReady + '/' + rawList.length));
    if (sumTok > 0) {
      const tokChip = mk('span', 'agy-sum-chip is-tok', '总计 ' + fmtTokens(sumTok));
      tokChip.title = '去重累计 ' + sumCalls + ' 次调用';
      sumL.appendChild(tokChip);
    }
    sumBar.appendChild(sumL);

    if (upcoming.length > 0) {
      const upBtn = mk('button', 'agy-sum-up' + (upcomingOpen ? ' is-on' : ''), '恢复 (' + upcoming.length + ') ' + (upcomingOpen ? '▴' : '▾'));
      upBtn.type = 'button';
      upBtn.setAttribute('aria-expanded', upcomingOpen ? 'true' : 'false');
      upBtn.title = '最近：' + fmtResetClock(upcoming[0].resetTime) + ' (' + fmtResetEta(upcoming[0].resetTime) + ')';
      upBtn.addEventListener('click', () => { upcomingOpen = !upcomingOpen; renderPopover(); });
      sumBar.appendChild(upBtn);
    } else {
      sumBar.appendChild(mk('span', 'agy-sum-dim', '24h 无待恢复'));
    }
    container.appendChild(sumBar);

    if (upcomingOpen && upcoming.length > 0) {
      const upBox = mk('div', 'agy-acc-up');
      for (let i = 0; i < Math.min(6, upcoming.length); i += 1) {
        const it = upcoming[i];
        const r = mk('div', 'agy-p-row agy-acc-up-row');
        const m = hideEmails ? maskEmailLocal(it.email) : it.email;
        r.appendChild(mk('span', 'agy-acc-up-l', m + ' · ' + it.groupLabel + ' ' + it.winLabel));
        r.appendChild(mk('span', 'agy-acc-up-r', fmtResetClock(it.resetTime) + ' · ' + fmtResetEta(it.resetTime)));
        upBox.appendChild(r);
      }
      container.appendChild(upBox);
    }

    // 2. Smart recommendation strip (strictly by highest usable quota, never fooled by pinned 0%)
    const byUsable = pickBestAccountsLocal(rawList, ledgerFocus, nowMs);
    const best = byUsable[0];
    if (best) {
      const bestSc = accountScoreLocal(best, ledgerFocus, nowMs);
      const curAcc = activeId ? rawList.find((a) => a.id === activeId) : null;
      const curSc = curAcc ? accountScoreLocal(curAcc, ledgerFocus, nowMs) : null;
      const isCurBest = Boolean(activeId && best.id === activeId);
      const bestName = hideEmails ? maskEmailLocal(best.email) : best.email;
      const fmtPair = (sc) => {
        const p = [];
        if (sc.gem >= 0) p.push('G ' + Math.round(sc.gem) + '%');
        if (sc.cl >= 0) p.push('C ' + Math.round(sc.cl) + '%');
        return p.join(' / ');
      };
      const bestBtn = mk('button', 'agy-acc-best' + (!isCurBest && curSc && curSc.primary < 35 && bestSc.primary >= 60 ? ' is-switch' : ''));
      bestBtn.type = 'button';
      bestBtn.setAttribute('aria-label', '复制推荐账号邮箱 ' + best.email);
      const pillLabel = isCurBest ? '当前最优' : (curSc && curSc.primary < 40 ? '建议切号' : '最优可用');
      bestBtn.appendChild(mk('span', 'agy-best-pill', pillLabel));
      bestBtn.appendChild(mk('span', 'agy-best-txt', bestName + ' · ' + fmtPair(bestSc)));
      bestBtn.appendChild(mk('span', 'agy-best-copy', '复制'));
      bestBtn.addEventListener('click', () => copyText(best.email));
      container.appendChild(bestBtn);
    }

    // 3. Unified compact toolbar (focus + sort + expand/collapse + privacy + on-demand search)
    const bar = mk('div', 'agy-acc-bar');
    const pills = mk('div', 'agy-acc-seg');
    for (const [key, lbl] of [['all', '综合'], ['gemini', 'Gemini'], ['claude_gpt', 'Claude']]) {
      const b = mk('button', 'agy-seg-btn' + (ledgerFocus === key ? ' is-on' : ''), lbl);
      b.type = 'button';
      b.setAttribute('aria-pressed', ledgerFocus === key ? 'true' : 'false');
      b.addEventListener('click', () => { ledgerFocus = key; renderPopover(); });
      pills.appendChild(b);
    }
    const tools = mk('div', 'agy-acc-pills');
    const sortLabels = { usable: '可用↓', reset: '恢复↑', tokens: '用量↓' };
    const sortOrder = ['usable', 'reset', 'tokens'];
    const sortBtn = mk('button', 'agy-acc-pill' + (ledgerSort !== 'usable' ? ' is-on' : ''), sortLabels[ledgerSort] || '可用↓');
    sortBtn.type = 'button';
    sortBtn.title = '切换排序：按可用 / 按最快恢复 / 按 Token 用量';
    sortBtn.addEventListener('click', () => {
      ledgerSort = sortOrder[(sortOrder.indexOf(ledgerSort) + 1) % sortOrder.length];
      try { win.localStorage?.setItem?.('agy_zh_acc_sort_v1', ledgerSort); } catch {}
      renderPopover();
    });
    const expBtn = mk('button', 'agy-acc-pill' + (ledgerExpandAll ? ' is-on' : ''), ledgerExpandAll ? '收拢' : '展开');
    expBtn.type = 'button';
    expBtn.setAttribute('aria-pressed', ledgerExpandAll ? 'true' : 'false');
    expBtn.title = ledgerExpandAll ? '切回精简列表' : '展开全部账号的详细进度与 Token';
    expBtn.addEventListener('click', () => {
      ledgerExpandAll = !ledgerExpandAll;
      expandedAccId = null;
      try { win.localStorage?.setItem?.('agy_zh_acc_expand_v1', ledgerExpandAll ? '1' : '0'); } catch {}
      renderPopover();
    });
    const maskBtn = mk('button', 'agy-acc-pill' + (hideEmails ? ' is-on' : ''), hideEmails ? '已隐' : '隐邮');
    maskBtn.type = 'button';
    maskBtn.setAttribute('aria-pressed', hideEmails ? 'true' : 'false');
    maskBtn.addEventListener('click', () => {
      hideEmails = !hideEmails;
      try { win.localStorage?.setItem?.('agy_zh_hide_email_v1', hideEmails ? '1' : '0'); } catch {}
      renderPopover();
    });
    tools.appendChild(sortBtn);
    tools.appendChild(expBtn);
    tools.appendChild(maskBtn);
    if (rawList.length >= 3) {
      const srchBtn = mk('button', 'agy-acc-pill' + (ledgerSearchOpen || ledgerSearch ? ' is-on' : ''), '搜');
      srchBtn.type = 'button';
      srchBtn.setAttribute('aria-expanded', ledgerSearchOpen || ledgerSearch ? 'true' : 'false');
      srchBtn.title = '筛选邮箱、分组或备注';
      srchBtn.addEventListener('click', () => {
        ledgerSearchOpen = !ledgerSearchOpen;
        if (!ledgerSearchOpen) ledgerSearch = '';
        renderPopover();
      });
      tools.appendChild(srchBtn);
    }
    bar.appendChild(pills);
    bar.appendChild(tools);
    container.appendChild(bar);

    // 4. Group filter chips (only when groups exist)
    const allGroups = [...new Set(rawList.map((a) => a.groupName).filter(Boolean))].sort();
    if (ledgerGroup && ledgerGroup !== '__none' && !allGroups.includes(ledgerGroup)) ledgerGroup = '';
    if (allGroups.length > 0) {
      const gBar = mk('div', 'agy-acc-pills agy-grp-bar');
      const addG = (val, lbl) => {
        const gb = mk('button', 'agy-acc-pill agy-grp-pill' + (ledgerGroup === val ? ' is-on' : ''), lbl);
        gb.type = 'button';
        gb.setAttribute('aria-pressed', ledgerGroup === val ? 'true' : 'false');
        gb.addEventListener('click', () => { ledgerGroup = val; renderPopover(); });
        gBar.appendChild(gb);
      };
      addG('', '全部');
      for (let i = 0; i < allGroups.length; i += 1) addG(allGroups[i], allGroups[i]);
      if (rawList.some((a) => !a.groupName)) addG('__none', '未分组');
      container.appendChild(gBar);
    }

    if (ledgerSearchOpen || ledgerSearch || rawList.length >= 8) {
      const sInput = doc.createElement('input');
      sInput.type = 'search';
      sInput.className = 'agy-in agy-in-sm';
      sInput.setAttribute('data-agy-zh-ui', '1');
      sInput.setAttribute('aria-label', '筛选账号');
      sInput.placeholder = '输入邮箱、分组或备注筛选…';
      sInput.value = ledgerSearch;
      sInput.addEventListener('input', () => {
        ledgerSearch = sInput.value.trim();
        renderAccountCardsList(listHolder, rawList, activeId, nowMs, allGroups);
      });
      container.appendChild(sInput);
    }

    const listHolder = mk('div', 'agy-acc-list');
    renderAccountCardsList(listHolder, rawList, activeId, nowMs, allGroups);
    container.appendChild(listHolder);
  }

  function fmtBucketInlineLabel(bucket, derived) {
    if (!derived || derived.state === 'missing') return { text: '--', cls: '', tip: '' };
    if (derived.state === 'recovered') {
      return { text: '100% 恢复', cls: 'agy-acc-rec', tip: '原记录 ' + derived.recordedPct + '%，已过预计重置时刻' };
    }
    if (derived.state === 'full' || (derived.effectivePct ?? 0) >= 99.9) {
      return { text: '100%', cls: '', tip: '满额可用' };
    }
    if (derived.state === 'active' && derived.resetAtMs && bucket?.resetTime) {
      return {
        text: derived.recordedPct + '% · ' + fmtResetClock(bucket.resetTime),
        cls: derived.recordedPct <= 15 ? 'is-bad' : derived.recordedPct <= 40 ? 'is-warn' : '',
        tip: '预计 ' + fmtResetEta(bucket.resetTime) + '重置',
      };
    }
    return { text: (derived.effectivePct ?? 0) + '%', cls: '', tip: '' };
  }

  function renderAccountCardsList(listEl, rawList, activeId, nowMs, allGroups = []) {
    clearChildren(listEl);
    let filtered = rawList;
    if (ledgerGroup === '__none') filtered = filtered.filter((a) => !a.groupName);
    else if (ledgerGroup) filtered = filtered.filter((a) => a.groupName === ledgerGroup);
    if (ledgerSearch) {
      const q = ledgerSearch.toLowerCase();
      filtered = filtered.filter((a) =>
        [a.email, a.groupName, a.note, a.planName].filter(Boolean).join(' ').toLowerCase().includes(q),
      );
    }
    const sorted = rankAccountsLocal(filtered, ledgerFocus, nowMs, ledgerSort);
    if (sorted.length === 0) {
      listEl.appendChild(mk('div', 'agy-acc-empty', '没有匹配的账号记录'));
      return;
    }

    for (let i = 0; i < sorted.length; i += 1) {
      const acc = sorted[i];
      const isCur = Boolean(activeId && acc.id === activeId);
      const isEditing = editingAccId === acc.id;
      const isDetailed = ledgerExpandAll || expandedAccId === acc.id || isEditing;
      const health = accountHealthLocal(acc, ledgerFocus, nowMs);
      const card = mk('article', 'agy-acc-card' + (isCur ? ' is-cur' : '') + (acc.pinned ? ' is-pin' : '') + (isDetailed ? ' is-open' : ''));

      // Header row: clear identity + quiet hover/focus-revealed actions
      const top = mk('div', 'agy-p-row agy-acc-hd');
      const left = mk('div', 'agy-acc-id');
      if (isCur) left.appendChild(mk('span', 'agy-cur-dot'));
      if (isCur) left.appendChild(mk('span', 'agy-p-tag', '当前'));
      if (acc.pinned) left.appendChild(mk('span', 'agy-acc-pin-tag', '顶'));
      if (acc.groupName) left.appendChild(mk('span', 'agy-acc-grp-tag', acc.groupName));
      const mailBtn = mk('button', 'agy-acc-mail', hideEmails ? maskEmailLocal(acc.email) : acc.email);
      mailBtn.type = 'button';
      mailBtn.title = '点击复制完整邮箱';
      mailBtn.setAttribute('aria-label', '复制邮箱 ' + acc.email);
      mailBtn.addEventListener('click', (ev) => { ev?.stopPropagation?.(); copyText(acc.email); });
      left.appendChild(mailBtn);
      left.appendChild(mk('span', 'agy-hbadge ' + health.cls, health.label));

      const ops = mk('div', 'agy-acc-ops');
      const pinBtn = mk('button', 'agy-mini-btn' + (acc.pinned ? ' is-pin-on' : ''), '顶');
      pinBtn.type = 'button';
      pinBtn.setAttribute('aria-pressed', acc.pinned ? 'true' : 'false');
      pinBtn.setAttribute('aria-label', (acc.pinned ? '取消置顶 ' : '置顶 ') + acc.email);
      pinBtn.title = acc.pinned ? '取消置顶' : '置顶此账号';
      pinBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        queueLedgerOp('pin', acc.id, !acc.pinned);
      });

      const editBtn = mk('button', 'agy-mini-btn' + (isEditing ? ' is-on' : ''), isEditing ? '收起' : '编辑');
      editBtn.type = 'button';
      editBtn.setAttribute('aria-label', '编辑 ' + acc.email);
      editBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        if (editingAccId === acc.id) {
          editingAccId = null;
        } else {
          editingAccId = acc.id;
          expandedAccId = acc.id;
          editDraft = { groupName: acc.groupName || '', note: acc.note || '', pinned: Boolean(acc.pinned) };
        }
        renderPopover();
      });

      const isConfirmDel = confirmDeleteId === acc.id && Date.now() - confirmDeleteAt < 3500;
      const delBtn = mk('button', 'agy-mini-btn agy-mini-del' + (isConfirmDel ? ' is-danger' : ''), isConfirmDel ? '确认?' : '删');
      delBtn.type = 'button';
      delBtn.setAttribute('aria-label', '删除 ' + acc.email);
      delBtn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        if (confirmDeleteId === acc.id && Date.now() - confirmDeleteAt < 3500) {
          confirmDeleteId = null;
          editingAccId = null;
          queueLedgerOp('delete', acc.id, true);
          showToast('已删除账号记录（将同步到云端）');
        } else {
          confirmDeleteId = acc.id;
          confirmDeleteAt = Date.now();
          renderPopover();
        }
      });

      ops.appendChild(pinBtn);
      ops.appendChild(editBtn);
      ops.appendChild(delBtn);
      top.appendChild(left);
      top.appendChild(ops);
      card.appendChild(top);

      if (isEditing) {
        const form = mk('div', 'agy-edit-box');
        const submitEdit = () => {
          const payload = { ...editDraft };
          editingAccId = null;
          queueLedgerOp('meta', acc.id, payload);
          showToast('已保存账号标签');
        };
        const onEditKey = (ev) => {
          if (ev?.key === 'Enter') { ev.preventDefault?.(); submitEdit(); }
          else if (ev?.key === 'Escape') { ev.preventDefault?.(); ev.stopPropagation?.(); editingAccId = null; renderPopover(); }
        };
        const gIn = doc.createElement('input');
        gIn.type = 'text';
        gIn.className = 'agy-in agy-in-sm';
        gIn.setAttribute('data-agy-zh-ui', '1');
        gIn.setAttribute('aria-label', '账号分组');
        gIn.placeholder = '分组（如：主力 / 备用，Enter 保存）';
        gIn.maxLength = 30;
        gIn.value = editDraft.groupName;
        gIn.addEventListener('input', () => { editDraft.groupName = gIn.value; });
        gIn.addEventListener('keydown', onEditKey);
        form.appendChild(gIn);

        const quickGroups = [...new Set([...allGroups, '主力', '备用'])].slice(0, 5);
        const qRow = mk('div', 'agy-acc-pills agy-qgrp-row');
        for (let q = 0; q < quickGroups.length; q += 1) {
          const gName = quickGroups[q];
          const qb = mk('button', 'agy-mini-btn', gName);
          qb.type = 'button';
          qb.addEventListener('click', () => { editDraft.groupName = gName; gIn.value = gName; });
          qRow.appendChild(qb);
        }
        form.appendChild(qRow);

        const nIn = doc.createElement('input');
        nIn.type = 'text';
        nIn.className = 'agy-in agy-in-sm';
        nIn.setAttribute('data-agy-zh-ui', '1');
        nIn.setAttribute('aria-label', '账号备注');
        nIn.placeholder = '备注说明（最多 60 字，Enter 保存）';
        nIn.maxLength = 60;
        nIn.value = editDraft.note;
        nIn.addEventListener('input', () => { editDraft.note = nIn.value; });
        nIn.addEventListener('keydown', onEditKey);
        form.appendChild(nIn);

        const fRow = mk('div', 'agy-p-row agy-edit-foot');
        const pLbl = mk('label', 'agy-chk-lbl');
        const pChk = doc.createElement('input');
        pChk.type = 'checkbox';
        pChk.setAttribute('data-agy-zh-ui', '1');
        pChk.checked = editDraft.pinned;
        pChk.addEventListener('change', () => { editDraft.pinned = pChk.checked; });
        pLbl.appendChild(pChk);
        pLbl.appendChild(mk('span', '', '置顶此账号'));

        const fBtns = mk('div', 'agy-p-acts');
        const cancelB = mk('button', 'agy-mini-btn', '取消');
        cancelB.type = 'button';
        cancelB.addEventListener('click', () => { editingAccId = null; renderPopover(); });
        const saveB = mk('button', 'agy-mini-btn agy-mini-pri', '保存');
        saveB.type = 'button';
        saveB.addEventListener('click', submitEdit);
        fBtns.appendChild(cancelB);
        fBtns.appendChild(saveB);
        fRow.appendChild(pLbl);
        fRow.appendChild(fBtns);

        form.appendChild(fRow);
        card.appendChild(form);
      }

      if (!isDetailed) {
        // Default ultra-clean borderless 2-row dual-pool summary (Gemini on top, Claude/GPT below — ~92px card height!)
        const matrix = mk('div', 'agy-q-matrix');
        for (const [famId, shortLbl, dotColor] of [['gemini', 'Gemini', '#38bdf8'], ['claude_gpt', 'Claude', '#a855f7']]) {
          const g = (acc.groups || []).find((x) => x.id === famId);
          if (!g) continue;
          const d5 = deriveBucketLocal(g.fiveHour, acc.observedAt, nowMs);
          const dw = deriveBucketLocal(g.weekly, acc.observedAt, nowMs);
          const row = mk('div', 'agy-qm-row');
          const fam = mk('span', 'agy-qm-fam');
          const dot = mk('span', 'agy-fdot');
          dot.style.background = dotColor;
          fam.appendChild(dot);
          fam.appendChild(mk('span', '', shortLbl));
          row.appendChild(fam);

          const p5 = d5.effectivePct ?? 0;
          const barEl = mk('div', 'agy-p-bar agy-qm-bar');
          const fill = mk('div', 'agy-p-fill');
          fill.style.width = Math.max(0, Math.min(100, p5)) + '%';
          fill.style.background =
            d5.state === 'recovered' ? '#10b981'
              : p5 <= 15 ? '#ef4444'
              : p5 <= 40 ? '#f59e0b' : '#22c55e';
          barEl.appendChild(fill);
          row.appendChild(barEl);

          const f5 = fmtBucketInlineLabel(g.fiveHour, d5);
          const s5 = mk('span', 'agy-qm-v5 ' + f5.cls, '5H ' + f5.text);
          if (f5.tip) s5.title = f5.tip;
          row.appendChild(s5);

          const fw = fmtBucketInlineLabel(g.weekly, dw);
          const sw = mk('span', 'agy-qm-vw ' + fw.cls, '周 ' + (dw.effectivePct != null ? Math.round(dw.effectivePct) + '%' : '--'));
          if (fw.tip) sw.title = '周限：' + fw.text + (fw.tip ? ' (' + fw.tip + ')' : '');
          row.appendChild(sw);

          matrix.appendChild(row);
        }
        card.appendChild(matrix);
      } else {
        // Expanded detailed view: separate 5H & 周 bars with exact clock/ETA + 4-column Token grid (NO heavy nested borders!)
        const stack = mk('div', 'agy-acc-stack');
        for (const [famId, dotColor] of [['gemini', '#38bdf8'], ['claude_gpt', '#a855f7']]) {
          const g = (acc.groups || []).find((x) => x.id === famId);
          if (!g) continue;
          const col = mk('div', 'agy-acc-col');
          const famHead = mk('div', 'agy-p-row');
          const famL = mk('div', 'agy-fam-l');
          const fdot = mk('span', 'agy-fdot');
          fdot.style.background = dotColor;
          famL.appendChild(fdot);
          famL.appendChild(mk('span', 'agy-acc-fam', g.label));
          const uVal = familyUsableLocal(g, acc.observedAt, nowMs);
          famHead.appendChild(famL);
          if (uVal >= 0) famHead.appendChild(mk('span', 'agy-p-blbl', '可用 ' + Math.round(uVal) + '%'));
          col.appendChild(famHead);

          for (const [wk, wlbl] of [['fiveHour', '5H'], ['weekly', '周']]) {
            const d = deriveBucketLocal(g[wk], acc.observedAt, nowMs);
            if (d.state === 'missing') continue;
            const iRow = mk('div', 'agy-w-inline');
            iRow.appendChild(mk('span', 'agy-w-k', wlbl));
            const barEl = mk('div', 'agy-p-bar agy-w-bar');
            const fill = mk('div', 'agy-p-fill');
            fill.style.width = Math.max(0, Math.min(100, d.effectivePct ?? 0)) + '%';
            fill.style.background =
              d.state === 'recovered' ? '#10b981'
                : (d.effectivePct ?? 0) <= 15 ? '#ef4444'
                : (d.effectivePct ?? 0) <= 40 ? '#f59e0b' : '#22c55e';
            barEl.appendChild(fill);
            iRow.appendChild(barEl);
            const fmt = fmtBucketInlineLabel(g[wk], d);
            const valSpan = mk('span', 'agy-w-v ' + fmt.cls, fmt.text);
            if (fmt.tip) valSpan.title = fmt.tip;
            iRow.appendChild(valSpan);
            col.appendChild(iRow);
          }
          stack.appendChild(col);
        }
        card.appendChild(stack);

        if (acc.tokenStats && acc.tokenStats.totalTokens > 0) {
          const ts = acc.tokenStats;
          const tGrid = mk('div', 'agy-acc-tgrid');
          const addCell = (k, v, cls) => {
            const cell = mk('div', 'agy-tcell');
            cell.appendChild(mk('span', 'agy-tk', k));
            cell.appendChild(mk('span', 'agy-tv ' + (cls || ''), v));
            tGrid.appendChild(cell);
          };
          addCell('总计 (' + (ts.calls || 0) + '次)', fmtTokens(ts.totalTokens), '');
          addCell('输出', fmtTokens(ts.outputTokens || 0), '');
          addCell('缓存命中', ts.avgCacheHitRate != null ? ts.avgCacheHitRate + '%' : '--', 'agy-m-cache');
          addCell('均速', ts.avgTokPerSec != null ? ts.avgTokPerSec + ' t/s' : '--', 'agy-m-spd');
          card.appendChild(tGrid);
        }
      }

      const footLine = mk('div', 'agy-p-row agy-acc-foot');
      const leftMeta = [];
      if (acc.planName) leftMeta.push(acc.planName);
      leftMeta.push(isCur ? '当前在线' : fmtAge(acc.observedAt));
      if (acc.note) leftMeta.push(acc.note);
      footLine.appendChild(mk('span', 'agy-acc-meta', leftMeta.join(' · ')));

      const footR = mk('div', 'agy-acc-fr');
      if (!isDetailed && acc.tokenStats && acc.tokenStats.totalTokens > 0) {
        const ts = acc.tokenStats;
        const tokSpan = mk('span', 'agy-acc-tok', fmtTokens(ts.totalTokens));
        tokSpan.title = '调用 ' + (ts.calls || 0) + ' 次 · 输出 ' + fmtTokens(ts.outputTokens || 0) + (ts.avgTokPerSec != null ? ' · 均速 ' + ts.avgTokPerSec + ' t/s' : '');
        footR.appendChild(tokSpan);
      }
      if (!ledgerExpandAll && !isEditing) {
        const detBtn = mk('button', 'agy-det-btn', isDetailed ? '收起 ▴' : '详情 ▾');
        detBtn.type = 'button';
        detBtn.setAttribute('aria-expanded', isDetailed ? 'true' : 'false');
        detBtn.addEventListener('click', (ev) => {
          ev?.stopPropagation?.();
          expandedAccId = expandedAccId === acc.id ? null : acc.id;
          renderPopover();
        });
        footR.appendChild(detBtn);
      }
      footLine.appendChild(footR);
      card.appendChild(footLine);
      listEl.appendChild(card);
    }
  }

  function renderCloudTab(container) {
    const cs = currentCloudStatus || {};
    const st = cloudBusy ? 'syncing' : cs.state || (cs.configured ? 'idle' : 'unconfigured');

    const statusBox = mk('div', 'agy-cs-box is-' + st);
    const stRow = mk('div', 'agy-p-row');
    const stL = mk('div', 'agy-fam-l');
    const dot = mk('span', 'agy-fdot');
    dot.style.background = st === 'ok' ? '#22c55e' : st === 'error' ? '#ef4444' : st === 'syncing' ? '#38bdf8' : '#94a3b8';
    const stText =
      st === 'syncing' ? '正在同步云端…'
        : st === 'ok' ? '已连接云端看板'
        : st === 'error' ? '同步失败'
        : cs.configured ? '已配置，等待同步' : '未配置（当前为纯本地模式）';
    stL.appendChild(dot);
    stL.appendChild(mk('span', 'agy-cs-title', stText));
    stRow.appendChild(stL);
    if (cs.configured && cs.accountCount > 0) {
      stRow.appendChild(mk('span', 'agy-p-badge', cs.accountCount + ' 个账号'));
    }
    statusBox.appendChild(stRow);

    if (st === 'error' && cs.lastError) {
      statusBox.appendChild(mk('div', 'agy-cs-err', '错误：' + cs.lastError));
    } else if (cs.lastSyncAt) {
      statusBox.appendChild(mk('div', 'agy-cs-sub', '最近同步：' + fmtClock(cs.lastSyncAt) + ' · ' + (cs.url || '')));
    } else if (cs.configured && cs.url) {
      statusBox.appendChild(mk('div', 'agy-cs-sub', '目标地址：' + cs.url));
    } else {
      statusBox.appendChild(mk('div', 'agy-cs-sub', '配置自建 Cloudflare Worker 后，电脑关机也能通过云端看板查额度与收恢复提醒。'));
    }
    container.appendChild(statusBox);

    const fUrl = mk('div', 'agy-field');
    const urlLbl = mk('label', 'agy-field-lbl', 'Cloudflare Worker 地址 (URL)');
    urlLbl.setAttribute('for', 'agy-cs-url-in');
    fUrl.appendChild(urlLbl);
    const uIn = doc.createElement('input');
    uIn.id = 'agy-cs-url-in';
    uIn.type = 'url';
    uIn.className = 'agy-in';
    uIn.setAttribute('data-agy-zh-ui', '1');
    uIn.setAttribute('autocomplete', 'url');
    uIn.placeholder = 'https://your-worker.workers.dev';
    uIn.value = cloudFormUrl;
    uIn.addEventListener('input', () => { cloudFormUrl = uIn.value; });
    fUrl.appendChild(uIn);
    container.appendChild(fUrl);

    const fTok = mk('div', 'agy-field');
    const tokHead = mk('div', 'agy-p-row');
    const tokLbl = mk('label', 'agy-field-lbl', '同步密钥 (SYNC_TOKEN)');
    tokLbl.setAttribute('for', 'agy-cs-tok-in');
    tokHead.appendChild(tokLbl);
    const eyeBtn = mk('button', 'agy-mini-btn', showTokenPlain ? '隐藏' : '显示');
    eyeBtn.type = 'button';
    eyeBtn.setAttribute('aria-pressed', showTokenPlain ? 'true' : 'false');
    eyeBtn.addEventListener('click', () => { showTokenPlain = !showTokenPlain; renderPopover(); });
    tokHead.appendChild(eyeBtn);
    fTok.appendChild(tokHead);

    const tIn = doc.createElement('input');
    tIn.id = 'agy-cs-tok-in';
    tIn.type = showTokenPlain ? 'text' : 'password';
    tIn.className = 'agy-in';
    tIn.setAttribute('data-agy-zh-ui', '1');
    tIn.setAttribute('autocomplete', 'off');
    tIn.placeholder = cs.configured ? '已安全保存本机（留空保持不变，填新值则覆盖）' : '输入 >=16 位 SYNC_TOKEN';
    tIn.value = cloudFormToken;
    tIn.addEventListener('input', () => { cloudFormToken = tIn.value; });
    fTok.appendChild(tIn);
    container.appendChild(fTok);

    const actBar = mk('div', 'agy-cs-acts');
    const saveBtn = mk('button', 'agy-p-btn agy-p-btn-pri', cloudBusy ? '同步中…' : '保存并同步');
    saveBtn.type = 'button';
    saveBtn.disabled = cloudBusy;
    saveBtn.addEventListener('click', () => {
      const nextUrl = String(cloudFormUrl || '').trim().replace(/\\/+$/, '');
      const nextTok = String(cloudFormToken || '').trim();
      if (!/^https?:\\/\\/.+/.test(nextUrl)) {
        showToast('请输入以 https:// 开头的云端地址');
        return;
      }
      if (!cs.configured && nextTok.length < 16) {
        showToast('首次配置请输入至少 16 位 SYNC_TOKEN');
        return;
      }
      if (nextTok && nextTok.length < 16) {
        showToast('SYNC_TOKEN 长度至少 16 位');
        return;
      }
      cloudFormUrl = nextUrl;
      cloudFormToken = '';
      confirmCloudClear = false;
      queueCloudAction({ action: 'save', url: nextUrl, token: nextTok });
      showToast('已提交配置，正在连接云端…');
    });
    actBar.appendChild(saveBtn);

    if (cs.configured) {
      const syncNowBtn = mk('button', 'agy-p-btn', '立即同步');
      syncNowBtn.type = 'button';
      syncNowBtn.disabled = cloudBusy;
      syncNowBtn.addEventListener('click', () => {
        queueCloudAction({ action: 'sync' });
        showToast('正在手动同步…');
      });
      actBar.appendChild(syncNowBtn);

      const openBtn = mk('button', 'agy-p-btn', '打开看板');
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => {
        if (cs.url) {
          copyText(cs.url, '看板地址');
          try { win.open?.(cs.url, '_blank', 'noopener'); } catch {}
        }
      });
      actBar.appendChild(openBtn);

      const clrBtn = mk('button', 'agy-p-btn agy-btn-danger', confirmCloudClear ? '确认断开?' : '断开');
      clrBtn.type = 'button';
      clrBtn.addEventListener('click', () => {
        if (confirmCloudClear) {
          confirmCloudClear = false;
          cloudFormUrl = '';
          cloudFormToken = '';
          queueCloudAction({ action: 'clear' });
          showToast('已断开云端，切换为纯本地模式');
        } else {
          confirmCloudClear = true;
          renderPopover();
        }
      });
      actBar.appendChild(clrBtn);
    }
    container.appendChild(actBar);

    const isGuideOpen = cloudGuideOpen !== null ? cloudGuideOpen : !cs.configured;
    const guide = mk('details', 'agy-cs-guide');
    if (isGuideOpen) guide.setAttribute('open', '');
    guide.addEventListener('toggle', () => {
      if (guide.open !== isGuideOpen || cloudGuideOpen !== null) {
        cloudGuideOpen = Boolean(guide.open);
      }
    });
    guide.appendChild(mk('summary', 'agy-cs-sum', '3 步免费自建云端看板（Cloudflare Workers）'));
    const gBody = mk('div', 'agy-cs-steps');
    gBody.appendChild(mk('div', 'agy-cs-step', '1. 新建 Worker 并粘贴项目内 cloud/worker.js'));
    gBody.appendChild(mk('div', 'agy-cs-step', '2. 绑定 D1 (DB) 或 KV (LEDGER_KV)，配置 SYNC_TOKEN 与 VIEW_PASSWORD'));
    gBody.appendChild(mk('div', 'agy-cs-step', '3. 把 Worker 网址与 SYNC_TOKEN 填到上方点「保存并同步」即可'));
    guide.appendChild(gBody);
    container.appendChild(guide);
  }

  function renderAppearanceTab(container) {
    const tSec = mk('div', 'agy-set-sec');
    tSec.appendChild(mk('div', 'agy-p-k', '界面主题'));
    const tGrid = mk('div', 'agy-theme-grid');
    for (let i = 0; i < CFG.themeMeta.length; i += 1) {
      const tm = CFG.themeMeta[i];
      const btn = mk('button', 'agy-theme-chip' + (prefs.theme === tm.id ? ' is-on' : ''));
      btn.type = 'button';
      const sw = mk('span', 'agy-swatch');
      sw.style.background = 'linear-gradient(135deg, ' + tm.swatch[0] + ' 50%, ' + tm.swatch[1] + ' 50%)';
      btn.appendChild(sw);
      btn.appendChild(mk('span', '', tm.label));
      btn.addEventListener('click', () => {
        prefs.theme = tm.id;
        savePrefs();
        applyThemePrefs();
        renderPopover();
      });
      tGrid.appendChild(btn);
    }
    tSec.appendChild(tGrid);
    container.appendChild(tSec);

    const aSec = mk('div', 'agy-set-sec');
    aSec.appendChild(mk('div', 'agy-p-k', '强调色'));
    const aRow = mk('div', 'agy-acc-pills');
    for (let i = 0; i < CFG.accentMeta.length; i += 1) {
      const ac = CFG.accentMeta[i];
      const btn = mk('button', 'agy-acc-pill' + (prefs.accent === ac.id ? ' is-on' : ''));
      btn.type = 'button';
      const dot = mk('span', 'agy-adot');
      dot.style.background = ac.color;
      btn.appendChild(dot);
      btn.appendChild(mk('span', '', ac.label));
      btn.addEventListener('click', () => {
        prefs.accent = ac.id;
        savePrefs();
        applyThemePrefs();
        renderPopover();
      });
      aRow.appendChild(btn);
    }
    aSec.appendChild(aRow);
    container.appendChild(aSec);

    const pSec = mk('div', 'agy-set-sec');
    pSec.appendChild(mk('div', 'agy-p-k', '用量信息条位置'));
    const pRow = mk('div', 'agy-acc-pills');
    for (const [posKey, posLbl] of [
      ['composer', '聊天框内（原版）'],
      ['composer_top', '聊天框上方'],
      ['topbar', '顶部标题栏'],
    ]) {
      const btn = mk('button', 'agy-acc-pill' + ((prefs.dockPos || 'composer') === posKey ? ' is-on' : ''), posLbl);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        prefs.dockPos = posKey;
        savePrefs();
        positionDock();
        syncMetricsBar();
        renderPopover();
      });
      pRow.appendChild(btn);
    }
    pSec.appendChild(pRow);
    container.appendChild(pSec);

    const fSec = mk('div', 'agy-set-sec');
    fSec.appendChild(mk('div', 'agy-p-k', '体验与汉化开关'));
    const addSwitch = (title, desc, checked, onChange) => {
      const row = mk('label', 'agy-sw-row');
      const left = mk('div', 'agy-sw-l');
      left.appendChild(mk('div', 'agy-sw-t', title));
      left.appendChild(mk('div', 'agy-sw-d', desc));
      const chk = doc.createElement('input');
      chk.type = 'checkbox';
      chk.className = 'agy-sw-chk';
      chk.setAttribute('data-agy-zh-ui', '1');
      chk.checked = Boolean(checked);
      chk.addEventListener('change', () => onChange(chk.checked));
      row.appendChild(left);
      row.appendChild(chk);
      fSec.appendChild(row);
    };

    addSwitch('界面中文汉化', '不需要时可随时关闭，不影响其他功能', enabled, (v) => { setEnabled(v); renderPopover(); });
    addSwitch('精简信息条', '底栏只保留速度和上下文，点开再看详情', prefs.compactDock, (v) => { prefs.compactDock = v; savePrefs(); applyThemePrefs(); positionDock(); });
    addSwitch('清爽行内 Diff', '更清晰的增删行对比色', prefs.cleanDiff, (v) => { prefs.cleanDiff = v; savePrefs(); applyThemePrefs(); });
    addSwitch('长代码块折叠', '超过 24 行的代码块支持一键收起', prefs.codeCollapse, (v) => { prefs.codeCollapse = v; savePrefs(); applyThemePrefs(); });
    addSwitch('输入时不抢焦点', '回复生成期间不抢走输入框光标', prefs.strictFocus, (v) => { prefs.strictFocus = v; savePrefs(); });
    container.appendChild(fSec);
  }

  function renderPopover() {
    if (!popoverEl) return;
    if (metricsBtnEl) metricsBtnEl.setAttribute('aria-expanded', popoverOpen ? 'true' : 'false');
    popoverEl.style.display = popoverOpen ? 'block' : 'none';
    if (!popoverOpen) {
      lastRenderedTab = null;
      return;
    }

    const keepScroll = lastRenderedTab === activeTab;
    const prevPopScroll = keepScroll ? (popoverEl.scrollTop || 0) : 0;
    const prevAccScroll = keepScroll ? (popoverEl.querySelector?.('.agy-acc-list')?.scrollTop || 0) : 0;

    renderPopoverContent();

    lastRenderedTab = activeTab;
    if (keepScroll) {
      if (prevPopScroll > 0) popoverEl.scrollTop = prevPopScroll;
      const nextAccList = popoverEl.querySelector?.('.agy-acc-list');
      if (nextAccList && prevAccScroll > 0) nextAccList.scrollTop = prevAccScroll;
    } else {
      popoverEl.scrollTop = 0;
    }
  }

  function renderPopoverContent() {
    clearChildren(popoverEl);
    const u = currentMetrics?.usage || {};
    const q = currentMetrics?.quota || {};
    const accCount = Array.isArray(currentLedger?.accounts) ? currentLedger.accounts.length : 0;

    const tabSpecs = [
      ['current', '监控'],
      ['accounts', '多号 (' + accCount + ')'],
      ['cloud', '云同步'],
      ['appearance', '外观'],
    ];
    const tabs = mk('div', 'agy-p-tabs');
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', '面板切换');
    const tabBtns = [];
    for (let ti = 0; ti < tabSpecs.length; ti += 1) {
      const [key, lbl] = tabSpecs[ti];
      const isOn = activeTab === key;
      const tBtn = mk('button', 'agy-p-tab' + (isOn ? ' is-on' : ''), lbl);
      tBtn.type = 'button';
      tBtn.setAttribute('role', 'tab');
      tBtn.setAttribute('aria-selected', isOn ? 'true' : 'false');
      tBtn.addEventListener('click', () => {
        activeTab = key;
        confirmCloudClear = false;
        confirmDeleteId = null;
        renderPopover();
      });
      tBtn.addEventListener('keydown', (ev) => {
        if (ev?.key !== 'ArrowRight' && ev?.key !== 'ArrowLeft') return;
        ev.preventDefault?.();
        const delta = ev.key === 'ArrowRight' ? 1 : -1;
        const nextIdx = (ti + delta + tabSpecs.length) % tabSpecs.length;
        activeTab = tabSpecs[nextIdx][0];
        renderPopover();
        const nextBtn = popoverEl?.querySelectorAll?.('.agy-p-tab')?.[nextIdx];
        nextBtn?.focus?.();
      });
      tabBtns.push(tBtn);
      tabs.appendChild(tBtn);
    }
    popoverEl.appendChild(tabs);

    if (activeTab === 'accounts') {
      renderAccountsTab(popoverEl);
      const footAcc = mk('div', 'agy-p-foot');
      footAcc.appendChild(mk('span', 'agy-p-s', '点邮箱复制 · 切号不重复统计 Token'));
      const accActs = mk('div', 'agy-p-acts');
      if (currentCloudStatus?.configured) {
        const syncAccBtn = mk('button', 'agy-p-btn', cloudBusy ? '同步中…' : '同步云端');
        syncAccBtn.type = 'button';
        syncAccBtn.disabled = cloudBusy;
        syncAccBtn.addEventListener('click', () => queueCloudAction({ action: 'sync' }));
        accActs.appendChild(syncAccBtn);
      }
      const closeBtnAcc = mk('button', 'agy-p-btn', '收起');
      closeBtnAcc.type = 'button';
      closeBtnAcc.addEventListener('click', () => { popoverOpen = false; renderPopover(); });
      accActs.appendChild(closeBtnAcc);
      footAcc.appendChild(accActs);
      popoverEl.appendChild(footAcc);
      return;
    }

    if (activeTab === 'cloud') {
      renderCloudTab(popoverEl);
      const footC = mk('div', 'agy-p-foot');
      footC.appendChild(mk('span', 'agy-p-s', '密钥只保存在本机，不会传给第三方'));
      const closeBtnC = mk('button', 'agy-p-btn', '收起');
      closeBtnC.type = 'button';
      closeBtnC.addEventListener('click', () => { popoverOpen = false; renderPopover(); });
      footC.appendChild(closeBtnC);
      popoverEl.appendChild(footC);
      return;
    }

    if (activeTab === 'appearance') {
      renderAppearanceTab(popoverEl);
      const footSet = mk('div', 'agy-p-foot');
      footSet.appendChild(mk('span', 'agy-p-s', 'agy-zh-prism v' + CFG.version + ' · 即时生效'));
      const closeBtnSet = mk('button', 'agy-p-btn', '收起');
      closeBtnSet.type = 'button';
      closeBtnSet.addEventListener('click', () => { popoverOpen = false; renderPopover(); });
      footSet.appendChild(closeBtnSet);
      popoverEl.appendChild(footSet);
      return;
    }

    // Compact 1-line model & plan header
    const head = mk('div', 'agy-m-head');
    const modelLine = [u.modelDisplayName, u.responseModel].filter(Boolean).join(' · ') || '等待模型数据';
    const mName = mk('span', 'agy-m-model', modelLine);
    mName.title = modelLine;
    head.appendChild(mName);
    if (q.planName) head.appendChild(mk('span', 'agy-p-badge', q.planName));
    popoverEl.appendChild(head);

    // Compact 4-column single-row KPI HUD strip
    const kpis = mk('div', 'agy-m-kpis');
    const addKpi = (lbl, mainVal, subVal, valCls, tip) => {
      const cell = mk('div', 'agy-m-kpi');
      if (tip) cell.title = tip;
      cell.appendChild(mk('div', 'agy-m-kk', lbl));
      cell.appendChild(mk('div', 'agy-m-kv ' + (valCls || ''), mainVal));
      cell.appendChild(mk('div', 'agy-m-ks', subVal));
      kpis.appendChild(cell);
    };
    addKpi(
      '速度',
      u.lastTokPerSec != null ? u.lastTokPerSec + ' t/s' : '--',
      u.avgTokPerSec != null ? '均 ' + u.avgTokPerSec : '无样本',
      'agy-m-spd',
      u.avgTokPerSec != null ? '实时输出速度 · 会话均值 ' + u.avgTokPerSec + ' tok/s' : '实时输出速度',
    );
    addKpi(
      '首字',
      u.lastTtftSec != null ? u.lastTtftSec + 's' : '--',
      u.lastStreamSec != null ? '耗时 ' + u.lastStreamSec + 's' : '等待',
      '',
      '首字延迟 (TTFT)' + (u.lastStreamSec != null ? ' · 生成耗时 ' + u.lastStreamSec + 's' : ''),
    );
    addKpi(
      '缓存',
      u.lastCacheHitRate != null ? u.lastCacheHitRate + '%' : '--',
      u.avgCacheHitRate != null ? '累计 ' + u.avgCacheHitRate + '%' : '未命中',
      'agy-m-cache',
      '缓存命中率' + (u.avgCacheHitRate != null ? ' · 会话累计 ' + u.avgCacheHitRate + '%' : ''),
    );
    addKpi(
      '本轮',
      u.lastOutputTokens ? fmtTokens(u.lastOutputTokens) : '--',
      '思 ' + fmtTokens(u.lastThinkingTokens || 0) + ' · 正 ' + fmtTokens(u.lastResponseTokens || 0),
      '',
      '本轮输出 Token：思考 ' + fmtTokens(u.lastThinkingTokens || 0) + ' / 正文 ' + fmtTokens(u.lastResponseTokens || 0),
    );
    popoverEl.appendChild(kpis);

    // Unified context window + session cumulative block
    const ctxBox = mk('div', 'agy-m-ctxbox');
    if (u.contextMax > 0) {
      const row = mk('div', 'agy-p-row');
      row.appendChild(mk('span', 'agy-p-k', '上下文窗口'));
      row.appendChild(mk('span', 'agy-p-val-sm', fmtTokens(u.contextUsed || 0) + ' / ' + fmtTokens(u.contextMax) + ' (' + (u.contextPct ?? 0) + '%)'));
      ctxBox.appendChild(row);
      const track = mk('div', 'agy-p-bar agy-m-bar');
      const fill = mk('div', 'agy-p-fill');
      const pct = Math.max(0, Math.min(100, Number(u.contextPct) || 0));
      fill.style.width = pct + '%';
      fill.style.background = pct >= 85 ? '#ef4444' : pct >= 60 ? '#f59e0b' : '#38bdf8';
      track.appendChild(fill);
      ctxBox.appendChild(track);
    }
    const totText =
      '会话 ' + (u.calls || 0) + ' 次 · 输入 ' + fmtTokens(u.totalInputTokens || 0) +
      ' · 缓存 ' + fmtTokens(u.totalCacheReadTokens || 0) +
      ' · 输出 ' + fmtTokens(u.totalOutputTokens || 0) +
      ' (思 ' + fmtTokens(u.totalThinkingTokens || 0) + ')';
    const totEl = mk('div', 'agy-m-tot', totText);
    totEl.title = totText;
    ctxBox.appendChild(totEl);
    popoverEl.appendChild(ctxBox);

    // Compact single-container dual-pool quota block
    if (Array.isArray(q.groups) && q.groups.length > 0) {
      const qWrap = mk('div', 'agy-m-qwrap');
      const renderBucketRow = (containerEl, winLabel, bucket) => {
        if (!bucket) return;
        const iRow = mk('div', 'agy-w-inline');
        iRow.appendChild(mk('span', 'agy-w-k', winLabel));
        const bar = mk('div', 'agy-p-bar agy-w-bar');
        const fill = mk('div', 'agy-p-fill');
        const pct = Math.max(0, Math.min(100, bucket.remainingPct));
        fill.style.width = pct + '%';
        fill.style.background = pct <= 15 ? '#ef4444' : pct <= 40 ? '#f59e0b' : '#22c55e';
        bar.appendChild(fill);
        iRow.appendChild(bar);
        const isFull = bucket.remainingPct >= 99.9;
        const clock = !isFull && bucket.resetTime ? fmtResetClock(bucket.resetTime) : '';
        const txt = isFull ? '100%' : bucket.remainingPct + '%' + (clock ? ' · ' + clock : '');
        const vCls = pct <= 15 ? ' is-bad' : pct <= 40 ? ' is-warn' : '';
        const valEl = mk('span', 'agy-w-v' + vCls, txt);
        if (isFull) valEl.title = '满额可用';
        else if (bucket.resetTime) valEl.title = '预计 ' + fmtResetEta(bucket.resetTime) + '重置';
        iRow.appendChild(valEl);
        containerEl.appendChild(iRow);
      };
      for (let i = 0; i < q.groups.length; i += 1) {
        const g = q.groups[i];
        const famEl = mk('div', 'agy-m-qfam');
        const gHead = mk('div', 'agy-p-row');
        const gL = mk('div', 'agy-fam-l');
        const gd = mk('span', 'agy-fdot');
        gd.style.background = g.id === 'gemini' ? '#38bdf8' : '#a855f7';
        gL.appendChild(gd);
        gL.appendChild(mk('span', 'agy-p-qname', g.label));
        gHead.appendChild(gL);
        if (q.activeFamily && g.id === q.activeFamily) gHead.appendChild(mk('span', 'agy-p-tag', '当前'));
        famEl.appendChild(gHead);
        renderBucketRow(famEl, '5H', g.fiveHour);
        renderBucketRow(famEl, '周', g.weekly);
        qWrap.appendChild(famEl);
      }
      popoverEl.appendChild(qWrap);
    }

    const foot = mk('div', 'agy-p-foot');
    foot.appendChild(mk('span', 'agy-p-s agy-p-upd', '更新于 ' + fmtClock(currentMetrics?.updatedAt)));
    const acts = mk('div', 'agy-p-acts');
    const refBtn = mk('button', 'agy-p-btn', '刷新');
    refBtn.type = 'button';
    refBtn.addEventListener('click', () => { pollSameOriginMetrics(true); });
    const closeBtn = mk('button', 'agy-p-btn', '收起');
    closeBtn.type = 'button';
    closeBtn.addEventListener('click', () => { popoverOpen = false; renderPopover(); });
    acts.appendChild(refBtn);
    acts.appendChild(closeBtn);
    foot.appendChild(acts);
    popoverEl.appendChild(foot);
  }

  function ledgerSigOf(l) {
    try { return JSON.stringify(l || null); } catch { return ''; }
  }

  function cloudSigOf(s) {
    try {
      return JSON.stringify([
        Boolean(s?.configured),
        s?.url || '',
        s?.state || '',
        s?.lastSyncAt || '',
        s?.lastError || '',
        Number(s?.accountCount) || 0,
      ]);
    } catch { return ''; }
  }

  function metricsDataSigOf(m) {
    try { return JSON.stringify([m?.usage || null, m?.quota || null]); } catch { return ''; }
  }

  function isDualWindowQuota(q) {
    return Boolean(q && Array.isArray(q.groups) && q.groups.length > 0 && q.groups.some((g) => g && (g.fiveHour || g.weekly)));
  }

  function updateLedger(ledgerPayload) {
    if (!ledgerPayload || !Array.isArray(ledgerPayload.accounts)) return;
    const next = {
      activeAccountId: ledgerPayload.activeAccountId || currentLedger?.activeAccountId || null,
      accounts: ledgerPayload.accounts,
    };
    const sig = ledgerSigOf(next);
    if (sig && sig === lastLedgerSig) return;
    lastLedgerSig = sig;
    currentLedger = next;
    if (popoverOpen && activeTab === 'accounts' && !isPopoverInputFocused() && !editingAccId) {
      renderPopover();
    }
  }

  function updateCloudStatus(statusPayload) {
    if (!statusPayload || typeof statusPayload !== 'object') return;
    const wasBusy = cloudBusy;
    cloudBusy = false;
    const sig = cloudSigOf(statusPayload);
    const changed = !sig || sig !== lastCloudStatusSig;
    lastCloudStatusSig = sig;
    currentCloudStatus = statusPayload;
    if (changed && !isPopoverInputFocused()) {
      cloudFormUrl = statusPayload.url || '';
    } else if (!cloudFormUrl && statusPayload.url) {
      cloudFormUrl = statusPayload.url;
    }
    if (changed || wasBusy) syncCloudDot();
    if (wasBusy) {
      if (statusPayload.state === 'ok') showToast('云端同步成功（共 ' + statusPayload.accountCount + ' 个账号）');
      else if (statusPayload.state === 'error') showToast('云端同步失败：' + (statusPayload.lastError || '请检查配置'));
    }
    if ((changed || wasBusy) && popoverOpen && activeTab === 'cloud' && !isPopoverInputFocused()) {
      renderPopover();
    }
  }

  function drainLedgerOps() {
    if (pendingLedgerOps.length === 0) return [];
    return pendingLedgerOps.splice(0, pendingLedgerOps.length);
  }

  function drainCloudActions() {
    if (pendingCloudActions.length === 0) return [];
    return pendingCloudActions.splice(0, pendingCloudActions.length);
  }

  function updateMetrics(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    if (currentMetrics && isDualWindowQuota(currentMetrics.quota) && snapshot.quota && !isDualWindowQuota(snapshot.quota)) {
      snapshot = { ...snapshot, quota: currentMetrics.quota };
    }
    const sig = metricsDataSigOf(snapshot);
    const dataChanged = !sig || sig !== lastMetricsDataSig;
    lastMetricsDataSig = sig;
    currentMetrics = snapshot;
    if (dataChanged) syncMetricsBar();
    if (popoverOpen && activeTab === 'current') {
      if (dataChanged) renderPopover();
      else {
        const updEl = popoverEl?.querySelector?.('.agy-p-upd');
        if (updEl) updEl.textContent = '更新于 ' + fmtClock(currentMetrics?.updatedAt);
      }
    }
  }

  function syncPill() {
    if (!pillEl || !labelEl || !statusDotEl) return;
    const counts = getActiveCounts();
    pillEl.setAttribute('data-enabled', enabled ? '1' : '0');
    labelEl.textContent = enabled ? '中文' : 'EN';
    statusDotEl.style.background = enabled ? '#22c55e' : '#94a3b8';
    pillEl.title = enabled
      ? 'Antigravity 汉化已开启（已译 ' + counts.total + ' 处）· 点击或按 Alt+Shift+Z 切换原版'
      : 'Antigravity 汉化已关闭（0 开销）· 点击或按 Alt+Shift+Z 开启中文';
  }

  function setEnabled(next) {
    const target = Boolean(next);
    if (target === enabled) { syncPill(); return enabled; }
    enabled = target;
    try { win.localStorage?.setItem?.(STORAGE_KEY, enabled ? '1' : '0'); } catch {}
    if (enabled) { startObserver(); applyFullPass(); }
    else {
      pendingNodes.clear();
      if (observer) { observer.disconnect(); observer = null; }
      restoreAll();
      syncPill();
    }
    applyThemePrefs();
    return enabled;
  }

  function toggle() { return setEnabled(!enabled); }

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
    editingAccId = null;
    confirmDeleteId = null;
    confirmCloudClear = false;
    renderPopover();
  }

  function findVisibleComposerFooter() {
    if (typeof doc.querySelectorAll !== 'function') return null;
    const vw = Number(win.innerWidth) || 0;
    const vh = Number(win.innerHeight) || 0;
    const nodes = doc.querySelectorAll('.agy-composer-footer, [data-testid="input-box-bottom-toolbar"]');
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      if (!el || el.closest?.('.agy-home, aside, [hidden], [inert]')) continue;
      const r = el.getBoundingClientRect?.();
      if (!r || r.width < 180 || r.height < 20) continue;
      if (vh > 0 && (r.bottom <= 0 || r.top >= vh)) continue;
      if (vw > 0 && (r.right <= 0 || r.left >= vw)) continue;
      return el;
    }
    return null;
  }

  function findVisibleComposerBox() {
    if (typeof doc.querySelectorAll !== 'function') return null;
    const vw = Number(win.innerWidth) || 0;
    const vh = Number(win.innerHeight) || 0;
    const nodes = doc.querySelectorAll('[data-testid="agent-input-box"]');
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      const r = el.getBoundingClientRect?.();
      if (!r || r.width < 180 || r.height < 40) continue;
      if (vh > 0 && (r.bottom <= 0 || r.top >= vh)) continue;
      if (vw > 0 && (r.right <= 0 || r.left >= vw)) continue;
      return el;
    }
    return null;
  }

  function safeMountDockInFooter(footer) {
    if (!footer || !dockEl) return false;
    const kids = Array.from(footer.children || []).filter((c) => c !== dockEl);
    const rightGroup = kids.length >= 2 ? kids[kids.length - 1] : null;
    if (dockEl.parentNode === footer && (!rightGroup || dockEl.nextElementSibling === rightGroup)) {
      return true;
    }
    isApplying = true;
    try {
      if (rightGroup && typeof footer.insertBefore === 'function') {
        footer.insertBefore(dockEl, rightGroup);
      } else {
        footer.appendChild(dockEl);
      }
      return true;
    } catch {
      return false;
    } finally {
      isApplying = false;
    }
  }

  function ensureDockInBody() {
    if (!dockEl || !doc.body || dockEl.parentNode === doc.body) return;
    isApplying = true;
    try {
      doc.body.appendChild(dockEl);
    } finally {
      isApplying = false;
    }
  }

  function bindComposerResizeObserver(targetEl) {
    if (typeof win.ResizeObserver !== 'function') return;
    if (!dockResizeObserver) {
      dockResizeObserver = new win.ResizeObserver(() => scheduleDockPosition());
      if (doc.body) {
        try { dockResizeObserver.observe(doc.body); } catch {}
      }
    }
    if (observedComposerEl !== targetEl) {
      if (observedComposerEl) {
        try { dockResizeObserver.unobserve(observedComposerEl); } catch {}
      }
      observedComposerEl = targetEl || null;
      if (observedComposerEl) {
        try { dockResizeObserver.observe(observedComposerEl); } catch {}
      }
    }
  }

  function scheduleDockPosition() {
    if (dockPosRafId || disposed) return;
    if (typeof win.requestAnimationFrame === 'function') {
      dockPosRafId = win.requestAnimationFrame(() => {
        dockPosRafId = 0;
        positionDock();
      });
    } else {
      dockPosRafId = setTimeout(() => {
        dockPosRafId = 0;
        positionDock();
      }, 16);
    }
  }

  function positionPopoverAboveRect(anchorRect) {
    if (!popoverEl || !anchorRect) return;
    const vw = Number(win.innerWidth) || 0;
    const vh = Number(win.innerHeight) || 0;
    const popW = Math.min(392, Math.max(280, vw - 24));
    const popLeft = Math.max(12, Math.min(vw - popW - 12, Math.round(anchorRect.right - popW)));
    const bottomPx = Math.max(12, Math.round(vh - anchorRect.top + 8));
    popoverEl.setAttribute('data-pos', 'composer');
    popoverEl.style.top = 'auto';
    popoverEl.style.bottom = bottomPx + 'px';
    popoverEl.style.left = popLeft + 'px';
    popoverEl.style.right = 'auto';
    popoverEl.style.maxHeight = Math.max(260, Math.round(anchorRect.top - 20)) + 'px';
  }

  function positionDock() {
    if (!dockEl || !win) return;
    const html = doc.documentElement;
    const vw = Number(win.innerWidth) || 0;
    const vh = Number(win.innerHeight) || 0;
    const mode = prefs.dockPos || 'composer';
    const prevPos = dockEl.getAttribute('data-pos');

    if (mode === 'composer') {
      const footer = findVisibleComposerFooter();
      if (footer && safeMountDockInFooter(footer)) {
        bindComposerResizeObserver(footer);
        if (html) html.removeAttribute('data-agy-dock-pos');
        dockEl.setAttribute('data-pos', 'composer');
        dockEl.style.left = '';
        dockEl.style.top = '';
        dockEl.style.right = '';
        dockEl.style.width = '';
        const fr = footer.getBoundingClientRect();
        const fw = Math.round(fr.width || 0);
        const tier = fw < 460 ? 'xs' : fw < 580 ? 'sm' : fw < 720 ? 'md' : 'lg';
        dockEl.setAttribute('data-tier', tier);
        dockEl.removeAttribute('data-narrow');
        dockEl.removeAttribute('data-tiny');
        if (prevPos !== 'composer') syncMetricsBar();
        const dr = dockEl.getBoundingClientRect?.() || fr;
        positionPopoverAboveRect(dr.width > 0 ? dr : fr);
        return;
      }
    }

    ensureDockInBody();
    dockEl.removeAttribute('data-tier');

    if (mode === 'composer_top') {
      const box = findVisibleComposerBox();
      bindComposerResizeObserver(box);
      if (box) {
        if (html) html.setAttribute('data-agy-dock-pos', 'composer_top');
        dockEl.setAttribute('data-pos', 'composer_top');
        const r = box.getBoundingClientRect();
        const leftPx = Math.max(8, Math.round(r.left));
        const topPx = Math.max(8, Math.round(r.top));
        const widthPx = Math.max(200, Math.round(r.width));
        dockEl.style.left = leftPx + 'px';
        dockEl.style.top = topPx + 'px';
        dockEl.style.width = widthPx + 'px';
        dockEl.style.right = 'auto';
        if (widthPx < 480) dockEl.setAttribute('data-narrow', '1');
        else dockEl.removeAttribute('data-narrow');
        if (widthPx < 360) dockEl.setAttribute('data-tiny', '1');
        else dockEl.removeAttribute('data-tiny');
        if (prevPos !== 'composer_top') syncMetricsBar();
        positionPopoverAboveRect({ left: leftPx, right: leftPx + widthPx, top: topPx, bottom: topPx + 26, width: widthPx });
        return;
      }
    } else {
      bindComposerResizeObserver(null);
    }

    if (html) html.removeAttribute('data-agy-dock-pos');
    dockEl.setAttribute('data-pos', 'topbar');
    dockEl.removeAttribute('data-narrow');
    dockEl.removeAttribute('data-tiny');
    dockEl.style.left = 'auto';
    dockEl.style.top = '11px';
    dockEl.style.width = 'auto';
    if (prevPos !== 'topbar') syncMetricsBar();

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
      if (minRightClusterX < vw) rightPx = Math.max(120, Math.round(vw - minRightClusterX + 8));
    }
    dockEl.style.right = rightPx + 'px';
    if (popoverEl) {
      popoverEl.setAttribute('data-pos', 'topbar');
      popoverEl.style.top = '46px';
      popoverEl.style.bottom = 'auto';
      popoverEl.style.left = 'auto';
      popoverEl.style.right = Math.max(16, rightPx) + 'px';
      popoverEl.style.maxHeight = vh > 0 ? Math.max(260, vh - 64) + 'px' : '';
    }
  }

  function mountUi() {
    if (!CFG.showToggle || !doc.head || !doc.body) return;
    for (const id of [STYLE_ID, THEME_STYLE_ID, DOCK_ID, PILL_ID, POPOVER_ID, 'agy-zh-toast-v1']) {
      doc.getElementById?.(id)?.remove();
    }

    const themeStyle = doc.createElement('style');
    themeStyle.id = THEME_STYLE_ID;
    themeStyle.setAttribute('data-agy-zh-ui', '1');
    themeStyle.textContent = CFG.themeCss;
    doc.head.appendChild(themeStyle);

    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.setAttribute('data-agy-zh-ui', '1');
    style.textContent =
      '@keyframes agyFadeIn{from{opacity:0}to{opacity:1}}' +
      '@keyframes agyPopIn{from{opacity:0;transform:translateY(-6px) scale(.97)}to{opacity:1;transform:none}}' +
      '@keyframes agyPopUp{from{opacity:0;transform:translateY(6px) scale(.97)}to{opacity:1;transform:none}}' +
      'html[data-agy-dock-pos="composer_top"] [data-testid="agent-input-box"]{padding-top:30px !important;}' +
      '#' + DOCK_ID + '[data-mode="dark"],#' + POPOVER_ID + '[data-mode="dark"],.agy-toast[data-mode="dark"]{' +
      'color-scheme:dark;--agy-bg:rgba(15,23,42,0.88);--agy-pop:rgba(13,18,30,0.97);--agy-card:rgba(30,41,59,0.58);--agy-sub:rgba(15,23,42,0.55);' +
      '--agy-ink:#f8fafc;--agy-ink2:#cbd5e1;--agy-mut:#94a3b8;--agy-line:rgba(148,163,184,0.18);--agy-acc:#38bdf8;--agy-sb:rgba(148,163,184,0.38);' +
      '--agy-shadow:0 4px 16px rgba(0,0,0,0.28);--agy-pop-shadow:0 20px 50px rgba(0,0,0,0.55);accent-color:var(--agy-acc);' +
      '}' +
      '#' + DOCK_ID + '[data-mode="light"],#' + POPOVER_ID + '[data-mode="light"],.agy-toast[data-mode="light"]{' +
      'color-scheme:light;--agy-bg:rgba(255,255,255,0.92);--agy-pop:rgba(255,255,255,0.98);--agy-card:rgba(241,245,249,0.74);--agy-sub:rgba(248,250,252,0.92);' +
      '--agy-ink:#0f172a;--agy-ink2:#334155;--agy-mut:#64748b;--agy-line:rgba(15,23,42,0.1);--agy-acc:#0284c7;--agy-sb:rgba(100,116,139,0.42);' +
      '--agy-shadow:0 2px 10px rgba(15,23,42,0.08);--agy-pop-shadow:0 18px 44px rgba(15,23,42,0.14);accent-color:var(--agy-acc);' +
      '}' +
      '#' + DOCK_ID + '{' +
      'position:fixed;top:11px;right:204px;z-index:2147483000;-webkit-app-region:no-drag;box-sizing:border-box;' +
      'display:inline-flex;align-items:center;gap:2px;height:28px;padding:0 6px;border-radius:999px;overflow:hidden;' +
      'border:1px solid var(--agy-line);background:var(--agy-bg);color:var(--agy-ink);' +
      'font:500 11.5px/1 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;' +
      'backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:var(--agy-shadow);user-select:none;' +
      '}' +
      '#' + DOCK_ID + '[data-pos="composer"]{' +
      'position:relative;top:auto;right:auto;left:auto;z-index:2;flex-shrink:0;height:24px;padding:0 5px;margin-right:3px;' +
      'border-radius:999px;background:rgba(148,163,184,0.09);border:1px solid var(--agy-line);box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;font-size:11px;' +
      '}' +
      '#' + DOCK_ID + '[data-pos="composer"][data-mode="dark"]{background:rgba(148,163,184,0.1);}' +
      '#' + DOCK_ID + '[data-pos="composer"] #' + PILL_ID + ',#' + DOCK_ID + '[data-pos="composer"] #' + METRICS_BTN_ID + '{height:20px;padding:0 5px;gap:4px;}' +
      '#' + DOCK_ID + '[data-pos="composer"] .agy-dock-prog{left:8px;right:8px;height:1.5px;}' +
      '#' + DOCK_ID + '[data-pos="composer"][data-tier="md"] .agy-t-md{display:none;}' +
      '#' + DOCK_ID + '[data-pos="composer"][data-tier="sm"] .agy-t-md,#' + DOCK_ID + '[data-pos="composer"][data-tier="sm"] .agy-t-sm{display:none;}' +
      '#' + DOCK_ID + '[data-pos="composer"][data-tier="xs"] .agy-t-md,#' + DOCK_ID + '[data-pos="composer"][data-tier="xs"] .agy-t-sm,#' + DOCK_ID + '[data-pos="composer"][data-tier="xs"] .agy-t-xs,#' + DOCK_ID + '[data-pos="composer"][data-tier="xs"] #' + PILL_ID + ',#' + DOCK_ID + '[data-pos="composer"][data-tier="xs"] .agy-d-sep{display:none;}' +
      '#' + DOCK_ID + '[data-pos="composer_top"]{height:26px;padding:0 7px;border-radius:10px;justify-content:flex-start;box-shadow:0 1px 6px rgba(15,23,42,0.06);}' +
      '#' + DOCK_ID + '[data-pos="composer_top"] #' + METRICS_BTN_ID + '{flex:1;min-width:0;justify-content:flex-start;overflow:hidden;white-space:nowrap;}' +
      '#' + DOCK_ID + '[data-narrow="1"] .agy-t-md{display:none;}' +
      '#' + DOCK_ID + '[data-tiny="1"] .agy-t-md,#' + DOCK_ID + '[data-tiny="1"] .agy-t-sm{display:none;}' +
      '#' + POPOVER_ID + '[data-pos="composer"]{transform-origin:bottom right;overflow-y:auto;overflow-x:hidden;}' +
      '@media (prefers-reduced-motion:no-preference){#' + POPOVER_ID + '{animation:agyPopIn 220ms ease-out both;animation-timing-function:linear(0,0.45 18%,1.04 48%,0.99 72%,1);}#' + POPOVER_ID + '[data-pos="composer"]{animation-name:agyPopUp;}#' + POPOVER_ID + ' button:active,#' + DOCK_ID + ' button:active{scale:0.97;}}' +
      '@media (prefers-reduced-motion:reduce){#' + POPOVER_ID + '{animation:agyFadeIn 100ms ease-out both;}}' +
      '#' + DOCK_ID + ' :is(button,input,summary):focus-visible,#' + POPOVER_ID + ' :is(button,input,summary):focus-visible{outline:2px solid var(--agy-acc);outline-offset:2px;}' +
      '.agy-dock-prog{position:absolute;left:10px;right:10px;bottom:0;height:2px;border-radius:2px;background:rgba(148,163,184,0.14);pointer-events:none;overflow:hidden;}' +
      '.agy-dock-prog-fill{height:100%;width:0;border-radius:2px;transition:width .35s ease,background .35s ease;}' +
      '#' + PILL_ID + ',#' + METRICS_BTN_ID + '{' +
      '-webkit-app-region:no-drag;display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 7px;' +
      'border:none;border-radius:999px;background:transparent;color:inherit;font:inherit;cursor:pointer;transition:background .14s ease;' +
      '}' +
      '#' + PILL_ID + ':hover,#' + METRICS_BTN_ID + ':hover{background:rgba(148,163,184,0.16);}' +
      '.agy-zh-dot,.agy-cloud-dot{width:6px;height:6px;border-radius:50%;display:inline-block;flex-shrink:0;}' +
      '.agy-cloud-dot{margin-right:3px;display:none;}' +
      '#' + DOCK_ID + ' .agy-d-sep{width:1px;height:13px;background:var(--agy-line);margin:0 1px;}' +
      '.agy-m-item{display:inline-flex;align-items:center;gap:5px;}' +
      '.agy-m-item+.agy-m-item::before{content:"·";opacity:.42;color:var(--agy-mut);}' +
      '.agy-m-spd{color:var(--agy-acc);font-variant-numeric:tabular-nums;font-weight:600;}' +
      '.agy-m-ctx{color:var(--agy-ink);font-variant-numeric:tabular-nums;}' +
      '.agy-m-amber{color:#d97706;font-variant-numeric:tabular-nums;font-weight:600;}' +
      '.agy-m-red{color:#ef4444;font-variant-numeric:tabular-nums;font-weight:600;}' +
      '.agy-m-cache{color:#16a34a;font-variant-numeric:tabular-nums;}' +
      '.agy-m-quota{color:#9333ea;font-variant-numeric:tabular-nums;}' +
      '#' + DOCK_ID + '[data-mode="dark"] .agy-m-cache,#' + POPOVER_ID + '[data-mode="dark"] .agy-m-cache{color:#4ade80;}' +
      '#' + DOCK_ID + '[data-mode="dark"] .agy-m-quota{color:#c084fc;}' +
      '#' + DOCK_ID + '[data-mode="dark"] .agy-m-amber{color:#fbbf24;}' +
      '.agy-m-dim{color:var(--agy-mut);}' +
      '@media (max-width:1120px){#' + DOCK_ID + '[data-pos="topbar"] .agy-t-md,#' + DOCK_ID + '[data-pos="topbar"] .agy-t-sm{display:none;}}' +
      '#' + POPOVER_ID + '{' +
      'position:fixed;top:46px;right:204px;z-index:2147483001;width:392px;max-width:calc(100vw - 24px);box-sizing:border-box;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-app-region:no-drag;' +
      'padding:10px 12px;border-radius:14px;border:1px solid var(--agy-line);background:var(--agy-pop);color:var(--agy-ink);transform-origin:top right;' +
      'font:400 12px/1.4 system-ui,-apple-system,"Segoe UI","Microsoft YaHei",sans-serif;' +
      'backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);box-shadow:var(--agy-pop-shadow);display:none;' +
      '}' +
      '.agy-p-tabs{display:grid;grid-template-columns:repeat(4,1fr);gap:2px;padding:2px;border-radius:9px;background:var(--agy-card);margin-bottom:8px;}' +
      '.agy-p-tab{border:none;border-radius:7px;padding:4px 4px;background:transparent;color:var(--agy-mut);font:500 11.5px/1.2 inherit;cursor:pointer;transition:all .14s ease;}' +
      '.agy-p-tab:hover{color:var(--agy-ink);}' +
      '.agy-p-tab.is-on{background:var(--agy-pop);color:var(--agy-ink);font-weight:650;box-shadow:0 1px 3px rgba(0,0,0,0.1);}' +
      '.agy-m-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px;}' +
      '.agy-m-model{font-size:11.5px;font-weight:600;color:var(--agy-ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;}' +
      '.agy-p-badge{font-size:10px;font-weight:600;padding:1px 6px;border-radius:999px;background:rgba(56,189,248,0.16);color:var(--agy-acc);flex-shrink:0;}' +
      '.agy-m-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-radius:10px;background:var(--agy-card);border:1px solid var(--agy-line);margin-bottom:7px;}' +
      '.agy-m-kpi{padding:6px 7px;min-width:0;}' +
      '.agy-m-kpi+.agy-m-kpi{border-left:1px solid var(--agy-line);}' +
      '.agy-m-kk{font-size:10px;color:var(--agy-mut);line-height:1.2;}' +
      '.agy-m-kv{font-size:13px;font-weight:700;color:var(--agy-ink);margin-top:2px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;}' +
      '.agy-m-ks{font-size:9.5px;color:var(--agy-mut);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;line-height:1.2;}' +
      '.agy-m-ctxbox{padding:6px 9px;border-radius:9px;background:var(--agy-sub);border:1px solid var(--agy-line);margin-bottom:7px;}' +
      '.agy-m-bar{height:4px;margin-top:4px;}' +
      '.agy-m-tot{font-size:10px;color:var(--agy-mut);margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums;}' +
      '.agy-m-qwrap{padding:7px 9px;border-radius:10px;background:var(--agy-card);border:1px solid var(--agy-line);}' +
      '.agy-m-qfam+.agy-m-qfam{margin-top:6px;padding-top:6px;border-top:1px dashed var(--agy-line);}' +
      '.agy-p-k{font-size:10.5px;color:var(--agy-mut);font-weight:500;}' +
      '.agy-p-s{font-size:10.5px;color:var(--agy-mut);}' +
      '.agy-p-row{display:flex;align-items:center;justify-content:space-between;gap:8px;}' +
      '.agy-fam-l{display:flex;align-items:center;gap:5px;min-width:0;}' +
      '.agy-fdot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}' +
      '.agy-p-val-sm{font-size:10.5px;color:var(--agy-ink2);font-variant-numeric:tabular-nums;white-space:nowrap;}' +
      '.agy-p-bar{height:4px;border-radius:999px;background:rgba(148,163,184,0.2);overflow:hidden;margin-top:4px;}' +
      '.agy-p-fill{height:100%;border-radius:999px;transition:width .25s ease;}' +
      '.agy-p-qname{font-size:11px;color:var(--agy-ink);font-weight:650;}' +
      '.agy-p-tag{font-size:9.5px;font-weight:600;padding:1px 5px;border-radius:999px;background:rgba(34,197,94,0.16);color:#16a34a;flex-shrink:0;}' +
      '#' + POPOVER_ID + '[data-mode="dark"] .agy-p-tag{color:#86efac;}' +
      '.agy-p-blbl{font-size:10.5px;color:var(--agy-mut);}' +
      '.agy-p-foot{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;padding-top:7px;border-top:1px solid var(--agy-line);}' +
      '.agy-p-acts{display:flex;gap:5px;}' +
      '.agy-p-btn{min-block-size:24px;padding:3px 9px;border-radius:7px;border:1px solid var(--agy-line);background:var(--agy-card);color:var(--agy-ink);font-size:11px;font-weight:500;cursor:pointer;transition:border-color .14s,color .14s,background .14s,scale .12s;}' +
      '.agy-p-btn:hover{border-color:var(--agy-acc);color:var(--agy-acc);}' +
      '.agy-p-btn:disabled{opacity:.55;cursor:not-allowed;}' +
      '.agy-p-btn-pri{background:var(--agy-acc);border-color:var(--agy-acc);color:#fff;}' +
      '.agy-p-btn-pri:hover{color:#fff;filter:brightness(1.08);}' +
      '.agy-btn-danger:hover{border-color:#ef4444;color:#ef4444;}' +
      '.agy-in{width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;border:1px solid var(--agy-line);background:var(--agy-sub);color:var(--agy-ink);font:12px/1.3 inherit;margin-bottom:7px;transition:border-color .14s;}' +
      '.agy-in:focus-visible{border-color:var(--agy-acc);outline:2px solid color-mix(in oklab,var(--agy-acc) 28%,transparent);outline-offset:0;}' +
      '.agy-in-sm{padding:5px 8px;font-size:11.5px;margin-bottom:6px;}' +
      '.agy-sum-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:7px;padding:5px 9px;border-radius:9px;background:var(--agy-card);font-size:11px;}' +
      '.agy-sum-stats{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap;}' +
      '.agy-sum-chip{color:var(--agy-ink2);font-weight:600;font-variant-numeric:tabular-nums;}' +
      '.agy-sum-chip.is-tok{color:var(--agy-acc);}' +
      '.agy-sum-dim{font-size:10.5px;color:var(--agy-mut);}' +
      '.agy-sum-up{border:0;background:transparent;color:var(--agy-acc);font:600 10.5px/1.2 inherit;padding:2px 5px;border-radius:6px;cursor:pointer;flex-shrink:0;}' +
      '.agy-sum-up:hover,.agy-sum-up.is-on{background:color-mix(in oklab,var(--agy-acc) 14%,transparent);}' +
      '.agy-acc-up{margin-bottom:7px;padding:7px 9px;border-radius:9px;background:var(--agy-sub);border:1px solid var(--agy-line);display:flex;flex-direction:column;gap:4px;}' +
      '.agy-acc-up-row{font-size:10.5px;}' +
      '.agy-acc-up-l{color:var(--agy-ink2);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}' +
      '.agy-acc-up-r{color:var(--agy-acc);font-weight:600;flex-shrink:0;font-variant-numeric:tabular-nums;}' +
      '.agy-acc-bar{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:7px;}' +
      '.agy-acc-seg{display:inline-flex;padding:2px;border-radius:8px;background:var(--agy-card);gap:2px;}' +
      '.agy-seg-btn{min-block-size:22px;padding:2px 8px;border:0;border-radius:6px;background:transparent;color:var(--agy-mut);font:500 10.5px/1.2 inherit;cursor:pointer;transition:background .14s,color .14s;}' +
      '.agy-seg-btn:hover{color:var(--agy-ink);}' +
      '.agy-seg-btn.is-on{background:var(--agy-pop);color:var(--agy-acc);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,0.08);}' +
      '.agy-grp-bar{margin-bottom:7px;}' +
      '.agy-grp-pill{padding:2px 7px;font-size:10.5px;}' +
      '.agy-acc-pills{display:flex;flex-wrap:wrap;flex-wrap:balance;gap:4px;}' +
      '.agy-acc-pill{display:inline-flex;align-items:center;gap:4px;min-block-size:24px;padding:2px 7px;border-radius:7px;border:1px solid var(--agy-line);background:transparent;color:var(--agy-mut);font-size:10.5px;cursor:pointer;transition:border-color .14s,color .14s,background .14s;}' +
      '.agy-acc-pill:hover{color:var(--agy-ink);border-color:color-mix(in oklab,var(--agy-ink) 24%,transparent);}' +
      '.agy-acc-pill.is-on{border-color:var(--agy-acc);background:color-mix(in oklab,var(--agy-acc) 13%,transparent);color:var(--agy-acc);font-weight:600;}' +
      '.agy-acc-best{width:100%;display:flex;align-items:center;gap:7px;padding:6px 9px;border-radius:10px;background:color-mix(in oklab,#16a34a 10%,transparent);border:1px solid color-mix(in oklab,#16a34a 28%,transparent);margin-bottom:7px;cursor:pointer;text-align:left;font:inherit;color:inherit;transition:background .14s,border-color .14s;}' +
      '.agy-acc-best:hover{background:color-mix(in oklab,#16a34a 15%,transparent);}' +
      '.agy-acc-best.is-switch{background:color-mix(in oklab,#d97706 11%,transparent);border-color:color-mix(in oklab,#d97706 34%,transparent);}' +
      '.agy-best-pill{font-size:10px;font-weight:700;padding:1px 6px;border-radius:999px;background:#16a34a;color:#fff;flex-shrink:0;}' +
      '.agy-acc-best.is-switch .agy-best-pill{background:#d97706;}' +
      '.agy-best-txt{font-size:11px;font-weight:600;color:var(--agy-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex:1;min-width:0;font-variant-numeric:tabular-nums;}' +
      '.agy-best-copy{font-size:10px;color:var(--agy-mut);flex-shrink:0;}' +
      '.agy-acc-empty{padding:16px 8px;text-align:center;color:var(--agy-mut);font-size:11.5px;}' +
      '.agy-acc-list{position:relative;max-block-size:408px;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-gutter:stable;scrollbar-width:thin;scrollbar-color:var(--agy-sb) transparent;container-type:scroll-state;display:flex;flex-direction:column;gap:6px;margin-inline-end:-6px;padding-inline-end:2px;}' +
      '@supports not (scrollbar-color:auto){.agy-acc-list{scrollbar-width:auto;}.agy-acc-list::-webkit-scrollbar{width:5px;}.agy-acc-list::-webkit-scrollbar-thumb{background:var(--agy-sb);border-radius:999px;}}' +
      '.agy-acc-list::before,.agy-acc-list::after{content:"";display:block;position:sticky;block-size:10px;z-index:2;pointer-events:none;opacity:0;transition:opacity .18s;flex-shrink:0;}' +
      '.agy-acc-list::before{inset-block-start:0;margin-block-end:-10px;background:radial-gradient(farthest-side at 50% 0,rgba(15,23,42,.16),transparent);}' +
      '.agy-acc-list::after{inset-block-end:0;margin-block-start:-10px;background:radial-gradient(farthest-side at 50% 100%,rgba(15,23,42,.16),transparent);}' +
      '#' + POPOVER_ID + '[data-mode="dark"] .agy-acc-list::before{background:radial-gradient(farthest-side at 50% 0,rgba(0,0,0,.42),transparent);}' +
      '#' + POPOVER_ID + '[data-mode="dark"] .agy-acc-list::after{background:radial-gradient(farthest-side at 50% 100%,rgba(0,0,0,.42),transparent);}' +
      '@container scroll-state(scrollable:block-start){.agy-acc-list::before{opacity:1;}}' +
      '@container scroll-state(scrollable:block-end){.agy-acc-list::after{opacity:1;}}' +
      '.agy-acc-card{padding:8px 10px;border-radius:11px;background:var(--agy-card);border:1px solid var(--agy-line);transition:border-color .14s,background .14s;}' +
      '.agy-acc-card:hover{border-color:color-mix(in oklab,var(--agy-ink) 18%,transparent);}' +
      '.agy-acc-card.is-cur{border-color:color-mix(in oklab,var(--agy-acc) 55%,transparent);background:color-mix(in oklab,var(--agy-acc) 6%,var(--agy-card));box-shadow:inset 3px 0 0 var(--agy-acc);}' +
      '.agy-acc-card.is-pin:not(.is-cur){box-shadow:inset 3px 0 0 #d97706;}' +
      '.agy-acc-hd{min-block-size:22px;}' +
      '.agy-acc-id{display:flex;align-items:center;gap:5px;min-width:0;flex:1;}' +
      '.agy-cur-dot{width:6px;height:6px;border-radius:50%;background:#22c55e;flex-shrink:0;box-shadow:0 0 0 2px color-mix(in oklab,#22c55e 24%,transparent);}' +
      '.agy-acc-mail{padding:0;border:0;background:transparent;font:650 11.5px/1.3 inherit;color:var(--agy-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;text-align:left;min-width:0;}' +
      '.agy-acc-mail:hover{color:var(--agy-acc);}' +
      '.agy-acc-pin-tag{font-size:9.5px;font-weight:650;padding:1px 4px;border-radius:4px;background:color-mix(in oklab,#d97706 16%,transparent);color:#d97706;flex-shrink:0;}' +
      '.agy-acc-grp-tag{font-size:9.5px;font-weight:600;padding:1px 5px;border-radius:4px;background:color-mix(in oklab,#8b5cf6 15%,transparent);color:#8b5cf6;flex-shrink:0;}' +
      '.agy-hbadge{font-size:9.5px;font-weight:650;padding:1px 5px;border-radius:999px;flex-shrink:0;}' +
      '.agy-hbadge.is-good{background:color-mix(in oklab,#16a34a 14%,transparent);color:#16a34a;}' +
      '.agy-hbadge.is-rec{background:color-mix(in oklab,#059669 15%,transparent);color:#059669;}' +
      '.agy-hbadge.is-ok{background:color-mix(in oklab,var(--agy-acc) 14%,transparent);color:var(--agy-acc);}' +
      '.agy-hbadge.is-warn{background:color-mix(in oklab,#d97706 16%,transparent);color:#d97706;}' +
      '.agy-hbadge.is-bad{background:color-mix(in oklab,#ef4444 15%,transparent);color:#ef4444;}' +
      '.agy-hbadge.is-mut{background:rgba(148,163,184,0.14);color:var(--agy-mut);}' +
      '.agy-acc-ops{display:flex;gap:3px;flex-shrink:0;opacity:.76;transition:opacity .14s;}' +
      '.agy-acc-card:hover .agy-acc-ops,.agy-acc-card:focus-within .agy-acc-ops{opacity:1;}' +
      '@media (hover:none){.agy-acc-ops{opacity:1;}}' +
      '.agy-mini-btn{min-block-size:20px;padding:1px 6px;border-radius:5px;border:1px solid var(--agy-line);background:transparent;color:var(--agy-mut);font-size:10px;cursor:pointer;transition:border-color .12s,color .12s,background .12s;}' +
      '.agy-mini-btn:hover,.agy-mini-btn.is-on{color:var(--agy-acc);border-color:var(--agy-acc);}' +
      '.agy-mini-btn.is-pin-on{color:#d97706;border-color:rgba(245,158,11,0.45);background:color-mix(in oklab,#d97706 12%,transparent);}' +
      '.agy-mini-pri{background:var(--agy-acc);border-color:var(--agy-acc);color:#fff;}' +
      '.agy-mini-pri:hover{color:#fff;}' +
      '.agy-mini-del:hover,.agy-mini-del.is-danger{color:#ef4444;border-color:#ef4444;background:color-mix(in oklab,#ef4444 12%,transparent);}' +
      '.agy-q-matrix{display:flex;flex-direction:column;gap:4px;margin-top:6px;padding-top:6px;border-top:1px solid var(--agy-line);}' +
      '.agy-qm-row{display:flex;align-items:center;gap:7px;font-size:10.5px;font-variant-numeric:tabular-nums;}' +
      '.agy-qm-fam{display:inline-flex;align-items:center;gap:5px;width:54px;flex-shrink:0;color:var(--agy-ink2);font-weight:600;}' +
      '.agy-qm-bar{flex:1;height:4px;margin-top:0;min-width:46px;}' +
      '.agy-qm-v5{color:var(--agy-ink);font-weight:600;white-space:nowrap;flex-shrink:0;min-width:84px;text-align:right;}' +
      '.agy-qm-vw{color:var(--agy-mut);white-space:nowrap;flex-shrink:0;min-width:44px;text-align:right;padding-left:6px;border-left:1px solid var(--agy-line);}' +
      '.agy-qm-v5.is-warn,.agy-w-v.is-warn{color:#d97706;}' +
      '.agy-qm-v5.is-bad,.agy-w-v.is-bad{color:#ef4444;}' +
      '.agy-edit-box{margin-top:7px;padding:8px;border-radius:9px;background:var(--agy-sub);border:1px solid var(--agy-line);}' +
      '.agy-qgrp-row{margin-bottom:6px;}' +
      '.agy-edit-foot{margin-top:4px;}' +
      '.agy-chk-lbl{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--agy-ink2);cursor:pointer;}' +
      '.agy-acc-stack{display:flex;flex-direction:column;gap:6px;margin-top:7px;padding-top:7px;border-top:1px solid var(--agy-line);}' +
      '.agy-acc-col{padding:4px 2px;}' +
      '.agy-acc-col+.agy-acc-col{padding-top:6px;border-top:1px dashed var(--agy-line);}' +
      '.agy-acc-fam{font-size:11px;font-weight:650;color:var(--agy-ink);}' +
      '.agy-w-inline{display:flex;align-items:center;gap:7px;margin-top:4px;}' +
      '.agy-w-k{width:18px;font-size:10px;font-weight:600;color:var(--agy-mut);flex-shrink:0;}' +
      '.agy-w-bar{flex:1;height:4px;margin-top:0;}' +
      '.agy-w-v{font-size:10.5px;color:var(--agy-ink2);font-variant-numeric:tabular-nums;white-space:nowrap;flex-shrink:0;min-width:88px;text-align:right;}' +
      '.agy-acc-rec{color:#10b981;font-weight:600;}' +
      '.agy-acc-tgrid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;margin-top:7px;padding:6px 8px;border-radius:8px;background:var(--agy-sub);}' +
      '.agy-tcell{display:flex;flex-direction:column;gap:1px;min-width:0;}' +
      '.agy-tk{font-size:9.5px;color:var(--agy-mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.agy-tv{font-size:11px;font-weight:650;color:var(--agy-ink);font-variant-numeric:tabular-nums;white-space:nowrap;}' +
      '.agy-acc-foot{margin-top:6px;padding-top:5px;border-top:1px solid var(--agy-line);}' +
      '.agy-acc-fr{display:inline-flex;align-items:center;gap:6px;flex-shrink:0;}' +
      '.agy-acc-tok{font-size:10.5px;color:var(--agy-acc);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;}' +
      '.agy-acc-meta{font-size:10.5px;color:var(--agy-mut);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;}' +
      '.agy-det-btn{border:0;background:transparent;color:var(--agy-mut);font:500 10px/1.2 inherit;padding:2px 4px;border-radius:4px;cursor:pointer;}' +
      '.agy-det-btn:hover{color:var(--agy-acc);background:color-mix(in oklab,var(--agy-acc) 10%,transparent);}' +
      '.agy-cs-box{padding:10px 11px;border-radius:11px;background:var(--agy-card);border:1px solid var(--agy-line);margin-bottom:10px;}' +
      '.agy-cs-box.is-ok{border-color:rgba(34,197,94,0.36);}' +
      '.agy-cs-box.is-error{border-color:rgba(239,68,68,0.42);}' +
      '.agy-cs-title{font-size:12px;font-weight:650;color:var(--agy-ink);}' +
      '.agy-cs-sub{font-size:11px;color:var(--agy-mut);margin-top:4px;word-break:break-all;}' +
      '.agy-cs-err{font-size:11px;color:#ef4444;margin-top:4px;font-weight:500;}' +
      '.agy-field{margin-bottom:7px;}' +
      '.agy-field-lbl{display:block;font-size:11px;font-weight:500;color:var(--agy-ink2);margin-bottom:4px;}' +
      '.agy-cs-acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px;margin-bottom:10px;}' +
      '.agy-cs-guide{interpolate-size:allow-keywords;padding:8px 10px;border-radius:10px;background:var(--agy-sub);border:1px dashed var(--agy-line);}' +
      '.agy-cs-sum{list-style:none;cursor:pointer;font-size:11px;font-weight:600;color:var(--agy-ink2);display:flex;align-items:center;gap:5px;}' +
      '.agy-cs-sum::before{content:"▸";display:inline-block;transition:rotate .18s;}' +
      '.agy-cs-guide[open]>.agy-cs-sum::before{rotate:90deg;}' +
      '.agy-cs-guide::details-content{overflow:clip;contain:layout;}' +
      '.agy-cs-guide:not([open])::details-content{block-size:0;}' +
      '.agy-cs-guide[open]::details-content{block-size:auto;}' +
      '@media (prefers-reduced-motion:no-preference){.agy-cs-guide::details-content{transition:block-size .22s ease,content-visibility .22s ease;transition-behavior:allow-discrete;}}' +
      '.agy-cs-steps{padding-top:4px;}' +
      '.agy-cs-step{font-size:11px;color:var(--agy-mut);margin-top:3px;}' +
      '.agy-set-sec{margin-bottom:11px;}' +
      '.agy-theme-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:6px;}' +
      '.agy-theme-chip{display:flex;align-items:center;gap:6px;min-block-size:28px;padding:5px 8px;border-radius:9px;border:2px solid transparent;box-shadow:inset 0 0 0 1px var(--agy-line);background:var(--agy-card);color:var(--agy-ink);font-size:11px;cursor:pointer;transition:border-color .14s;}' +
      '.agy-theme-chip.is-on{border-color:var(--agy-acc);box-shadow:none;font-weight:600;}' +
      '.agy-swatch{width:14px;height:14px;border-radius:50%;border:1px solid rgba(128,128,128,0.35);flex-shrink:0;}' +
      '.agy-adot{width:8px;height:8px;border-radius:50%;display:inline-block;}' +
      '.agy-sw-row{display:flex;align-items:center;justify-content:space-between;gap:10px;min-block-size:32px;padding:6px 9px;margin-top:5px;border-radius:9px;background:var(--agy-card);border:1px solid var(--agy-line);cursor:pointer;}' +
      '.agy-sw-l{min-width:0;}.agy-sw-t{font-size:11.5px;font-weight:600;color:var(--agy-ink);}.agy-sw-d{font-size:10.5px;color:var(--agy-mut);}' +
      '.agy-sw-chk{width:15px;height:15px;accent-color:var(--agy-acc);cursor:pointer;flex-shrink:0;}' +
      '@media (forced-colors:active){#' + DOCK_ID + ',#' + POPOVER_ID + ',.agy-acc-card,.agy-p-btn,.agy-theme-chip{border:1px solid CanvasText !important;box-shadow:none !important;}.agy-p-tab.is-on,.agy-seg-btn.is-on,.agy-theme-chip.is-on{outline:2px solid Highlight !important;}}' +
      '.agy-toast{position:fixed;top:48px;left:50%;transform:translateX(-50%) translateY(-6px);z-index:2147483002;padding:6px 14px;border-radius:999px;background:var(--agy-pop);color:var(--agy-ink);border:1px solid var(--agy-line);box-shadow:var(--agy-pop-shadow);font:500 12px/1.2 system-ui,sans-serif;opacity:0;pointer-events:none;transition:opacity .16s ease,transform .16s ease;}' +
      '.agy-toast.is-show{opacity:1;transform:translateX(-50%) translateY(0);}';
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

    const cDot = mk('span', 'agy-cloud-dot');

    const mBtn = mk('button');
    mBtn.id = METRICS_BTN_ID;
    mBtn.type = 'button';
    mBtn.setAttribute('aria-haspopup', 'dialog');
    mBtn.setAttribute('aria-controls', POPOVER_ID);
    mBtn.setAttribute('aria-expanded', 'false');
    mBtn.title = '点击展开监控、多号额度、云同步与外观设置';
    mBtn.addEventListener('click', () => {
      popoverOpen = !popoverOpen;
      if (!popoverOpen) { editingAccId = null; confirmDeleteId = null; confirmCloudClear = false; }
      positionDock();
      renderPopover();
      if (popoverOpen) pollSameOriginMetrics(true);
    });

    const prog = mk('div', 'agy-dock-prog');
    const progFill = mk('div', 'agy-dock-prog-fill');
    prog.appendChild(progFill);

    dock.appendChild(btn);
    dock.appendChild(sep);
    dock.appendChild(cDot);
    dock.appendChild(mBtn);
    dock.appendChild(prog);
    doc.body.appendChild(dock);

    const pop = mk('div');
    pop.id = POPOVER_ID;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', 'Antigravity 用量与多号面板');
    doc.body.appendChild(pop);

    dockEl = dock; pillEl = btn; sepEl = sep; statusDotEl = dot; labelEl = text;
    cloudDotEl = cDot; metricsBtnEl = mBtn; ctxTrackFillEl = progFill; popoverEl = pop;

    applyThemePrefs();
    syncPill();
    syncMetricsBar();
    positionDock();
  }

  function onKeyDown(ev) {
    if (ev && ev.altKey && ev.shiftKey && !ev.ctrlKey && !ev.metaKey && String(ev.key || '').toLowerCase() === 'z') {
      ev.preventDefault?.();
      toggle();
      return;
    }
    if (ev && ev.key === 'Escape' && popoverOpen && !editingAccId) {
      ev.preventDefault?.();
      popoverOpen = false;
      confirmDeleteId = null;
      confirmCloudClear = false;
      renderPopover();
      metricsBtnEl?.focus?.();
    }
  }

  function startObserver() {
    if (observer || !enabled || typeof win.MutationObserver !== 'function') return;
    const root = doc.body || doc.documentElement;
    if (!root) return;
    observer = new win.MutationObserver((mutations) => {
      if (isApplying || !enabled || disposed) return;
      for (let i = 0; i < mutations.length; i += 1) {
        const m = mutations[i];
        if (m.type === 'characterData' && m.target) pendingNodes.add(m.target);
        else if (m.type === 'attributes' && m.target) pendingNodes.add(m.target);
        else if (m.type === 'childList' && m.addedNodes) {
          for (let j = 0; j < m.addedNodes.length; j += 1) pendingNodes.add(m.addedNodes[j]);
        }
      }
      if (dockEl && dockEl.isConnected === false) scheduleDockPosition();
      if (pendingNodes.size > 0) scheduleFlush();
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  function startHostThemeWatcher() {
    if (typeof win.MutationObserver !== 'function' || !doc.documentElement) return;
    try {
      hostThemeObserver = new win.MutationObserver(() => {
        if (!disposed && prefs.theme === 'native') applyThemePrefs();
      });
      hostThemeObserver.observe(doc.documentElement, { attributes: true, attributeFilter: ['style', 'class', 'data-theme'] });
    } catch {}
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (metricsTimer) { clearInterval(metricsTimer); metricsTimer = null; }
    if (codeTimer) { clearInterval(codeTimer); codeTimer = null; }
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    if (origFetch) { try { win.fetch = origFetch; } catch {} origFetch = null; }
    cachedCsrfToken = null;
    if (rafId) {
      if (typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(rafId);
      else clearTimeout(rafId);
      rafId = 0;
    }
    if (dockPosRafId) {
      if (typeof win.cancelAnimationFrame === 'function') win.cancelAnimationFrame(dockPosRafId);
      else clearTimeout(dockPosRafId);
      dockPosRafId = 0;
    }
    pendingNodes.clear();
    if (observer) { observer.disconnect(); observer = null; }
    if (hostThemeObserver) { hostThemeObserver.disconnect(); hostThemeObserver = null; }
    if (dockResizeObserver) { dockResizeObserver.disconnect(); dockResizeObserver = null; }
    observedComposerEl = null;
    win.removeEventListener?.('keydown', onKeyDown, true);
    win.removeEventListener?.('resize', scheduleDockPosition);
    doc.removeEventListener?.('click', onDocClickOutside, true);
    doc.removeEventListener?.('input', onComposerKeyInput, true);
    doc.removeEventListener?.('focusout', onComposerFocusOut, true);
    restoreAll();
    const html = doc.documentElement;
    if (html) {
      html.removeAttribute('data-agy-theme');
      html.removeAttribute('data-agy-accent');
      html.removeAttribute('data-agy-eff-mode');
      html.removeAttribute('data-agy-clean-diff');
      html.removeAttribute('data-agy-dock-pos');
    }
    if (doc.querySelectorAll) {
      const bars = doc.querySelectorAll('.agy-code-bar[data-agy-zh-ui="1"]');
      for (let i = 0; i < bars.length; i += 1) bars[i].remove();
      const pres = doc.querySelectorAll('pre[data-agy-code-init="1"]');
      for (let i = 0; i < pres.length; i += 1) {
        pres[i].removeAttribute('data-agy-code-init');
        pres[i].removeAttribute('data-agy-collapsed');
      }
    }
    for (const id of [STYLE_ID, THEME_STYLE_ID, DOCK_ID, POPOVER_ID, 'agy-zh-toast-v1']) {
      doc.getElementById?.(id)?.remove();
    }
    dockEl = null; popoverEl = null; pillEl = null; metricsBtnEl = null; toastEl = null;
    if (globalThis[GLOBAL_KEY] === api) delete globalThis[GLOBAL_KEY];
  }

  function getStats() {
    const counts = getActiveCounts();
    return {
      version: CFG.version,
      enabled,
      theme: prefs.theme,
      accent: prefs.accent,
      dockPos: dockEl?.getAttribute?.('data-pos') || prefs.dockPos || 'composer',
      effectiveMode: resolveEffectiveMode(),
      cloudConfigured: Boolean(currentCloudStatus?.configured),
      cloudState: currentCloudStatus?.state || 'unconfigured',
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
    setTheme(id) { prefs.theme = id; savePrefs(); applyThemePrefs(); if (popoverOpen) renderPopover(); },
    getPrefs: () => ({ ...prefs }),
    updateMetrics,
    getMetrics: () => currentMetrics,
    updateLedger,
    getLedger: () => currentLedger,
    updateCloudStatus,
    getCloudStatus: () => currentCloudStatus,
    drainLedgerOps,
    drainCloudActions,
    getStats,
    dispose,
  };

  globalThis[GLOBAL_KEY] = api;

  function boot() {
    if (disposed) return;
    lastLedgerSig = ledgerSigOf(currentLedger);
    lastCloudStatusSig = cloudSigOf(currentCloudStatus);
    lastMetricsDataSig = metricsDataSigOf(currentMetrics);
    installPassiveFetchTap();
    repairStuckModelLabel();
    mountUi();
    startHostThemeWatcher();
    win.addEventListener?.('keydown', onKeyDown, true);
    win.addEventListener?.('resize', scheduleDockPosition);
    doc.addEventListener?.('click', onDocClickOutside, true);
    doc.addEventListener?.('input', onComposerKeyInput, true);
    doc.addEventListener?.('focusout', onComposerFocusOut, true);
    if (enabled) { startObserver(); applyFullPass(); }
    enhanceCodeBlocks();
    metricsTimer = setInterval(() => {
      positionDock();
      pollSameOriginMetrics(false);
      accTickCounter += 1;
      if (accTickCounter % 4 === 0 && popoverOpen && activeTab === 'accounts' && !isPopoverInputFocused() && !editingAccId && !(confirmDeleteId && Date.now() - confirmDeleteAt < 3500)) {
        renderPopover();
      }
    }, 3500);
    codeTimer = setInterval(() => {
      positionDock();
      enhanceCodeBlocks();
    }, 1500);
  }

  if (doc.readyState === 'loading' && typeof doc.addEventListener === 'function') {
    doc.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  return { ok: true, stats: getStats() };
})();`;
}
