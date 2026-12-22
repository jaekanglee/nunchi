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
// 이 메시지가 나를 불렀는지 (트레이거 강조용): 나·내 그룹·전체 멘션
const isTrigger = (m, me) => { const ms = m.mentions ?? []; return ms.includes(me) || ms.some((x) => myGroups().includes(x) || x.startsWith('!')); };
// 메시지 말풍선 하나. trigger면 "이 메시지에서 불림" 배지를 붙인다 (스레드 댓글 레일에서만)
function msgNode(key, m, me, sentTs, trigger = false) {
  const mine = m.user === me;
  return el('div', { className: `msg ${mine ? 'mine' : ''} ${trigger ? 'trigger' : ''}` },
    el('div', { className: 'who' },
      el('b', { textContent: mine ? '나' : m.name }),
      trigger ? badge('danger', '이 메시지에서 불림') : '',
      `${sentTs.has(m.ts) ? '눈치가 보냄 · ' : ''}${time(m.ts)}`),
    el('div', { className: 'text md' }, ...m.blocks.map(blockNode)),
    reactionRow(key, m));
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
    catch (err) { if (key === selected) { $('detail').className = 'card empty'; $('detail').replaceChildren(String(err.message ?? err)); } return; }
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
  const sentTs = new Set(drafts.map((d) => d.sent_ts).filter(Boolean));
  const draftNode = (d) => OPEN.includes(d.status) ? draftCard(d)
    : el('div', { className: 'event' }, `🤖 ${STATUS[d.status]} · ${d.category} · 위험 ${d.risk} — ${d.reason}`,
      d.draft_text ? el('div', { className: 'md' }, el('div', { textContent: '초안:' }), ...d.blocks.map(blockNode)) : '');
  // 본문+댓글 구조: 채널 스레드·DM 스레드는 본문 카드 + 댓글 레일, DM 메인 흐름은 댓글 레일만으로 그린다
  const threadRoot = messages.find((m) => m.is_root);
  const watchOfConv = state.watches.find((w) => w.key === key);
  const isDmConv = tabOf(watchOfConv ?? {}) === 'dm' || watchOfConv?.root_ts == null;
  const isThread = !!threadRoot;
  const showRail = isThread || isDmConv;
  let plainItems = null;
  let rootCard = null;
  let railNodes = null;
  let replyTotal = 0;
  if (isThread) {
    const replies = messages.filter((m) => !m.is_root);
    replyTotal = threadRoot.reply_count ?? replies.length;
    rootCard = el('div', { className: 'thread-root' },
      el('div', { className: 'who' },
        el('b', { textContent: threadRoot.user === conv.me ? '나' : threadRoot.name }),
        badge('strong', '본문'),
        `${sentTs.has(threadRoot.ts) ? '눈치가 보냄 · ' : ''}${time(threadRoot.ts)}`),
      el('div', { className: 'text md' }, ...threadRoot.blocks.map(blockNode)),
      reactionRow(key, threadRoot));
    // 초안은 basis_ts(그 초안이 본 마지막 메시지) 바로 뒤에 앵커링한다
    const ordered = replies.map((m) => ({ basis: Number(m.ts), node: msgNode(key, m, conv.me, sentTs, isTrigger(m, conv.me)) }));
    const sortedDrafts = [...drafts].sort((a, b) => Number(a.basis_ts) - Number(b.basis_ts) || a.created_at - b.created_at);
    for (const d of sortedDrafts) {
      const basis = Number(d.basis_ts);
      const afterCount = replies.filter((m) => Number(m.ts) > basis).length;
      const open = OPEN.includes(d.status);
      const at = ordered.findIndex((e) => e.basis > basis);
      const insertAt = at === -1 ? ordered.length : at;
      const nodes = open
        ? [el('div', { className: `basis-line ${afterCount ? 'stale' : ''}`, textContent: `초안이 이 메시지까지 보고 쓰였습니다${afterCount ? ` · 이후 새 댓글 ${afterCount}개` : ''}` }), draftNode(d)]
        : [draftNode(d)];
      ordered.splice(insertAt, 0, ...nodes.map((node) => ({ basis, node })));
    }
    railNodes = ordered.map((e) => e.node);
  } else if (showRail) {
    // DM 메인 흐름: 본문 카드 없이 모든 메시지를 댓글 레일에 순서대로 (초안은 시간순으로 끼운다)
    const dmItems = [
      ...messages.map((m) => ({ t: Number(m.ts) * 1000, node: msgNode(key, m, conv.me, sentTs, isTrigger(m, conv.me)) })),
      ...drafts.map((d) => ({ t: d.created_at, node: draftNode(d) })),
    ].sort((a, b) => a.t - b.t);
    railNodes = dmItems.map((i) => i.node);
  } else {
    plainItems = [
      ...messages.map((m) => ({ t: Number(m.ts) * 1000, node: msgNode(key, m, conv.me, sentTs) })),
      ...drafts.map((d) => ({ t: d.created_at, node: draftNode(d) })),
    ].sort((a, b) => a.t - b.t);
  }
  // 다시 그릴 때 스크롤 위치 유지: 맨 아래를 보고 있었으면 새 메시지를 따라가고, 위를 읽고 있었으면 그대로
  const prevTl = document.querySelector('#detail .timeline');
  const prevSide = document.querySelector('#detail .side');
  // 다시 그려도 쓰던 답장(내용·커서·포커스)은 그대로
  const prevBox = document.querySelector('#detail .composer textarea');
  if (prevBox && $('detail').dataset.key) typing[$('detail').dataset.key] = prevBox.value;
  const hadFocus = prevBox && document.activeElement === prevBox ? [prevBox.selectionStart, prevBox.selectionEnd] : null;
  const sameConv = $('detail').dataset.key === selected;
  const atBottom = !prevTl || prevTl.scrollHeight - prevTl.scrollTop - prevTl.clientHeight < 40;
  // 화면에서 떼어 낸 요소의 scrollTop은 0이라서 바꾸기 전에 읽어 둔다
  const prevTop = prevTl?.scrollTop ?? 0;
  const prevSideTop = prevSide?.scrollTop ?? 0;
  const more = before === null ? (older.before === null ? el('div', { className: 'hint older', textContent: '대화의 처음입니다' }) : '')
    : el('button', { className: 'btn older', textContent: older.loading ? '불러오는 중…' : '이전 대화 더 보기', disabled: older.loading, onclick: () => loadOlder(key, before) });
  const tl = showRail
    ? el('div', { className: 'timeline' },
        ...(isThread ? [rootCard, el('div', { className: 'thread-replies-label', textContent: `💬 스레드 댓글 ${replyTotal}개` })]
          : [el('div', { className: 'thread-replies-label', textContent: '💬 메인 메시지' })]),
        el('div', { className: 'thread-rail' }, more, ...railNodes))
    : el('div', { className: 'timeline' }, more, ...plainItems.map((i) => i.node));
  tl.onscroll = () => { if (tl.scrollTop < 40 && before) loadOlder(key, before); };
  const side = el('div', { className: 'side' }, summaryCard(selected, conv.summary));
  $('detail').className = '';
  $('detail').dataset.key = selected;
  const divider = el('div', { className: 'divider', title: '드래그해서 폭 조절 · 더블클릭하면 기본값' });
  const box = composer(selected);
  const card = el('div', { className: 'card tl-card' }, tl, box);
  acceptDrops(card, selected);
  // 떠 있는 창은 요약 패널 없이 대화 카드만
  $('detail').replaceChildren(FLOAT ? el('div', { className: 'detail-body' }, card) : el('div', { className: 'detail-body' }, card, divider, side));
  if (sameConv && hadFocus) { const ta = box.querySelector('textarea'); ta.focus(); ta.setSelectionRange(...hadFocus); }
  if (!FLOAT) makeResizer(divider, '--sum-w', 340, 260, (x) => divider.parentElement.getBoundingClientRect().right - x - 6, () => divider.parentElement.clientWidth - 320);
  tl.scrollTop = keepFromBottom !== null ? tl.scrollHeight - keepFromBottom : sameConv && !atBottom ? prevTop : tl.scrollHeight;
  keepFromBottom = null;
  if (sameConv && prevSide) side.scrollTop = prevSideTop;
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
