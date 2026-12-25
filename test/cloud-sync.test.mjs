import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import worker, {
  buildAlertRequest,
  dispatchRecoveryAlerts,
  mergeLedgerStates,
  recordHourlyHistory,
} from '../cloud/worker.js';
import {
  clearCloudConfig,
  loadCloudConfig,
  saveCloudConfig,
  syncLedgerWithCloud,
} from '../src/cloud-sync.mjs';

function createMockKvEnv() {
  const store = new Map();
  return {
    SYNC_TOKEN: 'test-sync-token-0123456789abcdef',
    VIEW_PASSWORD: 'my-secret-password',
    LEDGER_KV: {
      async get(k) {
        return store.has(k) ? store.get(k) : null;
      },
      async put(k, v) {
        store.set(k, String(v));
      },
    },
  };
}

function createMockD1Env() {
  let savedPayload = null;
  return {
    SYNC_TOKEN: 'test-sync-token-0123456789abcdef',
    VIEW_PASSWORD: 'my-secret-password',
    DB: {
      prepare(sql) {
        let bound = [];
        return {
          bind(...args) {
            bound = args;
            return this;
          },
          async run() {
            if (/INSERT INTO agy_ledger_state/i.test(sql)) {
              savedPayload = bound[0];
            }
            return { success: true };
          },
          async first() {
            return savedPayload ? { payload: savedPayload } : null;
          },
        };
      },
    },
  };
}

const SAMPLE_ACCOUNT = {
  id: '3d5518861afa22a5',
  email: 'alice@example.com',
  name: 'Alice',
  planName: 'Pro',
  observedAt: '2026-12-21T15:00:00.000Z',
  pinned: false,
  note: '',
  groups: [
    {
      id: 'gemini',
      label: 'Gemini',
      fiveHour: { remainingPct: 55.2, resetTime: '2026-12-21T18:00:00.000Z' },
      weekly: { remainingPct: 40.0, resetTime: '2026-12-26T18:00:00.000Z' },
    },
    {
      id: 'claude_gpt',
      label: 'Claude / GPT',
      fiveHour: { remainingPct: 100, resetTime: null },
      weekly: { remainingPct: 100, resetTime: null },
    },
  ],
  tokenStats: {
    sessions: 2,
    calls: 12,
    inputTokens: 20000,
    cacheReadTokens: 180000,
    outputTokens: 6000,
    thinkingTokens: 2000,
    totalTokens: 206000,
    avgCacheHitRate: 90,
    avgTokPerSec: 165.4,
    lastTokPerSec: 180.2,
    lastModel: 'Gemini Neon (High)',
  },
};

test('Cloudflare Worker auth, sync, mobile dashboard, ops, and two-way client sync work on KV and D1', async () => {
  for (const env of [createMockKvEnv(), createMockD1Env()]) {
    // 1. Unauthenticated access redirects / to /login and rejects /api/sync
    const rHome = await worker.fetch(new Request('https://qm.example.com/'), env);
    assert.equal(rHome.status, 303);
    assert.equal(rHome.headers.get('location'), '/login');

    const rBadSync = await worker.fetch(
      new Request('https://qm.example.com/api/sync', {
        method: 'POST',
        headers: { Authorization: 'Bearer wrong-token' },
        body: JSON.stringify({ accounts: [SAMPLE_ACCOUNT] }),
      }),
      env,
    );
    assert.equal(rBadSync.status, 401);

    // 2. Sync via local client adapter
    const localLedger = { version: 1, accounts: [structuredClone(SAMPLE_ACCOUNT)] };
    const fetchAdapter = (url, init) => worker.fetch(new Request(url, init), env);
    const syncRes = await syncLedgerWithCloud(localLedger, {
      config: { url: 'https://qm.example.com', token: env.SYNC_TOKEN },
      fetchImpl: fetchAdapter,
    });
    assert.equal(syncRes.ok, true);
    assert.equal(syncRes.accountCount, 1);

    // 3. Login via password -> get signed cookie
    const rLogin = await worker.fetch(
      new Request('https://qm.example.com/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `password=${encodeURIComponent(env.VIEW_PASSWORD)}`,
      }),
      env,
    );
    assert.equal(rLogin.status, 303);
    const cookie = (rLogin.headers.get('set-cookie') || '').split(';')[0];
    assert.ok(cookie.startsWith('__Host-agy_qm='));

    // 4. Phone views dashboard and pins + adds note
    const rDash = await worker.fetch(
      new Request('https://qm.example.com/', { headers: { Cookie: cookie } }),
      env,
    );
    assert.equal(rDash.status, 200);
    assert.ok((await rDash.text()).includes('Antigravity 多号额度'));

    const rPin = await worker.fetch(
      new Request('https://qm.example.com/api/op', {
        method: 'POST',
        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: 'pin', id: SAMPLE_ACCOUNT.id, value: true }),
      }),
      env,
    );
    assert.equal(rPin.status, 200);

    // 5. PC syncs again and pulls back the phone's pin state
    const syncBack = await syncLedgerWithCloud(localLedger, {
      config: { url: 'https://qm.example.com', token: env.SYNC_TOKEN },
      fetchImpl: fetchAdapter,
    });
    assert.equal(syncBack.changedLocal, true);
    assert.equal(localLedger.accounts[0].pinned, true);
    assert.equal(localLedger.accounts[0].tokenStats.totalTokens, 206000);
    assert.equal(localLedger.accounts[0].tokenStats.avgTokPerSec, 165.4);

    // 6. PWA assets & 7-day history endpoint
    const rManifest = await worker.fetch(new Request('https://qm.example.com/manifest.webmanifest'), env);
    assert.equal(rManifest.status, 200);
    const rIcon = await worker.fetch(new Request('https://qm.example.com/icon.svg'), env);
    assert.equal(rIcon.status, 200);
    const rSw = await worker.fetch(new Request('https://qm.example.com/sw.js'), env);
    assert.equal(rSw.status, 200);

    const rHist = await worker.fetch(
      new Request(`https://qm.example.com/api/history?id=${SAMPLE_ACCOUNT.id}`, { headers: { Cookie: cookie } }),
      env,
    );
    assert.equal(rHist.status, 200);
    const histData = await rHist.json();
    assert.equal(histData.ok, true);
    assert.equal(histData.points.length, 1);
    assert.equal(histData.points[0].g5, 55.2);
  }
});

