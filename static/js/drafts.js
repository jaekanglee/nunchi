let state = { openDrafts: [], watches: [] };
let selected = FLOAT;

// 채널 대화는 본문 첫 줄, DM은 AI가 붙인 주제. 직접 고정한 이름이 있으면 그것부터
const nameOf = (w) => w.pinned_name ?? (tabOf(w) === 'channel' ? w.root_line : null) ?? w.topic ?? w.title ?? w.key;
const titleOf = (key) => { const w = state.watches.find((x) => x.key === key); return w ? nameOf(w) : key; };

const statusBadge = (d) => badge(d.status === 'escalated' ? 'danger' : 'action', STATUS[d.status]);
const sendTimer = (d) => (d.status === 'scheduled' && state.timers?.send[d.id] ? timerBadge(state.timers.send[d.id], '자동 전송까지', '전송 중…') : '');
const openDraftOf = (key) => state.openDrafts.find((d) => d.key === key);
// 입력칸 위에 붙는 초안 정보. 한 줄로 두고, 펼치면 왜 이렇게 판단했는지와 코드 근거가 나온다
// newer: 초안을 쓴 뒤에 온 메시지 수
function draftBar(d, newer) {
  return fold(`draft:${d.id}`, `draft-bar ${d.status === 'escalated' ? 'escalated' : ''}`, [
    statusBadge(d),
    sendTimer(d),
    newer ? badge('warning', `초안 뒤 새 메시지 ${newer}개`, '이 초안은 새 메시지를 보기 전에 쓰였습니다') : '',
    el('span', { className: 'why', textContent: d.hold_reason ?? d.reason })],
    el('div', { className: 'meta' },
      badge('neutral', d.category),
      badge(d.risk >= Number(state.settings.escalateRisk) ? 'danger' : 'neutral', `위험 ${d.risk}`),
      badge('neutral', `확신 ${Math.round(d.confidence * 100)}%`),
      el('span', { textContent: d.reason })),
    // 자동 모드인데 왜 대기 중인지
    d.hold_reason ? el('div', { className: 'hold' }, el('b', { textContent: d.status === 'escalated' ? '직접 확인 이유' : '자동 전송 안 함' }), d.hold_reason) : '',
    d.code_facts ? codeEvidence(d) : '');
}

// 초안에 들어간 코드 확인 결과. 보내기 전에 근거(파일:줄)와 기준 브랜치를 볼 수 있게 접어 둔다
function codeEvidence(d) {
  const facts = JSON.parse(d.code_facts), unknowns = JSON.parse(d.code_unknowns ?? '[]'), heads = JSON.parse(d.code_heads ?? '[]');
  const base = (p) => p.split(/[\\/]/).filter(Boolean).pop();
  const cited = heads.filter((h) => facts.some((f) => f.folder === h.dir));
  const where = cited.map((h) => `${base(h.dir)} ${h.branch ?? '(분리된 HEAD)'}@${h.commit?.slice(0, 7) ?? '?'}`).join(', ');
  const bad = facts.filter((f) => !f.verified).length;
  return fold(`code:${d.id}`, 'codeev', [`코드 근거 ${facts.length}개${bad ? ` · 확인 안 됨 ${bad}` : ''}${where ? ` · ${where}` : ''}`],
    el('ul', {}, ...facts.map((f) => el('li', {}, f.claim, f.verified ? ' ✓' : el('span', { className: 'no', textContent: ' ? 근거 확인 안 됨' }),
      ...f.evidence.map((e) => el('span', { className: 'ev', textContent: `${base(f.folder)}/${e.path}:${e.start === e.end ? e.start : `${e.start}-${e.end}`}` }))))),
    unknowns.length ? el('div', { style: 'margin-top:var(--space-8)' }, el('b', { textContent: '확인 못 한 것: ' }), unknowns.join(' · ')) : '');
}

// 남은 시간 표시. 1초마다 tick()이 data-due를 보고 글자를 갱신한다
const timerBadge = (due, label, doneText) => {
  const t = el('span', { className: 'badge strong timer' });
  Object.assign(t.dataset, { due, label, done: doneText });
  tick([t]);
  return t;
};
function judgeTimer(key) {
  const working = isBusy('summarizing', key) ? '요약 중…' : isBusy('drafting', key) ? '초안 쓰는 중…' : isBusy('running', key) ? '판단 중…' : '';
  if (working) return el('span', { className: 'badge strong timer' }, spinner(), working);
  const due = state.timers?.judge[key];
  return due ? timerBadge(due, '판단까지', '판단 중…') : '';
}
function tick(timers = document.querySelectorAll('.timer[data-due]')) {
  for (const t of timers) {
    const left = Math.max(0, Number(t.dataset.due) - Date.now());
    const s = Math.ceil(left / 1000);
    t.textContent = left > 0 ? `${t.dataset.label} ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : t.dataset.done;
  }
}
setInterval(() => tick(), 1000);

// 처리 필요 탭의 한 줄. 여기서는 보내지 않고, 눌러서 대화를 보고 보낸다
function inboxRow(d) {
  return el('div', { className: `item watch new ${d.key === selected ? 'selected' : ''}`, onclick: () => select(d.key) },
    el('div', { className: 'top' }, el('div', { className: 'name', textContent: titleOf(d.key) }), el('span', { className: 'when', textContent: shortTime(d.basis_ts) })),
    el('div', { className: 'last', textContent: d.draft_text || d.reason }),
    el('div', { className: 'info' }, statusBadge(d), sendTimer(d), el('span', { textContent: state.watches.find((w) => w.key === d.key)?.channel_name ?? '' })));
}
