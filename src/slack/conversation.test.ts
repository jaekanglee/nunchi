import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { WebClient } from '@slack/web-api';
import { capMessages, conversationTitle, createConversationReader, participantNames, readableGroupMentions, trimThread } from './conversation.js';

test('페이지 합친 결과를 ts순 정렬·중복 제거하고 루트 + 최근 N개만 남긴다', () => {
  const page1 = [{ ts: '1' }, { ts: '2' }, { ts: '9' }];
  const page2 = [{ ts: '1' }, { ts: '3' }, { ts: '4' }];
  assert.deepEqual(trimThread([...page1, ...page2], '1', 2).map((m) => m.ts), ['1', '4', '9']);
});

test('짧은 스레드는 그대로', () => {
  assert.deepEqual(trimThread([{ ts: '1' }, { ts: '2' }], '1', 60).map((m) => m.ts), ['1', '2']);
});

test('대화 제목: 스레드는 작성자 · 본문 앞부분, DM은 상대 이름', () => {
  const msgs = [
    { ts: '1', user: 'UA', name: '지수', text: '배송앱의 주문 알림이\n두번 울리는 문의가 계속 들어오고 있는데 확인 부탁드려요 혹시 원인 아시나요' },
    { ts: '2', user: 'UME', name: '민수', text: '넵' },
  ];
  assert.equal(conversationTitle(msgs, false, 'UME'), '지수 · 배송앱의 주문 알림이 두번 울리는 문의가 계속 들어오고 있는데 확인 부탁…');
  assert.equal(conversationTitle(msgs, true, 'UME'), 'DM · 지수');
});

test('그룹 멘션을 읽을 수 있게 바꾸고, 내가 속한 그룹은 표시한다', () => {
  assert.equal(readableGroupMentions('<!subteam^S0GROUP0001|@dev-team> 확인 부탁', ['S0GROUP0001']), '@dev-team(나 포함 그룹) 확인 부탁');
  assert.equal(readableGroupMentions('<!subteam^S0GROUP0001> 확인', ['S0GROUP0001']), '@그룹(나 포함 그룹) 확인');
  assert.equal(readableGroupMentions('<!subteam^S0GROUP0002|@qa> 공유', ['S0GROUP0001']), '@qa 공유');
});

test('participantNames: 말한 순서대로, 나는 끝에', () => {
  const msgs = [
    { ts: '1', user: 'UA', name: '지수', text: 'a' },
    { ts: '2', user: 'UME', name: '민수', text: 'b' },
    { ts: '3', user: 'UB', name: '서연', text: 'c' },
    { ts: '4', user: 'UA', name: '지수', text: 'd' },
  ];
  assert.deepEqual(participantNames(msgs, 'UME'), ['지수', '서연', '나']);
  assert.deepEqual(participantNames(msgs.filter((m) => m.user !== 'UME'), 'UME'), ['지수', '서연']);
});

test('capMessages: 상한 넘는 중간 메시지만 자르고, 루트와 마지막 5개는 원문 그대로', () => {
  const long = 'x'.repeat(20);
  const msgs = Array.from({ length: 8 }, (_, i) => ({ ts: String(i + 1), text: i === 2 ? 'short' : long }));
  const capped = capMessages(msgs, { max: 10, keepTail: 5, rootTs: '1' });
  assert.equal(capped[0].text, long); // 루트
  assert.equal(capped[1].text, 'x'.repeat(10) + ' …(10자 생략)');
  assert.equal(capped[2].text, 'short'); // 상한 이하
  for (const m of capped.slice(3)) assert.equal(m.text, long); // 마지막 5개
  assert.equal(msgs[1].text, long); // 입력은 바꾸지 않는다
});

test('read: 스레드면 본문에 is_root·reply_count, 답글에 thread_ts를 싣는다', async () => {
  const all = [
    msg('1', { reply_count: 2 }),
    msg('2', { thread_ts: '1' }),
    msg('3', { thread_ts: '1' }),
  ];
  const { client } = fakeClient({ replies: () => ({ messages: all }) });
  const r = await createConversationReader(client, 'UME').read('C1', '1');
  assert.deepEqual(r.map((m) => [m.ts, m.is_root, m.thread_ts]), [
    ['1', true, '1'],
    ['2', false, '1'],
    ['3', false, '1'],
  ]);
  assert.equal(r[0].reply_count, 2);
  assert.equal(r[1].reply_count, undefined);
});

