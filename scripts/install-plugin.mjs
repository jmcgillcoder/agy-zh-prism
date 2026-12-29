import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateAntigravityShortcuts } from '../src/shortcut-win.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export const PLUGIN_DIR_NAME = 'agy-zh-prism';
const SYNC_FILES = ['package.json', 'plugin.json', 'LICENSE', 'NOTICE', 'README.md'];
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
  const args = process.argv.slice(2);
  const action = args.find((a) => !a.startsWith('-')) || 'install';
  const asJson = args.includes('--json');
  if (action === 'uninstall') {
    const res = uninstallPlugin();
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(res.existed ? `[已卸载] 插件目录已清理: ${res.targetDir}` : `[提示] 未发现已安装目录: ${res.targetDir}`);
      if (res.shortcutRes && Array.isArray(res.shortcutRes.results)) {
        for (const item of res.shortcutRes.results) {
          if (item.ok === false) {
            console.log(`[快捷方式] 跳过无权限项: ${item.path}`);
          } else {
            console.log(`[快捷方式] ${item.changed ? '已还原参数' : '无需还原'}: ${item.path}`);
          }
        }
      }
      console.log('如需立刻清理当前已打开窗口的注入界面，可运行: npm run remove');
    }
  } else {
    const res = installPlugin();
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`[安装完成] agy-zh-prism 已同步至: ${res.targetDir}`);
      if (res.shortcutRes && Array.isArray(res.shortcutRes.results) && res.shortcutRes.results.length > 0) {
        for (const item of res.shortcutRes.results) {
          if (item.ok === false) {
            console.log(`[快捷方式] 跳过无权限项: ${item.path}`);
          } else {
            console.log(`[快捷方式] ${item.changed ? '已补齐调试参数' : '已包含调试参数'}: ${item.path}`);
          }
        }
      } else if (process.platform === 'win32') {
        console.log('[提示] 未在桌面或开始菜单找到 Antigravity 快捷方式，请手动为启动快捷方式附加 --remote-debugging-port=0');
      } else {
        console.log('[提示] macOS/Linux 请在启动 Antigravity 时附带参数: --remote-debugging-port=0');
      }
      console.log('');
      console.log('后续步骤:');
      console.log('  1. 首次安装：请手动彻底退出 Antigravity，再从桌面/开始菜单快捷方式重新打开。');
      console.log('  2. 升级更新：已运行的插件后台会在 2 秒内自动热重启，也可运行 npm run inject 立即刷新。');
      console.log('  3. 云端看板：点击聊天框底栏的额度监控条 ->「云同步」标签页，填入 Worker 地址与 SYNC_TOKEN 即可。');
    }
  }
}
