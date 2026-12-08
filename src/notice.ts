// 새 메시지 알림 본문: Slack 서식 기호(<@U…>, <#C…|이름>, <주소|글자> 등)를 사람이 읽는 글자로 바꾸고 짧게 줄인다
const MAX = 200;

export async function noticeText(text: string, myUserId: string, nameOf: (user: string) => Promise<string>): Promise<string> {
  let out = text;
  for (const id of new Set([...out.matchAll(/<@([A-Z0-9]+)>/g)].map((x) => x[1]))) {
    out = out.replaceAll(`<@${id}>`, `@${id === myUserId ? '나' : await nameOf(id)}`);
  }
  out = out
    .replace(/<!subteam\^[A-Z0-9]+\|(@?)([^>]+)>/g, '@$2')
    .replace(/<!(here|channel|everyone)(\|[^>]*)?>/g, '@$1')
    .replace(/<#[A-Z0-9]+\|([^>]+)>/g, '#$1')
    .replace(/<([^>|]+)\|([^>]+)>/g, '$2')
    .replace(/<([^>]+)>/g, '$1')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')
    .trim();
  if (out === '') return '[첨부]';
  return out.length > MAX ? `${out.slice(0, MAX - 1)}…` : out;
}
