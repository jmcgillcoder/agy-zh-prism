import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateAntigravityShortcuts } from '../src/shortcut-win.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const PLUGIN_DIR_NAME = 'agy-zh-prism';
const SYNC_FILES = ['package.json', 'plugin.json', 'NOTICE', 'README.md'];
const SYNC_DIRS = ['assets', 'src', 'sidecars'];

export function getPluginTargetDir() {
  return path.join(os.homedir(), '.gemini', 'config', 'plugins', PLUGIN_DIR_NAME);
}

function copyDirSync(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, dstPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

export function installPlugin({ patchShortcuts = true } = {}) {
  const targetDir = getPluginTargetDir();
  fs.mkdirSync(targetDir, { recursive: true });

  for (const rel of SYNC_FILES) {
    const src = path.join(ROOT_DIR, rel);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(targetDir, rel));
    }
  }
  for (const relDir of SYNC_DIRS) {
    const src = path.join(ROOT_DIR, relDir);
    if (fs.existsSync(src)) {
      copyDirSync(src, path.join(targetDir, relDir));
    }
  }

  const shortcutRes = patchShortcuts ? updateAntigravityShortcuts('patch') : null;
  return { ok: true, targetDir, shortcutRes };
}

export function uninstallPlugin({ restoreShortcuts = true } = {}) {
  const targetDir = getPluginTargetDir();
  const existed = fs.existsSync(targetDir);
  if (existed) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  const shortcutRes = restoreShortcuts ? updateAntigravityShortcuts('restore') : null;
  return { ok: true, existed, targetDir, shortcutRes };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const action = process.argv[2] || 'install';
  if (action === 'uninstall') {
    const res = uninstallPlugin();
    console.log(JSON.stringify(res, null, 2));
  } else {
    const res = installPlugin();
    console.log(JSON.stringify(res, null, 2));
  }
}
