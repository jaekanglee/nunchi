let state = { openDrafts: [], watches: [] };
let selected = FLOAT;

// 채널 대화는 본문 첫 줄, DM은 AI가 붙인 주제. 직접 고정한 이름이 있으면 그것부터
const nameOf = (w) => w.pinned_name ?? (tabOf(w) === 'channel' ? w.root_line : null) ?? w.topic ?? w.title ?? w.key;
const titleOf = (key) => { const w = state.watches.find((x) => x.key === key); return w ? nameOf(w) : key; };

const statusBadge = (d) => badge(d.status === 'escalated' ? 'danger' : 'action', STATUS[d.status]);
const sendTimer = (d) => (d.status === 'scheduled' && state.timers?.send[d.id] ? timerBadge(state.timers.send[d.id], '자동 전송까지', '전송 중…') : '');
function draftCard(d) {
  const box = el('div', { className: `draft ${d.status === 'escalated' ? 'escalated' : ''}` });
  box.append(el('div', { className: 'meta' },
    statusBadge(d),
    sendTimer(d),
    badge('neutral', d.category),
    badge(d.risk >= Number(state.settings.escalateRisk) ? 'danger' : 'neutral', `위험 ${d.risk}`),
    badge('neutral', `확신 ${Math.round(d.confidence * 100)}%`),
    el('span', { textContent: d.reason })));
  // 자동 모드인데 왜 대기 중인지
  if (d.hold_reason) box.append(el('div', { className: 'hold' }, el('b', { textContent: d.status === 'escalated' ? '직접 확인 이유' : '자동 전송 안 함' }), d.hold_reason));
  if (d.code_facts) box.append(codeEvidence(d));
  const ta = el('textarea', { value: d.draft_text });
  const send = el('button', { className: 'btn primary', textContent: '보내기', onclick: () => act(send, '보내는 중…', () => api.sendDraft(d.id, ta.value)) });
  const ignore = el('button', { className: 'btn ghost', textContent: '무시', onclick: () => act(ignore, '처리 중…', () => api.ignoreDraft(d.id)) });
  // 설정한 프로젝트 폴더의 코드를 읽고 다시 쓴다. 다시 쓰는 동안은 로딩으로 보인다
  const recode = isBusy('drafting', d.key)
    ? loadingButton('초안 쓰는 중…', 'btn ghost')
    : el('button', { className: 'btn ghost', textContent: '🔎 코드 보고 다시 쓰기', title: 'AI 설정의 내 프로젝트 폴더에서 코드를 읽고 초안을 다시 씁니다 (1~3분)' });
  recode.style.marginRight = 'auto';
  recode.onclick = () => act(recode, '코드 읽는 중… (1~3분)', async () => {
    await api.requestDraft(d.key, '', true);
    toast('코드를 보고 초안을 다시 썼습니다');
  });
  box.append(ta, el('div', { className: 'actions' }, recode, ignore, send));
  return box;
}

// 초안에 들어간 코드 확인 결과. 보내기 전에 근거(파일:줄)와 기준 브랜치를 볼 수 있게 접어 둔다
function codeEvidence(d) {
  const facts = JSON.parse(d.code_facts), unknowns = JSON.parse(d.code_unknowns ?? '[]'), heads = JSON.parse(d.code_heads ?? '[]');
  const base = (p) => p.split(/[\\/]/).filter(Boolean).pop();
  const cited = heads.filter((h) => facts.some((f) => f.folder === h.dir));
  const where = cited.map((h) => `${base(h.dir)} ${h.branch ?? '(분리된 HEAD)'}@${h.commit?.slice(0, 7) ?? '?'}`).join(', ');
  const bad = facts.filter((f) => !f.verified).length;
  return el('details', { className: 'codeev' },
    el('summary', { textContent: `코드 근거 ${facts.length}개${bad ? ` · 확인 안 됨 ${bad}` : ''}${where ? ` · ${where}` : ''}` }),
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

function inboxRow(d) {
  const send = el('button', { className: 'btn primary', textContent: '보내기', title: '초안 그대로 보내기',
    onclick: (e) => { e.stopPropagation(); act(send, '보내는 중…', () => api.sendDraft(d.id, d.draft_text)); } });
  const ignore = el('button', { className: 'btn ghost', textContent: '무시',
    onclick: (e) => { e.stopPropagation(); act(ignore, '처리 중…', () => api.ignoreDraft(d.id)); } });
  return el('div', { className: `item irow ${d.status === 'escalated' ? 'escalated' : ''} ${d.key === selected ? 'selected' : ''}`, title: '눌러서 대화 열기 · 초안 수정', onclick: () => select(d.key) },
    statusBadge(d),
    sendTimer(d),
    el('span', { className: 't', textContent: titleOf(d.key) }),
    el('span', { className: 'p', textContent: d.draft_text }),
    ignore, send);
}
