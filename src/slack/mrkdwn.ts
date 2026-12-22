// Slack 메시지 원문(mrkdwn)을 화면용 조각으로. 링크는 Slack처럼 라벨을 보여주고 주소를 건다.
// 예) "<https://a.com|문서> 봐주세요 &amp; <#C1|dev>" → [링크 '문서'], ' 봐주세요 & ', '#dev'
// 서식(inline)과 블록(toBlocks)은 Slack 서식과 일반 마크다운을 함께 읽는다. 화면은 이 구조로 DOM을 만들고 HTML 문자열은 쓰지 않는다

type Style = { bold?: true; italic?: true; strike?: true; code?: true };
export type Part = { text: string; url?: string } & Style;

const unescape = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const LINKABLE = /^(https?:\/\/|mailto:)/i;
const BARE_URL = /https?:\/\/[^\s<>]+[^\s<>.,;:!?)'"\]]/g;

// <...> 밖에 그냥 적힌 주소도 링크로 (첨부 미리보기 줄 등)
function plain(s: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const m of s.matchAll(BARE_URL)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ text: m[0], url: m[0] });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

function token(body: string): Part {
  const [target, label] = [body.split('|')[0], body.includes('|') ? body.slice(body.indexOf('|') + 1) : ''];
  if (LINKABLE.test(target)) return { text: unescape(label || target.replace(/^mailto:/i, '')), url: unescape(target) };
  if (target.startsWith('#')) return { text: `#${label || target.slice(1)}` };
  if (target.startsWith('@')) return { text: `@${label || target.slice(1)}` };
  if (target.startsWith('!')) {
    const name = target.slice(1).split('^')[0];
    if (['here', 'channel', 'everyone'].includes(name)) return { text: `@${name}` };
    return { text: unescape(label || target) }; // <!date^…|대체 문구> 등
  }
  return { text: `<${unescape(body)}>` };
}

