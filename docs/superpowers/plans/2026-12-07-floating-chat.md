# 떠 있는 채팅 창 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 사이드바 채팅 우클릭 → "떠 있는 창으로 열기"로 대화 하나를 독립된 작은 창에 띄우고, 앱을 다시 켜면 되살린다.

**Architecture:** 떠 있는 창도 `static/index.html`을 `?float=<key>`로 연다. 화면은 `body.float` 클래스로 상단 바·사이드바·처리 필요·요약을 숨기고 기존 `renderDetail`로 대화 카드만 그린다. 메인 프로세스는 `Map<key, BrowserWindow>`로 창을 관리하고, `onChange`에서 모든 떠 있는 창에 `state:changed`를 보내며 감시 목록에서 빠진 대화의 창은 닫는다. 위치·크기는 설정 키 `floatWindows`에 저장한다.

**Tech Stack:** Electron, TypeScript(`tsc`), `node:test`, 인라인 JS(`static/index.html`)

설계: `docs/superpowers/specs/2026-12-07-floating-chat-design.md`

**주의:** 실사용 앱이 자동 전송 모드다. 검증 때 `npm start`로 앱을 띄우거나 실사용 앱을 재시작하지 않는다. 자동 검증은 `npm test`까지, 창 동작은 사용자가 확인한다.

---

## 파일

- Modify: `src/windowState.ts` — `restoreBounds`가 기본·최소 크기를 인자로 받게 한다 (기본값은 지금 값)
- Create: `src/floatWindows.ts` — 떠 있는 창 목록 저장값 파싱·갱신 (순수 함수)
- Create: `src/floatWindows.test.ts`
- Modify: `src/main.ts` — 창 열기·저장·되살리기·상태 알림·우클릭 메뉴
- Modify: `static/index.html` — 떠 있는 창 모드
- Modify: `README.md` — 우클릭 메뉴 표에 한 줄

---

### Task 1: 떠 있는 창 목록과 위치 복원 (순수 로직)

**Files:**
- Modify: `src/windowState.ts`
- Create: `src/floatWindows.ts`
- Test: `src/floatWindows.test.ts`

- [ ] **Step 1: 실패하는 테스트 작성**

`src/floatWindows.test.ts`:

```ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOAT_DEFAULT, FLOAT_MIN, parseFloatWindows, pruneFloatWindows, removeFloatWindow, upsertFloatWindow } from './floatWindows.js';
import { restoreBounds } from './windowState.js';

const screen = [{ x: 0, y: 25, width: 1728, height: 1092 }];
const a = { key: 'C1:1.0', x: 10, y: 40, width: 400, height: 600 };
const b = { key: 'D2', x: 500, y: 40, width: 380, height: 560 };

test('저장값이 없거나 깨졌으면 빈 목록', () => {
  assert.deepEqual(parseFloatWindows(null), []);
  assert.deepEqual(parseFloatWindows(''), []);
  assert.deepEqual(parseFloatWindows('{깨짐'), []);
  assert.deepEqual(parseFloatWindows('{"key":"C1"}'), []);
});

test('잘못된 항목만 버리고 나머지는 살린다', () => {
  const raw = JSON.stringify([a, { key: '', x: 0, y: 0, width: 1, height: 1 }, { key: 'X', x: 'a' }, null, { ...b, extra: 1 }]);
  assert.deepEqual(parseFloatWindows(raw), [a, b]);
});

test('감시 목록에 없는(보관·삭제된) 대화는 뺀다', () => {
  assert.deepEqual(pruneFloatWindows([a, b], new Set(['D2'])), [b]);
});

test('같은 대화는 위치만 갱신하고, 닫으면 뺀다', () => {
  const moved = { ...a, x: 99 };
  assert.deepEqual(upsertFloatWindow([a, b], moved), [b, moved]);
  assert.deepEqual(upsertFloatWindow([], a), [a]);
  assert.deepEqual(removeFloatWindow([a, b], 'C1:1.0'), [b]);
});

test('떠 있는 창 크기로 위치를 복원한다', () => {
  assert.deepEqual(restoreBounds(null, screen, FLOAT_DEFAULT, FLOAT_MIN), { width: 380, height: 560 });
  assert.deepEqual(restoreBounds(a, screen, FLOAT_DEFAULT, FLOAT_MIN), { x: 10, y: 40, width: 400, height: 600 });
  assert.deepEqual(restoreBounds({ ...a, width: 100, height: 100 }, screen, FLOAT_DEFAULT, FLOAT_MIN), { x: 10, y: 40, width: 300, height: 360 });
  assert.deepEqual(restoreBounds({ ...a, x: 5000 }, screen, FLOAT_DEFAULT, FLOAT_MIN), { width: 400, height: 600 });
});
```

