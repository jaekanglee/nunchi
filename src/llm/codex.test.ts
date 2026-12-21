import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CodexProvider, parseCodexCatalog, parseCodexUsage } from './codex.js';
import { validateSetting } from '../ctl/settings.js';

test('parseCodexUsage: Codex usage 필드를 읽는다', () => {
  assert.deepEqual(parseCodexUsage({ input_tokens: 10, output_tokens: 5, cached_input_tokens: 900, cache_write_input_tokens: 3, reasoning_output_tokens: 7 }), {
    input: 10,
    output: 5,
    cacheRead: 900,
    cacheCreation: 3,
    thinking: 7,
  });
  assert.deepEqual(parseCodexUsage(null), { input: null, output: null, cacheRead: null, cacheCreation: null, thinking: null });
});

// PATH 맨 앞에 가짜 codex를 둔다. FAKE_CODEX 값으로 동작을 고른다
function fakeCodex(t: { after: (fn: () => void) => void }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nunchi-fake-'));
  const bin = path.join(dir, 'codex');
  fs.writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs');
fs.writeFileSync(${JSON.stringify(path.join(dir, 'pid'))}, String(process.pid));
if (process.env.FAKE_CODEX === 'garbage') { process.exit(0); }
if (process.env.FAKE_CODEX === 'catalog' && process.argv[2] === 'debug') {
  const lv = (...e) => e.map((effort) => ({ effort }));
  console.log(JSON.stringify({ models: [
    { slug: 'gpt-9-new', display_name: 'GPT-9-New', visibility: 'list', supported_reasoning_levels: lv('low', 'medium', 'high', 'ultra') },
    { slug: 'gpt-9-mini', display_name: 'GPT-9 Mini', visibility: 'list', supported_reasoning_levels: lv('low', 'medium', 'high') },
  ] }));
  process.exit(0);
}
if (process.env.FAKE_CODEX === 'hang') setInterval(() => {}, 1000);
if (process.env.FAKE_CODEX === 'args') {
  fs.writeFileSync(${JSON.stringify(path.join(dir, 'args.json'))}, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }));
  const outIdx = process.argv.indexOf('-o');
  fs.writeFileSync(process.argv[outIdx + 1], JSON.stringify({ answer: 42 }));
  console.log(JSON.stringify({ type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 5, cached_input_tokens: 3, cache_write_input_tokens: 0, reasoning_output_tokens: 2 } }));
  process.stdin.resume();
}
`,
    { mode: 0o755 },
  );
  const before = { PATH: process.env.PATH, FAKE_CODEX: process.env.FAKE_CODEX };
  process.env.PATH = `${dir}${path.delimiter}${process.env.PATH}`;
  t.after(() => {
    process.env.PATH = before.PATH;
    if (before.FAKE_CODEX === undefined) delete process.env.FAKE_CODEX;
    else process.env.FAKE_CODEX = before.FAKE_CODEX;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return {
    pid: () => Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8')),
    call: () => JSON.parse(fs.readFileSync(path.join(dir, 'args.json'), 'utf8')) as { argv: string[]; cwd: string },
  };
}

const skip = process.platform === 'win32'; // 가짜 codex가 shebang 스크립트라 Windows에서는 건너뛴다
const opts = { system: 's', prompt: 'p', schema: {} };
const run = <T>(o: Parameters<ReturnType<typeof CodexProvider.createRunner>['run']>[0]) => CodexProvider.createRunner().run<T>(o);

test('parseCodexCatalog: 목록 표시 모델만, effort는 모든 모델이 지원하는 것만', () => {
  const lv = (...e: string[]) => e.map((effort) => ({ effort }));
  const json = JSON.stringify({
    models: [
      { slug: 'gpt-6.3-astra', display_name: 'GPT-6.3-Astra', visibility: 'list', supported_reasoning_levels: lv('low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent') },
      { slug: 'gpt-reserve', display_name: 'GPT-Reserve', visibility: 'hide', supported_reasoning_levels: lv('low') },
      { slug: 'gpt-6-luna', display_name: 'GPT-6-Luna', visibility: 'list', supported_reasoning_levels: lv('low', 'medium', 'high', 'xhigh', 'max') },
    ],
  });
  assert.deepEqual(parseCodexCatalog(json), {
    models: ['gpt-6.3-astra', 'gpt-6-luna'],
    efforts: ['low', 'medium', 'high', 'xhigh', 'max'],
    labels: { 'gpt-6.3-astra': 'GPT-6.3-Astra', 'gpt-6-luna': 'GPT-6-Luna' },
  });
  assert.equal(parseCodexCatalog('not json'), null);
  assert.equal(parseCodexCatalog(JSON.stringify({ models: [] })), null);
});

test('CodexProvider.loadCatalog: codex 카탈로그로 모델·effort를 바꾸고 설정 검증도 따라간다', { skip }, async (t) => {
  fakeCodex(t);
  const before = { models: CodexProvider.models, efforts: CodexProvider.efforts, labels: CodexProvider.labels, defaultLlm: CodexProvider.defaultLlm };
  t.after(() => Object.assign(CodexProvider, before));
  process.env.FAKE_CODEX = 'catalog';
  await CodexProvider.loadCatalog!();
  assert.deepEqual([...CodexProvider.models], ['gpt-9-new', 'gpt-9-mini']);
  assert.deepEqual([...CodexProvider.efforts], ['low', 'medium', 'high']);
  assert.equal(CodexProvider.labels?.['gpt-9-mini'], 'GPT-9 Mini');
  // 기본 모델이 새 목록에 없으면 첫 모델로 바꾼다
  assert.equal(CodexProvider.defaultLlm.model, 'gpt-9-new');
  assert.equal(validateSetting('model', 'gpt-9-mini', 'codex'), null);
  assert.equal(validateSetting('judgeModel', 'gpt-9-mini', 'codex'), null);
  assert.match(validateSetting('model', 'gpt-6-astra', 'codex')!, /쓸 수 없는 값/);
});

test('CodexProvider.loadCatalog: 카탈로그를 못 읽으면 reject하고 목록은 그대로 둔다', { skip }, async (t) => {
  fakeCodex(t);
  const models = CodexProvider.models;
  process.env.FAKE_CODEX = 'garbage';
  await assert.rejects(CodexProvider.loadCatalog!(), /모델 목록/);
  assert.equal(CodexProvider.models, models);
});

test('CodexProvider Runner: -o 파일 없이 끝나면 reject한다 (멈추지 않는다)', { skip }, async (t) => {
  fakeCodex(t);
  process.env.FAKE_CODEX = 'garbage';
  await assert.rejects(run(opts), /JSON/);
});

test('CodexProvider Runner: 제한 시간 안에 안 끝나면 프로세스를 죽이고 reject한다', { skip }, async (t) => {
  const fake = fakeCodex(t);
  process.env.FAKE_CODEX = 'hang';
  await assert.rejects(run({ ...opts, timeoutMs: 500 }), /제한 시간/);
  assert.throws(() => process.kill(fake.pid(), 0), { code: 'ESRCH' });
});

test('CodexProvider Runner: 폴더를 주지 않으면 도구를 모두 끈다', { skip }, async (t) => {
  const fake = fakeCodex(t);
  process.env.FAKE_CODEX = 'args';
  const r = await run<{ answer: number }>(opts);
  assert.equal(r.output.answer, 42);
  assert.equal(r.usage.input, 10);
  const { argv } = fake.call();
  assert.ok(argv.includes('--disable'));
  assert.ok(argv.includes('shell_tool'));
  assert.equal(argv.includes('--add-dir'), false);
});

test('CodexProvider Runner: 폴더를 주면 read-only 샌드박스로 열고 비밀 파일 금지를 지침에 넣는다', { skip }, async (t) => {
  const fake = fakeCodex(t);
  process.env.FAKE_CODEX = 'args';
  await run({ ...opts, dirs: ['/work/rider-app'] });
  const { argv, cwd } = fake.call();
  assert.ok(argv.includes('--add-dir'));
  assert.equal(argv[argv.indexOf('-s') + 1], 'read-only');
  assert.ok(argv.some((a) => a.includes('.env')));
  assert.ok(argv.includes('--disable'));
  assert.notEqual(cwd, process.cwd());
});
