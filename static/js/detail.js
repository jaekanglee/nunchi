// 요약이 말한 다음 할 일. 초안을 요청할 때 함께 넘긴다. 요약 뒤 새 메시지가 왔으면 지난 판단이라 쓰지 않는다
const draftHint = (key) => {
  const sum = convCache.key === key ? convCache.conv?.summary : null;
  return sum?.waiting_on_me && state.watches.find((w) => w.key === key)?.summary_state === 'fresh' ? sum.next_action || sum.waiting_reason || '' : '';
};
// 제목 아래 요약 한 줄. 펼치면 할 일과 요점이 나온다
function renderSummary(key, sum) {
  const outdated = state.watches.find((w) => w.key === key)?.summary_state === 'outdated';
  const run = isBusy('summarizing', key) ? loadingButton('요약 중…')
    : el('button', { className: 'btn', textContent: sum ? '다시 요약' : '요약하기', title: '20~40초 걸립니다', onclick: (e) => act(e.currentTarget, '요약 중…', () => api.summarize(key)) });
  $('summarize').replaceChildren(run);
  if (!sum) return $('detailSummary').replaceChildren();
  const list = (title, items) => (items.length ? el('div', {}, el('b', { textContent: title }), el('ul', {}, ...items.map((p) => el('li', {}, ...p.map(partNode))))) : '');
  $('detailSummary').replaceChildren(fold('summary', 'summary', [
    outdated ? badge('warning', '요약 지남', '요약 뒤 새 메시지가 왔습니다') : sum.waiting_on_me ? badge('danger', '내 답 대기', sum.waiting_reason ?? '') : '',
    el('span', { className: 'headline' }, ...sum.headline_parts.map(partNode))],
    el('div', { className: 'body' },
      sum.waiting_on_me && sum.next_action ? el('div', {}, el('b', { textContent: outdated ? '다음 할 일 (요약 시점)' : '다음 할 일' }), el('p', { textContent: sum.next_action })) : '',
      list('요점', sum.point_parts),
      list('내 할 일', sum.todo_parts),
      el('div', { className: 'hint', textContent: `${fullTime(sum.basis_ts)} 메시지까지 요약` }))));
}

// 대화별 모델·effort: "기본값"이면 null로 저장해서 전역 설정을 따른다
function renderDetailLlm() {
  const w = state.watches.find((x) => x.key === selected);
  if (!w) return (renderMore(), $('detailLlm').replaceChildren());
  const model = el('select'), effort = el('select');
  options(model, ['', ...state.models], { '': `기본 (${modelLabel(state.settings.model)})`, ...modelLabels() }, w.model ?? '');
  options(effort, ['', ...state.efforts], { '': '기본' }, w.effort ?? '');
  const save = () => api.setWatchLlm(w.key, model.value || null, effort.value || null);
  model.onchange = save; effort.onchange = save;
  renderMore();
  $('detailLlm').replaceChildren(el('label', { className: 'ctl' }, '모델', model), el('label', { className: 'ctl' }, 'effort', effort));
}

// 초안·요약에 함께 넣을 코멘트. 채널 코멘트는 그 채널의 모든 스레드에, 대화 코멘트는 이 대화에만 쓴다.
// 입력 중에 화면을 다시 그리면 쓰던 글이 날아가서, 칸에 포커스가 있으면 그리지 않는다
function renderDetailNotes() {
  if (document.activeElement?.closest('#watchNote, #channelNote')) return;
  const w = state.watches.find((x) => x.key === selected);
  if (!w) return;
  const field = (value, placeholder, save) => {
    const input = el('input', { className: 'note-input', value: value ?? '', placeholder, title: '초안과 요약을 만들 때 AI가 함께 읽습니다', maxLength: 300 });
    const commit = async () => {
      if (input.value.trim() === (value ?? '')) return;
      try { await save(input.value.trim() || null); toast(input.value.trim() ? '코멘트를 저장했습니다. 다음 초안·요약부터 반영합니다' : '코멘트를 지웠습니다'); }
      catch (err) { toast(errText(err), 'err'); }
    };
    input.onchange = commit;
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) input.blur(); };
    return input;
  };
  $('watchNote').replaceChildren(field(w.note, '이 대화에 남길 코멘트 (예: 일정은 확답하지 말 것)', (v) => api.setWatchNote(w.key, v)));
  // DM에는 채널 코멘트가 없다
  $('channelScope').hidden = w.root_ts === null;
  if (w.root_ts === null) return;
  $('channelScopeTitle').textContent = `${w.channel_name ?? '이 채널'}의 모든 대화에 적용`;
  $('channelNote').replaceChildren(field(state.channelNotes?.[w.channel], '채널 전체에 남길 코멘트 (예: 존댓말로 짧게)', (v) => api.setChannelNote(w.channel, v)));
}

// 모델·코멘트는 가끔 바꾸는 설정이라 ⋯ 안에 둔다. 코멘트가 있으면 버튼에 표시한다
function renderMore() {
  const w = state.watches.find((x) => x.key === selected);
  $('detailTools').hidden = !w;
  const noted = w && (w.note || (w.root_ts !== null && state.channelNotes?.[w.channel]));
  $('moreToggle').textContent = noted ? '코멘트 있음 ⋯' : '⋯';
}
function showMore(on) {
  $('detailMore').hidden = !on;
  $('moreToggle').setAttribute('aria-expanded', on);
}
$('moreToggle').onclick = () => showMore($('detailMore').hidden);
$('openInSlack').onclick = () => api.openSlack(selected);

function select(key) {
  // 새 대화를 읽는 동안 앞 대화의 입력칸이 남아 있으면 엉뚱한 곳에 보낼 수 있어 비운다
  if (key !== selected) {
    showMore(false);
    $('detailSummary').replaceChildren();
    $('summarize').replaceChildren();
    $('detail').className = 'card empty';
    $('detail').replaceChildren('불러오는 중…');
  }
  selected = key;
  const w = state.watches.find((x) => x.key === key);
  if (w && watchTab !== 'inbox' && tabOf(w) !== watchTab) watchTab = tabOf(w); // 다른 탭 대화를 열면 그 탭으로 (기억은 직접 고를 때만)
  renderWatches();
  renderDetailLlm();
  document.activeElement?.closest('#watchNote, #channelNote') && document.activeElement.blur(); // 다른 대화로 바꾸면 포커스와 상관없이 새로 그린다
  renderDetailNotes();
  renderDetail(true);
}