export function toParts(text: string): Part[] {
  const out: Part[] = [];
  let last = 0;
  for (const m of text.matchAll(/<([^<>\n]+)>/g)) {
    if (m.index > last) out.push(...plain(unescape(text.slice(last, m.index))));
    out.push(token(m[1]));
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(...plain(unescape(text.slice(last))));
  // 이어진 일반 텍스트는 하나로
  return out.reduce<Part[]>((acc, p) => {
    const prev = acc.at(-1);
    if (prev && !prev.url && !p.url) prev.text += p.text;
    else acc.push({ ...p });
    return acc;
  }, []);
}

// 서식 기호. 앞에 있을수록 먼저 본다. 별표 하나·밑줄·물결은 영문자·숫자 사이면 서식이 아니다 (snake_case, 2*3*4)
const MARKS: [RegExp, keyof Style][] = [
  [/`([^`\n]+)`/, 'code'],
  [/\*\*([^\s*](?:[^\n]*?[^\s*])?)\*\*/, 'bold'],
  [/(?<![A-Za-z0-9*])\*([^\s*](?:[^*\n]*[^\s*])?)\*(?![A-Za-z0-9*])/, 'bold'],
  [/~~([^\s~](?:[^\n]*?[^\s~])?)~~/, 'strike'],
  [/(?<![A-Za-z0-9~])~([^\s~](?:[^~\n]*[^\s~])?)~(?![A-Za-z0-9~])/, 'strike'],
  [/(?<![A-Za-z0-9_])_([^\s_](?:[^_\n]*[^\s_])?)_(?![A-Za-z0-9_])/, 'italic'],
];
// [라벨](주소). Slack은 글 속 주소를 <>로 감싸서 보낸다
const MD_LINK = /\[([^\]\n]+)\]\(<?((?:https?:\/\/|mailto:)[^\s<>()|]+)(?:\|[^>]*)?>?\)/g;
const HOLD = /\u0000(\d+)\u0000/g;

const plainText = (s: string) => toParts(s).map((p) => p.text).join('');

// 서식 조각. 링크·주소 속 기호(_ 등)를 서식으로 읽지 않게 잠시 자리표시로 바꿔 두고 읽는다
export function inline(text: string): Part[] {
  const held: string[] = [];
  const masked = text
    .replace(MD_LINK, (_m, label: string, url: string) => `<${url}|${label}>`)
    .replace(/<[^<>\n]+>/g, (m) => `\u0000${held.push(m) - 1}\u0000`)
    .replace(BARE_URL, (m) => `\u0000${held.push(m) - 1}\u0000`);
  const restore = (s: string) => s.replace(HOLD, (_m, i: string) => held[Number(i)]);
  const out: Part[] = [];
  const emit = (s: string, style: Style) => {
    for (const p of toParts(restore(s))) out.push({ ...p, ...style });
  };
  const walk = (s: string, style: Style) => {
    while (s) {
      let best: { m: RegExpExecArray; key: keyof Style } | undefined;
      for (const [re, key] of MARKS) {
        const m = re.exec(s);
        if (m && (!best || m.index < best.m.index)) best = { m, key };
      }
      if (!best) return emit(s, style);
      const { m, key } = best;
      if (m.index > 0) emit(s.slice(0, m.index), style);
      if (key === 'code') out.push({ text: plainText(restore(m[1])), ...style, code: true });
      else walk(m[1], { ...style, [key]: true });
      s = s.slice(m.index + m[0].length);
    }
  };
  walk(masked, {});
  // 서식이 같은 일반 글은 하나로
  const same = (a: Part, b: Part) => !a.url && !b.url && a.bold === b.bold && a.italic === b.italic && a.strike === b.strike && a.code === b.code;
  return out.reduce<Part[]>((acc, p) => {
    const prev = acc.at(-1);
    if (prev && same(prev, p)) prev.text += p.text;
    else acc.push({ ...p });
    return acc;
  }, []);
}

export type Block =
  | { type: 'p' | 'quote'; parts: Part[] }
  | { type: 'h'; level: number; parts: Part[] }
  | { type: 'list'; items: { depth: number; marker: string; parts: Part[] }[] }
  | { type: 'code'; text: string }
  | { type: 'table'; rows: Part[][][] };

const HEADING = /^(#{1,6})\s+(.*)$/;
const QUOTE = /^(?:&gt;|>)\s?(.*)$/;
const LIST = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const isRow = (line: string | undefined) => line?.trim().startsWith('|') ?? false;
const cells = (line: string) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => inline(c.trim()));

// 줄 단위 블록: 제목·표·인용·목록·문단. 빈 줄은 문단을 나눈다
function blocksOf(text: string, out: Block[]) {
  const lines = text.split('\n');
  const starts = (i: number) => HEADING.test(lines[i]) || QUOTE.test(lines[i]) || LIST.test(lines[i]) || (isRow(lines[i]) && TABLE_SEP.test(lines[i + 1] ?? ''));
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    const h = HEADING.exec(line);
    if (!line.trim()) i++;
    else if (h) {
      out.push({ type: 'h', level: h[1].length, parts: inline(h[2]) });
      i++;
    } else if (isRow(line) && TABLE_SEP.test(lines[i + 1] ?? '')) {
      const rows = [cells(line)];
      for (i += 2; isRow(lines[i]); i++) rows.push(cells(lines[i]));
      out.push({ type: 'table', rows });
    } else if (QUOTE.test(line)) {
      const quoted: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) quoted.push(QUOTE.exec(lines[i])![1]);
      out.push({ type: 'quote', parts: inline(quoted.join('\n')) });
    } else if (LIST.test(line)) {
      const items = [];
      for (let m; i < lines.length && (m = LIST.exec(lines[i])); i++)
        items.push({ depth: Math.floor(m[1].length / 2), marker: /\d/.test(m[2]) ? m[2] : '•', parts: inline(m[3]) });
      out.push({ type: 'list', items });
    } else {
      const para = [line];
      for (i++; i < lines.length && lines[i].trim() && !starts(i); i++) para.push(lines[i]);
      out.push({ type: 'p', parts: inline(para.join('\n')) });
    }
  }
}

// 글 전체를 블록으로. ``` 사이는 코드 블록이고, 닫히지 않은 ```는 글자 그대로 둔다
export function toBlocks(text: string): Block[] {
  const out: Block[] = [];
  const segs = text.split('```');
  segs.forEach((seg, i) => {
    if (i % 2 === 0) blocksOf(seg, out);
    else if (i < segs.length - 1) out.push({ type: 'code', text: plainText(seg.replace(/^\n/, '').replace(/\n$/, '')) });
    else blocksOf(`\`\`\`${seg}`, out);
  });
  return out;
}

// 대화 제목용: 본문의 비어 있지 않은 첫 줄을 서식 기호 없이. 글이 없으면 [첨부]
export function firstLine(text: string): string {
  const b = toBlocks(text)[0];
  if (!b) return '[첨부]';
  const parts = b.type === 'list' ? b.items[0].parts : b.type === 'table' ? b.rows[0].flatMap((c) => [...c, { text: ' ' }]) : b.type === 'code' ? [{ text: b.text }] : b.parts;
  return parts.map((p) => p.text).join('').trim().split('\n')[0].trim() || '[첨부]';
}

// 대화 목록에 한 줄로 보일 글. 서식 기호와 :이모지: 코드를 뺀다. 이모지뿐인 글은 그대로 둔다
export function oneLine(text: string): string {
  const s = inline(text).map((p) => p.text).join('');
  return s.replace(/(?<![\w:]):(?=[^:\s]*[a-z])[a-z0-9_+'-]+:(?![\w])/g, '').replace(/\s+/g, ' ').trim() || s;
}