- [ ] **Step 2: 실패 확인**

Run: `npx tsc`
Expected: FAIL — `Cannot find module './floatWindows.js'`, `restoreBounds` 인자 개수 오류

- [ ] **Step 3: `restoreBounds` 일반화**

`src/windowState.ts`의 `restoreBounds`를 다음으로 바꾼다 (메인 창 호출부는 그대로 동작):

```ts
// def·min을 주지 않으면 메인 창 크기. 떠 있는 창은 자기 크기를 넘긴다
export function restoreBounds(
  saved: Rect | null,
  workAreas: Rect[],
  def: { width: number; height: number } = DEFAULT,
  min: { width: number; height: number } = MIN,
): Partial<Rect> {
  if (!saved) return def;
  const size = { width: Math.max(saved.width, min.width), height: Math.max(saved.height, min.height) };
  return workAreas.some((a) => visibleOn(saved, a)) ? { ...size, x: saved.x, y: saved.y } : size;
}
```

주의: 저장값이 없을 때 `def` 객체를 그대로 돌려주면 호출부가 바꿀 위험이 있지만, 지금 코드도 `DEFAULT`를 그대로 돌려주고 호출부는 펼쳐서만 쓴다. 그대로 둔다.

- [ ] **Step 4: `src/floatWindows.ts` 작성**

```ts
// 떠 있는 채팅 창: 어떤 대화 창이 어디에 떠 있었는지 기억했다가 다음 실행 때 되살린다.
// 설정 키 floatWindows에 [{key, x, y, width, height}] JSON으로 저장한다.
import type { Rect } from './windowState.js';

export type FloatWindow = Rect & { key: string };

export const FLOAT_DEFAULT = { width: 380, height: 560 };
export const FLOAT_MIN = { width: 300, height: 360 };

export function parseFloatWindows(raw: string | null): FloatWindow[] {
  if (!raw) return [];
  try {
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list
      .filter((f) => f && typeof f.key === 'string' && f.key !== '' && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(f[k])))
      .map(({ key, x, y, width, height }) => ({ key, x, y, width, height }));
  } catch {
    return [];
  }
}

// 감시 목록에서 빠진(보관·삭제·만료) 대화는 되살리지 않는다
export const pruneFloatWindows = (list: FloatWindow[], liveKeys: Set<string>) => list.filter((f) => liveKeys.has(f.key));

export const removeFloatWindow = (list: FloatWindow[], key: string) => list.filter((f) => f.key !== key);

export const upsertFloatWindow = (list: FloatWindow[], entry: FloatWindow) => [...removeFloatWindow(list, entry.key), entry];
```

- [ ] **Step 5: 통과 확인**

Run: `npm test`
Expected: PASS — 새 테스트 5개와 기존 `windowState.test.ts` 4개 포함 전부 통과

- [ ] **Step 6: 커밋**

```bash
git add src/windowState.ts src/floatWindows.ts src/floatWindows.test.ts
git commit -m "feat: 떠 있는 채팅 창 위치 저장값과 복원"
```

---

### Task 2: 메인 프로세스 — 창 열기·알림·저장·되살리기

**Files:**
- Modify: `src/main.ts`

- [ ] **Step 1: import 추가**

`src/main.ts` 상단 `windowState.js` import 아래에:

```ts
import { FLOAT_DEFAULT, FLOAT_MIN, parseFloatWindows, pruneFloatWindows, removeFloatWindow, upsertFloatWindow, type FloatWindow } from './floatWindows.js';
```

- [ ] **Step 2: 우클릭 메뉴에 항목 추가**

`watch:contextMenu`의 `Menu.buildFromTemplate([` 첫 항목 앞에:

```ts
      { label: '떠 있는 창으로 열기', click: () => openFloat(key) },
      { type: 'separator' as const },
```

- [ ] **Step 3: 메인 창을 닫으면 앱을 끝낸다**

`win.on('close', saveWindow);` 아래에:

