// 이름 고정: 우클릭 메뉴 → 행 안에서 바로 입력. Enter 저장(비우면 해제), Esc·바깥 클릭 취소
let renaming = null;
// 사이드바 탭: 1:1 DM(채널 ID D…)과 그룹 DM은 DM, 나머지는 채널. 이름이 아직 없는 대화는 채널에 둔다
const TABS = { channel: '채널', dm: 'DM', inbox: '처리 필요' };
const tabOf = (w) => (w?.channel?.startsWith('D') || w?.channel_name === '그룹 DM' ? 'dm' : 'channel');
let watchTab = 'channel';
try { if (localStorage.getItem('watchTab') === 'dm') watchTab = 'dm'; } catch {}
function setWatchTab(tab) {
  watchTab = tab;
  try { localStorage.setItem('watchTab', tab); } catch {}
  renderWatches();
}
// 선택한 채널 (채널 탭 전용). 비면 선택한 대화가 속한 채널을 쓴다
let selectedChannel = null;
try { selectedChannel = localStorage.getItem('selectedChannel'); } catch {}
function renderWatches() {
  $('watchTabs').replaceChildren(...Object.entries(TABS).map(([tab, label]) => {
    if (tab === 'inbox') {
      const n = state.openDrafts.length;
      return el('button', { type: 'button', className: tab === watchTab ? 'on' : '', title: '승인하거나 직접 봐야 하는 초안', onclick: () => setWatchTab(tab) },
        label, n ? badge('count strong', n) : '');
    }
    const list = state.watches.filter((w) => tabOf(w) === tab);
    const due = list.filter((w) => w.unread).length;
    return el('button', { type: 'button', className: tab === watchTab ? 'on' : '', title: `대화 ${list.length}개${due ? ` · 안 읽음 ${due}개` : ''}`, onclick: () => setWatchTab(tab) },
      label, unreadBadge(due));
  }));
  if (watchTab === 'inbox') {
    $('channelList').replaceChildren();
    $('bodyHead').textContent = '승인하거나 직접 봐야 하는 초안';
    $('watches').replaceChildren(...(state.openDrafts.length ? state.openDrafts.map(inboxRow) : [el('div', { className: 'empty', textContent: '처리할 초안이 없습니다 🎉' })]));
    return;
  }
  const inTab = state.watches.filter((w) => tabOf(w) === watchTab);
  // 채널·DM 공통 2단: 위쪽은 채널/DM 대상 목록, 아래쪽은 선택한 대상의 본문 목록이다
  const groups = [];
  const byChan = new Map();
  for (const w of inTab) {
    const id = w.channel;
    if (!byChan.has(id)) { byChan.set(id, { name: null, list: [] }); groups.push(id); }
    byChan.get(id).list.push(w);
  }
  // DM 대상 이름: 참여자(나 제외) 우선, 없으면 저장된 채널명(DM·그룹 DM)
  const dmName = (list) => {
    for (const w of list) {
      const people = w.participants ? JSON.parse(w.participants).filter((n) => n !== '나') : [];
      if (people.length) return people.join(', ');
    }
    return list.find((w) => w.channel_name && w.channel_name !== 'DM')?.channel_name || list[0]?.channel_name || 'DM';
  };
  for (const g of byChan.values()) {
    g.name = watchTab === 'channel' ? (g.list.find((w) => w.channel_name)?.channel_name || '채널 미확인') : dmName(g.list);
  }
  const selWatch = state.watches.find((w) => w.key === selected);
  const activeChan = (selectedChannel && byChan.has(selectedChannel) ? selectedChannel : null) ?? (selWatch && (byChan.get(selWatch.channel)?.list ?? []).some((w) => w.key === selected) ? selWatch.channel : null) ?? groups[0] ?? null;
  const chanRows = groups.map((id) => {
    const g = byChan.get(id);
    const latest = g.list.reduce((acc, w) => (!acc || (w.last_ts && Number(w.last_ts) > Number(acc.last_ts ?? 0)) ? w : acc), null);
    const due = g.list.filter((w) => w.unread).length;
    return el('div', {
      className: `item chan-row ${id === activeChan ? 'selected' : ''}`, title: `${g.name} · 본문 ${g.list.length}개`,
      onclick: () => {
        selectedChannel = id;
        try { localStorage.setItem('selectedChannel', id); } catch {}
        // DM은 이름을 누르면 바로 대화를 연다. 안 읽은 대화가 있으면 그것부터
        if (watchTab === 'dm') select((g.list.find((w) => w.unread) ?? latest).key);
        else renderWatches();
      },
    }, avatar(watchTab === 'dm' && g.list.some((w) => w.channel_name === '그룹 DM') ? '그룹' : g.name.startsWith('#') ? g.name.slice(1) : g.name),
      el('span', { className: 'chan-name', textContent: g.name }),
      unreadBadge(due),
      latest?.last_ts ? el('span', { className: 'when', textContent: shortTime(latest.last_ts) }) : '');
  });
  $('channelList').replaceChildren(...chanRows);
  const active = activeChan ? byChan.get(activeChan) : null;
  $('bodyHead').textContent = active ? `${active.name}의 본문` : '';
  $('watches').replaceChildren(...(active ? active.list.map(watchRow) : []));
}
function renameInput(w) {
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    renaming = null;
    if (save) try { await api.setWatchName(w.key, input.value); } catch (err) { toast(errText(err), 'err'); }
    renderWatches();
  };
  const input = el('input', { className: 'name-edit', value: w.pinned_name ?? nameOf(w), placeholder: '비우면 고정 해제', maxLength: 80,
    onclick: (e) => e.stopPropagation(),
    onkeydown: (e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') { e.stopPropagation(); finish(false); } },
    onblur: () => finish(false) });
  setTimeout(() => { input.focus(); input.select(); });
  return input;
}
api.onRename((key) => { renaming = key; renderWatches(); });

