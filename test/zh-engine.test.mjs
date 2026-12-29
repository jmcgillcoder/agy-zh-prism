import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { translateText } from '../src/zh-dict.mjs';
import { buildClientScript } from '../src/client-runtime.mjs';
import { isAntigravityAppTarget } from '../src/cdp.mjs';
import { ACCENT_PRESETS, buildOpticalThemeCss, THEME_PRESETS } from '../src/themes.mjs';
import { computePatchedArgs, computeRestoredArgs } from '../src/shortcut-win.mjs';
import {
  extractCascadeIdFromUrl,
  parseDurationSec,
  summarizeGeneratorMetadata,
  summarizeQuotaSummary,
} from '../src/telemetry.mjs';
import {
  applyLedgerOps,
  collectUpcomingResets,
  computeFamilyUsablePct,
  deriveBucketState,
  LEDGER_SCHEMA_VERSION,
  loadLedger,
  maskEmail,
  migrateV1ToV2,
  pickBestAccount,
  rankAccounts,
  saveLedger,
  upsertAccountFromSnapshot,
} from '../src/account-ledger.mjs';

test('Antigravity plugin.json and sidecar.json manifests are valid', () => {
  const pluginJson = JSON.parse(fs.readFileSync(path.resolve('plugin.json'), 'utf8'));
  const sidecarJson = JSON.parse(
    fs.readFileSync(path.resolve('sidecars/daemon/sidecar.json'), 'utf8'),
  );
  assert.equal(pluginJson.name, 'agy-zh-prism');
  assert.equal(fs.existsSync(path.resolve(pluginJson.logo)), true);
  assert.equal(sidecarJson.command, 'node');
  assert.equal(
    fs.existsSync(path.resolve('sidecars/daemon', sidecarJson.args[0])),
    true,
  );
});

test('exact and pattern Chinese translations work and preserve whitespace', () => {
  assert.equal(translateText('Settings'), '设置');
  assert.equal(translateText('  New Conversation  '), '  新建会话  ');
  assert.equal(translateText('Thought for 12s'), '已思考 12 秒');
  assert.equal(translateText('Thought for 1m 20s'), '已思考 1 分 20 秒');
  assert.equal(translateText('Worked for 4m'), '已运行 4 分钟');
  assert.equal(translateText('Turn 3 of 7'), '第 3 / 7 轮');
  assert.equal(translateText('4/4 steps. Show plan'), '4/4 个步骤。查看计划');
  assert.equal(translateText('Cancel (Ctrl+D)'), '取消 (Ctrl+D)');
  assert.equal(
    translateText('Ask anything, @ to mention, / for actions'),
    '随便问点什么，输入 @ 引用，输入 / 触发操作',
  );
  assert.equal(translateText('Plan, 2 of 3 steps done'), '计划：已完成 2 / 3 个步骤');
});

test('code paths, URLs, and Chinese strings are skipped safely', () => {
  assert.equal(translateText('https://github.com/RMvdesi/obsidian-prism'), null);
  assert.equal(translateText('C:\\Users\\machine\\AppData\\Roaming'), null);
  assert.equal(translateText('settings.json'), null);
  assert.equal(translateText('已经是中文'), null);
});

test('shortcut argument patch and restore are idempotent', () => {
  assert.equal(computePatchedArgs(''), '--remote-debugging-port=0');
  assert.equal(
    computePatchedArgs('--foo=1'),
    '--foo=1 --remote-debugging-port=0',
  );
  assert.equal(
    computePatchedArgs('--remote-debugging-port=0'),
    '--remote-debugging-port=0',
  );
  assert.equal(
    computePatchedArgs('--remote-debugging-port=0'),
    '--remote-debugging-port=0',
  );
  assert.equal(
    computeRestoredArgs('--foo=1 --remote-debugging-port=0 --bar'),
    '--foo=1 --bar',
  );
  assert.equal(computeRestoredArgs('--remote-debugging-port=0'), '');
});

