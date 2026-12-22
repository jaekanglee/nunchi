function renderTop() {
  $('aiJudge').value = state.settings.aiJudge;
  $('autoDetect').value = state.settings.autoDetect;
  $('sendMode').value = state.settings.sendMode;
  $('notifySound').value = state.settings.notifySound;
  const off = state.settings.paused === 'on';
  const backlog = state.watches.filter((w) => w.reply_state === 'unknown').length;
  const offAt = state.settings.autoOffAt;
  $('statusPill').textContent = (off ? '퇴근' : offAt !== 'none' ? `근무 중 · ${offAt} 퇴근` : '근무 중') + (!off && state.settings.aiJudge === 'off' ? ' · AI 꺼짐' : '');
  $('statusPill').classList.toggle('paused', off);
  $('work').textContent = off ? (backlog ? `출근 · ${backlog}` : '출근') : '퇴근';
  $('work').title = off ? '밀린 대화마다 초안(승인 대기)과 요약을 만듭니다' : '판단·초안·자동 전송을 멈춥니다. 메시지는 목록에 쌓입니다';
  // Slack에 붙지 않았으면 근무 상태 대신 연결 상태를 보여주고, 다시 연결 버튼을 꺼낸다
  const slackDown = state.slack !== 'connected';
  $('reconnect').hidden = !slackDown;
  if (slackDown) {
    $('statusPill').textContent = state.slack === 'connecting' ? 'Slack 연결 중' : 'Slack 끊김';
    $('statusPill').classList.add('paused');
  }
}

// state:changed가 몰려 와도 한 번에 하나씩만 그린다. 그리는 동안 온 알림은 끝난 뒤 한 번으로 합친다
let refreshing = false;
let refreshAgain = false;
// 한글 조합 중에 입력칸을 새로 그리면 조합이 끊겨 자모가 깨진다. 조합이 끝날 때까지 그리기를 미룬다
let composing = false;
document.addEventListener('compositionstart', () => { composing = true; }, true);
document.addEventListener('compositionend', () => { composing = false; if (refreshAgain) void refresh(); }, true);
async function refresh() {
  if (composing) { refreshAgain = true; return; }
  if (refreshing) { refreshAgain = true; return; }
  refreshing = true;
  try { do { refreshAgain = false; await refreshNow(); } while (refreshAgain); }
  finally { refreshing = false; }
}

async function refreshNow() {
  state = await api.getState();
  renderTop();
  options($('agent'), Object.keys(state.providers ?? {}), { claude: 'Claude Code CLI', codex: 'Codex CLI' }, state.settings.agent ?? 'claude');
  const labels = modelLabels();
  options($('model'), state.models, labels, state.settings.model);
  options($('judgeModel'), [...state.models, 'off'], { ...labels, off: '끔' }, state.settings.judgeModel);
  options($('codeModel'), state.models, labels, state.settings.codeModel);
  options($('draftEffort'), state.efforts, null, state.settings.draftEffort);
  options($('summaryEffort'), state.efforts, null, state.settings.summaryEffort);
  renderDetailLlm();
  renderDetailNotes();
  for (const id of TIMING) if (document.activeElement !== $(id)) $(id).value = state.settings[id];
  if (document.activeElement !== $('adUrl')) $('adUrl').value = state.settings.adUrl === 'none' ? '' : state.settings.adUrl;
  if (document.activeElement !== $('autoOffAt')) $('autoOffAt').value = state.settings.autoOffAt === 'none' ? '' : state.settings.autoOffAt;
  renderAd(state.settings.adUrl);
  renderMyScope();
  if (document.activeElement !== $('myGuide')) $('myGuide').value = state.settings.myGuide === 'none' ? '' : state.settings.myGuide;
  renderProjectDirs();
  renderMenuSummaries();
  $('codeNotes').textContent = `코드 노트 ${state.codeNotes ?? 0}개`;
  const autoCats = state.settings.autoCategories === 'none' ? [] : state.settings.autoCategories.split(',');
  $('autoCategories').replaceChildren(...state.autoEligible.map((c) => el('label', { className: 'opt' },
    el('input', { type: 'checkbox', checked: autoCats.includes(c), value: c, onchange: saveChecked('autoCategories') }),
    el('div', {}, el('b', { textContent: c })))));
  const targets = state.settings.autoTargets === 'none' ? [] : state.settings.autoTargets.split(',');
  $('autoTargets').replaceChildren(...Object.entries(TARGET_LABEL).map(([v, label]) => el('label', { className: 'opt' },
    el('input', { type: 'checkbox', checked: targets.includes(v), value: v, onchange: saveChecked('autoTargets') }),
    el('div', {}, el('b', { textContent: label })))));
  renderRiskPresets();
  renderRiskZones();
  $('inboxCount').textContent = state.openDrafts.length;
  $('inboxSec').classList.toggle('collapsed', inboxCollapsed);
  $('inbox').replaceChildren(...(state.openDrafts.length ? state.openDrafts.map(inboxRow) : [el('div', { className: 'card empty', style: 'padding:var(--space-12)', textContent: '처리할 초안이 없습니다 🎉' })]));
  if (!renaming) renderWatches();
  tick();
  if (!$('archive').hidden) renderArchive();
  await renderDetail();
}

