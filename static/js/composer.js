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
function reactionRow(key, m) {
  const ok = canReact();
  const chips = (m.reactions ?? []).map((r) => el('button', {
    className: `react ${r.mine ? 'mine' : ''}`, textContent: `${emojiOf(r.name)} ${r.count}`, disabled: !ok,
    title: ok ? `:${r.name}: ${r.mine ? '떼기' : '달기'}` : `:${r.name}:`, onclick: () => toggleReaction(key, m, r.name, !r.mine),
  }));
  if (!ok) return chips.length ? el('div', { className: 'reacts' }, ...chips) : '';
  const pick = el('span', { className: 'react-pick', hidden: true }, ...QUICK.map(([name, e]) => el('button', { textContent: e, title: `:${name}:`,
    onclick: () => { pick.hidden = true; toggleReaction(key, m, name, true); } })));
  const add = el('button', { className: 'react react-add', textContent: '☺＋', title: '리액션 달기',
    onclick: () => { pick.hidden = !pick.hidden; add.classList.toggle('open', !pick.hidden); } });
  return el('div', { className: 'reacts' }, ...chips, add, pick);
}

// 직접 답장: Enter로 보내기, Shift+Enter는 줄바꿈. 이미지 붙여넣기·파일 끌어다 놓기·📎로 첨부
const typing = {};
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
function composer(key) {
  const ta = el('textarea', { rows: 1, value: typing[key] ?? '', placeholder: '직접 답장 쓰기 (Enter 보내기 · Shift+Enter 줄바꿈 · 이미지 붙여넣기·파일 끌어다 놓기)' });
  const grow = () => keepBottom(() => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight + 2}px`; });
  const send = el('button', { className: 'btn primary', textContent: '보내기' });
  send.onclick = () => {
    const text = ta.value.trim();
    const items = [...(attached[key] ?? [])];
    if (!text && !items.length) return;
    act(send, '보내는 중…', async () => {
      const files = await Promise.all(items.map(async (a) => (a.path ? { name: a.name, path: a.path } : { name: a.name, data: new Uint8Array(await a.file.arrayBuffer()) })));
      await api.reply(key, text, files);
      // 보내는 사이 화면을 다시 그렸을 수 있어 지금 떠 있는 입력창을 비운다
      typing[key] = '';
      dropAttachments(key, items);
      const cur = $('detail').dataset.key === key && document.querySelector('#detail .composer textarea');
      if (cur) { cur.value = ''; cur.style.height = 'auto'; }
      toast('보냈습니다');
    });
  };
  ta.oninput = () => { typing[key] = ta.value; grow(); };
  // 한글 조합 중 Enter는 글자 확정이라 보내지 않는다
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send.click(); } };
  // 붙여넣기 이벤트에는 Finder에서 여러 개 복사한 파일 중 첫 파일만 와서, 경로 목록은 OS 클립보드에서 다시 읽는다
  ta.onpaste = (e) => {
    const d = e.clipboardData;
    if (![...d.types].includes('Files')) return;
    e.preventDefault();
    const first = [...d.files].map(fileItem);
    api.clipboardFiles().then((list) => addAttachments(key, list.length ? (first.forEach((a) => a.preview && URL.revokeObjectURL(a.preview)), list) : first));
  };
  const picker = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => { addAttachments(key, [...picker.files].map(fileItem)); picker.value = ''; } });
  const clip = el('button', { className: 'tool', textContent: '📎', title: canAttach() ? '파일 첨부' : NO_FILES, disabled: !canAttach(), onclick: () => picker.click() });
  const emoji = state.emojiPanel ? el('button', { className: 'tool', textContent: '😀', title: '이모지 (:smile: 처럼 써도 Slack이 바꿔 줍니다)',
    onclick: () => { ta.focus(); api.showEmojiPanel(); } }) : '';
  requestAnimationFrame(() => { grow(); renderAttachments(key); });
  return el('div', { className: 'composer-wrap' }, el('div', { className: 'attachments' }), el('div', { className: 'composer' }, picker, el('div', { className: 'input' }, ta, el('div', { className: 'tools' }, clip, emoji)), send));
}