// 3단: 제목·시각 → 마지막 글 → 상태와 부가정보. 채널은 목록 머리글에 있어 다시 쓰지 않는다
function watchRow(w) {
  const sel = el('select', { className: 'mode', title: '이 대화 처리 방식', onclick: (e) => e.stopPropagation(), onchange: () => api.setWatchMode(w.key, sel.value) },
    ...Object.entries(MODE).map(([v, t]) => el('option', { value: v, textContent: t, selected: w.mode === v })));
  const people = w.participants ? JSON.parse(w.participants) : [];
  const timer = judgeTimer(w.key);
  // 판단을 기다리는 중이면 '판단 전' 대신 남은 시간만 보인다
  const reply = timer && w.reply_state === 'unknown' ? '' : badge(...REPLY[w.reply_state]);
  const tip = [w.title, w.first_ts ? `${fullTime(w.first_ts)} 시작` : '', people.length ? `참여자: ${people.join(', ')}` : ''].filter(Boolean).join('\n');
  return el('div', {
    className: `item watch ${w.unread ? 'new' : ''} ${w.key === selected ? 'selected' : ''} ${w.mode === 'off' ? 'off' : ''}`,
    onclick: () => select(w.key),
    oncontextmenu: (e) => { e.preventDefault(); api.watchMenu(w.key); },
  },
    el('div', { className: 'top' },
      w.unread ? el('span', { className: 'unread', title: '안 읽음' }) : '',
      renaming === w.key ? renameInput(w) : el('div', { className: 'name', textContent: (w.pinned_name ? '📌 ' : '') + nameOf(w), title: tip }),
      el('span', { className: 'when', textContent: w.last_ts ? shortTime(w.last_ts) : '' })),
    el('div', { className: 'last', textContent: w.last_ts ? `${w.last_name}: ${w.last_text}` : '아직 읽지 않음' }),
    el('div', { className: 'info' }, reply, timer,
      w.root_ts != null && w.reply_count ? el('span', { textContent: `댓글 ${w.reply_count}` }) : '',
      w.summary_state === 'none' ? '' : el('span', { className: `sum-note ${w.summary_state}`, textContent: SUMMARY[w.summary_state][1], title: SUMMARY[w.summary_state][2] ?? '' }),
      sel));
}
