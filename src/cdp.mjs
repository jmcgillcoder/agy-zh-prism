import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const DEFAULT_TIMEOUT_MS = 5000;

export function getCandidateUserDataDirs() {
  const dirs = [];
  if (process.env.AGY_USER_DATA_DIR) {
    dirs.push(path.resolve(process.env.AGY_USER_DATA_DIR));
  }

  const home = os.homedir();
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    dirs.push(path.join(appData, 'Antigravity'));
  } else if (process.platform === 'darwin') {
    dirs.push(path.join(home, 'Library', 'Application Support', 'Antigravity'));
  } else {
    const xdg = process.env.XDG_CONFIG_HOME || path.join(home, '.config');
    dirs.push(path.join(xdg, 'Antigravity'));
  }

  return [...new Set(dirs)];
}

export function readDevToolsActivePortFile() {
  for (const dir of getCandidateUserDataDirs()) {
    const filePath = path.join(dir, 'DevToolsActivePort');
    if (!fs.existsSync(filePath)) continue;
    try {
      const lines = fs
        .readFileSync(filePath, 'utf8')
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const port = Number.parseInt(lines[0], 10);
      if (Number.isInteger(port) && port > 0 && port <= 65535) {
        return { port, wsPath: lines[1] || '', filePath };
      }
    } catch {
      // Ignore unreadable port file and try next candidate
    }
  }
  return null;
}

export function findPortFromRunningProcess() {
  if (process.platform === 'win32') {
    try {
      const script =
        "Get-CimInstance Win32_Process -Filter \"Name='Antigravity.exe'\" | Select-Object -ExpandProperty CommandLine";
      const out = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { encoding: 'utf8', timeout: 3000, windowsHide: true },
      );
      const matches = out.matchAll(/--remote-debugging-port=(\d+)/gi);
      for (const m of matches) {
        const port = Number.parseInt(m[1], 10);
        if (Number.isInteger(port) && port > 0 && port <= 65535) {
          return port;
        }
      }
    } catch {
      // Ignore process inspection failure
    }
    return null;
  }
  try {
    const out = execFileSync('ps', ['-ax', '-o', 'args='], { encoding: 'utf8', timeout: 2500 });
    for (const line of out.split(/\r?\n/)) {
      if (!/antigravity/i.test(line)) continue;
      const m = line.match(/--remote-debugging-port=(\d+)/i);
      if (m) {
        const port = Number.parseInt(m[1], 10);
        if (Number.isInteger(port) && port > 0 && port <= 65535) return port;
      }
    }
  } catch {
    // Ignore ps failure on non-POSIX environments
  }
  return null;
}

export function isAntigravityProcessRunning() {
  if (process.platform === 'win32') {
    try {
      const out = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          "(Get-Process -Name 'Antigravity' -ErrorAction SilentlyContinue | Measure-Object).Count",
        ],
        { encoding: 'utf8', timeout: 3000, windowsHide: true },
      ).trim();
      return Number.parseInt(out, 10) > 0;
    } catch {
      return null;
    }
  }
  try {
    execFileSync('pgrep', ['-if', 'antigravity'], { encoding: 'utf8', timeout: 2000 });
    return true;
  } catch {
    return false;
  }
}

async function fetchJson(url, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function verifyCdpPort(port) {
  try {
    const version = await fetchJson(`http://127.0.0.1:${port}/json/version`, 1500);
    return { ok: true, port, version };
  } catch {
    return { ok: false, port, version: null };
  }
}

export async function discoverCdpPort(explicitPort) {
  const candidates = [];

  if (explicitPort) {
    const parsed = Number.parseInt(String(explicitPort), 10);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      candidates.push({ port: parsed, source: 'cli-arg' });
    }
  }

  if (process.env.AGY_CDP_PORT) {
    const parsed = Number.parseInt(process.env.AGY_CDP_PORT, 10);
    if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) {
      candidates.push({ port: parsed, source: 'env' });
    }
  }

  const activeFile = readDevToolsActivePortFile();
  if (activeFile) {
    candidates.push({
      port: activeFile.port,
      source: `DevToolsActivePort (${activeFile.filePath})`,
    });
  }

  const procPort = findPortFromRunningProcess();
  if (procPort) {
    candidates.push({ port: procPort, source: 'process-cmdline' });
  }

  const seen = new Set();
  for (const candidate of candidates) {
    if (seen.has(candidate.port)) continue;
    seen.add(candidate.port);
    const check = await verifyCdpPort(candidate.port);
    if (check.ok) {
      return {
        port: candidate.port,
        source: candidate.source,
        version: check.version,
      };
    }
  }

  return null;
}