test('read: DM에는 스레드 필드가 없다', async () => {
  const { client } = fakeClient({ history: () => ({ messages: [msg('2'), msg('1')] }) });
  const r = await createConversationReader(client, 'UME').read('D1', null);
  assert.equal(r[0].is_root, undefined);
  assert.equal(r[0].thread_ts, undefined);
});

test('capMessages: DM은 루트 없이 마지막 N개만 원문', () => {
  const msgs = [{ ts: '1', text: 'y'.repeat(12) }, { ts: '2', text: 'y'.repeat(12) }];
  assert.deepEqual(capMessages(msgs, { max: 10, keepTail: 1 }).map((m) => m.text), ['y'.repeat(10) + ' …(2자 생략)', 'y'.repeat(12)]);
});

// conversations.history/replies만 흉내 내는 가짜 클라이언트. 받은 인자를 calls에 남긴다
function fakeClient(api: { history?: (a: Record<string, unknown>) => object; replies?: (a: Record<string, unknown>) => object }) {
  const calls: Record<string, unknown>[] = [];
  const client = {
    conversations: {
      history: async (a: Record<string, unknown>) => (calls.push(a), api.history!(a)),
      replies: async (a: Record<string, unknown>) => (calls.push(a), api.replies!(a)),
    },
    users: { info: async ({ user }: { user: string }) => ({ user: { real_name: `이름${user}` } }) },
  } as unknown as WebClient;
  return { client, calls };
}
const msg = (ts: string, extra: object = {}) => ({ ts, user: 'UA', text: `m${ts}`, ...extra });

test('readOlder: DM은 기준 시점 이전 한 페이지를 시간순으로, 더 있으면 다음 기준을 준다', async () => {
  const { client, calls } = fakeClient({ history: () => ({ messages: [msg('9'), msg('8', { subtype: 'channel_join' }), msg('7')], has_more: true }) });
  const r = await createConversationReader(client, 'UME').readOlder('D1', null, '10', 3);
  assert.deepEqual(calls[0], { channel: 'D1', latest: '10', inclusive: false, limit: 3 });
  assert.deepEqual(r.messages.map((m) => m.ts), ['7', '9']); // 시스템 메시지는 빼고
  assert.equal(r.before, '7'); // 다음 페이지는 받아온 것 중 가장 오래된 것 이전
});

test('readOlder: DM에 더 없으면 before는 null', async () => {
  const { client } = fakeClient({ history: () => ({ messages: [msg('2')], has_more: false }) });
  const r = await createConversationReader(client, 'UME').readOlder('D1', null, '3', 3);
  assert.deepEqual(r.messages.map((m) => m.ts), ['2']);
  assert.equal(r.before, null);
});

test('readOlder: 스레드는 본문을 빼고 기준 이전 최근 N개, 남은 게 있으면 다음 기준', async () => {
  const all = ['1', '2', '3', '4', '5', '6'].map((ts) => msg(ts));
  const { client } = fakeClient({ replies: () => ({ messages: all }) });
  const reader = createConversationReader(client, 'UME');
  const r = await reader.readOlder('C1', '1', '5', 2);
  assert.deepEqual(r.messages.map((m) => m.ts), ['3', '4']);
  assert.equal(r.before, '3');
  const last = await reader.readOlder('C1', '1', '3', 2);
  assert.deepEqual(last.messages.map((m) => m.ts), ['2']);
  assert.equal(last.before, null);
});

test('파일을 올린 메시지(file_share)도 읽고, 리액션은 이름·개수·내가 달았는지로 정리한다', async () => {
  const { client } = fakeClient({
    history: () => ({
      messages: [
        msg('2', { subtype: 'file_share', text: '로그', files: [{ name: 'a.log' }] }),
        msg('1', { reactions: [{ name: '+1', count: 2, users: ['UB', 'UME'] }, { name: 'eyes', count: 1, users: ['UB'] }] }),
      ],
    }),
  });
  const r = await createConversationReader(client, 'UME').read('D1', null);
  assert.deepEqual(r.map((m) => m.ts), ['1', '2']);
  assert.deepEqual(r[0].reactions, [{ name: '+1', count: 2, mine: true }, { name: 'eyes', count: 1, mine: false }]);
  assert.equal(r[1].text, '로그\n[첨부 파일: a.log]');
  assert.equal(r[1].reactions, undefined);
});
