import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oneLine, firstLine, inline, toBlocks, toParts } from './mrkdwn.js';

test('라벨 링크는 라벨을 보여주고 주소를 건다', () => {
  assert.deepEqual(toParts('이거 <https://a.com/x?y=1&amp;z=2|문서> 봐줘'), [
    { text: '이거 ' },
    { text: '문서', url: 'https://a.com/x?y=1&z=2' },
    { text: ' 봐줘' },
  ]);
});

test('라벨 없는 링크·메일은 주소를 그대로 보여준다', () => {
  assert.deepEqual(toParts('<https://a.com>'), [{ text: 'https://a.com', url: 'https://a.com' }]);
  assert.deepEqual(toParts('<mailto:a@b.com|a@b.com>'), [{ text: 'a@b.com', url: 'mailto:a@b.com' }]);
});

test('채널·특수 멘션·이스케이프', () => {
  assert.deepEqual(toParts('<#C1|dev> <!here> &lt;b&gt; &amp;'), [{ text: '#dev @here <b> &' }]);
  assert.deepEqual(toParts('<!date^1700000000^{date}|2023-11-14>'), [{ text: '2023-11-14' }]);
});

test('<> 밖의 주소도 링크로, 끝 문장부호는 뺀다', () => {
  assert.deepEqual(toParts('[링크 미리보기: 제목 https://a.com/b].'), [
    { text: '[링크 미리보기: 제목 ' },
    { text: 'https://a.com/b', url: 'https://a.com/b' },
    { text: '].' },
  ]);
});

test('링크 없는 글은 한 조각', () => {
  assert.deepEqual(toParts('그냥 글\n두 줄'), [{ text: '그냥 글\n두 줄' }]);
});

test('서식: Slack 별표 하나와 마크다운 별표 둘은 굵게, 밑줄은 기울임, 물결은 취소선, 백틱은 코드', () => {
  assert.deepEqual(inline('*굵게* **굵게2** _기울임_ ~취소~ ~~취소2~~ `a*b*c`'), [
    { text: '굵게', bold: true },
    { text: ' ' },
    { text: '굵게2', bold: true },
    { text: ' ' },
    { text: '기울임', italic: true },
    { text: ' ' },
    { text: '취소', strike: true },
    { text: ' ' },
    { text: '취소2', strike: true },
    { text: ' ' },
    { text: 'a*b*c', code: true },
  ]);
});

test('서식: 겹친 서식과 서식 안의 링크', () => {
  assert.deepEqual(inline('*<https://a.com|문서> _꼭_ 봐줘*'), [
    { text: '문서', url: 'https://a.com', bold: true },
    { text: ' ', bold: true },
    { text: '꼭', bold: true, italic: true },
    { text: ' 봐줘', bold: true },
  ]);
});

test('서식: 영문자·숫자 사이 기호와 닫히지 않은 기호는 그대로, 한글 앞뒤는 서식', () => {
  assert.deepEqual(inline('my_var_name 2*3*4 *열림 _반쪽'), [{ text: 'my_var_name 2*3*4 *열림 _반쪽' }]);
  assert.deepEqual(inline('*배포*는'), [{ text: '배포', bold: true }, { text: '는' }]);
});

test('서식: 마크다운 링크 (Slack이 주소를 <>로 감싼 것도)', () => {
  assert.deepEqual(inline('[문서](<https://a.com/x_y_z>) [위키](https://b.com)'), [
    { text: '문서', url: 'https://a.com/x_y_z' },
    { text: ' ' },
    { text: '위키', url: 'https://b.com' },
  ]);
});

test('블록: 제목, 목록(들여쓰기·원래 번호), 인용, 문단', () => {
  assert.deepEqual(toBlocks('# 제목\n- 하나\n  * 둘\n3. 셋\n&gt; 인용\n&gt; 둘째 줄\n\n문단\n줄바꿈'), [
    { type: 'h', level: 1, parts: [{ text: '제목' }] },
    {
      type: 'list',
      items: [
        { depth: 0, marker: '•', parts: [{ text: '하나' }] },
        { depth: 1, marker: '•', parts: [{ text: '둘' }] },
        { depth: 0, marker: '3.', parts: [{ text: '셋' }] },
      ],
    },
    { type: 'quote', parts: [{ text: '인용\n둘째 줄' }] },
    { type: 'p', parts: [{ text: '문단\n줄바꿈' }] },
  ]);
});

test('블록: 코드 블록 안은 서식 없이 그대로, 링크는 라벨 글자로', () => {
  assert.deepEqual(toBlocks('앞\n```\n*a* # b\n<https://a.com>\n```\n뒤'), [
    { type: 'p', parts: [{ text: '앞' }] },
    { type: 'code', text: '*a* # b\nhttps://a.com' },
    { type: 'p', parts: [{ text: '뒤' }] },
  ]);
  assert.deepEqual(toBlocks('```한 줄 코드```'), [{ type: 'code', text: '한 줄 코드' }]);
});

test('블록: 구분 줄이 있는 | 줄은 표, 없으면 문단', () => {
  assert.deepEqual(toBlocks('| 이름 | 값 |\n|---|:-:|\n| a | *b* |'), [
    { type: 'table', rows: [[[{ text: '이름' }], [{ text: '값' }]], [[{ text: 'a' }], [{ text: 'b', bold: true }]]] },
  ]);
  assert.deepEqual(toBlocks('| 그냥 |'), [{ type: 'p', parts: [{ text: '| 그냥 |' }] }]);
});

test('firstLine: 본문의 비어 있지 않은 첫 줄만, 서식 기호 없이', () => {
  assert.equal(firstLine('\n*[ZOO] HOTFIX*\n• 일시 : 지금'), '[ZOO] HOTFIX');
  assert.equal(firstLine('<https://a.com|문서> 봐주세요 &amp; 확인\n둘째 줄'), '문서 봐주세요 & 확인');
  assert.equal(firstLine('• 문제: 느림\n• 원인: 모름'), '문제: 느림');
  assert.equal(firstLine('```\nconst a = 1\nb\n```'), 'const a = 1');
  assert.equal(firstLine(' \n'), '[첨부]');
});

test('oneLine: 목록 한 줄에서 서식 기호와 이모지 코드를 뺀다', () => {
  assert.equal(oneLine(':package: _배달시장 뉴스 브리핑_ 2026년'), '배달시장 뉴스 브리핑 2026년');
  assert.equal(oneLine('*공지* <https://a.com|문서> 확인'), '공지 문서 확인');
  assert.equal(oneLine('10:03:20에 snake_case a:b:c'), '10:03:20에 snake_case a:b:c');
  assert.equal(oneLine(':thumbsup:'), ':thumbsup:'); // 이모지뿐이면 빈 줄 대신 그대로
});
