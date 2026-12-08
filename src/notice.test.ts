import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noticeText } from './notice.js';

test('알림 본문: Slack 서식 기호를 읽을 수 있는 글자로 바꾼다', async () => {
  const names: Record<string, string> = { UA: '서연' };
  const text = '<@UA> <@UME> <!here> <#C1|general> <https://a.b|링크> <https://c.d> <!subteam^S1|@fe> &lt;태그&gt; &amp;';
  assert.equal(await noticeText(text, 'UME', async (u) => names[u] ?? u), '@서연 @나 @here #general 링크 https://c.d @fe <태그> &');
});

test('알림 본문: 긴 글은 줄이고 빈 글은 [첨부]로', async () => {
  const long = await noticeText('가'.repeat(300), 'UME', async (u) => u);
  assert.equal(long.length, 200);
  assert.ok(long.endsWith('…'));
  assert.equal(await noticeText('', 'UME', async (u) => u), '[첨부]');
});
