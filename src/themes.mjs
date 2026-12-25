export const THEME_PRESETS = Object.freeze({
  native: {
    id: 'native',
    label: '跟随原生',
    mode: 'auto',
    swatch: ['#ffffff', '#0f172a'],
    vars: null,
  },
  obsidian: {
    id: 'obsidian',
    label: '深空黑曜',
    mode: 'dark',
    swatch: ['#09090b', '#0e0e11'],
    vars: {
      '--background': '#0E0E11',
      '--content': '#0E0E11',
      '--sidebar': '#09090B',
      '--shell': '#09090B',
      '--card': '#14151B',
      '--glass': '#14151B',
      '--onyx-frame': '#0B0C0F',
      '--onyx-raised': '#171922',
      '--onyx-key': '#1B1E28',
      '--onyx-well': 'rgba(255 255 255 / 0.055)',
      '--onyx-selected': 'rgba(255 255 255 / 0.09)',
      '--foreground': '#F4F4F6',
      '--secondary': 'rgba(255 255 255 / 0.065)',
      '--secondary-foreground': '#D4D4DC',
      '--muted': 'rgba(255 255 255 / 0.04)',
      '--muted-foreground': '#8E92A4',
      '--placeholder': '#6E7385',
      '--sidebar-secondary': 'rgba(255 255 255 / 0.075)',
      '--sidebar-muted': 'rgba(255 255 255 / 0.045)',
      '--border': 'rgba(255 255 255 / 0.08)',
      '--card-border': 'rgba(255 255 255 / 0.09)',
      '--glass-border': 'rgba(255 255 255 / 0.1)',
      '--glass-highlight': 'rgba(255 255 255 / 0.06)',
      '--editor-code-block-background': '#13151D',
      '--primary': '#38BDF8',
      '--primary-foreground': '#06131F',
      '--link': '#60A5FA',
    },
  },
  warm: {
    id: 'warm',
    label: '暖炭玄岩',
    mode: 'dark',
    swatch: ['#10100f', '#151412'],
    vars: {
      '--background': '#151412',
      '--content': '#151412',
      '--sidebar': '#100F0E',
      '--shell': '#100F0E',
      '--card': '#1C1A17',
      '--glass': '#1C1A17',
      '--onyx-frame': '#121110',
      '--onyx-raised': '#211F1B',
      '--onyx-key': '#26231F',
      '--onyx-well': 'rgba(255 248 235 / 0.055)',
      '--onyx-selected': 'rgba(255 248 235 / 0.09)',
      '--foreground': '#F5F2EB',
      '--secondary': 'rgba(255 248 235 / 0.068)',
      '--secondary-foreground': '#D8D2C6',
      '--muted': 'rgba(255 248 235 / 0.04)',
      '--muted-foreground': '#9C9588',
      '--placeholder': '#7D776C',
      '--sidebar-secondary': 'rgba(255 248 235 / 0.075)',
      '--sidebar-muted': 'rgba(255 248 235 / 0.045)',
      '--border': 'rgba(255 248 235 / 0.085)',
      '--card-border': 'rgba(255 248 235 / 0.095)',
      '--glass-border': 'rgba(255 248 235 / 0.105)',
      '--glass-highlight': 'rgba(255 248 235 / 0.06)',
      '--editor-code-block-background': '#1A1815',
      '--primary': '#F59E0B',
      '--primary-foreground': '#1A1205',
      '--link': '#FBBF24',
    },
  },
  crystal: {
    id: 'crystal',
    label: '白昼冷晶',
    mode: 'light',
    swatch: ['#e8eef6', '#f4f7fb'],
    vars: {
      '--background': '#F4F7FB',
      '--content': '#F4F7FB',
      '--sidebar': '#E8EEF6',
      '--shell': '#E8EEF6',
      '--card': '#FFFFFF',
      '--glass': '#FFFFFF',
      '--onyx-frame': '#EDF2F8',
      '--onyx-raised': '#FFFFFF',
      '--onyx-key': '#FFFFFF',
      '--onyx-well': 'rgba(15 23 42 / 0.05)',
      '--onyx-selected': 'rgba(37 99 235 / 0.085)',
      '--foreground': '#0F172A',
      '--secondary': 'rgba(15 23 42 / 0.058)',
      '--secondary-foreground': '#334155',
      '--muted': 'rgba(15 23 42 / 0.036)',
      '--muted-foreground': '#64748B',
      '--placeholder': '#94A3B8',
      '--sidebar-secondary': 'rgba(15 23 42 / 0.072)',
      '--sidebar-muted': 'rgba(15 23 42 / 0.042)',
      '--border': 'rgba(15 23 42 / 0.08)',
      '--card-border': 'rgba(15 23 42 / 0.09)',
      '--glass-border': 'rgba(15 23 42 / 0.085)',
      '--glass-highlight': 'rgba(255 255 255 / 0.95)',
      '--editor-code-block-background': '#ECF1F8',
      '--primary': '#2563EB',
      '--primary-foreground': '#FFFFFF',
      '--link': '#1D4ED8',
    },
  },
  alabaster: {
    id: 'alabaster',
    label: '暖白画册',
    mode: 'light',
    swatch: ['#ebe6dc', '#f6f4ee'],
    vars: {
      '--background': '#F6F4EE',
      '--content': '#F6F4EE',
      '--sidebar': '#EBE6DC',
      '--shell': '#EBE6DC',
      '--card': '#FDFBF7',
      '--glass': '#FDFBF7',
      '--onyx-frame': '#F1EDE4',
      '--onyx-raised': '#FDFBF7',
      '--onyx-key': '#FDFBF7',
      '--onyx-well': 'rgba(41 37 36 / 0.05)',
      '--onyx-selected': 'rgba(180 83 9 / 0.085)',
      '--foreground': '#1C1917',
      '--secondary': 'rgba(41 37 36 / 0.058)',
      '--secondary-foreground': '#44403C',
      '--muted': 'rgba(41 37 36 / 0.038)',
      '--muted-foreground': '#78716C',
      '--placeholder': '#A8A29E',
      '--sidebar-secondary': 'rgba(41 37 36 / 0.072)',
      '--sidebar-muted': 'rgba(41 37 36 / 0.042)',
      '--border': 'rgba(41 37 36 / 0.085)',
      '--card-border': 'rgba(41 37 36 / 0.095)',
      '--glass-border': 'rgba(41 37 36 / 0.09)',
      '--glass-highlight': 'rgba(255 253 248 / 0.95)',
      '--editor-code-block-background': '#EFECE4',
      '--primary': '#B45309',
      '--primary-foreground': '#FFFFFF',
      '--link': '#92400E',
    },
  },
});