test('client payload compiles cleanly and contains zero innerHTML or native dialog usage', () => {
  const code = buildClientScript();
  const runtimeSrc = fs.readFileSync(path.resolve('src/client-runtime.mjs'), 'utf8');
  assert.equal(code.includes('innerHTML'), false);
  assert.equal(/\bwindow\.(prompt|confirm)\s*\(/.test(runtimeSrc), false);
  assert.equal(/(^|[^.\w])(prompt|confirm)\s*\(/.test(runtimeSrc), false);
  assert.doesNotThrow(() => new Function(code));
});

function createMockDom() {
  const byId = new Map();

  class MockNode {
    constructor(nodeType, tagName = null) {
      this.nodeType = nodeType;
      this.tagName = tagName;
      this.parentNode = null;
      this.childNodes = [];
      this.attrs = new Map();
      this.style = {};
      this.listeners = new Map();
      this.isConnected = true;
      this.className = '';
      this.id = '';
      this.title = '';
      this.nodeValue = '';
      this.textContent = '';
      this.scrollTop = 0;
      this.open = false;
    }

    matchesClass(sel) {
      if (!sel || !sel.startsWith('.')) return false;
      const cls = sel.slice(1);
      return String(this.className || '').split(/\s+/).includes(cls);
    }

    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const ch of n.childNodes || []) {
          if (ch.nodeType === 1) {
            if (ch.matchesClass(sel)) out.push(ch);
            walk(ch);
          }
        }
      };
      walk(this);
      return out;
    }

    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    }

    remove() {
      if (this.id) byId.delete(this.id);
      if (!this.parentNode) return;
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx >= 0) this.parentNode.childNodes.splice(idx, 1);
      this.parentNode = null;
      this.isConnected = false;
    }

    appendChild(child) {
      child.parentNode = this;
      this.childNodes.push(child);
      if (child.id) byId.set(child.id, child);
      return child;
    }

    setAttribute(k, v) {
      this.attrs.set(k, String(v));
      if (k === 'id') {
        this.id = String(v);
        byId.set(this.id, this);
      }
      if (k === 'title') this.title = String(v);
      if (k === 'open') this.open = true;
    }

    removeAttribute(k) {
      this.attrs.delete(k);
      if (k === 'id') {
        byId.delete(this.id);
        this.id = '';
      }
      if (k === 'title') this.title = '';
      if (k === 'open') this.open = false;
    }

    getAttribute(k) {
      if (k === 'title' && this.title) return this.title;
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }

    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }

    removeEventListener(type, fn) {
      this.listeners.get(type)?.delete(fn);
    }

    click() {
      for (const fn of this.listeners.get('click') || []) fn();
    }

    trigger(type, ev) {
      for (const fn of this.listeners.get(type) || []) fn(ev);
    }
  }

  const head = new MockNode(1, 'HEAD');
  const body = new MockNode(1, 'BODY');
  const html = new MockNode(1, 'HTML');
  html.appendChild(head);
  html.appendChild(body);

  const storage = new Map();
  const doc = {
    readyState: 'complete',
    hidden: false,
    documentElement: html,
    head,
    body,
    createElement: (tag) => new MockNode(1, tag.toUpperCase()),
    createTextNode: (val) => {
      const n = new MockNode(3);
      n.nodeValue = val;
      return n;
    },
    getElementById: (id) => byId.get(id) || null,
    addEventListener() {},
    removeEventListener() {},
  };

  const win = {
    document: doc,
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : null),
      setItem: (k, v) => storage.set(k, String(v)),
    },
    addEventListener() {},
    removeEventListener() {},
  };

  return { doc, win, MockNode };
}