export function isAntigravityAppTarget(target) {
  if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) {
    return false;
  }
  const url = String(target.url || '').trim();
  const urlLower = url.toLowerCase();
  const title = String(target.title || '').trim();
  if (!urlLower) return false;
  if (
    /^(?:devtools:\/\/|(?:data|about|chrome(?:-extension)?|edge|blob|plugin|agy-(?:mcp-app|browser-stream|favicon)):)/.test(
      urlLower,
    )
  ) {
    return false;
  }
  if (/^(?:untitled|launchpad)$/i.test(title) || /\/launchpad(?:\.html)?(?:[?#]|$)/i.test(urlLower)) {
    return false;
  }
  if (/^(?:app|antigravity|vscode-file):\/\//.test(urlLower)) {
    return true;
  }
  if (/^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:\/|$)/.test(urlLower)) {
    if (/\bantigravity\b/i.test(title)) return true;
    if (/\/c\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:[?#]|$)/i.test(urlLower)) return true;
    return false;
  }
  return false;
}

export async function listPageTargets(port) {
  const list = await fetchJson(`http://127.0.0.1:${port}/json/list`, 2500);
  if (!Array.isArray(list)) return [];
  return list.filter(isAntigravityAppTarget);
}

export async function listForeignWebTargets(port) {
  const list = await fetchJson(`http://127.0.0.1:${port}/json/list`, 2500);
  if (!Array.isArray(list)) return [];
  return list.filter((target) => {
    if (!target || target.type !== 'page' || !target.webSocketDebuggerUrl) return false;
    if (isAntigravityAppTarget(target)) return false;
    return /^https?:\/\//i.test(String(target.url || '').trim());
  });
}

const ALLOWED_CDP_METHODS = new Set([
  'Page.enable',
  'Page.addScriptToEvaluateOnNewDocument',
  'Page.removeScriptToEvaluateOnNewDocument',
  'Runtime.evaluate',
]);

export class CdpClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
  }

  async connect(timeoutMs = DEFAULT_TIMEOUT_MS) {
    if (typeof globalThis.WebSocket !== 'function') {
      throw new Error('当前 Node.js 版本不支持内置 WebSocket，请升级至 Node.js >= 22');
    }

    await new Promise((resolve, reject) => {
      const ws = new globalThis.WebSocket(this.wsUrl);
      this.ws = ws;
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          ws.close();
        } catch {
          // Ignore close error on timeout
        }
        reject(new Error(`连接 CDP 超时: ${this.wsUrl}`));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener('error', (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error(`CDP WebSocket 连接失败: ${err?.message || this.wsUrl}`));
      });

      ws.addEventListener('message', (event) => {
        let msg;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (typeof msg.id === 'number' && this.pending.has(msg.id)) {
          const entry = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) {
            entry.reject(new Error(`CDP 错误 (${msg.error.code}): ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
        }
      });

      ws.addEventListener('close', () => {
        for (const [id, entry] of this.pending.entries()) {
          clearTimeout(entry.timer);
          entry.reject(new Error('CDP 连接已关闭'));
          this.pending.delete(id);
        }
      });
    });
  }

  async send(method, params = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
    if (!ALLOWED_CDP_METHODS.has(method)) {
      throw new Error(`不允许的 CDP 方法: ${method}`);
    }
    if (!this.ws || this.ws.readyState !== 1) {
      throw new Error('CDP 连接未就绪');
    }

    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP 调用超时: ${method}`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression, returnByValue = true) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue,
      awaitPromise: true,
    });
    if (res?.exceptionDetails) {
      const desc =
        res.exceptionDetails.exception?.description ||
        res.exceptionDetails.text ||
        '未知脚本异常';
      throw new Error(`页面脚本执行异常: ${desc}`);
    }
    return res?.result?.value;
  }

  close() {
    if (!this.ws) return;
    try {
      this.ws.close();
    } catch {
      // Ignore close failure
    }
    this.ws = null;
  }
}
