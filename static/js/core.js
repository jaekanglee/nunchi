const api = window.nunchi;
document.body.classList.add(api.platform);
// 떠 있는 창: 주소의 ?float=<key> 대화 하나만 보여 준다
const FLOAT = new URLSearchParams(location.search).get('float');
if (FLOAT) document.body.classList.add('float');
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children); return e; };
const badge = (tone, text, title = '') => el('span', { className: `badge ${tone}`, textContent: text, title });
const unreadBadge = (n) => (n ? badge('unread', n, `안 읽은 대화 ${n}개`) : '');
// 메시지 조각 → 글자 또는 링크. 클릭은 브라우저로, 우클릭은 열기·복사 메뉴. 서식은 code·b·i·s로 감싼다
const partNode = (p) => {
  let n = !p.url ? document.createTextNode(p.text) : el('a', {
    textContent: p.text, href: p.url, title: p.url,
    onclick: (e) => { e.preventDefault(); api.openLink(p.url).catch((err) => toast(errText(err), 'err')); },
    oncontextmenu: (e) => { e.preventDefault(); e.stopPropagation(); api.linkMenu(p.url, p.text); },
  });
  for (const [k, tag] of [['code', 'code'], ['italic', 'i'], ['strike', 's'], ['bold', 'b']]) if (p[k]) n = el(tag, {}, n);
  return n;
};
// 마크다운 블록 (src/slack/mrkdwn.ts의 toBlocks). 글자는 textContent로만 넣는다
const blockNode = (b) => {
  const parts = () => b.parts.map(partNode);
  if (b.type === 'code') return el('pre', { textContent: b.text });
  if (b.type === 'h') return el('div', { className: `md-h h${b.level}` }, ...parts());
  if (b.type === 'quote') return el('blockquote', {}, ...parts());
  if (b.type === 'list') return el('div', {}, ...b.items.map((it) => el('div', { className: 'md-li', style: `padding-left:${it.depth * 16}px` },
    el('span', { className: 'md-mk', textContent: it.marker }), el('span', {}, ...it.parts.map(partNode)))));
  if (b.type === 'table') return el('div', { className: 'md-table' },
    el('table', {}, ...b.rows.map((row, i) => el('tr', {}, ...row.map((cell) => el(i ? 'td' : 'th', {}, ...cell.map(partNode)))))));
  return el('p', {}, ...parts());
};
const STATUS = { pending: '승인 대기', escalated: '⚠️ 직접 확인', scheduled: '자동 전송 예약', sent: '보냄', ignored: '무시함', skipped: '내 차례 아님', superseded: '새 메시지로 대체됨', stale: '대화가 바뀌어 취소' };
const OPEN = ['pending', 'escalated', 'scheduled'];
const MODE = { on: 'ON', draft: '초안만', off: 'OFF' };
const SUMMARY = { none: ['neutral', '요약 전'], fresh: ['success', '요약됨'], outdated: ['warning', '요약 지남', '요약 뒤 새 메시지가 왔습니다'] };
const REPLY = {
  urgent: ['alert', '⚠️ 직접 확인', '위급·민감하거나 내가 아는 사실이 필요해 직접 답해야 합니다'],
  need: ['danger', '내 답 필요', '초안이 승인을 기다립니다'],
  auto: ['strong', '자동 전송 예정', '초안을 곧 자동으로 보냅니다'],
  replied: ['success', '내가 답함', '마지막 메시지가 내 답입니다'],
  none: ['neutral', '답 불필요', '마지막 메시지까지 보고 내 차례가 아니라고 판단했습니다 (또는 내가 무시함)'],
  unknown: ['pending', '판단 전', '마지막 메시지에 대해 아직 판단하지 않았습니다'],
  off: ['neutral', '감시 꺼짐', '이 대화는 판단하지 않습니다'],
};
const MODEL_LABEL = { 'claude-sonnet-5-5': 'Sonnet 5.5', 'claude-opus-5-5': 'Opus 5.5', 'claude-haiku-5-5': 'Haiku 5.5', 'gpt-6-astra': 'GPT-6 Astra', 'gpt-5.6-luna': 'GPT-5.6 Luna' };
// provider가 바뀔 때마다 모델 라벨을 다시 만든다 (목록에 없는 모델은 모델 ID 그대로)
const modelLabels = () => {
  const out = { ...MODEL_LABEL };
  for (const p of Object.values(state.providers ?? {})) for (const m of p.models) out[m] = p.labels?.[m] ?? out[m] ?? m;
  return out;
};
const modelLabel = (m) => modelLabels()[m] ?? m;
const options = (sel, values, labels, current) => sel.replaceChildren(...values.map((v) => el('option', { value: v, textContent: labels?.[v] ?? v, selected: v === current })));
const time = (ts) => new Date(Number(ts) * 1000).toLocaleString();
// 목록에서는 오늘이면 시각만, 아니면 날짜만
const shortTime = (ts) => {
  const d = new Date(Number(ts) * 1000);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'numeric', day: 'numeric' });
};
const fullTime = (ts) => new Date(Number(ts) * 1000).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

// 떠 있는 작은 목록 (참여자 등). 바깥을 누르거나 Esc, 스크롤하면 닫힌다
function showPop(anchor, title, items) {
  const pop = $('pop');
  pop.replaceChildren(el('div', { className: 'pop-title', textContent: `${title} ${items.length}` }), ...items.map((t) => el('div', { className: 'pop-item', textContent: t })));
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  const top = Math.min(r.bottom + 6, window.innerHeight - pop.offsetHeight - 8);
  pop.style.left = `${Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)}px`;
  pop.style.top = `${Math.max(8, top)}px`;
}
const hidePop = () => ($('pop').hidden = true);
document.addEventListener('click', (e) => { if (!$('pop').contains(e.target)) hidePop(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hidePop(); });
$('watches').addEventListener('scroll', hidePop);

const avatar = (text) => {
  const s = (text ?? '?').replace(/^[#@\s]+/, '');
  return el('div', { className: 'avatar', textContent: ([...s][0] ?? '?').toUpperCase() });
};
