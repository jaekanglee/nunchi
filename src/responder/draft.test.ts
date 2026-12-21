import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadPersona, MY_SCOPE_FILE } from './draft.js';

function personaDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nunchi-persona-'));
  fs.writeFileSync(path.join(dir, 'style_guide.md'), 'S');
  fs.writeFileSync(path.join(dir, 'relationships.json'), '[]');
  fs.writeFileSync(path.join(dir, 'pairs.jsonl'), '');
  return dir;
}

test('말투 분석의 담당 업무 파일이 있으면 읽고, 없거나 비었으면 넣지 않는다', () => {
  const dir = personaDir();
  assert.equal(loadPersona(dir).myScope, undefined);
  fs.writeFileSync(path.join(dir, MY_SCOPE_FILE), '  ');
  assert.equal(loadPersona(dir).myScope, undefined);
  fs.writeFileSync(path.join(dir, MY_SCOPE_FILE), '배송앱·관리자 웹\n');
  assert.equal(loadPersona(dir).myScope, '배송앱·관리자 웹');
});

test('generateDraft: 코멘트가 있으면 user 프롬프트에 넣고, system(캐시 부분)은 그대로 둔다', async () => {
  const { generateDraft } = await import('./draft.js');
  const seen: { system: string; prompt: string }[] = [];
  const runner = {
    provider: undefined as never,
    run: async (req: { system: string; prompt: string }) => (seen.push(req), { output: {} as never, costUsd: 0, usage: { input: null, output: null, cacheRead: null, cacheCreation: null, thinking: null } }),
  };
  const persona = { styleGuide: 'S', relationships: [], pairs: [] };
  const thread = [{ ts: '1', user: 'UA', name: '서연', text: '봐주실래요?' }];
  await generateDraft(thread, persona, 'UME', runner);
  await generateDraft(thread, persona, 'UME', runner, undefined, undefined, undefined, undefined, '존댓말 짧게');
  assert.doesNotMatch(seen[0].prompt, /내 코멘트/);
  assert.match(seen[1].prompt, /# 이 대화에 대한 내 코멘트[^\n]*\n존댓말 짧게/);
  assert.equal(seen[0].system, seen[1].system);
});
