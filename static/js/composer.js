// 리액션: 달린 것은 칩(누르면 내 것 달기·떼기), 마우스를 올리면 빠른 리액션 고르기
const QUICK = [['+1', '👍'], ['white_check_mark', '✅'], ['eyes', '👀'], ['pray', '🙏'], ['joy', '😂'], ['tada', '🎉'], ['heart', '❤️']];
const EMOJI = { ...Object.fromEntries(QUICK), thumbsup: '👍', '-1': '👎', ok_hand: '👌', raised_hands: '🙌', clap: '👏', fire: '🔥', 100: '💯', smile: '😄',
  sweat_smile: '😅', thinking_face: '🤔', heavy_check_mark: '✔️', x: '❌', bow: '🙇', muscle: '💪', rocket: '🚀', sob: '😭', ok: '🆗', heart_eyes: '😍' };
const emojiOf = (name) => { const base = name.split('::')[0]; return EMOJI[base] ?? `:${base}:`; };
const canReact = () => state.scopes?.includes('reactions:write');
async function toggleReaction(key, m, name, on) {
  try { await api.react(key, m.ts, name, on); } catch (err) { return toast(errText(err), 'err'); }
  // 리액션 이벤트는 구독하지 않아서 다시 읽지 않고 화면의 메시지를 바로 고친다 (이전 페이지 메시지도 같은 방법)
  const list = (m.reactions ??= []);
  const r = list.find((x) => x.name === name);
  if (on && !r) list.push({ name, count: 1, mine: true });
  else if (on && !r.mine) Object.assign(r, { count: r.count + 1, mine: true });
  else if (!on && r?.mine) Object.assign(r, { count: r.count - 1, mine: false });
  m.reactions = list.filter((x) => x.count > 0);
  renderDetail();
}
// 달린 리액션 줄과, 마우스를 올리면 말풍선 모서리에 뜨는 고르기. 고르기는 자리를 차지하지 않는다
function reactions(key, m) {
  const ok = canReact();
  const chips = (m.reactions ?? []).map((r) => el('button', {
    className: `react ${r.mine ? 'mine' : ''}`, textContent: `${emojiOf(r.name)} ${r.count}`, disabled: !ok,
    title: ok ? `:${r.name}: ${r.mine ? '떼기' : '달기'}` : `:${r.name}:`, onclick: () => toggleReaction(key, m, r.name, !r.mine),
  }));
  return [
    chips.length ? el('div', { className: 'reacts' }, ...chips) : '',
    ok ? el('div', { className: 'react-pick' }, ...QUICK.map(([name, e]) => el('button', { textContent: e, title: `:${name}:`, onclick: () => toggleReaction(key, m, name, true) }))) : '',
  ];
}

