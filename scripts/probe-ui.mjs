import { CdpClient, discoverCdpPort, listPageTargets } from '../src/cdp.mjs';

const PROBE_EXPR = `(() => {
  const skipTags = new Set(['SCRIPT','STYLE','CODE','PRE','SVG','PATH','NOSCRIPT','KBD']);
  const cjkRe = /[\\u4e00-\\u9fff]/;
  const results = { texts: [], attrs: [], frames: [] };
  const seenText = new Set();
  const seenAttr = new Set();

  function isIgnored(el) {
    let cur = el;
    let d = 0;
    while (cur && d < 12) {
      if (cur.nodeType === 1) {
        if (skipTags.has(cur.tagName)) return true;
        if (cur.getAttribute?.('data-agy-zh-ui') === '1') return true;
        const cls = typeof cur.className === 'string' ? cur.className : '';
        if (cls.includes('monaco-editor') || cls.includes('xterm')) return true;
      }
      cur = cur.parentNode;
      d += 1;
    }
    return false;
  }

  function walk(root) {
    if (!root) return;
    if (root.nodeType === 1) {
      if (root.getAttribute?.('data-agy-zh-ui') === '1') return;
      for (const a of ['placeholder', 'title', 'aria-label']) {
        const v = (root.getAttribute?.(a) || '').trim();
        if (v && /[A-Za-z]/.test(v) && !cjkRe.test(v) && v.length <= 140) {
          const key = a + '::' + v;
          if (!seenAttr.has(key)) {
            seenAttr.add(key);
            results.attrs.push({ attr: a, text: v, tag: root.tagName });
          }
        }
      }
      if (root.tagName === 'IFRAME') {
        results.frames.push(root.src || '(inline)');
      }
      if (isIgnored(root)) return;
      if (root.shadowRoot) walk(root.shadowRoot);
    } else if (root.nodeType === 3) {
      const v = (root.nodeValue || '').trim();
      if (v && /[A-Za-z]/.test(v) && !cjkRe.test(v) && v.length <= 140) {
        const p = root.parentNode;
        if (p && !isIgnored(p) && !seenText.has(v)) {
          seenText.add(v);
          results.texts.push({ text: v, tag: p.tagName || '' });
        }
      }
    }
    if (root.childNodes) {
      for (const ch of root.childNodes) walk(ch);
    }
  }

  walk(document.body);
  return results;
})()`;

const found = await discoverCdpPort();
if (!found) {
  console.error('未找到 CDP 端口');
  process.exit(1);
}
const targets = await listPageTargets(found.port);
for (const target of targets) {
  const client = new CdpClient(target.webSocketDebuggerUrl);
  await client.connect();
  const data = await client.evaluate(PROBE_EXPR);
  client.close();
  console.log('=== TARGET:', target.title, '===');
  console.log(JSON.stringify(data, null, 2));
}
