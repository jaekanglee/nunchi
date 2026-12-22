// 요약 뒤에 새 메시지가 왔으면 지난 판단이라 흐리게
function waitingBadge(sum, outdated) {
  const text = `내 답 대기${sum.waiting_reason ? ` · ${sum.waiting_reason}` : ''}${outdated ? ' (요약 시점)' : ''}`;
  return badge(outdated ? 'neutral' : 'alert', text, outdated ? '요약 이후 새 메시지가 있습니다. 다시 요약하면 최신 상태로 바뀝니다' : '');
}

// "내 답 대기"면 할 일과 바로 할 수 있는 버튼을 보여준다
function nextStep(key, sum, outdated, resummarize) {
  const box = el('div', { className: 'todo-now' }, el('div', { className: 'hint', textContent: '👉 지금 내가 할 일' }));
  if (outdated) {
    box.append(el('div', { className: 'what', textContent: '요약 이후 새 메시지가 있어 지금도 내 차례인지 모릅니다. 다시 요약해서 확인하세요.' }),
      el('div', { className: 'row' }, resummarize('btn primary')));
    return box;
  }
  const msg = el('span', { className: 'hint' });
  const make = isBusy('drafting', key)
    ? loadingButton('초안 쓰는 중… (20~40초)', 'btn primary')
    : el('button', { className: 'btn primary', textContent: '✍️ 내 말투로 답장 초안 만들기' });
  make.onclick = () => act(make, '초안 쓰는 중… (20~40초)', async () => {
    await api.requestDraft(key, sum.next_action || sum.waiting_reason || '');
    toast('초안을 만들었습니다. "처리 필요"에서 확인 후 보내세요');
  });
  box.append(el('div', { className: 'what', textContent: sum.next_action || sum.waiting_reason || '상대가 내 답을 기다리고 있습니다.' }),
    el('div', { className: 'row' }, make, el('button', { className: 'btn', textContent: 'Slack에서 열기', onclick: () => api.openSlack(key) }), msg));
  return box;
}

function summaryCard(key, sum) {
  // 요약 버튼. 요약 중이면 어느 버튼이든 로딩으로 보인다
  const summarizeButton = (cls = 'btn') => {
    if (isBusy('summarizing', key)) return loadingButton('요약 중… (20~40초)', cls);
    const b = el('button', { className: cls, textContent: sum ? '다시 요약' : '✦ 요약하기' });
    b.onclick = () => act(b, '요약 중… (20~40초)', () => api.summarize(key));
    return b;
  };
  const btn = summarizeButton();
  if (!sum) return el('div', { className: 'card summary' }, el('div', { className: 'foot' }, el('span', { className: 'hint', textContent: '아직 요약하지 않았습니다' }), btn));
  const w = state.watches.find((x) => x.key === key);
  return el('div', { className: 'card summary' },
    el('div', { className: 'head' }, badge(...SUMMARY[w?.summary_state ?? 'fresh']),
      el('b', {}, ...sum.headline_parts.map(partNode)), sum.waiting_on_me ? waitingBadge(sum, w?.summary_state === 'outdated') : ''),
    sum.waiting_on_me ? nextStep(key, sum, w?.summary_state === 'outdated', summarizeButton) : '',
    el('ul', {}, ...sum.point_parts.map((p) => el('li', {}, ...p.map(partNode)))),
    sum.my_todos.length ? el('div', { className: 'todos' }, el('b', { textContent: '내 할 일' }), el('ul', {}, ...sum.todo_parts.map((t) => el('li', {}, ...t.map(partNode))))) : '',
    el('div', { className: 'foot' }, el('span', { className: 'hint', textContent: `${time(sum.basis_ts)} 메시지까지 요약` }), btn));
}

// 대화별 모델·effort: "기본값"이면 null로 저장해서 전역 설정을 따른다
function renderDetailLlm() {
  const w = state.watches.find((x) => x.key === selected);
  if (!w) return $('detailLlm').replaceChildren();
  const model = el('select'), effort = el('select');
  options(model, ['', ...state.models], { '': `기본 (${modelLabel(state.settings.model)})`, ...modelLabels() }, w.model ?? '');
  options(effort, ['', ...state.efforts], { '': '기본' }, w.effort ?? '');
  const save = () => api.setWatchLlm(w.key, model.value || null, effort.value || null);
  model.onchange = save; effort.onchange = save;
  $('detailLlm').replaceChildren(el('label', { className: 'ctl' }, '이 대화 모델', model), el('label', { className: 'ctl' }, 'effort', effort));
}

// 초안·요약에 함께 넣을 코멘트. 채널 코멘트는 그 채널의 모든 스레드에, 대화 코멘트는 이 대화에만 쓴다.
// 입력 중에 화면을 다시 그리면 쓰던 글이 날아가서, 칸에 포커스가 있으면 그리지 않는다
function renderDetailNotes() {
  if ($('detailNotes').contains(document.activeElement)) return;
  const w = state.watches.find((x) => x.key === selected);
  if (!w) return $('detailNotes').replaceChildren();
  const field = (label, value, placeholder, save) => {
    const input = el('input', { value: value ?? '', placeholder, maxLength: 300 });
    const commit = async () => {
      if (input.value.trim() === (value ?? '')) return;
      try { await save(input.value.trim() || null); toast(input.value.trim() ? '코멘트를 저장했습니다. 다음 초안·요약부터 반영합니다' : '코멘트를 지웠습니다'); }
      catch (err) { toast(errText(err), 'err'); }
    };
    input.onchange = commit;
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) input.blur(); };
    return el('label', { className: 'ctl' }, label, input);
  };
  const rows = [];
  if (w.root_ts !== null) {
    rows.push(field(`채널 코멘트${w.channel_name ? ` (${w.channel_name})` : ''}`, state.channelNotes?.[w.channel], '이 채널의 모든 스레드 초안·요약에 넣을 한 줄', (v) => api.setChannelNote(w.channel, v)));
  }
  rows.push(field('이 대화 코멘트', w.note, '이 대화의 초안·요약에 넣을 한 줄 (예: 일정은 확답하지 말 것)', (v) => api.setWatchNote(w.key, v)));
  $('detailNotes').replaceChildren(...rows);
}

function select(key) {
  selected = key;
  const w = state.watches.find((x) => x.key === key);
  if (w && tabOf(w) !== watchTab) watchTab = tabOf(w); // 다른 탭 대화를 열면 그 탭으로 (기억은 직접 고를 때만)
  renderWatches();
  if (state.openDrafts.length) $('inbox').replaceChildren(...state.openDrafts.map(inboxRow));
  renderDetailLlm();
  $('detailNotes').replaceChildren(); // 다른 대화로 바꾸면 포커스와 상관없이 새로 그린다
  renderDetailNotes();
  renderDetail(true);
}