// 답장 칸은 하나다. 열린 초안이 있으면 미리 채워 두고, 고쳐 보내거나 지우고 직접 쓴다
// Enter로 보내기, Shift+Enter는 줄바꿈. 이미지 붙여넣기·파일 끌어다 놓기·📎로 첨부
// 내가 손댄 글만 여기에 둔다 { text, draftId }. draftId: 고치기 시작한 초안 (처음부터 직접 썼으면 null)
const typing = {};
const sending = new Set(); // 보내는 중인 대화. 화면을 다시 그려도 두 번 눌리지 않게 한다
// 손대기 시작하면 예약된 자동 전송을 멈춘다. 고치는 사이 원문이 나가지 않게
const holdDraft = (key) => { const d = openDraftOf(key); if (d?.status === 'scheduled') api.holdDraft(d.id).catch((err) => toast(errText(err), 'err')); };
const attached = {}; // 대화별 첨부 { name, size, path?, file?, preview? }. 화면을 다시 그려도 남는다
const canAttach = () => state.scopes?.includes('files:write');
const NO_FILES = '파일 첨부 권한(files:write)이 없습니다. Slack 연결 가이드에서 매니페스트를 다시 만들어 앱에 반영하고 재설치하세요';
const sizeText = (n) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))}KB` : `${(n / 1024 / 1024).toFixed(1)}MB`);
// 끌어다 놓거나 고른 파일은 경로로, 붙여넣은 이미지처럼 경로가 없으면 보낼 때 내용을 읽는다
const fileItem = (f) => {
  const p = api.pathForFile(f);
  return { name: f.name || 'image.png', size: f.size, ...(p ? { path: p } : { file: f }), ...(f.type.startsWith('image/') ? { preview: URL.createObjectURL(f) } : {}) };
};
function addAttachments(key, items) {
  if (!items.length) return;
  if (!canAttach()) return toast(NO_FILES, 'err');
  attached[key] = [...(attached[key] ?? []), ...items];
  holdDraft(key);
  renderAttachments(key);
}
function dropAttachments(key, items = attached[key] ?? []) {
  for (const a of items) if (a.preview) URL.revokeObjectURL(a.preview);
  attached[key] = (attached[key] ?? []).filter((a) => !items.includes(a));
  renderAttachments(key);
}
function renderAttachments(key) {
  const box = $('detail').dataset.key === key && document.querySelector('#detail .attachments');
  if (!box) return;
  keepBottom(() => box.replaceChildren(...(attached[key] ?? []).map((a) => el('span', { className: 'attach', title: a.path ?? a.name },
    a.preview ? el('img', { src: a.preview }) : '📄', el('span', { className: 'n', textContent: a.name }), el('span', { className: 'hint', textContent: sizeText(a.size) }),
    el('button', { className: 'x', textContent: '✕', title: '빼기', onclick: () => dropAttachments(key, [a]) })))));
}
// 대화 카드 어디에 놓아도 첨부된다
function acceptDrops(card, key) {
  const has = (e) => [...e.dataTransfer.types].includes('Files');
  card.ondragover = (e) => { if (!has(e)) return; e.preventDefault(); card.classList.add('dropping'); };
  card.ondragleave = (e) => { if (!card.contains(e.relatedTarget)) card.classList.remove('dropping'); };
  card.ondrop = (e) => {
    if (!has(e)) return;
    e.preventDefault();
    card.classList.remove('dropping');
    addAttachments(key, [...e.dataTransfer.files].map(fileItem));
  };
}
// 입력칸이 여러 줄로 늘거나 첨부 줄이 생기면 대화 영역이 줄어든다. 맨 아래를 보고 있었으면 맨 아래를 유지한다
function keepBottom(fn) {
  const tl = document.querySelector('#detail .timeline');
  const stick = tl && tl.scrollHeight - tl.scrollTop - tl.clientHeight < 40;
  fn();
  if (stick) tl.scrollTop = tl.scrollHeight;
}
async function sendReply(key, d) {
  const mine = typing[key];
  const text = (mine?.text ?? d?.draft_text ?? '').trim();
  const items = [...(attached[key] ?? [])];
  if (sending.has(key) || (!text && !items.length)) return;
  const hadFocus = document.activeElement === document.querySelector('#detail .composer textarea');
  sending.add(key);
  busy(1);
  void renderDetail();
  try {
    // 초안을 그대로·고쳐서 보내면 초안을 보낸 것으로 남긴다. 첨부가 있거나 처음부터 직접 쓴 글은 일반 답장이고, 열린 초안은 무효가 된다
    if (d && !items.length && (!mine || mine.draftId === d.id)) await api.sendDraft(d.id, text);
    else {
      const files = await Promise.all(items.map(async (a) => (a.path ? { name: a.name, path: a.path } : { name: a.name, data: new Uint8Array(await a.file.arrayBuffer()) })));
      await api.reply(key, text, files);
    }
    delete typing[key];
    dropAttachments(key, items);
    toast('보냈습니다');
  } catch (err) { toast(errText(err), 'err'); }
  finally { sending.delete(key); busy(-1); }
  await refresh();
  if (selected !== key) return;
  await renderDetail();
  if (hadFocus) document.querySelector('#detail .composer textarea')?.focus();
}
// 답장 칸은 대화를 열 때 한 번만 만든다. 다시 그릴 때 입력칸을 새로 만들면 한글 조합이 끊겨 자모가 갈라지므로,
// 그 뒤로는 update()가 입력칸은 그대로 두고 둘레(초안 정보, 버튼)만 바꾼다
function composer(key) {
  let d; // 지금 화면에 보이는 초안
  const ta = el('textarea', { rows: 1, placeholder: '답장 쓰기' });
  const grow = () => keepBottom(() => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight + 2}px`; });
  // 내가 쓰던 글이 있으면 새 초안이 와도 덮어쓰지 않고, 바꿀지 고르게 한다. 초안을 다 지웠을 때 되돌리는 버튼도 된다
  const swap = el('button', { className: 'btn ghost', textContent: 'AI 초안 넣기', onclick: () => { delete typing[key]; renderDetail(); } });
  const syncSwap = () => { swap.hidden = !(d?.draft_text && typing[key] && typing[key].draftId !== d.id); };
  ta.oninput = () => {
    const base = typing[key] ? typing[key].draftId : d?.id ?? null;
    typing[key] = { text: ta.value, draftId: ta.value || !d?.draft_text ? base : null };
    holdDraft(key);
    syncSwap();
    grow();
  };
  // 한글 조합 중 Enter는 글자 확정이라 보내지 않는다
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); sendReply(key, d); } };
  // 붙여넣기 이벤트에는 Finder에서 여러 개 복사한 파일 중 첫 파일만 와서, 경로 목록은 OS 클립보드에서 다시 읽는다
  ta.onpaste = (e) => {
    const data = e.clipboardData;
    if (![...data.types].includes('Files')) return;
    e.preventDefault();
    const first = [...data.files].map(fileItem);
    api.clipboardFiles().then((list) => addAttachments(key, list.length ? (first.forEach((a) => a.preview && URL.revokeObjectURL(a.preview)), list) : first));
  };
  const picker = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => { addAttachments(key, [...picker.files].map(fileItem)); picker.value = ''; } });
  const clip = el('button', { className: 'tool', textContent: '📎', title: canAttach() ? '파일 첨부' : NO_FILES, disabled: !canAttach(), onclick: () => picker.click() });
  const emoji = state.emojiPanel ? el('button', { className: 'tool', textContent: '😀', title: '이모지 (:smile: 처럼 써도 Slack이 바꿔 줍니다)',
    onclick: () => { ta.focus(); api.showEmojiPanel(); } }) : '';
  const info = el('div', { className: 'draft-info' });
  const actions = el('div', { className: 'actions' });
  const update = (messages) => {
    d = openDraftOf(key);
    const wait = sending.has(key);
    const text = typing[key]?.text ?? d?.draft_text ?? '';
    // 같은 값을 다시 넣어도 조합과 커서가 풀릴 수 있어 달라졌을 때만 넣는다
    if (ta.value !== text) { ta.value = text; requestAnimationFrame(grow); }
    if (ta.disabled !== wait) ta.disabled = wait;
    swap.title = d?.draft_text ?? '';
    syncSwap();
    const newer = d ? messages.filter((m) => Number(m.ts) > Number(d.basis_ts)).length : 0;
    info.replaceChildren(...(d ? [draftBar(d, newer)] : []));
    const draftActions = isBusy('drafting', key)
      ? [loadingButton('초안 쓰는 중…', 'btn ghost')]
      : d ? [
          el('button', { className: 'btn ghost', textContent: '무시', title: '이 초안을 보내지 않고 닫습니다', onclick: (e) => act(e.currentTarget, '처리 중…', async () => {
            const { id } = d; // 처리하는 사이 d는 새 초안으로 바뀔 수 있다
            await api.ignoreDraft(id);
            if (typing[key]?.draftId === id) delete typing[key];
            void renderDetail();
          }) }),
          el('button', { className: 'btn ghost', textContent: '코드 보고 다시 쓰기', title: 'AI 설정의 내 프로젝트 폴더에서 코드를 읽고 초안을 다시 씁니다 (1~3분)',
            onclick: (e) => act(e.currentTarget, '코드 읽는 중… (1~3분)', async () => { await api.requestDraft(key, '', true); toast('코드를 보고 초안을 다시 썼습니다'); }) }),
        ]
      : [el('button', { className: 'btn ghost', textContent: 'AI 초안 쓰기', title: '내 말투로 답장 초안을 씁니다 (20~40초)',
          onclick: (e) => act(e.currentTarget, '초안 쓰는 중… (20~40초)', async () => { await api.requestDraft(key, draftHint(key)); toast('초안을 썼습니다. 확인하고 보내세요'); }) })];
    actions.replaceChildren(...draftActions, swap, el('span', { className: 'hint', textContent: 'Enter 보내기 · Shift+Enter 줄바꿈' }),
      wait ? loadingButton('보내는 중…', 'btn primary') : el('button', { className: 'btn primary', textContent: '보내기', onclick: () => sendReply(key, d) }));
  };
  requestAnimationFrame(() => { grow(); renderAttachments(key); });
  return Object.assign(el('div', { className: 'composer' }, picker, info, el('div', { className: 'attachments' }),
    el('div', { className: 'input' }, ta, el('div', { className: 'tools' }, clip, emoji)), actions), { update });
}