```ts
  // 떠 있는 창이 남아 있어도 메인 창을 닫으면 앱을 끝낸다
  win.on('closed', () => app.quit());
```

- [ ] **Step 4: `onChange`를 떠 있는 창까지 넓힌다**

기존:

```ts
  const onChange = () => {
    win.webContents.send('state:changed');
    updateBadge();
  };
  updateBadge();
```

를 다음으로 바꾼다:

```ts
  // 떠 있는 채팅 창: 대화 key마다 하나. 앱이 끝나서 닫히는 창은 되살릴 목록에 남긴다
  const floats = new Map<string, BrowserWindow>();
  let floatList = parseFloatWindows(store.getSetting('floatWindows', ''));
  const saveFloatList = () => store.setSetting('floatWindows', JSON.stringify(floatList));
  let quitting = false;
  app.on('before-quit', () => { quitting = true; });

  function openFloat(key: string, saved: FloatWindow | null = null) {
    const open = floats.get(key);
    if (open) {
      if (open.isMinimized()) open.restore();
      open.focus();
      return;
    }
    const fw = new BrowserWindow({
      ...restoreBounds(saved, screen.getAllDisplays().map((d) => d.workArea), FLOAT_DEFAULT, FLOAT_MIN),
      minWidth: FLOAT_MIN.width,
      minHeight: FLOAT_MIN.height,
      icon,
      // 제목줄은 OS 기본. 제목은 화면이 document.title로 대화 이름을 넣는다
      ...(isMac ? {} : { autoHideMenuBar: true }),
      backgroundColor: '#f6f5fb',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
      },
    });
    floats.set(key, fw);
    let timer: NodeJS.Timeout | undefined;
    const save = () => {
      clearTimeout(timer);
      if (fw.isDestroyed() || fw.isMinimized()) return;
      floatList = upsertFloatWindow(floatList, { key, ...fw.getBounds() });
      saveFloatList();
    };
    const saveLater = () => {
      clearTimeout(timer);
      timer = setTimeout(save, 500);
    };
    fw.on('resize', saveLater);
    fw.on('move', saveLater);
    fw.on('closed', () => {
      clearTimeout(timer);
      floats.delete(key);
      if (quitting) return;
      floatList = removeFloatWindow(floatList, key);
      saveFloatList();
    });
    fw.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
    fw.webContents.on('will-navigate', (e) => e.preventDefault());
    void fw.loadFile(path.join(__dirname, '..', 'static', 'index.html'), { query: { float: key } });
    save(); // 한 번도 옮기지 않고 앱을 꺼도 되살리도록
  }

  const onChange = () => {
    win.webContents.send('state:changed');
    // 보관·삭제·만료로 목록에서 빠진 대화의 떠 있는 창은 닫는다
    const live = new Set(store.listWatches().map((w) => w.key));
    for (const [key, fw] of floats) {
      if (live.has(key)) fw.webContents.send('state:changed');
      else fw.close();
    }
    updateBadge();
  };
  updateBadge();

  // 지난번에 떠 있던 창을 되살린다. 그사이 목록에서 빠진 대화는 건너뛴다
  floatList = pruneFloatWindows(floatList, new Set(store.listWatches().map((w) => w.key)));
  saveFloatList();
  for (const f of floatList) openFloat(f.key, f);
```

참고: `openFloat`은 `boot()` 안의 함수 선언이라 위쪽 `watch:contextMenu` 핸들러에서 불러도 된다(호출은 화면이 뜬 뒤). `icon`·`isMac`은 이 코드보다 위에서 선언된다.

- [ ] **Step 5: 컴파일·테스트**

Run: `npm test`
Expected: PASS (타입 오류 없음)

- [ ] **Step 6: 커밋**

```bash
git add src/main.ts
git commit -m "feat: 대화를 떠 있는 창으로 열고 다음 실행 때 되살린다"
```

---

### Task 3: 화면 — 떠 있는 창 모드

**Files:**
- Modify: `static/index.html`

- [ ] **Step 1: CSS 추가**

`@media (max-width: 1150px) { ... }` 블록 바로 아래에 (미디어 쿼리보다 뒤에 있어야 좁은 창에서도 이긴다):

```css
    /* 떠 있는 창: 대화 카드만 창을 채운다. 제목은 OS 제목줄에 */
    body.float .topbar, body.float .sidebar, body.float #sideDivider, body.float #inboxSec, body.float .detail-head { display: none; }
    body.float .main { grid-template-columns: minmax(0, 1fr); }
    body.float .content { padding: 8px; }
    body.float .detail-body { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
```

