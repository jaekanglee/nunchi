// 열린 대화를 Slack에서 다시 읽는 건 그 대화가 바뀌었을 때만. state:changed는 다른 대화·타이머 때문에도 자주 온다
let convCache = { key: null, sig: '', conv: null, readTs: null };
// 화면에 띄운 메시지까지 읽음으로 남긴다. 창을 보고 있지 않으면 다시 볼 때(focus) 남긴다
function markSeen() {
  const { key, readTs } = convCache;
  if (key && key === selected && readTs && document.hasFocus()) api.markSeen(key, readTs).catch((err) => console.warn('읽음 표시 실패', err));
}
window.addEventListener('focus', markSeen);
// 위로 스크롤해서 더 불러온 이전 메시지·초안. before: 다음에 불러올 기준 (undefined = 아직 안 불러옴, null = 더 없음). 대화를 바꾸면 비운다
let older = { key: null, messages: [], drafts: [], before: undefined, loading: false };
let keepFromBottom = null; // 이전 메시지를 위에 붙인 뒤 보던 자리를 그대로 두기 위한 아래로부터의 거리
// 읽음 표시(seen_ts·unread)만 바뀐 건 다시 읽지 않는다
const convSig = (key) => JSON.stringify([{ ...state.watches.find((w) => w.key === key), seen_ts: undefined, unread: undefined }, state.openDrafts.filter((d) => d.key === key)]);

// 내가 속한 그룹 멘션 ID 목록 (트리거 판정용)
const myGroups = () => { const g = state.settings?.mentionGroups; return g && g !== 'none' ? g.split(',').filter(Boolean) : []; };
// 이 메시지가 나를 불렀는지 (트리거 강조용): 나·내 그룹·전체 멘션
const isTrigger = (m, me) => { const ms = m.mentions ?? []; return ms.includes(me) || ms.some((x) => myGroups().includes(x) || x.startsWith('!')); };
const GROUP_SEC = 300; // 같은 사람이 이 안에 이어 쓴 메시지는 이름을 다시 쓰지 않는다
// 메시지 하나. cont: 앞 메시지에 이어짐. 스레드 본문은 카드로 그린다
function msgNode(key, m, me, sentTs, cont) {
  const mine = m.user === me;
  const trigger = !m.is_root && isTrigger(m, me);
  return el('div', { className: `msg ${mine ? 'mine' : ''} ${m.is_root ? 'root' : ''} ${cont ? 'cont' : ''}` },
    cont && !trigger ? '' : el('div', { className: 'who' },
      el('b', { textContent: mine ? '나' : m.name }),
      el('span', { textContent: `${sentTs.has(m.ts) ? '눈치가 보냄 · ' : ''}${m.is_root ? fullTime(m.ts) : clock(m.ts)}`, title: time(m.ts) }),
      trigger ? badge('danger', '나를 부름') : ''),
    el('div', { className: 'text md', title: time(m.ts) }, ...m.blocks.map(blockNode)),
    ...reactions(key, m));
}
// 처리한 초안 기록. 대화를 밀어내지 않게 한 줄로 두고 누르면 펼친다
const draftEvent = (d) => fold(`event:${d.id}`, 'event', [`🤖 ${STATUS[d.status]} · ${d.category}`],
  el('div', { textContent: `위험 ${d.risk} · ${d.reason}` }),
  d.draft_text ? el('div', { className: 'md' }, ...d.blocks.map(blockNode)) : '');
// 메시지와 처리한 초안을 시간순으로 놓고 날짜선과 연속 메시지 묶음을 만든다. 열린 초안은 입력칸에 있다
function timelineNodes(key, messages, drafts, me) {
  const sentTs = new Set(drafts.map((d) => d.sent_ts).filter(Boolean));
  const items = [
    ...messages.filter((m) => !m.is_root).map((m) => ({ t: Number(m.ts) * 1000, m })),
    ...drafts.filter((d) => !OPEN.includes(d.status)).map((d) => ({ t: d.created_at, d })),
  ].sort((a, b) => a.t - b.t);
  const out = [];
  let day = '', prev = null;
  for (const { t, m, d } of items) {
    const today = new Date(t).toDateString();
    if (today !== day) { out.push(el('div', { className: 'line', textContent: dayText(t / 1000) })); day = today; prev = null; }
    if (d) { out.push(draftEvent(d)); prev = null; continue; }
    out.push(msgNode(key, m, me, sentTs, prev?.user === m.user && Number(m.ts) - Number(prev.ts) < GROUP_SEC && sentTs.has(m.ts) === sentTs.has(prev.ts)));
    prev = m;
  }
  const root = messages.find((m) => m.is_root);
  if (!root) return { root: [], items: out };
  return { root: [msgNode(key, root, me, sentTs, false), el('div', { className: 'line', textContent: `댓글 ${root.reply_count ?? messages.length - 1}개` })], items: out };
}

