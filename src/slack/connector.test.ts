import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnector } from './connector.js';

// 연결 하나를 흉내 낸다. resolve를 부를 때 연결이 끝난다
function fakeOpen() {
  const opened: { id: number; isLive: () => boolean; resolve: () => void; reject: (e: Error) => void; stopped: boolean }[] = [];
  const open = (isLive: () => boolean) =>
    new Promise<{ id: number }>((resolve, reject) => {
      const id = opened.length;
      opened.push({ id, isLive, resolve: () => resolve({ id }), reject, stopped: false });
    });
  const stop = async (g: { id: number }) => {
    opened[g.id].stopped = true;
  };
  return { opened, open, stop };
}
const tick = () => new Promise((r) => setImmediate(r));

test('연결이 끝나야 그 연결이 이벤트를 받고, 연결 중에는 상태가 connecting', async () => {
  const f = fakeOpen();
  const c = createConnector(f.open, f.stop);
  const p = c.connect();
  assert.equal(c.connecting, true);
  assert.equal(f.opened[0].isLive(), false);
  f.opened[0].resolve();
  assert.deepEqual(await p, { id: 0 });
  assert.equal(c.connecting, false);
  assert.equal(f.opened[0].isLive(), true);
});

test('다시 연결: 새 연결이 끝날 때까지 이전 연결이 이벤트를 받고, 끝나면 이전 연결을 끊는다', async () => {
  const f = fakeOpen();
  const c = createConnector(f.open, f.stop);
  const first = c.connect();
  f.opened[0].resolve();
  await first;
  const second = c.connect();
  assert.equal(f.opened[0].isLive(), true); // 새 연결이 붙기 전에는 이벤트를 놓치지 않게 이전 연결이 받는다
  f.opened[1].resolve();
  await second;
  assert.equal(f.opened[0].isLive(), false);
  assert.equal(f.opened[1].isLive(), true);
  assert.equal(f.opened[0].stopped, true);
});

test('멈춘 연결을 두고 다시 연결하면 새 연결이 이기고, 멈췄던 연결이 나중에 붙어도 끊고 버린다', async () => {
  const f = fakeOpen();
  const c = createConnector(f.open, f.stop);
  const stuck = c.connect();
  const retry = c.connect();
  f.opened[1].resolve();
  await retry;
  f.opened[0].resolve(); // 늦게 붙은 옛 시도
  assert.equal(await stuck, undefined);
  await tick();
  assert.equal(f.opened[0].stopped, true);
  assert.equal(f.opened[0].isLive(), false); // 같은 메시지를 두 번 처리하지 않는다
  assert.equal(f.opened[1].isLive(), true);
  assert.equal(c.connecting, false);
});

test('다시 연결이 실패하면 이전 연결을 그대로 두고 에러를 넘긴다', async () => {
  const f = fakeOpen();
  const c = createConnector(f.open, f.stop);
  const first = c.connect();
  f.opened[0].resolve();
  await first;
  const retry = c.connect();
  f.opened[1].reject(new Error('invalid_auth'));
  await assert.rejects(retry, /invalid_auth/);
  assert.equal(f.opened[0].isLive(), true);
  assert.equal(f.opened[0].stopped, false);
  assert.equal(c.connecting, false);
});