- [ ] **Step 2: 모드 판정**

`document.body.classList.add(api.platform);` 아래에:

```js
    // 떠 있는 창: 주소의 ?float=<key> 대화 하나만 보여 준다
    const FLOAT = new URLSearchParams(location.search).get('float');
    if (FLOAT) document.body.classList.add('float');
```

- [ ] **Step 3: 선택을 그 대화로 고정**

`let selected = null;` → `let selected = FLOAT;`

- [ ] **Step 4: `renderDetail`에서 제목·요약 패널 처리**

`$('detailTitle').textContent = titleOf(key);` 아래에:

```js
      if (FLOAT) document.title = titleOf(key);
```

그리고

```js
      $('detail').replaceChildren(el('div', { className: 'detail-body' }, el('div', { className: 'card tl-card' }, tl, box), divider, side));
      if (sameConv && hadFocus) { const ta = box.querySelector('textarea'); ta.focus(); ta.setSelectionRange(...hadFocus); }
      makeResizer(divider, '--sum-w', 340, 260, (x) => divider.parentElement.getBoundingClientRect().right - x - 6, () => divider.parentElement.clientWidth - 320);
```

를 다음으로 바꾼다:

```js
      const card = el('div', { className: 'card tl-card' }, tl, box);
      // 떠 있는 창은 요약 패널 없이 대화 카드만
      $('detail').replaceChildren(FLOAT ? el('div', { className: 'detail-body' }, card) : el('div', { className: 'detail-body' }, card, divider, side));
      if (sameConv && hadFocus) { const ta = box.querySelector('textarea'); ta.focus(); ta.setSelectionRange(...hadFocus); }
      if (!FLOAT) makeResizer(divider, '--sum-w', 340, 260, (x) => divider.parentElement.getBoundingClientRect().right - x - 6, () => divider.parentElement.clientWidth - 320);
```

- [ ] **Step 5: 광고와 첫 설정 화면은 메인 창에서만**

`function renderAd(url) {` 첫 줄에:

```js
      if (FLOAT) return;
```

맨 아래 `loadSetup().then((s) => { if (!s.running && !(s.tokens && s.persona)) $('setup').hidden = false; });` 를:

```js
    if (!FLOAT) loadSetup().then((s) => { if (!s.running && !(s.tokens && s.persona)) $('setup').hidden = false; });
```

- [ ] **Step 6: 컴파일·테스트**

Run: `npm test`
Expected: PASS (화면 코드는 테스트 대상이 아니지만 깨진 곳이 없는지 확인)

- [ ] **Step 7: 커밋**

```bash
git add static/index.html
git commit -m "feat: 떠 있는 창에서는 대화 카드만 보여 준다"
```

---

### Task 4: README

**Files:**
- Modify: `README.md` (`### 대화 목록 우클릭 메뉴` 표)

- [ ] **Step 1: 표 첫 행 앞에 추가**

```md
| 떠 있는 창으로 열기 | 이 대화만 작은 창으로 따로 띄웁니다. 대화·초안 승인·직접 답장을 그 창에서 합니다. 여러 개 띄울 수 있고, 앱을 다시 켜면 그 자리에 되살립니다. 보관·삭제하면 닫힙니다 |
```

- [ ] **Step 2: 커밋**

```bash
git add README.md
git commit -m "docs: README에 떠 있는 창"
```

---

### Task 5: 사용자 확인 (수동)

실사용 앱을 건드리지 않으므로 사용자가 다음을 확인한다.

1. 사이드바 채팅 우클릭 → **떠 있는 창으로 열기** → 작은 창에 그 대화만, 제목줄에 대화 이름
2. 같은 대화로 한 번 더 → 새 창 없이 기존 창이 앞으로
3. 새 메시지·초안이 떠 있는 창에도 실시간으로 나타나고, 초안 보내기·직접 답장이 된다
4. 그 대화를 보관 → 떠 있는 창이 닫힌다
5. 창을 옮기고 앱 종료 → 다시 켜면 같은 자리에 뜬다. 직접 닫은 창은 다시 뜨지 않는다
6. 메인 창을 닫으면 떠 있는 창도 닫히고 앱이 끝난다