makeResizer($('sideDivider'), '--side-w', 340, 240, (x) => x, () => Math.min(560, window.innerWidth - 520));
let inboxCollapsed = false;
$('inboxToggle').onclick = () => { inboxCollapsed = !inboxCollapsed; $('inboxSec').classList.toggle('collapsed', inboxCollapsed); };
// 새 연결도 멈출 수 있어서 버튼을 잠그지 않는다. 연결 중에 또 누르면 새 시도가 이기고, 멈춰 있던 시도는 나중에 붙어도 버린다
const reconnectSlack = async () => {
  toast('Slack에 다시 연결합니다');
  try { await api.reconnectSlack(); toast('Slack에 연결했습니다'); }
  catch (err) { toast(`Slack 연결 실패: ${errText(err)}`, 'err'); }
  finally { refresh(); }
};
$('reconnect').onclick = reconnectSlack;
$('reconnectSlack').onclick = reconnectSlack;
$('aiJudge').onchange = async (e) => {
  try {
    await api.setSetting('aiJudge', e.target.value);
    toast(e.target.value === 'on' ? 'AI 판단을 켰습니다. 이제부터 오는 메시지를 판단합니다' : 'AI 판단을 껐습니다. 알림과 목록은 그대로 받습니다');
  } catch (err) { toast(errText(err), 'err'); }
};
$('autoDetect').onchange = (e) => api.setSetting('autoDetect', e.target.value);
$('sendMode').onchange = (e) => api.setSetting('sendMode', e.target.value);
const chime = new Audio('../assets/notify.wav');
// 무음에서 소리로 바꾸면 어떤 소리인지 한 번 들려준다
$('notifySound').onchange = (e) => {
  api.setSetting('notifySound', e.target.value);
  if (e.target.value === 'on') void chime.play().catch(() => {});
};
for (const id of ['model', 'judgeModel', 'codeModel', 'draftEffort', 'summaryEffort']) $(id).onchange = (e) => api.setSetting(id, e.target.value);
// provider를 바꾸면 저장된 모델·effort가 새 목록에 없을 수 있어 기본값으로 함께 저장한다
// 고른 CLI의 모델 목록을 먼저 읽어 와서, 그 목록 기준으로 모델·effort를 맞춘다. 읽는 동안 하위 메뉴를 잠근다
const LLM_SELECTS = ['agent', 'model', 'judgeModel', 'codeModel', 'draftEffort', 'summaryEffort'];
$('agent').onchange = async (e) => {
  const id = e.target.value;
  const sel = $('agent');
  const spin = spinner();
  sel.after(spin);
  for (const s of LLM_SELECTS) $(s).disabled = true;
  try {
    try { await api.loadCatalog(id); }
    catch (err) { toast(`모델 목록을 읽지 못해 기본 목록을 씁니다: ${errText(err)}`, 'err'); }
    state = await api.getState();
    const p = state.providers?.[id];
    await api.setSetting('agent', id);
    if (p) {
      if (!p.models.includes(state.settings.model)) await api.setSetting('model', p.defaultLlm.model);
      if (!p.models.includes(state.settings.judgeModel)) await api.setSetting('judgeModel', 'off');
      if (!p.models.includes(state.settings.codeModel)) await api.setSetting('codeModel', p.defaultLlm.model);
      if (!p.efforts.includes(state.settings.draftEffort)) await api.setSetting('draftEffort', p.defaultLlm.effort);
      if (!p.efforts.includes(state.settings.summaryEffort)) await api.setSetting('summaryEffort', p.defaultLlm.effort);
    }
    toast('AI 실행 방식을 바꿨습니다. 다음 판단부터 적용됩니다');
  } catch (err) { toast(errText(err), 'err'); }
  finally {
    spin.remove();
    for (const s of LLM_SELECTS) $(s).disabled = false;
    await refresh();
    loadSetup();
  }
};
// withLoading은 끝나면 예전 글자로 되돌려서 쓰지 않는다 (출근↔퇴근으로 글자가 바뀌어야 한다)
$('work').onclick = async () => {
  $('work').disabled = true;
  try {
    if (state.settings.paused === 'on') {
      const n = await api.clockIn();
      toast(n ? `밀린 대화 ${n}개를 정리합니다. 초안은 모두 승인 대기로 둡니다` : state.settings.aiJudge === 'off' ? '출근했습니다. AI 판단이 꺼져 있어 밀린 대화는 판단하지 않습니다' : '출근했습니다. 밀린 대화가 없습니다');
    } else {
      await api.setSetting('paused', 'on');
      toast('퇴근했습니다. 출근을 누를 때까지 AI를 쓰지 않습니다');
    }
  } catch (err) { toast(errText(err), 'err'); }
  finally { $('work').disabled = false; await refresh(); }
};
$('autoOffAt').onchange = async () => {
  const v = $('autoOffAt').value || 'none';
  try { await api.setSetting('autoOffAt', v); toast(v === 'none' ? '자동 퇴근을 껐습니다' : `매일 ${v}에 자동 퇴근합니다`); }
  catch (err) { toast(errText(err), 'err'); }
};
$('addLink').onclick = () => act($('addLink'), '읽는 중…', async () => {
  await api.addLink($('link').value);
  $('link').value = ''; toast('감시를 시작했습니다');
});
$('link').onkeydown = (e) => { if (e.key === 'Enter') $('addLink').click(); };
$('summarizeStale').onclick = () => act($('summarizeStale'), '요약 중…', async () => {
  const n = await api.summarizeStale();
  toast(n ? `${n}개 대화 요약 완료` : '새로 요약할 대화가 없습니다');
});