test('client runtime translates UI, skips code blocks, and restores 100% losslessly', () => {
  const { doc, win } = createMockDom();

  const btn = doc.createElement('button');
  const btnText = doc.createTextNode('New Conversation');
  btn.appendChild(btnText);
  doc.body.appendChild(btn);

  const input = doc.createElement('input');
  input.setAttribute('placeholder', 'Ask anything...');
  doc.body.appendChild(input);

  const codeBlock = doc.createElement('code');
  const codeText = doc.createTextNode('Settings');
  codeBlock.appendChild(codeText);
  doc.body.appendChild(codeBlock);

  const responseWrap = doc.createElement('div');
  responseWrap.setAttribute('data-testid', 'agent-response');
  const proseWrap = doc.createElement('div');
  proseWrap.className = 'text-base select-text';
  const proseText = doc.createTextNode('Settings');
  proseWrap.appendChild(proseText);
  responseWrap.appendChild(proseWrap);
  doc.body.appendChild(responseWrap);

  const sandbox = {
    window: win,
    document: doc,
    globalThis: null,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const sampleMetrics = {
    ok: true,
    updatedAt: Date.now(),
    cascadeId: '9bca320a-68ae-4d26-9570-1c7e3660b1b7',
    usage: {
      calls: 2,
      modelDisplayName: 'Gemini Neon (High)',
      responseModel: 'gemini-4-neon',
      lastTokPerSec: 115.9,
      avgTokPerSec: 102.4,
      lastTtftSec: 2.5,
      lastStreamSec: 6.7,
      lastOutputTokens: 776,
      lastThinkingTokens: 265,
      lastResponseTokens: 511,
      lastCacheHitRate: 95.6,
      contextUsed: 202919,
      contextMax: 512000,
      contextPct: 39.6,
      totalInputTokens: 12000,
      totalCacheReadTokens: 300000,
      totalOutputTokens: 1500,
      totalThinkingTokens: 500,
      totalResponseTokens: 1000,
      avgCacheHitRate: 96.2,
    },
    quota: {
      planName: 'Pro',
      activeFamily: 'gemini',
      activeQuota: {
        id: 'gemini',
        label: 'Gemini',
        fiveHour: { remainingPct: 58.1, resetTime: null },
        weekly: { remainingPct: 35.4, resetTime: null },
      },
      groups: [
        {
          id: 'gemini',
          label: 'Gemini',
          fiveHour: { remainingPct: 58.1, resetTime: null },
          weekly: { remainingPct: 35.4, resetTime: null },
        },
        {
          id: 'claude_gpt',
          label: 'Claude / GPT',
          fiveHour: { remainingPct: 100, resetTime: null },
          weekly: { remainingPct: 100, resetTime: null },
        },
      ],
    },
  };

  // React dynamic text-node update guard: if host updates a translated node
  // (e.g. "No Model Selected" -> "Gemini Neon"), toggle/dispose must NEVER clobber it back!
  const modelSpan = doc.createElement('span');
  modelSpan.setAttribute('data-testid', 'model-selector-trigger-label');
  const modelText = doc.createTextNode('No Model Selected');
  modelSpan.appendChild(modelText);
  doc.body.appendChild(modelSpan);

  const script = buildClientScript({
    initialMetrics: sampleMetrics,
    initialCloudStatus: { configured: false, url: '', state: 'unconfigured', accountCount: 0 },
  });
  const res = vm.runInContext(script, sandbox);

  assert.equal(res.ok, true);
  assert.equal(modelText.nodeValue, '未选择模型');
  // Simulate React updating the same text node to the loaded model name
  modelText.nodeValue = 'Gemini Neon';
  assert.equal(res.stats.lastTokPerSec, 115.9);
  assert.equal(res.stats.contextPct, 39.6);
  assert.equal(sandbox.__AGY_ZH__.getCloudStatus().configured, false);
  assert.equal(sandbox.__AGY_ZH__.drainCloudActions().length, 0);
  sandbox.__AGY_ZH__.updateCloudStatus({
    configured: true,
    url: 'https://demo.workers.dev',
    state: 'ok',
    lastSyncAt: new Date().toISOString(),
    accountCount: 2,
  });
  assert.equal(sandbox.__AGY_ZH__.getCloudStatus().configured, true);
  assert.equal(sandbox.__AGY_ZH__.getCloudStatus().state, 'ok');
  assert.equal(btnText.nodeValue, '新建会话');
  assert.equal(input.getAttribute('placeholder'), '随便问点什么...');
  assert.equal(codeText.nodeValue, 'Settings');
  assert.equal(proseText.nodeValue, 'Settings');

  const pill = doc.getElementById('agy-zh-pill-v1');
  const mBtn = doc.getElementById('agy-zh-metrics-btn-v1');
  const pop = doc.getElementById('agy-zh-popover-v1');
  assert.ok(pill, 'floating toggle pill should be mounted');
  assert.ok(mBtn, 'metrics bar trigger should be mounted');
  assert.ok(pop, 'metrics popover should be mounted');

  mBtn.click();
  assert.equal(pop.style.display, 'block');
  assert.ok(pop.childNodes.length >= 4);

  // Toggle OFF -> 100% lossless restore for untouched nodes, NEVER clobbers React-updated modelText
  pill.click();
  assert.equal(btnText.nodeValue, 'New Conversation');
  assert.equal(input.getAttribute('placeholder'), 'Ask anything...');
  assert.equal(modelText.nodeValue, 'Gemini Neon');
  assert.equal(sandbox.__AGY_ZH__.isEnabled(), false);

  // Toggle ON -> re-applies Chinese while keeping Gemini Neon intact
  pill.click();
  assert.equal(btnText.nodeValue, '新建会话');
  assert.equal(input.getAttribute('placeholder'), '随便问点什么...');
  assert.equal(modelText.nodeValue, 'Gemini Neon');

  // Dispose -> restores text & removes dock, popover, theme style, and attributes
  sandbox.__AGY_ZH__.setTheme('obsidian');
  assert.equal(doc.documentElement.getAttribute('data-agy-theme'), 'obsidian');
  assert.equal(doc.documentElement.getAttribute('data-agy-eff-mode'), 'dark');
  assert.ok(doc.getElementById('agy-zh-theme-v1'));

  sandbox.__AGY_ZH__.dispose();
  assert.equal(btnText.nodeValue, 'New Conversation');
  assert.equal(input.getAttribute('placeholder'), 'Ask anything...');
  assert.equal(modelText.nodeValue, 'Gemini Neon');
  assert.equal(doc.getElementById('agy-zh-dock-v1'), null);
  assert.equal(doc.getElementById('agy-zh-popover-v1'), null);
  assert.equal(doc.getElementById('agy-zh-style-v1'), null);
  assert.equal(doc.getElementById('agy-zh-theme-v1'), null);
  assert.equal(doc.documentElement.getAttribute('data-agy-theme'), null);
  assert.equal(doc.documentElement.getAttribute('data-agy-dock-pos'), null);
  assert.equal(sandbox.__AGY_ZH__, undefined);
});

test('CDP target filter and client origin guard block built-in browser webviews like Google', () => {
  assert.equal(
    isAntigravityAppTarget({
      type: 'page',
      title: 'GitHub Project Summary Analysis - 临时目录 - Antigravity',
      url: 'http://127.0.0.1:42854/c/9bca320a-68ae-4d26-9570-1c7e3660b1b7?project=1',
      webSocketDebuggerUrl: 'ws://127.0.0.1:1232/devtools/page/1',
    }),
    true,
  );
  assert.equal(
    isAntigravityAppTarget({
      type: 'page',
      title: 'Google',
      url: 'https://www.google.com/?zx=1798515933964',
      webSocketDebuggerUrl: 'ws://127.0.0.1:1232/devtools/page/2',
    }),
    false,
  );
  assert.equal(
    isAntigravityAppTarget({
      type: 'page',
      title: 'My Vite App',
      url: 'http://localhost:5173/',
      webSocketDebuggerUrl: 'ws://127.0.0.1:1232/devtools/page/3',
    }),
    false,
  );
  assert.equal(
    isAntigravityAppTarget({
      type: 'page',
      title: 'data:text/html,...',
      url: 'data:text/html,<html></html>',
      webSocketDebuggerUrl: 'ws://127.0.0.1:1232/devtools/page/4',
    }),
    false,
  );

  // Foreign web origin self-abort guard inside injected runtime
  const { doc, win } = createMockDom();
  win.location = { protocol: 'https:', hostname: 'www.google.com', href: 'https://www.google.com/' };
  const sandbox = { window: win, document: doc, globalThis: null, setTimeout, clearTimeout };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  const res = vm.runInContext(buildClientScript(), sandbox);
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'foreign-origin');
  assert.equal(doc.getElementById('agy-zh-dock-v1'), null);
});

