// 화면 테스트용 가짜 앱. 실제 Slack·DB 없이 static/ 화면을 띄우고, window.t로 상황을 바꾼다
const { contextBridge } = require('electron');
const path = require('node:path');
const dist = (p) => require(path.join(__dirname, '..', 'dist', p));
const { SETTINGS, RISK_PRESETS } = dist('ctl/settings.js');
const { AUTO_ELIGIBLE } = dist('responder/policy.js');
const { PROVIDERS } = dist('llm/providers.js');
const { toBlocks } = dist('slack/mrkdwn.js');

const opt = { state: 25, lag: 40, readFail: false }; // state·lag: 상태·대화 읽기의 최대 지연(ms)
const calls = [];
const ago = (min) => String((Date.now() - min * 60000) / 1000);
const nap = (max) => new Promise((r) => setTimeout(r, Math.random() * max));
const message = (user, name, text, min) => ({ ts: ago(min), user, name, text, blocks: toBlocks(text), reactions: [] });
const draft = (id, key, status, text) => ({
  id, key, status, category: '일정조율', risk: 10, confidence: 0.9, reason: '예시', hold_reason: null, code_facts: null,
  draft_text: text, final_text: null, sent_ts: null, basis_ts: ago(5), created_at: Date.now(), blocks: toBlocks(text),
});
const watch = (key) => ({
  key, channel: 'C1', root_ts: ago(200), mode: 'on', source: 'link', title: key, root_line: key, channel_name: '#release', participants: null, reply_count: 1,
  first_ts: ago(200), last_ts: ago(5), last_name: '박준호', last_text: '예시', reply_state: 'need', summary_state: 'none', unread: 0,
});

const watches = [watch('plain'), watch('auto')];
const messages = { plain: [message('U2', '박준호', '확인 부탁드려요', 5)], auto: [message('U2', '박준호', '링크 있나요?', 5)] };
let drafts = [draft(1, 'auto', 'scheduled', '여기 있어요!')];
const timers = { judge: {}, running: [], send: {}, summarizing: [], drafting: [] };
const llm = PROVIDERS.claude;
let changed = () => {};
let olderPages = 0;
const close = (key) => { drafts = drafts.filter((d) => d.key !== key); changed(); };

const api = {
  platform: process.platform,
  getState: async () => {
    await nap(opt.state);
    return structuredClone({
      me: 'U1', scopes: ['files:write', 'reactions:write'], emojiPanel: true, slack: 'connected', watches, openDrafts: drafts, timers, channelNotes: {}, projects: [], codeNotes: 0, autoScope: '',
      settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, v]) => [k, v.fallback])), autoEligible: AUTO_ELIGIBLE, riskPresets: RISK_PRESETS, models: llm.models, efforts: llm.efforts,
      providers: { claude: { models: llm.models, efforts: llm.efforts, labels: llm.labels ?? {}, defaultLlm: llm.defaultLlm } },
    });
  },
  getConversation: async (key) => {
    await nap(opt.lag);
    if (opt.readFail) throw new Error('Slack 연결 중입니다');
    return { me: 'U1', messages: [...messages[key]], drafts: drafts.filter((d) => d.key === key), summary: null };
  },
  getOlder: async () => { await nap(opt.lag); olderPages++; return { messages: [message('U3', '최지우', `예전 글 ${olderPages}`, 500 + olderPages)], drafts: [], before: '1' }; },
  onChange: (cb) => { changed = cb; },
  onRename() {}, onToast() {}, onSound() {},
  holdDraft: async (id) => { drafts.find((d) => d.id === id).status = 'pending'; changed(); },
  sendDraft: async (id, text) => { calls.push(['sendDraft', text]); close(drafts.find((d) => d.id === id).key); },
  reply: async (key, text) => { calls.push(['reply', text]); close(key); },
  markSeen: async () => {}, react: async () => {}, setWatchNote: async () => {}, clipboardFiles: async () => [],
  setup: { status: async () => ({ claude: { ok: true, loggedIn: true }, codex: { ok: false }, tokens: true, persona: true, running: true }), scopes: async () => [], manifest: async () => ({ yaml: '', url: '' }), onLog() {} },
};
contextBridge.exposeInMainWorld('nunchi', api);
contextBridge.exposeInMainWorld('t', {
  set: (o) => { Object.assign(opt, o); },
  calls: () => calls,
  poke: () => changed(), // 다른 대화가 바뀌어 온 알림
  message: (key, text) => { messages[key].push(message('U2', '박준호', text, 0)); watches.find((w) => w.key === key).last_ts = ago(0); changed(); },
  draft: (id, key, text) => { drafts = [...drafts.filter((d) => d.key !== key), draft(id, key, 'pending', text)]; changed(); },
  drafting: (key, on) => { timers.drafting = on ? [key] : []; changed(); },
});
