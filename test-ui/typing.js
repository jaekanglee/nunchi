// 한글을 빠르게 치는 동안 화면이 바뀌어도 자모가 갈라지지 않는지 본다. 실행: npm run test:ui
// 브라우저의 실제 IME 조합을 개발자 도구 프로토콜로 넣는다. 창은 띄우지 않고, 실행 중인 앱·Slack·DB와 상관없다
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { keystrokes } = require('./hangul.js');

const profile = path.join(os.tmpdir(), 'nunchi-ui-test'); // 매번 같은 폴더를 비우고 써서 쌓이지 않는다
fs.rmSync(profile, { recursive: true, force: true });
app.setPath('userData', profile);
app.dock?.hide();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
let failed = 0;
function same(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (ok) passed++; else failed++;
  console.log(ok ? '✔' : '✖', name, ok ? '' : `\n    결과 ${JSON.stringify(got)}\n    기대 ${JSON.stringify(want)}`);
}

async function open(key, { float = false, ...delays } = {}) {
  const w = new BrowserWindow({ show: false, width: 1200, height: 800, webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: false, offscreen: true } });
  await w.loadFile(path.join(__dirname, '..', 'static', 'index.html'), { query: float ? { float: key } : {} });
  const js = (code) => w.webContents.executeJavaScript(`${code};0`);
  const get = (code) => w.webContents.executeJavaScript(code);
  const cdp = w.webContents.debugger;
  cdp.attach('1.3');
  await cdp.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  await js(`t.set(${JSON.stringify(delays)}); window.box = () => document.querySelector('#detail .composer textarea')`);
  const until = async (code) => { for (let i = 0; i < 100 && !(await get(code)); i++) await wait(20); };
  await until('state.watches.length > 0'); // 앱이 데이터를 읽기 전에 열면 초안 없이 시작한다
  if (!float) await js(`select('${key}')`);
  await until('!!box()');
  await js('box().focus()');
  const press = async ([done, composing]) => {
    if (done) await cdp.sendCommand('Input.insertText', { text: done });
    if (composing) await cdp.sendCommand('Input.imeSetComposition', { text: composing, selectionStart: composing.length, selectionEnd: composing.length });
  };
  return {
    js, get, press,
    value: () => get('box()?.value'),
    // during: 키를 누를 때마다 부른다. 조합 중간에 일을 끼워 넣는다
    async type(text, { gap = 12, during } = {}) {
      let i = 0;
      for (const k of keystrokes(text)) { await press(k); await during?.(i++); await wait(gap * (0.4 + Math.random())); }
    },
    // every(ms)마다 code를 실행하면서 fn을 돌린다
    async noisy(every, code, fn) { await js(`window.noise = setInterval(() => { ${code} }, ${every})`); await fn(); await js('clearInterval(noise)'); },
    async enter(shift = false) {
      const key = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: shift ? 8 : 0 };
      await cdp.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...key });
      await cdp.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    },
  };
}

const PLAIN = '안녕하세요 지금 확인해 보고 말씀드릴게요';
const HARD = '괜찮습니다 왜 그런지 뭐가 바뀌었는지 볶음밥 값이 싫다고 했는데 읽어 봤어요'; // 겹모음·겹받침·된소리
const MIXED = 'PR 2건 오늘 merge 할게요 됐나요?';