test('optical theme presets generate clean CSS for all 4 palettes and accents', () => {
  const css = buildOpticalThemeCss();
  assert.equal(Object.keys(THEME_PRESETS).length, 5);
  assert.equal(Object.keys(ACCENT_PRESETS).length, 5);
  for (const id of ['obsidian', 'warm', 'crystal', 'alabaster']) {
    assert.ok(css.includes(`html[data-agy-theme="${id}"]`));
  }
  assert.ok(css.includes('data-agy-clean-diff="1"'));
  assert.ok(css.includes('.agy-code-bar'));
});

test('telemetry summarizers calculate tok/s, context %, cache hit %, and quota groups accurately', () => {
  assert.equal(parseDurationSec('6.5s'), 6.5);
  assert.equal(parseDurationSec('450ms'), 0.45);
  assert.equal(
    extractCascadeIdFromUrl('http://127.0.0.1:34674/c/9bca320a-68ae-4d26-9570-1c7e3660b1b7?project=1'),
    '9bca320a-68ae-4d26-9570-1c7e3660b1b7',
  );

  const summary = summarizeGeneratorMetadata([
    {
      chatModel: {
        model: 'MODEL_M1',
        modelDisplayName: 'Gemini Neon (High)',
        responseModel: 'gemini-4-neon',
        timeToFirstToken: '2.5s',
        streamingDuration: '5.0s',
        usage: {
          inputTokens: '1000',
          cacheReadTokens: '9000',
          outputTokens: '500',
          thinkingOutputTokens: '200',
          responseOutputTokens: '300',
        },
        chatStartMetadata: {
          contextWindowMetadata: {
            estimatedTokensUsed: 256000,
            maxContextTokens: 512000,
          },
        },
      },
    },
  ]);

  assert.equal(summary.calls, 1);
  assert.equal(summary.lastTokPerSec, 100);
  assert.equal(summary.avgTokPerSec, 100);
  assert.equal(summary.lastTtftSec, 2.5);
  assert.equal(summary.lastCacheHitRate, 90);
  assert.equal(summary.contextPct, 50);

  const quota = summarizeQuotaSummary(
    {
      response: {
        groups: [
          {
            displayName: 'Gemini Models',
            buckets: [
              { bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.3538, resetTime: '2026-12-26T21:51:51Z' },
              { bucketId: 'gemini-5h', window: '5h', remainingFraction: 0.5811, resetTime: '2026-12-21T17:43:03Z' },
            ],
          },
          {
            displayName: 'Claude and GPT models',
            buckets: [
              { bucketId: '3p-weekly', window: 'weekly', remainingFraction: 1 },
              { bucketId: '3p-5h', window: '5h', remainingFraction: 1 },
            ],
          },
        ],
      },
    },
    { userStatus: { planStatus: { planInfo: { planName: 'Pro' } } } },
    'Gemini Neon (High)',
  );

  assert.equal(quota.planName, 'Pro');
  assert.equal(quota.groups.length, 2);
  assert.equal(quota.groups[0].label, 'Gemini');
  assert.equal(quota.groups[0].fiveHour.remainingPct, 58.1);
  assert.equal(quota.groups[0].weekly.remainingPct, 35.4);
  assert.equal(quota.groups[1].label, 'Claude / GPT');
  assert.equal(quota.groups[1].fiveHour.remainingPct, 100);
  assert.equal(quota.groups[1].weekly.remainingPct, 100);
});

