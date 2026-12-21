import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const CDP_FLAG = '--remote-debugging-port=0';
const CDP_FLAG_TEST_RE = /(?:^|\s)--remote-debugging-port=\d+(?=\s|$)/i;
const CDP_FLAG_STRIP_RE = /(?:^|\s)--remote-debugging-port=\d+(?=\s|$)/gi;

export function findWindowsAntigravityShortcuts() {
  if (process.platform !== 'win32') return [];
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const roots = [
    path.join(home, 'Desktop'),
    path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(
      appData,
      'Microsoft',
      'Internet Explorer',
      'Quick Launch',
      'User Pinned',
      'TaskBar',
    ),
  ];

  const found = [];
  const walk = (dir, depth = 0) => {
    if (depth > 3 || !fs.existsSync(dir)) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (/antigravity.*\.lnk$/i.test(entry.name)) {
        found.push(full);
      }
    }
  };

  for (const root of roots) {
    walk(root, 0);
  }
  return [...new Set(found)];
}

export function computePatchedArgs(currentArgs) {
  const trimmed = String(currentArgs || '').trim();
  if (CDP_FLAG_TEST_RE.test(trimmed)) {
    return trimmed;
  }
  return trimmed ? `${trimmed} ${CDP_FLAG}` : CDP_FLAG;
}

export function computeRestoredArgs(currentArgs) {
  return String(currentArgs || '')
    .replace(CDP_FLAG_STRIP_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function editShortcutViaPowerShell(lnkPath, mode) {
  const psScript = `
$path = $env:AGY_LNK_PATH
$mode = $env:AGY_LNK_MODE
$shell = New-Object -ComObject WScript.Shell
$sc = $shell.CreateShortcut($path)
$before = [string]$sc.Arguments
if ($mode -eq 'patch') {
  if ($before -notmatch '(^|\\s)--remote-debugging-port=\\d+(\\s|$)') {
    $sc.Arguments = ($before.Trim() + ' --remote-debugging-port=0').Trim()
    $sc.Save()
  }
} elseif ($mode -eq 'restore') {
  $after = ($before -replace '(^|\\s)--remote-debugging-port=\\d+(?=\\s|$)', ' ') -replace '\\s+', ' '
  $after = $after.Trim()
  if ($after -ne $before.Trim()) {
    $sc.Arguments = $after
    $sc.Save()
  }
}
[PSCustomObject]@{
  path = $path
  before = $before
  after = [string]$sc.Arguments
} | ConvertTo-Json -Compress
`;

  const out = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
      env: {
        ...process.env,
        AGY_LNK_PATH: lnkPath,
        AGY_LNK_MODE: mode,
      },
    },
  ).trim();

  return JSON.parse(out);
}

export function updateAntigravityShortcuts(mode) {
  if (process.platform !== 'win32') {
    return {
      supported: false,
      message: '快捷方式参数维护仅支持 Windows（macOS/Linux 请带 --remote-debugging-port=0 启动）',
      results: [],
    };
  }

  const shortcuts = findWindowsAntigravityShortcuts();
  const results = shortcuts.map((lnkPath) => {
    const res = editShortcutViaPowerShell(lnkPath, mode);
    return {
      ...res,
      changed: res.before.trim() !== res.after.trim(),
    };
  });

  return { supported: true, results };
}
