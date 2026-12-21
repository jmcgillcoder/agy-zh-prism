import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DICT_PATH = path.join(__dirname, 'dict-zh-cn.json');

const loaded = JSON.parse(fs.readFileSync(DICT_PATH, 'utf8'));

export const EXACT_MAP = Object.freeze(loaded.exact || {});
export const PATTERN_RULES = Object.freeze(loaded.patterns || []);

const COMPILED_PATTERNS = PATTERN_RULES.map((rule) => ({
  regex: new RegExp(rule.source, rule.flags || ''),
  replace: rule.replace,
}));

const SKIP_TEXT_RE =
  /^(?:https?:\/\/|file:\/\/|[a-zA-Z]:\\|\/[\w.-]+\/|[\w.-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|py|go|rs|css|html|yml|yaml|exe|dll|lnk)$)/;
const HOTKEY_SUFFIX_RE =
  /(\((?:Ctrl|Cmd|Alt|Shift)\+[^\s)]+\)|\b(?:Ctrl|Cmd|Alt|Shift)\+[\w;:,/+\-]+)$/i;
const TRAILING_PUNC_RE = /^([\w\s\-/]+)([:：….？?!！]+)$/;
const CJK_RE = /[\u4e00-\u9fff]/;

function translateUnit(norm) {
  if (!norm || norm.length > 512) return null;
  if (!/[A-Za-z]/.test(norm)) return null;
  if (SKIP_TEXT_RE.test(norm)) return null;

  if (Object.prototype.hasOwnProperty.call(EXACT_MAP, norm)) {
    return EXACT_MAP[norm];
  }
  if (CJK_RE.test(norm) && !/[A-Za-z]{2,}/.test(norm)) {
    return null;
  }

  for (let i = 0; i < COMPILED_PATTERNS.length; i += 1) {
    const rule = COMPILED_PATTERNS[i];
    if (rule.regex.test(norm)) {
      return norm.replace(rule.regex, rule.replace);
    }
  }

  const puncMatch = norm.match(TRAILING_PUNC_RE);
  if (puncMatch) {
    const base = puncMatch[1].trim();
    if (base && Object.prototype.hasOwnProperty.call(EXACT_MAP, base)) {
      const punc = puncMatch[2] === ':' ? '：' : puncMatch[2];
      return EXACT_MAP[base] + punc;
    }
  }

  if (norm.includes('+')) {
    const hm = norm.match(HOTKEY_SUFFIX_RE);
    if (hm && hm.index > 0) {
      const base = norm.slice(0, hm.index).trim();
      if (base && Object.prototype.hasOwnProperty.call(EXACT_MAP, base)) {
        return `${EXACT_MAP[base]} ${hm[1].trim()}`;
      }
    }
  }

  if (norm.includes('. ') || norm.includes('! ') || norm.includes('? ')) {
    const parts = norm.split(/([.!?]\s+)/);
    if (parts.length >= 3) {
      let anyTranslated = false;
      const out = [];
      for (const seg of parts) {
        if (!seg) continue;
        if (/^[.!?]\s+$/.test(seg)) {
          out.push(seg.startsWith('.') ? '。' : seg.trim());
          continue;
        }
        const trimmedSeg = seg.trim();
        const sub =
          (Object.prototype.hasOwnProperty.call(EXACT_MAP, trimmedSeg)
            ? EXACT_MAP[trimmedSeg]
            : null) ||
          (Object.prototype.hasOwnProperty.call(EXACT_MAP, `${trimmedSeg}.`)
            ? EXACT_MAP[`${trimmedSeg}.`]
            : null) ||
          (() => {
            for (const rule of COMPILED_PATTERNS) {
              if (rule.regex.test(trimmedSeg)) {
                return trimmedSeg.replace(rule.regex, rule.replace);
              }
            }
            return null;
          })();
        if (!sub) return null;
        anyTranslated = true;
        out.push(sub.replace(/[。.]+$/, ''));
      }
      if (anyTranslated) return out.join('').trim();
    }
  }

  return null;
}

export function translateText(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.replace(/\s+/g, ' ');
  const translated = translateUnit(normalized);
  if (!translated || translated === normalized) return null;

  const idx = raw.indexOf(trimmed);
  const lead = raw.slice(0, idx);
  const trail = raw.slice(idx + trimmed.length);
  return `${lead}${translated}${trail}`;
}