// Slack 메시지와 눈치 기록을 시간순으로 합친다. refetch: 바뀐 게 없어도 다시 읽는다 (대화를 눌렀을 때)
async function renderDetail(refetch = false) {
  if (!selected) return;
  const key = selected;
  $('detailTitle').textContent = titleOf(key);
  if (FLOAT) document.title = titleOf(key);
  const sig = convSig(key);
  let conv = !refetch && convCache.key === key && convCache.sig === sig ? convCache.conv : null;
  if (!conv) {
    const listTs = state.watches.find((w) => w.key === key)?.last_ts;
    try { conv = await api.getConversation(key); }
    catch (err) {
      if (key !== selected) return;
      // 이미 열어 둔 대화를 다시 읽다 실패한 것이면 쓰던 글이 사라지지 않게 화면을 그대로 둔다
      if ($('detail').dataset.key === key && document.querySelector('#detail .composer')) { if (refetch) toast(errText(err), 'err'); return; }
      $('detail').className = 'card empty';
      $('detail').replaceChildren(String(err.message ?? err));
      return;
    }
    if (key !== selected) return; // 읽는 사이 다른 대화를 골랐다
    // 마지막 메시지가 지워졌으면 목록의 last_ts가 더 뒤다. 둘 중 뒤쪽까지 읽은 것으로 본다
    const readTs = [listTs, conv.messages.at(-1)?.ts].filter(Boolean).sort((a, b) => Number(a) - Number(b)).at(-1) ?? null;
    convCache = { key, sig, conv, readTs };
    markSeen();
  }
  if (older.key !== key) older = { key, messages: [], drafts: [], before: undefined, loading: false };
  const shownTs = new Set(conv.messages.map((m) => m.ts));
  const shownDrafts = new Set(conv.drafts.map((d) => d.id));
  const messages = [...older.messages.filter((m) => !shownTs.has(m.ts)), ...conv.messages];
  const drafts = [...older.drafts.filter((d) => !shownDrafts.has(d.id)), ...conv.drafts];
  // 다음 기준: 불러온 적 없으면 지금 보이는 가장 오래된 메시지(스레드 본문 제외)
  const rootTs = state.watches.find((w) => w.key === key)?.root_ts;
  const before = older.before !== undefined ? older.before : conv.messages.find((m) => m.ts !== rootTs)?.ts ?? null;
  const nodes = timelineNodes(key, messages, drafts, conv.me);
  // 다시 그릴 때 스크롤 위치 유지: 맨 아래를 보고 있었으면 새 메시지를 따라가고, 위를 읽고 있었으면 그대로
  const prevTl = document.querySelector('#detail .timeline');
  const sameConv = $('detail').dataset.key === selected;
  const atBottom = !prevTl || prevTl.scrollHeight - prevTl.scrollTop - prevTl.clientHeight < 40;
  // 화면에서 떼어 낸 요소의 scrollTop은 0이라서 바꾸기 전에 읽어 둔다
  const prevTop = prevTl?.scrollTop ?? 0;
  const more = before === null ? (older.before === null ? el('div', { className: 'hint older', textContent: '대화의 처음입니다' }) : '')
    : el('button', { className: 'btn older', textContent: older.loading ? '불러오는 중…' : '이전 대화 더 보기', disabled: older.loading, onclick: () => loadOlder(key, before) });
  const tl = el('div', { className: 'timeline' }, ...nodes.root, more, ...nodes.items);
  tl.onscroll = () => { if (tl.scrollTop < 40 && before) loadOlder(key, before); };
  renderSummary(key, conv.summary);
  let box = sameConv && document.querySelector('#detail .composer');
  if (box) {
    box.update(conv.messages);
    prevTl.replaceWith(tl);
  } else {
    $('detail').className = 'card tl-card';
    $('detail').dataset.key = key;
    box = composer(key);
    box.update(conv.messages);
    acceptDrops($('detail'), key);
    $('detail').replaceChildren(tl, box);
  }
  tl.scrollTop = keepFromBottom !== null ? tl.scrollHeight - keepFromBottom : sameConv && !atBottom ? prevTop : tl.scrollHeight;
  keepFromBottom = null;
}

// 위로 스크롤하거나 버튼을 누르면 before 이전 한 페이지를 Slack에서 더 불러와 위에 붙인다
async function loadOlder(key, before) {
  if (older.key !== key || older.loading) return;
  older.loading = true;
  const btn = document.querySelector('#detail .older');
  if (btn) { btn.disabled = true; btn.textContent = '불러오는 중…'; }
  let page = null;
  try { page = await api.getOlder(key, before); } catch (err) { toast(errText(err), 'err'); }
  older.loading = false;
  if (older.key !== key || selected !== key) return; // 불러오는 사이 다른 대화를 골랐다
  if (page) {
    const known = new Set(older.drafts.map((d) => d.id));
    older.messages = [...page.messages, ...older.messages];
    older.drafts = [...page.drafts.filter((d) => !known.has(d.id)), ...older.drafts];
    older.before = page.before;
  }
  const tl = document.querySelector('#detail .timeline');
  if (tl) keepFromBottom = tl.scrollHeight - tl.scrollTop;
  await renderDetail();
}
