// ---- 첫 실행 설정 ----
const setup = api.setup;
const mark = (id, done) => $(id).classList.toggle('done', done);
const result = (id, ok, text) => { $(id).className = `result ${ok ? 'ok' : 'err'}`; $(id).textContent = text; };
let setupState = {};
// AI 설정의 로그인 상태는 선택한 provider 기준으로만 보인다. 셋업 시작 게이트도 같은 값으로 연다
const agentOk = (id) => (id === 'codex' ? setupState.codex?.ok : setupState.claude?.ok);
function renderAgentStatus() {
  const id = state.settings?.agent ?? 'claude';
  const cur = id === 'codex' ? setupState.codex : setupState.claude;
  const label = id === 'codex' ? 'Codex' : 'Claude';
  if (cur) result('agentResult', cur.ok, `${label} ${cur.detail}`);
  $('startApp').disabled = !(agentOk(id) && setupState.tokens && setupState.persona);
}
async function loadSetup() {
  setupState = await setup.status();
  renderAgentStatus();
  mark('stepSlack', setupState.tokens); if (setupState.tokens && !$('tokenResult').textContent) result('tokenResult', true, '저장된 토큰 있음 (바꾸려면 다시 입력)');
  mark('stepPersona', setupState.persona); if (setupState.persona && !$('learnResult').textContent) result('learnResult', true, '학습 데이터 있음 (다시 학습 가능)');
  renderGroups();
  $('startApp').textContent = setupState.running ? '닫기' : '시작하기';
  return setupState;
}
$('recheckAgent').onclick = loadSetup;
const showSetup = async () => { $('setup').hidden = false; await loadSetup(); };
$('openSetup').onclick = showSetup;
$('openSettings').onclick = () => { showPane('settingsMain'); $('settings').hidden = false; };
// 타이밍 설정: 값을 바꾸면 바로 저장. 범위를 벗어나면 토스트로 알리고 원래 값으로
const TIMING = ['urgentDelaySec', 'batchDelaySec', 'autoSendMinSec', 'autoSendMaxSec', 'autoMaxRisk', 'autoMinConfidence', 'escalateRisk'];
// 광고는 sandbox iframe: 스크립트는 돌지만 앱 화면(window.nunchi)에는 닿지 못하고, 앱 창을 이동시킬 수 없다
function renderAd(url) {
  if (FLOAT) return;
  const slot = $('adSlot');
  const cur = slot.querySelector('iframe');
  if (url === 'none') { cur?.remove(); slot.hidden = true; return; }
  slot.hidden = false;
  if (cur?.dataset.src === url) return; // 새로고침마다 광고를 다시 불러오지 않게
  cur?.remove();
  slot.append(el('iframe', { src: url, sandbox: 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox', referrerPolicy: 'no-referrer-when-downgrade', loading: 'lazy' }));
  slot.querySelector('iframe').dataset.src = url;
}
$('adUrl').onchange = async () => {
  try { await api.setSetting('adUrl', $('adUrl').value.trim() || 'none'); toast('저장했습니다'); }
  catch (err) { toast(errText(err), 'err'); $('adUrl').value = state.settings.adUrl === 'none' ? '' : state.settings.adUrl; }
};

// 담당 업무: 직접 넣은 키워드(쉼표로 저장)가 없으면 말투 학습이 뽑은 값. 예전 학습 값은 ·로 이어져 있어 ·로도 나눈다
function renderMyScope() {
  if ($('myScopeField').contains(document.activeElement)) return; // 고치는 중이면 다시 그리지 않는다
  const own = state.settings.myScope !== 'none';
  const auto = splitKeywords(state.autoScope ?? '', /[,，、\n·]+/);
  $('myScopeField').replaceChildren(keywordInput({
    values: own ? splitKeywords(state.settings.myScope) : auto,
    origin: own ? 'edited' : auto.length ? 'auto' : null,
    autoNote: '내 Slack 메시지로 말투를 학습할 때 뽑은 값',
    placeholder: '예: 고객 문의 대응, 결제 시스템',
    save: (items) => api.setSetting('myScope', items.join(', ') || 'none'),
    revert: () => api.setSetting('myScope', 'none'),
  }));
}
$('myGuide').onchange = async () => {
  try { await api.setSetting('myGuide', $('myGuide').value.trim() || 'none'); toast('저장했습니다. 다음 판단부터 적용됩니다'); }
  catch (err) { toast(errText(err), 'err'); $('myGuide').value = state.settings.myGuide === 'none' ? '' : state.settings.myGuide; }
};
// 코드 보고 다시 쓰기가 읽을 폴더. 설정값은 줄바꿈으로 나눈 절대 경로 (없으면 none)
const projectDirs = () => (state.settings.projectDirs === 'none' ? [] : state.settings.projectDirs.split('\n'));
const saveProjectDirs = (dirs) => api.setSetting('projectDirs', dirs.join('\n') || 'none');
// 폴더별로 직접 고친 키워드 (JSON). null이면 자동으로 뽑은 값으로 되돌린다
const keywordMap = () => { try { return JSON.parse(state.settings.projectKeywords || '{}'); } catch { return {}; } };
async function saveKeywords(dir, keywords) {
  const map = keywordMap();
  if (keywords === null) delete map[dir]; else map[dir] = keywords;
  await api.setSetting('projectKeywords', JSON.stringify(map));
}
function renderProjectDirs() {
  if ($('projectDirs').contains(document.activeElement)) return; // 키워드를 고치는 중이면 다시 그리지 않는다
  const dirs = projectDirs();
  const byDir = Object.fromEntries((state.projects ?? []).map((p) => [p.dir, p]));
  $('projectDirs').replaceChildren(...(dirs.length ? dirs.map((d) => {
    const p = byDir[d] ?? { keywords: [], auto: true };
    const rm = el('button', { className: 'btn ghost', textContent: '빼기', onclick: () => act(rm, '빼는 중…', async () => {
      await saveProjectDirs(dirs.filter((x) => x !== d));
      if (d in keywordMap()) await saveKeywords(d, null);
    }) });
    const kw = keywordInput({
      values: p.keywords,
      origin: p.auto ? 'auto' : 'edited',
      autoNote: '폴더 이름·package.json·README에서 자동으로 뽑은 값',
      placeholder: '키워드 없음 (감지·판단에 쓰지 않음)',
      save: (items) => saveKeywords(d, items),
      revert: () => saveKeywords(d, null),
    });
    return el('div', { className: 'proj' },
      el('div', { className: 'srow' }, el('div', {}, el('b', { textContent: d.split(/[\\/]/).filter(Boolean).pop() ?? d }), el('small', { textContent: d })), rm),
      el('div', { className: 'kwrow' }, el('span', { textContent: '키워드' }), kw));
  }) : [el('div', { className: 'hint', textContent: '추가한 폴더가 없습니다' })]));
}
// 설정 첫 화면의 메뉴마다 지금 값을 한 줄로
function renderMenuSummaries() {
  const s = state.settings;
  const scope = s.myScope !== 'none' ? s.myScope : state.autoScope;
  $('aiSummary').textContent = [
    scope ? `담당 ${scope.length > 18 ? `${scope.slice(0, 18)}…` : scope}` : '담당 업무 없음',
    `프로젝트 ${projectDirs().length}개`,
    s.myGuide !== 'none' ? '지침 있음' : '지침 없음',
    modelLabel(s.model),
  ].join(' · ');
  const cats = s.autoCategories === 'none' ? 0 : s.autoCategories.split(',').length;
  const targets = s.autoTargets === 'none' ? [] : s.autoTargets.split(',');
  const where = targets.length === Object.keys(TARGET_LABEL).length ? '' : `${targets.map((t) => TARGET_LABEL[t]).join('·')}만 · `;
  $('replySummary').textContent = [
    `나를 부르면 ${s.urgentDelaySec}초 · 댓글은 ${s.batchDelaySec}초 모아서 판단`,
    ...(s.autoOffAt !== 'none' ? [`${s.autoOffAt} 자동 퇴근`] : []),
    s.sendMode !== 'auto' ? '자동 전송 안 함 (초안만)'
      : targets.length ? `자동 전송: ${where}카테고리 ${cats}개 · ${riskPresetOf(s)?.label ?? `위험 ${s.autoMaxRisk} 미만`}` : '자동 전송할 대화 없음',
  ].join(' · ');
  const groups = s.mentionGroups === 'none' ? 0 : s.mentionGroups.split(',').length;
  $('slackSummary').textContent = groups ? `그룹 멘션 ${groups}개` : '그룹 멘션 없음';
  $('etcSummary').textContent = s.adUrl !== 'none' ? '광고 배너 켜짐' : '광고 배너 꺼짐';
}
// 설정 첫 화면(settingsMain)과 한 단계 더 들어가는 화면들. 한 번에 하나만 보인다
const PANES = ['settingsMain', 'settingsAi', 'settingsReply', 'settingsEtc'];
function showPane(id) {
  for (const p of PANES) $(p).hidden = p !== id;
  $('settings').scrollTop = 0;
}
for (const m of document.querySelectorAll('#settings .menu')) {
  if (m.dataset.pane) m.onclick = () => showPane(m.dataset.pane); // Slack 연결·보관함은 각자 다른 화면을 연다
  m.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); m.click(); } };
}
for (const b of document.querySelectorAll('#settings .back')) b.onclick = () => showPane('settingsMain');
$('openNotes').onclick = () => api.openNotes().catch((err) => toast(errText(err), 'err'));
$('addProjectDir').onclick = () => act($('addProjectDir'), '고르는 중…', async () => {
  const picked = await api.pickFolders();
  if (!picked.length) return;
  await saveProjectDirs([...new Set([...projectDirs(), ...picked])]);
  toast('폴더를 추가했습니다');
});
// 자동 전송 기준 프리셋 칩. 세 값이 모두 같은 프리셋을 고르고, 없거나 '직접 설정'을 누른 동안은 숫자 입력을 펼친다
let riskCustom = false;
let riskApplying = null; // 저장 중인 프리셋 id. 값이 하나씩 바뀌는 동안 칩이 '직접 설정'으로 깜빡이지 않게
const riskPresetOf = (s) => state.riskPresets.find((p) => Object.entries(p.values).every(([k, v]) => s[k] === v));
function renderRiskPresets() {
  const id = riskApplying ?? (riskCustom ? null : riskPresetOf(state.settings)?.id ?? null);
  const picked = state.riskPresets.find((p) => p.id === id);
  const chip = (label, on, onclick) => el('button', { className: on ? 'on' : '', textContent: label, onclick });
  $('riskPresets').replaceChildren(
    ...state.riskPresets.map((p) => chip(p.label, p === picked, () => applyRiskPreset(p))),
    chip('직접 설정', !picked, () => { riskCustom = true; renderRiskPresets(); }));
  $('riskPresetDesc').textContent = picked ? picked.desc : '위험·확신 기준을 숫자로 직접 정합니다';
  $('riskCustom').hidden = !!picked;
}
async function applyRiskPreset(p) {
  riskApplying = p.id; riskCustom = false;
  renderRiskPresets();
  try { for (const [k, v] of Object.entries(p.values)) await api.setSetting(k, v); toast('저장했습니다. 다음 메시지부터 적용됩니다'); }
  catch (err) { toast(errText(err), 'err'); }
  finally { riskApplying = null; await refresh(); }
}
// 위험 기준 두 개가 위험 점수를 세 구간으로 나눈다. 지금 설정값으로 풀어 쓴다
function renderRiskZones() {
  const s = state.settings;
  const esc = Number(s.escalateRisk), auto = Math.min(Number(s.autoMaxRisk), esc);
  const range = (lo, hi) => (lo === hi ? `${lo}` : `${lo}~${hi}`);
  const autoText = s.sendMode === 'draft'
    ? "승인 대기 (전송 방식이 '초안만'이라서. '자동'으로 바꾸면 자동 전송)"
    : `자동 전송 (고른 대화·카테고리이고 확신 ${s.autoMinConfidence}% 이상일 때. 아니면 승인 대기)`;
  const rows = [
    auto > 0 && `위험 ${range(0, auto - 1)} → ${autoText}`,
    auto < esc && `위험 ${range(auto, esc - 1)} → 승인 대기: 내가 보고 보내기`,
    `위험 ${esc} 이상 → 직접 확인: 자동으로 보내지 않고 알림`,
  ].filter(Boolean);
  $('riskZones').replaceChildren(el('b', { textContent: '지금 설정이면' }), ...rows.map((t) => el('div', { textContent: `· ${t}` })));
}
// 자동 전송할 대화 종류 (설정값 autoTargets)
const TARGET_LABEL = { dm: 'DM', group_dm: '그룹 DM', channel: '채널 스레드' };
// 체크박스 목록(설정 id와 같은 칸)에서 고른 값을 쉼표로 저장
const saveChecked = (key) => async () => {
  const picked = [...$(key).querySelectorAll('input:checked')].map((i) => i.value);
  try { await api.setSetting(key, picked.join(',') || 'none'); toast('저장했습니다. 다음 판단부터 적용됩니다'); }
  catch (err) { toast(errText(err), 'err'); }
};
for (const id of TIMING) {
  $(id).onchange = async () => {
    try { await api.setSetting(id, $(id).value.trim()); toast('저장했습니다. 다음 메시지부터 적용됩니다'); }
    catch (err) { toast(errText(err), 'err'); $(id).value = state.settings[id]; }
  };
}
$('closeSettings').onclick = () => ($('settings').hidden = true);
// 보관함: 설정 아래 한 단계 더 들어가는 화면
async function renderArchive() {
  const rows = await api.listArchived();
  $('archiveList').replaceChildren(...(rows.length ? rows.map((w) => el('div', { className: 'card step' },
    el('div', { className: 'srow' },
      el('div', {},
        el('b', { textContent: nameOf(w) }),
        el('small', { textContent: [w.channel_name, `${new Date(w.archived_at).toLocaleString()} 보관`].filter(Boolean).join(' · ') })),
      el('span', { style: 'display:flex;gap:var(--space-8);flex:none' },
        el('button', { className: 'btn primary', textContent: '복원', onclick: (e) => act(e.currentTarget, '복원 중…', async () => { await api.restoreArchived(w.key); toast('복원했습니다. 감지를 다시 시작합니다'); }) }),
        el('button', { className: 'btn', textContent: '삭제', onclick: (e) => act(e.currentTarget, '삭제 중…', () => api.deleteArchived(w.key)) }))))) : [el('div', { className: 'card empty', textContent: '보관한 대화가 없습니다' })]));
}
$('openArchive').onclick = async () => { await renderArchive(); $('archive').hidden = false; };
$('closeArchive').onclick = () => ($('archive').hidden = true);
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('archive').hidden) $('archive').hidden = true;
  else if (!$('guide').hidden) $('guide').hidden = true;
  else if (!$('setup').hidden) { if (setupState.running) $('setup').hidden = true; } // 첫 설정 중엔 닫을 수 없다
  else if ($('settingsMain').hidden) showPane('settingsMain');
  else $('settings').hidden = true;
});
