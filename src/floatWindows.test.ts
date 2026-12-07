import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOAT_DEFAULT, FLOAT_MIN, parseFloatWindows, pruneFloatWindows, removeFloatWindow, upsertFloatWindow } from './floatWindows.js';
import { restoreBounds } from './windowState.js';

const screen = [{ x: 0, y: 25, width: 1728, height: 1092 }];
const a = { key: 'C1:1.0', x: 10, y: 40, width: 400, height: 600 };
const b = { key: 'D2', x: 500, y: 40, width: 380, height: 560 };

test('저장값이 없거나 깨졌으면 빈 목록', () => {
  assert.deepEqual(parseFloatWindows(null), []);
  assert.deepEqual(parseFloatWindows(''), []);
  assert.deepEqual(parseFloatWindows('{깨짐'), []);
  assert.deepEqual(parseFloatWindows('{"key":"C1"}'), []);
});

test('잘못된 항목만 버리고 나머지는 살린다', () => {
  const raw = JSON.stringify([a, { key: '', x: 0, y: 0, width: 1, height: 1 }, { key: 'X', x: 'a' }, null, { ...b, extra: 1 }]);
  assert.deepEqual(parseFloatWindows(raw), [a, b]);
});

test('감시 목록에 없는(보관·삭제된) 대화는 뺀다', () => {
  assert.deepEqual(pruneFloatWindows([a, b], new Set(['D2'])), [b]);
});

test('같은 대화는 위치만 갱신하고, 닫으면 뺀다', () => {
  const moved = { ...a, x: 99 };
  assert.deepEqual(upsertFloatWindow([a, b], moved), [b, moved]);
  assert.deepEqual(upsertFloatWindow([], a), [a]);
  assert.deepEqual(removeFloatWindow([a, b], 'C1:1.0'), [b]);
});

test('떠 있는 창 크기로 위치를 복원한다', () => {
  assert.deepEqual(restoreBounds(null, screen, FLOAT_DEFAULT, FLOAT_MIN), { width: 380, height: 560 });
  assert.deepEqual(restoreBounds(a, screen, FLOAT_DEFAULT, FLOAT_MIN), { x: 10, y: 40, width: 400, height: 600 });
  assert.deepEqual(restoreBounds({ ...a, width: 100, height: 100 }, screen, FLOAT_DEFAULT, FLOAT_MIN), { x: 10, y: 40, width: 300, height: 360 });
  assert.deepEqual(restoreBounds({ ...a, x: 5000 }, screen, FLOAT_DEFAULT, FLOAT_MIN), { width: 400, height: 600 });
});
