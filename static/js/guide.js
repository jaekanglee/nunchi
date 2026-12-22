// ---- Slack 연결 가이드 ----
const OPTIONS = [
  { key: 'privateChannels', label: '비공개 채널', desc: '내가 속한 비공개 채널의 멘션에도 반응' },
  { key: 'groupDms', label: '그룹 DM', desc: '여러 명이 있는 DM에도 반응' },
  { key: 'personaLearning', label: '말투 학습', desc: '공개 채널의 내 메시지로 말투를 학습 (처음 설정에 필요)' },
  { key: 'files', label: '파일 첨부', desc: '직접 답장에 이미지·파일을 붙여 보내기' },
  { key: 'reactions', label: '리액션', desc: '메시지에 👍 같은 리액션 달기' },
];
let manifest = { yaml: '', url: '' };
$('mOptions').replaceChildren(...OPTIONS.map((o) => el('label', { className: 'opt' },
  el('input', { type: 'checkbox', checked: true, id: `m_${o.key}`, onchange: renderManifest }),
  el('div', {}, el('b', { textContent: o.label }), el('small', { textContent: o.desc })))));
$('mName').oninput = renderManifest;
async function renderManifest() {
  const opts = { appName: $('mName').value || 'Nunchi', ...Object.fromEntries(OPTIONS.map((o) => [o.key, $(`m_${o.key}`).checked])) };
  manifest = await setup.manifest(opts);
  $('mYaml').textContent = manifest.yaml;
  $('mMsg').textContent = '';
}
$('mCreate').onclick = () => setup.openSlack(manifest.url);
$('mCopy').onclick = async () => { await setup.copy(manifest.yaml); $('mMsg').textContent = '복사됨'; };

async function renderScopes() {
  const scopes = await setup.scopes();
  const optLabel = Object.fromEntries(OPTIONS.map((o) => [o.key, o.label]));
  $('scopeTable').replaceChildren(
    el('tr', {}, ...['권한', '구분', '왜 필요한가', '없으면'].map((h) => el('th', { textContent: h }))),
    ...scopes.map((s) => el('tr', {},
      el('td', {}, el('code', { textContent: s.scope }), s.event ? el('div', { className: 'hint', textContent: `+ 이벤트 ${s.event}` }) : ''),
      el('td', {}, badge(s.option ? 'neutral' : 'danger', s.option ? `선택 · ${optLabel[s.option]}` : '필수')),
      el('td', { textContent: s.why }), el('td', { textContent: s.without }))));
}

function showGuidePage(page) {
  document.querySelectorAll('#guide nav [data-page]').forEach((b) => b.classList.toggle('on', b.dataset.page === page));
  document.querySelectorAll('#guide .page > [data-page]').forEach((p) => (p.hidden = p.dataset.page !== page));
  document.querySelector('#guide .page').scrollTop = 0;
}
async function openGuide(page) {
  $('guide').hidden = false;
  showGuidePage(page);
  await Promise.all([renderManifest(), renderScopes()]);
}
document.querySelectorAll('[data-guide]').forEach((b) => (b.onclick = () => openGuide(b.dataset.guide)));
document.querySelectorAll('#guide nav [data-page], [data-page-go]').forEach((b) => (b.onclick = () => showGuidePage(b.dataset.page ?? b.dataset.pageGo)));
$('closeGuide').onclick = () => ($('guide').hidden = true);
$('guideDone').onclick = () => { $('guide').hidden = true; $('userToken').focus(); };
$('saveTokens').onclick = async () => {
  result('tokenResult', true, '');
  try {
    await withLoading($('saveTokens'), 'Slack 연결 확인 중…', async () => {
      const who = await setup.saveTokens($('userToken').value.trim(), $('appToken').value.trim());
    result('tokenResult', true, `${who.team} · ${who.user} 계정으로 연결됨${setupState.running ? ' (앱을 다시 시작하면 적용)' : ''}`);
    $('scopeWarn').textContent = [
      who.missingOptional.length ? `선택 권한 없음: ${who.missingOptional.join(', ')} — 해당 기능은 동작하지 않습니다` : '',
      who.weak ? 'OS 키링을 쓸 수 없어 토큰을 암호화하지 못했습니다 (권한 600 파일로 저장). Linux면 gnome-keyring이나 KWallet을 켜세요' : '',
    ].filter(Boolean).join(' / ');
    $('userToken').value = ''; $('appToken').value = '';
    });
  } catch (err) { result('tokenResult', false, errText(err)); }
  finally { loadSetup(); }
};
setup.onLog((line) => { const log = $('learnLog'); log.textContent += `${line}\n`; log.scrollTop = log.scrollHeight; });
$('learn').onclick = async () => {
  $('learnLog').textContent = ''; result('learnResult', true, '몇 분 걸립니다');
  try { await withLoading($('learn'), '학습 중…', () => setup.learn(Number($('learnMonths').value))); result('learnResult', true, '완료'); }
  catch (err) { result('learnResult', false, errText(err)); }
  finally { loadSetup(); }
};
// 그룹 멘션 ID: 다른 키워드 입력과 같은 칩. ID에는 공백이 없어서 공백으로도 나눈다
function renderGroups() {
  const groups = state.settings?.mentionGroups;
  const ids = groups && groups !== 'none' ? groups.split(',') : [];
  mark('stepGroups', ids.length > 0);
  if ($('groupsField').contains(document.activeElement)) return;
  $('groupsField').replaceChildren(keywordInput({
    values: ids,
    placeholder: 'S0123ABCD',
    split: /[\s,，、;]+/,
    normalize: (v) => v.toUpperCase(),
    validate: (v) => /^S[A-Z0-9]+$/.test(v),
    save: async (items) => { await api.setSetting('mentionGroups', items.join(',') || 'none'); mark('stepGroups', items.length > 0); },
  }));
}
$('startApp').onclick = async () => {
  $('startResult').textContent = '';
  try { await withLoading($('startApp'), 'Slack 연결 중…', () => setup.start()); $('setup').hidden = true; refresh(); }
  catch (err) { $('startResult').textContent = errText(err); }
  finally { loadSetup(); }
};