export const ACCENT_PRESETS = Object.freeze({
  auto: { id: 'auto', label: '跟随主题', color: null, darkColor: null, fg: '#FFFFFF', darkFg: '#06131F' },
  cobalt: { id: 'cobalt', label: '钴蓝', color: '#2563EB', darkColor: '#38BDF8', fg: '#FFFFFF', darkFg: '#06131F' },
  iris: { id: 'iris', label: '鸢尾紫', color: '#7C3AED', darkColor: '#A78BFA', fg: '#FFFFFF', darkFg: '#120826' },
  emerald: { id: 'emerald', label: '翡翠绿', color: '#059669', darkColor: '#34D399', fg: '#FFFFFF', darkFg: '#041F17' },
  amber: { id: 'amber', label: '琥珀金', color: '#D97706', darkColor: '#FBBF24', fg: '#FFFFFF', darkFg: '#1F1303' },
});

export function buildOpticalThemeCss() {
  const blocks = [];

  for (const preset of Object.values(THEME_PRESETS)) {
    if (!preset.vars) continue;
    const lines = [`color-scheme: ${preset.mode} !important;`];
    for (const [k, v] of Object.entries(preset.vars)) {
      lines.push(`${k}: ${v} !important;`);
    }
    blocks.push(`html[data-agy-theme="${preset.id}"] {\n  ${lines.join('\n  ')}\n}`);
  }

  for (const acc of Object.values(ACCENT_PRESETS)) {
    if (!acc.color) continue;
    blocks.push(
      `html[data-agy-accent="${acc.id}"][data-agy-eff-mode="light"] { --primary: ${acc.color} !important; --primary-foreground: ${acc.fg} !important; --link: ${acc.color} !important; --editor-selection-background: color-mix(in srgb, ${acc.color} 26%, transparent) !important; }`,
    );
    blocks.push(
      `html[data-agy-accent="${acc.id}"][data-agy-eff-mode="dark"] { --primary: ${acc.darkColor} !important; --primary-foreground: ${acc.darkFg} !important; --link: ${acc.darkColor} !important; --editor-selection-background: color-mix(in srgb, ${acc.darkColor} 28%, transparent) !important; }`,
    );
  }

  // Crisp Emerald/Rose inline diff + clean card polish (active when data-agy-clean-diff="1")
  blocks.push(`
html[data-agy-clean-diff="1"][data-agy-eff-mode="light"] {
  --editor-diff-inserted-line-background: rgba(16, 185, 129, 0.09) !important;
  --editor-diff-inserted-text-background: rgba(16, 185, 129, 0.20) !important;
  --editor-diff-removed-line-background: rgba(244, 63, 94, 0.09) !important;
  --editor-diff-removed-text-background: rgba(244, 63, 94, 0.20) !important;
}
html[data-agy-clean-diff="1"][data-agy-eff-mode="dark"] {
  --editor-diff-inserted-line-background: rgba(16, 185, 129, 0.12) !important;
  --editor-diff-inserted-text-background: rgba(16, 185, 129, 0.24) !important;
  --editor-diff-removed-line-background: rgba(244, 63, 94, 0.13) !important;
  --editor-diff-removed-text-background: rgba(244, 63, 94, 0.26) !important;
}
html[data-agy-clean-diff="1"] .line-insert,
html[data-agy-clean-diff="1"] .diff-line-inserted,
html[data-agy-clean-diff="1"] [data-diff-type="added"] {
  box-shadow: inset 2.5px 0 0 #10b981 !important;
}
html[data-agy-clean-diff="1"] .line-delete,
html[data-agy-clean-diff="1"] .diff-line-removed,
html[data-agy-clean-diff="1"] [data-diff-type="removed"] {
  box-shadow: inset 2.5px 0 0 #f43f5e !important;
}
html[data-agy-theme]:not([data-agy-theme="native"]) [data-testid="agent-input-box"] .bg-card {
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.08);
}
html[data-agy-theme]:not([data-agy-theme="native"])[data-agy-eff-mode="dark"] [data-testid="agent-input-box"] .bg-card {
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.36);
}
/* Long code block collapse + sticky toggle bar */
.agy-code-bar {
  position: sticky;
  top: 0;
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 10px;
  margin-bottom: 4px;
  border-radius: 7px;
  font: 500 11px/1.3 system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif;
  background: var(--secondary, rgba(127, 127, 127, 0.12));
  color: var(--muted-foreground, #64748b);
  backdrop-filter: blur(8px);
}
.agy-code-btn {
  border: 1px solid var(--border, rgba(127, 127, 127, 0.25));
  background: var(--card, transparent);
  color: var(--foreground, inherit);
  border-radius: 5px;
  padding: 2px 8px;
  font: inherit;
  cursor: pointer;
}
.agy-code-btn:hover {
  border-color: var(--primary, #38bdf8);
  color: var(--primary, #38bdf8);
}
pre[data-agy-collapsed="1"] {
  max-height: 220px !important;
  overflow: hidden !important;
  mask-image: linear-gradient(to bottom, #000 72%, transparent 100%);
  -webkit-mask-image: linear-gradient(to bottom, #000 72%, transparent 100%);
}
`);

  return blocks.join('\n');
}