const tests = [
  async () => { const p = await open('plain'); await p.type(PLAIN); same('아무 변화가 없을 때', await p.value(), PLAIN); },
  ...[4, 12, 40].map((gap) => async () => {
    const p = await open('plain');
    await p.noisy(17, 't.poke()', () => p.type(HARD, { gap }));
    same(`다른 대화 알림이 몰릴 때 (키 간격 ${gap}ms)`, await p.value(), HARD);
  }),
  async () => {
    const p = await open('plain');
    await p.noisy(70, "t.message('plain', '새 글')", () => p.type(`${PLAIN} ${MIXED}`));
    same('이 대화에 새 메시지가 계속 올 때', await p.value(), `${PLAIN} ${MIXED}`);
  },
  async () => {
    const p = await open('plain', { state: 80, lag: 250 });
    await p.noisy(120, "t.message('plain', '새 글')", () => p.type(HARD));
    same('Slack 응답이 느릴 때', await p.value(), HARD);
  },
  async () => {
    const p = await open('auto');
    await p.js('box().setSelectionRange(0, 0)');
    await p.type('네 확인했습니다 ');
    same('자동 전송이 예약된 초안 앞에 덧붙일 때', await p.value(), '네 확인했습니다 여기 있어요!');
  },
  async () => {
    const p = await open('plain');
    await p.type(PLAIN, { during: (i) => [6, 20, 33].includes(i) && p.js(`t.draft(${50 + i}, 'plain', 'AI 초안 ${i}')`) });
    await wait(200);
    same('치는 중 AI 초안이 도착할 때', await p.value(), PLAIN);
  },
  async () => {
    const p = await open('plain');
    await p.type(PLAIN, { during: (i) => i % 5 === 0 && p.js(`t.drafting('plain', ${i % 10 === 0})`) });
    same('초안 쓰는 중 표시가 켜졌다 꺼질 때', await p.value(), PLAIN);
  },
  async () => {
    const p = await open('plain');
    await p.type(PLAIN, { during: (i) => i % 6 === 0 && p.js("document.querySelector('.react-pick button').click()") });
    same('리액션이 바뀔 때', await p.value(), PLAIN);
  },
  async () => {
    const p = await open('plain');
    await p.type(PLAIN, { during: (i) => i % 8 === 0 && p.js("document.querySelector('.older').click()") });
    same('이전 대화를 불러올 때', await p.value(), PLAIN);
  },
  async () => {
    const p = await open('plain');
    await p.js('t.set({ readFail: true })');
    await p.type(PLAIN, { during: (i) => i % 5 === 0 && p.js("t.message('plain', '새 글')") });
    same('Slack 읽기가 실패할 때', await p.value(), PLAIN);
  },
  async () => {
    const p = await open('plain');
    await p.type(PLAIN, { during: (i) => i === 9 && p.js("addAttachments('plain', [{ name: 'a.txt', size: 3, path: '/x/a.txt' }])") });
    same('치는 중 파일을 첨부할 때', await p.value(), PLAIN);
  },
  async () => {
    const p = await open('plain');
    await p.type('앞 뒤');
    await p.js('box().setSelectionRange(2, 2)');
    await p.noisy(40, "t.message('plain', '새 글')", () => p.type('가운데 넣은 말 '));
    same('문장 가운데에 끼워 넣을 때', await p.value(), '앞 가운데 넣은 말 뒤');
  },
  async () => {
    const p = await open('plain');
    await p.noisy(23, 't.poke()', async () => { await p.type('첫째 줄'); await p.enter(true); await p.type('둘째 줄'); });
    same('Shift+Enter로 줄을 바꿀 때', await p.value(), '첫째 줄\n둘째 줄');
  },
  async () => {
    const p = await open('plain');
    for (const k of [['', 'ㅎ'], ['', '하'], ['', '한']]) await p.press(k);
    await p.js("t.message('plain', '조합 중에 온 글')");
    await wait(300);
    same('조합을 멈춘 채여도 새 메시지가 보인다', await p.get("document.querySelector('.timeline').textContent.includes('조합 중에 온 글')"), true);
    for (const k of [['한', 'ㄱ'], ['', '그'], ['', '글'], ['글', '']]) await p.press(k);
    same('그 뒤 조합을 이어서 끝낸다', await p.value(), '한글');
  },
  async () => {
    const p = await open('plain');
    await p.noisy(19, 't.poke()', async () => { for (const text of [PLAIN, MIXED]) { await p.type(text); await p.enter(); await wait(400); } });
    same('연달아 두 번 보낼 때', await p.get('t.calls()'), [['reply', PLAIN], ['reply', MIXED]]);
  },
  async () => {
    const p = await open('plain', { float: true });
    await p.noisy(50, "t.message('plain', '새 글')", () => p.type(HARD));
    same('떠 있는 창에서 칠 때', await p.value(), HARD);
  },
  async () => {
    const p = await open('plain');
    await p.js("document.getElementById('moreToggle').click(); document.querySelector('#watchNote input').focus()");
    await p.noisy(17, 't.poke()', () => p.type(PLAIN));
    same('⋯ 코멘트 칸에 칠 때', await p.get("document.querySelector('#watchNote input').value"), PLAIN);
  },
];

const finish = (code) => app.exit(code);
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  let next = 0;
  // 한 번에 6개씩만 돌려 컴퓨터가 버벅여 결과가 흔들리지 않게 한다
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < tests.length) {
      const i = next++;
      try { await tests[i](); } catch (err) { failed++; console.log('✖', `${i + 1}번째 테스트 오류`, err.message); }
    }
  }));
  console.log(`통과 ${passed} · 실패 ${failed}`);
  finish(failed ? 1 : 0);
});
setTimeout(() => { console.log('✖ 60초 안에 끝나지 않았습니다'); finish(1); }, 60000);