test('account ledger projects recovery, ranks by min(5h, weekly), and persists ops atomically', () => {
  assert.equal(maskEmail('alice@gmail.com'), 'al***@gmail.com');

  const t0 = Date.parse('2026-12-21T10:00:00.000Z');
  const tResetPassed = Date.parse('2026-12-21T15:00:00.000Z');
  const recovered = deriveBucketState(
    { remainingPct: 20, resetTime: '2026-12-21T13:00:00.000Z' },
    new Date(t0).toISOString(),
    tResetPassed,
  );
  assert.equal(recovered.state, 'recovered');
  assert.equal(recovered.effectivePct, 100);
  assert.equal(recovered.recordedPct, 20);

  const bottleneck = computeFamilyUsablePct(
    {
      fiveHour: { remainingPct: 100, resetTime: null },
      weekly: { remainingPct: 12, resetTime: '2026-12-26T10:00:00.000Z' },
    },
    new Date(t0).toISOString(),
    t0 + 60000,
  );
  assert.equal(bottleneck, 12);

  const tmpPath = path.join(os.tmpdir(), `agy-ledger-test-${Date.now()}.json`);
  try {
    const ledger = loadLedger(tmpPath);
    upsertAccountFromSnapshot(ledger, {
      updatedAt: t0,
      cascadeId: 'conv-1',
      account: { email: 'low@example.com', name: 'Low' },
      usage: {
        calls: 5,
        totalInputTokens: 10000,
        totalCacheReadTokens: 90000,
        totalOutputTokens: 2000,
        totalThinkingTokens: 600,
        totalSpeedOutput: 2000,
        totalSpeedSec: 10,
        lastTokPerSec: 210,
        modelDisplayName: 'Gemini Neon (High)',
      },
      quota: {
        planName: 'Pro',
        groups: [
          {
            id: 'gemini',
            label: 'Gemini',
            fiveHour: { remainingPct: 30, resetTime: '2026-12-21T18:00:00.000Z' },
            weekly: { remainingPct: 25, resetTime: '2026-12-26T10:00:00.000Z' },
          },
        ],
      },
    });
    // Second conversation on same account accumulates without double counting conv-1
    upsertAccountFromSnapshot(ledger, {
      updatedAt: t0 + 1000,
      cascadeId: 'conv-2',
      account: { email: 'low@example.com', name: 'Low' },
      usage: {
        calls: 3,
        totalInputTokens: 5000,
        totalCacheReadTokens: 45000,
        totalOutputTokens: 1000,
        totalThinkingTokens: 300,
        totalSpeedOutput: 1000,
        totalSpeedSec: 10,
        lastTokPerSec: 120,
        modelDisplayName: 'Gemini Neon (High)',
      },
      quota: {
        planName: 'Pro',
        groups: [
          {
            id: 'gemini',
            label: 'Gemini',
            fiveHour: { remainingPct: 30, resetTime: '2026-12-21T18:00:00.000Z' },
            weekly: { remainingPct: 25, resetTime: '2026-12-26T10:00:00.000Z' },
          },
        ],
      },
    });
    const lowAcc = ledger.accounts.find((a) => a.email === 'low@example.com');
    assert.equal(lowAcc.tokenStats.sessions, 2);
    assert.equal(lowAcc.tokenStats.calls, 8);
    assert.equal(lowAcc.tokenStats.totalTokens, 153000);
    assert.equal(lowAcc.tokenStats.outputTokens, 3000);
    assert.equal(lowAcc.tokenStats.avgCacheHitRate, 90);
    assert.equal(lowAcc.tokenStats.avgTokPerSec, 150);
    upsertAccountFromSnapshot(ledger, {
      updatedAt: t0,
      account: { email: 'recovered@example.com', name: 'Rec' },
      quota: {
        planName: 'Pro',
        groups: [
          {
            id: 'gemini',
            label: 'Gemini',
            fiveHour: { remainingPct: 10, resetTime: '2026-12-21T12:00:00.000Z' },
            weekly: { remainingPct: 90, resetTime: '2026-12-26T10:00:00.000Z' },
          },
        ],
      },
    });

    const ranked = rankAccounts(ledger.accounts, 'gemini', tResetPassed);
    assert.equal(ranked[0].email, 'recovered@example.com');

    const upcoming = collectUpcomingResets(ledger.accounts, tResetPassed, 86400000);
    assert.equal(upcoming.length, 1);
    assert.equal(upcoming[0].email, 'low@example.com');

    const lowId = ledger.accounts.find((a) => a.email === 'low@example.com').id;
    applyLedgerOps(ledger, [
      { op: 'pin', id: lowId, value: true },
      { op: 'note', id: lowId, value: '主力备用号' },
    ]);
    saveLedger(ledger, tmpPath);

    const reloaded = loadLedger(tmpPath);
    const rankedPinned = rankAccounts(reloaded.accounts, 'gemini', tResetPassed);
    assert.equal(rankedPinned[0].email, 'low@example.com');
    assert.equal(rankedPinned[0].note, '主力备用号');
    // pickBestAccount ignores pin and recommends the account with highest real usable quota
    const trueBest = pickBestAccount(reloaded.accounts, 'gemini', tResetPassed);
    assert.equal(trueBest.email, 'recovered@example.com');

    applyLedgerOps(reloaded, [
      { op: 'meta', id: lowId, value: { pinned: true, groupName: '主力组', note: '主力备用号2' } },
    ]);
    assert.equal(reloaded.accounts.find((a) => a.id === lowId).groupName, '主力组');
    assert.equal(reloaded.accounts.find((a) => a.id === lowId).note, '主力备用号2');

    applyLedgerOps(reloaded, [{ op: 'delete', id: lowId, value: true }]);
    assert.equal(reloaded.accounts.length, 1);
    assert.ok(reloaded.deleted[lowId], 'local delete must record a tombstone');
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
});

test('account ledger v2 delta watermarks prevent multi-account double counting and migrate v1 cleanly', () => {
  // 1. v1 -> v2 migration deduplicates shared cascadeIds across accounts
  const v1 = {
    version: 1,
    accounts: [
      {
        id: 'aaaa1111bbbb2222',
        email: 'a1@example.com',
        observedAt: '2026-12-21T10:00:00.000Z',
        groups: [],
        sessionMap: {
          'shared-1': {
            calls: 50,
            inputTokens: 10000,
            cacheReadTokens: 90000,
            outputTokens: 5000,
            thinkingTokens: 1000,
            speedOutput: 5000,
            speedSec: 25,
            updatedAt: '2026-12-21T10:00:00.000Z',
          },
          'shared-2': {
            calls: 15,
            inputTokens: 3000,
            cacheReadTokens: 27000,
            outputTokens: 1500,
            thinkingTokens: 300,
            speedOutput: 1500,
            speedSec: 10,
            updatedAt: '2026-12-21T10:05:00.000Z',
          },
        },
      },
      {
        id: 'cccc3333dddd4444',
        email: 'a2@example.com',
        observedAt: '2026-12-21T11:00:00.000Z',
        groups: [],
        sessionMap: {
          // Exact duplicate read-only view of shared-1 -> 0 delta
          'shared-1': {
            calls: 50,
            inputTokens: 10000,
            cacheReadTokens: 90000,
            outputTokens: 5000,
            thinkingTokens: 1000,
            speedOutput: 5000,
            speedSec: 25,
            updatedAt: '2026-12-21T11:00:00.000Z',
          },
          // Continued shared-2 with 5 additional calls -> only delta credited to a2
          'shared-2': {
            calls: 20,
            inputTokens: 4000,
            cacheReadTokens: 36000,
            outputTokens: 2000,
            thinkingTokens: 400,
            speedOutput: 2000,
            speedSec: 14,
            updatedAt: '2026-12-21T11:05:00.000Z',
          },
        },
      },
    ],
  };

  const migrated = migrateV1ToV2(v1);
  assert.equal(migrated.version, LEDGER_SCHEMA_VERSION);
  const m1 = migrated.accounts.find((a) => a.email === 'a1@example.com');
  const m2 = migrated.accounts.find((a) => a.email === 'a2@example.com');
  assert.equal(m1.sessionMap, undefined);
  assert.equal(m1.tokenStats.v, 2);
  assert.equal(m1.tokenStats.calls, 65);
  assert.equal(m1.tokenStats.outputTokens, 6500);
  assert.equal(m2.tokenStats.v, 2);
  assert.equal(m2.tokenStats.calls, 5);
  assert.equal(m2.tokenStats.outputTokens, 500);
  assert.equal(migrated.watermarks['shared-1'].calls, 50);
  assert.equal(migrated.watermarks['shared-2'].calls, 20);

  // 2. Live delta accounting: viewing existing conversation under another account adds 0 tokens
  const t0 = Date.parse('2026-12-21T12:00:00.000Z');
  const live = { version: LEDGER_SCHEMA_VERSION, accounts: [], deleted: {}, watermarks: {} };
  const sampleGroups = [
    {
      id: 'gemini',
      label: 'Gemini',
      fiveHour: { remainingPct: 80, resetTime: null },
      weekly: { remainingPct: 80, resetTime: null },
    },
  ];
  upsertAccountFromSnapshot(live, {
    updatedAt: t0,
    cascadeId: 'conv-live',
    account: { email: 'first@example.com', name: 'First' },
    usage: {
      calls: 3,
      totalInputTokens: 3000,
      totalCacheReadTokens: 27000,
      totalOutputTokens: 1000,
      totalThinkingTokens: 200,
      totalSpeedOutput: 1000,
      totalSpeedSec: 5,
    },
    quota: { planName: 'Pro', groups: sampleGroups },
  });
  // Switch to second account viewing the exact same conv-live (calls still 3)
  upsertAccountFromSnapshot(live, {
    updatedAt: t0 + 5000,
    cascadeId: 'conv-live',
    account: { email: 'second@example.com', name: 'Second' },
    usage: {
      calls: 3,
      totalInputTokens: 3000,
      totalCacheReadTokens: 27000,
      totalOutputTokens: 1000,
      totalThinkingTokens: 200,
      totalSpeedOutput: 1000,
      totalSpeedSec: 5,
    },
    quota: { planName: 'Pro', groups: sampleGroups },
  });
  assert.equal(live.accounts.find((a) => a.email === 'second@example.com').tokenStats, null);

  // Second account now executes 2 new calls on conv-live -> only delta credited
  upsertAccountFromSnapshot(live, {
    updatedAt: t0 + 10000,
    cascadeId: 'conv-live',
    account: { email: 'second@example.com', name: 'Second' },
    usage: {
      calls: 5,
      totalInputTokens: 5000,
      totalCacheReadTokens: 45000,
      totalOutputTokens: 1800,
      totalThinkingTokens: 350,
      totalSpeedOutput: 1800,
      totalSpeedSec: 9,
    },
    quota: { planName: 'Pro', groups: sampleGroups },
  });
  const s1 = live.accounts.find((a) => a.email === 'first@example.com').tokenStats;
  const s2 = live.accounts.find((a) => a.email === 'second@example.com').tokenStats;
  assert.equal(s1.calls, 3);
  assert.equal(s1.outputTokens, 1000);
  assert.equal(s2.calls, 2);
  assert.equal(s2.outputTokens, 800);
});

test('popover preserves cloud guide open state, accounts scroll position, and avoids idle DOM churn', () => {
  const { doc, win } = createMockDom();
  const sandbox = {
    window: win,
    document: doc,
    globalThis: null,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const initialMetrics = {
    ok: true,
    updatedAt: Date.now() - 5000,
    usage: {
      calls: 4,
      modelDisplayName: 'Gemini Neon',
      lastTokPerSec: 180.5,
      avgTokPerSec: 170.2,
      lastTtftSec: 2.1,
      lastStreamSec: 4.5,
      lastOutputTokens: 810,
      lastThinkingTokens: 300,
      lastResponseTokens: 510,
      lastCacheHitRate: 98.5,
      avgCacheHitRate: 96.4,
      contextUsed: 200000,
      contextMax: 512000,
      contextPct: 39.1,
      totalInputTokens: 10000,
      totalCacheReadTokens: 300000,
      totalOutputTokens: 2500,
      totalThinkingTokens: 900,
    },
    quota: {
      planName: 'Pro',
      activeFamily: 'gemini',
      groups: [
        { id: 'gemini', label: 'Gemini', fiveHour: { remainingPct: 60, resetTime: null }, weekly: { remainingPct: 80, resetTime: null } },
      ],
    },
  };
  const initialLedger = {
    activeAccountId: 'a1',
    accounts: [
      { id: 'a1', email: 'one@example.com', observedAt: '2026-12-29T00:00:00Z', groups: [] },
      { id: 'a2', email: 'two@example.com', observedAt: '2026-12-29T00:00:00Z', groups: [] },
    ],
  };
  const initialCloudStatus = {
    configured: true,
    url: 'https://demo.workers.dev',
    state: 'ok',
    lastSyncAt: '2026-12-29T00:00:00Z',
    accountCount: 2,
  };

  vm.runInContext(
    buildClientScript({ initialMetrics, initialLedger, initialCloudStatus }),
    sandbox,
  );

  const mBtn = doc.getElementById('agy-zh-metrics-btn-v1');
  const pop = doc.getElementById('agy-zh-popover-v1');
  mBtn.click();

  // 1. Monitor tab: identical usage/quota poll updates timestamp in-place without rebuilding DOM
  const kpiBefore = pop.querySelector('.agy-m-kpis');
  assert.ok(kpiBefore, 'compact 4-col monitor KPI strip should render');
  sandbox.__AGY_ZH__.updateMetrics({ ...initialMetrics, updatedAt: Date.now() });
  assert.equal(pop.querySelector('.agy-m-kpis'), kpiBefore, 'idle metrics poll must not rebuild DOM');

  // 2. Cloud tab: opening 3-step guide survives both unchanged AND changed updateCloudStatus polls
  pop.querySelectorAll('.agy-p-tab')[2].click();
  const guide1 = pop.querySelector('.agy-cs-guide');
  assert.ok(guide1);
  assert.equal(guide1.open, false);
  guide1.open = true;
  guide1.trigger('toggle');
  // Unchanged poll -> does not rebuild DOM at all
  sandbox.__AGY_ZH__.updateCloudStatus({ ...initialCloudStatus });
  assert.equal(pop.querySelector('.agy-cs-guide'), guide1);
  assert.equal(pop.querySelector('.agy-cs-guide').open, true);
  // Real status update -> rebuilds DOM AND remembers open state!
  sandbox.__AGY_ZH__.updateCloudStatus({ ...initialCloudStatus, lastSyncAt: '2026-12-29T00:05:00Z' });
  assert.equal(pop.querySelector('.agy-cs-guide').open, true);

  // 3. Accounts tab: scrollTop survives both unchanged AND changed updateLedger polls
  pop.querySelectorAll('.agy-p-tab')[1].click();
  const list1 = pop.querySelector('.agy-acc-list');
  assert.ok(list1);
  list1.scrollTop = 240;
  // Unchanged poll -> does not rebuild DOM, scrollTop untouched
  sandbox.__AGY_ZH__.updateLedger(JSON.parse(JSON.stringify(initialLedger)));
  assert.equal(pop.querySelector('.agy-acc-list'), list1);
  assert.equal(pop.querySelector('.agy-acc-list').scrollTop, 240);
  // Changed ledger poll -> rebuilds DOM AND restores scrollTop!
  const updatedLedger = JSON.parse(JSON.stringify(initialLedger));
  updatedLedger.accounts[0].observedAt = '2026-12-29T00:10:00Z';
  sandbox.__AGY_ZH__.updateLedger(updatedLedger);
  assert.equal(pop.querySelector('.agy-acc-list').scrollTop, 240);

  sandbox.__AGY_ZH__.dispose();
});