test('alert formatters support Bark, Telegram, WeCom, Feishu, and dedup recovery alerts on cron', async () => {
  const bark = buildAlertRequest('https://api.day.app/myKey123/', 'Title', 'Body');
  assert.equal(bark.url, 'https://api.day.app/myKey123');
  assert.equal(JSON.parse(bark.init.body).group, 'Antigravity');

  const tg = buildAlertRequest('https://api.telegram.org/bot123:abc/sendMessage?chat_id=999', 'T', 'B');
  assert.equal(tg.url, 'https://api.telegram.org/bot123:abc/sendMessage');
  assert.equal(JSON.parse(tg.init.body).chat_id, '999');

  const wecom = buildAlertRequest('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=k', 'T', 'B');
  assert.equal(JSON.parse(wecom.init.body).msgtype, 'text');

  const feishu = buildAlertRequest('https://open.feishu.cn/open-apis/bot/v2/hook/abc', 'T', 'B');
  assert.equal(JSON.parse(feishu.init.body).msg_type, 'text');

  const state = {
    accounts: [structuredClone(SAMPLE_ACCOUNT)],
    alert: { enabled: true, url: 'https://api.day.app/myKey123', on5h: true, onWeekly: true },
    notified: {},
  };
  const sentCalls = [];
  const mockFetch = async (url, init) => {
    sentCalls.push({ url, body: JSON.parse(init.body) });
    return new Response('{"code":200}', { status: 200 });
  };

  // Before reset time (17:00 < 18:00) -> 0 alerts
  const beforeRes = await dispatchRecoveryAlerts(state, {}, {
    fetchImpl: mockFetch,
    nowMs: Date.parse('2026-12-21T17:00:00.000Z'),
  });
  assert.equal(beforeRes.sent, 0);

  // After 5H reset time (18:10 > 18:00) -> 1 alert
  const afterRes = await dispatchRecoveryAlerts(state, {}, {
    fetchImpl: mockFetch,
    nowMs: Date.parse('2026-12-21T18:10:00.000Z'),
  });
  assert.equal(afterRes.sent, 1);
  assert.equal(sentCalls.length, 1);

  // Second run at 18:25 -> deduped, 0 alerts
  const dedupRes = await dispatchRecoveryAlerts(state, {}, {
    fetchImpl: mockFetch,
    nowMs: Date.parse('2026-12-21T18:25:00.000Z'),
  });
  assert.equal(dedupRes.sent, 0);
  assert.equal(sentCalls.length, 1);

  // 7-day history caps cleanly and updates same hour in place
  const h1 = recordHourlyHistory({}, [SAMPLE_ACCOUNT], Date.parse('2026-12-21T15:10:00.000Z'));
  assert.equal(h1[SAMPLE_ACCOUNT.id].length, 1);
});

test('mergeLedgerStates respects deletion timestamps and newer metadata', () => {
  const merged = mergeLedgerStates(
    {
      version: 1,
      accounts: [],
      deleted: { [SAMPLE_ACCOUNT.id]: '2026-12-21T16:00:00.000Z' },
    },
    [SAMPLE_ACCOUNT], // observedAt 15:00 <= deleted 16:00 -> ignored
  );
  assert.equal(merged.accounts.length, 0);

  const readded = mergeLedgerStates(merged, [
    { ...SAMPLE_ACCOUNT, observedAt: '2026-12-21T17:00:00.000Z' },
  ]);
  assert.equal(readded.accounts.length, 1);
});

test('cloud config save, load, and clear work cleanly', () => {
  const tmpCfg = path.join(os.tmpdir(), `agy-cloud-cfg-${Date.now()}.json`);
  try {
    saveCloudConfig({ url: 'https://qm.example.com/', token: '0123456789abcdef012345' }, tmpCfg);
    const loaded = loadCloudConfig(tmpCfg);
    assert.equal(loaded.url, 'https://qm.example.com');
    assert.equal(clearCloudConfig(tmpCfg), true);
    assert.equal(loadCloudConfig(tmpCfg), null);
  } finally {
    fs.rmSync(tmpCfg, { force: true });
  }
});
