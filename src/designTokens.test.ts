import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..');
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const css = read('static/tokens.css').replace(/\/\*[\s\S]*?\*\//g, '');
// 화면을 이루는 파일 전부 (토큰 정의 파일은 뺀다)
const ui = fs.readdirSync(path.join(ROOT, 'static'), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(html|css|js)$/.test(f) && f !== 'tokens.css').map((f) => read(path.join('static', f))).join('\n');
const tokens = new Map([...css.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));

// 의미 토큰(light-dark)을 테마별 hex로 푼다
function resolve(name: string, theme: 'light' | 'dark'): string {
  const value = tokens.get(name);
  assert.ok(value, `${name} 토큰이 없다`);
  const pair = value.match(/^light-dark\(var\((--[\w-]+)\), var\((--[\w-]+)\)\)$/);
  if (pair) return resolve(pair[theme === 'light' ? 1 : 2], theme);
  assert.match(value, /^#[0-9a-f]{6}$/, `${name}: ${value}`);
  return value;
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('디자인 토큰: 화면이 쓰는 변수는 모두 정의돼 있다', () => {
  const runtime = ['--side-w', '--sum-w']; // 드래그로 바꾸는 폭
  const used = new Set([...(css + ui).matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].filter((v) => !tokens.has(v) && !runtime.includes(v)), []);
});

test('디자인 토큰: 화면 파일에 색상값·그라데이션·원시 토큰을 직접 쓰지 않는다', () => {
  const direct = /#[0-9a-f]{3,8}\b(?=\s*[;,)}"'])|\b(?:rgba?|hsla?)\(|gradient\(|var\(--(?:gray|blue|red|green|amber)-/gi;
  assert.deepEqual(ui.match(direct) ?? [], []);
});

test('디자인 토큰: 글자와 배경의 대비가 두 테마 모두 WCAG AA(4.5:1) 이상이다', () => {
  const pairs: [string, string[]][] = [
    ...['--color-text', '--color-text-muted', '--color-text-subtle'].map((t): [string, string[]] => [t, ['--color-bg', '--color-surface', '--color-surface-sunken', '--color-selected']]),
    ['--color-accent', ['--color-bg', '--color-surface', '--color-surface-sunken']],
    ['--color-on-action', ['--color-action', '--color-action-hover']],
    ['--color-on-accent', ['--color-accent']],
    ['--color-danger', ['--color-surface', '--color-danger-soft']],
    ['--color-on-danger', ['--color-danger-solid']],
    ['--color-success', ['--color-surface', '--color-success-soft']],
    ['--color-warning', ['--color-surface', '--color-warning-soft']],
  ];
  const low: string[] = [];
  for (const theme of ['light', 'dark'] as const)
    for (const [fg, bgs] of pairs)
      for (const bg of bgs) {
        const ratio = contrast(resolve(fg, theme), resolve(bg, theme));
        if (ratio < 4.5) low.push(`${theme} ${fg} / ${bg} = ${ratio.toFixed(2)}`);
      }
  assert.deepEqual(low, []);
});

test('디자인 토큰: DESIGN.md의 색 값이 tokens.css와 같다', () => {
  const documented = [...read('DESIGN.md').matchAll(/^  ([a-z-]+): \{ light: "(#[0-9a-f]{6})", dark: "(#[0-9a-f]{6})" \}$/gm)];
  const names = [...tokens.keys()].filter((k) => k.startsWith('--color-')).map((k) => k.slice('--color-'.length));
  assert.deepEqual(documented.map((m) => m[1]).sort(), names.sort());
  for (const [, name, light, dark] of documented) assert.deepEqual([light, dark], [resolve(`--color-${name}`, 'light'), resolve(`--color-${name}`, 'dark')], name);
});

test('디자인 토큰: 창이 뜰 때의 배경색이 화면 배경과 같다', () => {
  assert.ok(read('src/main.ts').includes(`nativeTheme.shouldUseDarkColors ? '${resolve('--color-bg', 'dark')}' : '${resolve('--color-bg', 'light')}'`));
});
