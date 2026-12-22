import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, nativeTheme, Notification, screen, shell, Tray } from 'electron';
import { startGateway } from './slack/gateway.js';
import { createConnector } from './slack/connector.js';
import { createConversationReader } from './slack/conversation.js';
import { hasPersona, loadMyScope, loadPersona } from './responder/draft.js';
import { badgeCount, openStore, type WatchMode } from './store/db.js';
import { createEngine } from './engine.js';
import { providerById, PROVIDERS } from './llm/providers.js';
import { RISK_PRESETS, SETTINGS, parseDirs, parseGroups, parseKeywordMap, validateSetting } from './ctl/settings.js';
import { cachedProjects } from './projects.js';
import { crossedTime } from './workClock.js';
import { AUTO_ELIGIBLE } from './responder/policy.js';
import { DB_PATH, NOTES_DIR, migrateLegacyData } from './paths.js';
import { loadTokens, saveTokens, verifyTokens, type Tokens } from './setup.js';
import { collectPersona } from './persona/collect.js';
import { analyzePersona } from './persona/analyze.js';
import { inline, toBlocks, oneLine } from './slack/mrkdwn.js';
import { WINDOW_MIN, parseWindowState, restoreBounds } from './windowState.js';
import { FLOAT_DEFAULT, FLOAT_MIN, parseFloatWindows, pruneFloatWindows, removeFloatWindow, upsertFloatWindow, type FloatWindow } from './floatWindows.js';
import { buildDeepLink, buildPermalink } from './slack/permalink.js';
import { SCOPES, buildManifest, createAppUrl, toYaml, type ManifestOptions } from './slack/manifest.js';
import { parseFilenamesPlist, parseUriList } from './clipboardFiles.js';

// 직접 답장에 붙인 파일. 붙여넣은 이미지는 내용(data), 끌어다 놓거나 복사한 파일은 경로(path)로 온다
type Attachment = { name: string; path?: string; data?: Uint8Array };
const MAX_FILE = 1024 ** 3; // Slack 파일 한도 1GB

async function loadAttachment(a: Attachment): Promise<{ filename: string; data: Uint8Array }> {
  if (a.data) return { filename: a.name, data: a.data };
  if (!a.path) throw new Error(`${a.name}: 파일 경로가 없습니다`);
  const st = await fs.promises.stat(a.path);
  if (!st.isFile()) throw new Error(`${a.name}: 폴더는 보낼 수 없습니다`);
  if (st.size > MAX_FILE) throw new Error(`${a.name}: Slack 파일 한도(1GB)를 넘습니다`);
  return { filename: path.basename(a.path).normalize('NFC'), data: await fs.promises.readFile(a.path) };
}

// Finder·탐색기에서 복사한 파일 경로. 붙여넣기 이벤트에는 첫 파일 하나만 와서 OS 클립보드 형식을 직접 읽는다
async function clipboardFilePaths(): Promise<string[]> {
  const [item] = await clipboard.read();
  if (!item) return [];
  const text = async (type: string) => (item.types.includes(type) ? (item.getType(type) as Promise<Blob>).then((b) => b.text()) : '');
  // macOS는 text/uri-list에 첫 파일만 담겨서 여러 파일이 다 있는 NSFilenamesPboardType을 먼저 본다
  const list = parseFilenamesPlist(await text('electron application/osclipboard;format="NSFilenamesPboardType"'));
  return list.length ? list : parseUriList(await text('text/uri-list'));
}

// 요약 패널: 한 줄 요약·요점·내 할 일은 서식 조각으로도 넘긴다
function summaryView(body: { headline: string; points: string[]; my_todos: string[] }, row: { basis_ts: string; created_at: number }) {
  return {
    ...body,
    headline_parts: inline(body.headline),
    point_parts: body.points.map(inline),
    todo_parts: body.my_todos.map(inline),
    basis_ts: row.basis_ts,
    created_at: row.created_at,
  };
}

// 코드 보고 다시 쓰기가 남긴 조사 노트 수 (설정 화면 안내용)
function countNotes(): number {
  try {
    return fs.readdirSync(NOTES_DIR).filter((f) => f.endsWith('.md')).length;
  } catch {
    return 0;
  }
}

// second-instance가 떠 있는 창이 아니라 메인 창을 앞으로 가져오도록
let mainWin: BrowserWindow | undefined;

async function boot() {
  migrateLegacyData(); // 이름이 slmmury이던 때의 데이터 폴더를 옮긴다. DB를 열기 전에
  const store = openStore(DB_PATH);

  // 화면이 뜨자마자 상태를 요청하므로 IPC 핸들러를 먼저 등록한다
  let myUserId = '';
  let teamUrl = '';
  let teamId = '';
  let scopes: string[] = [];
  let engine: ReturnType<typeof createEngine> | undefined;
  let reader: ReturnType<typeof createConversationReader> | undefined;
  // 연결은 닿지 않는 서버 주소에 걸리면 끝나지 않는다. 그때는 화면의 "Slack 다시 연결"로 새로 시도한다
  const connector = createConnector(
    (isLive) => {
      const tokens = loadTokens();
      if (!tokens) throw new Error('Slack 토큰이 없습니다');
      return startGateway({
        userToken: tokens.userToken,
        appToken: tokens.appToken,
        onMessage: (e) => {
          if (!isLive()) return; // 지금 쓰는 연결이 아니면 버린다 (같은 메시지 두 번 처리 방지)
          void engine?.handleEvent(e).catch((err) => console.error('[engine] 이벤트 처리 실패', err));
        },
      });
    },
    (g) => g.app.stop(),
  );

  const ready = () => {
    if (!engine) throw new Error('Slack 연결 중입니다');
    return engine;
  };
  ipcMain.handle('state:get', () => ({
    me: myUserId,
    scopes, // 토큰에 붙은 권한. 파일 첨부·리액션 버튼을 켤지 정한다
    emojiPanel: app.isEmojiPanelSupported(),
    settings: Object.fromEntries(Object.entries(SETTINGS).map(([k, def]) => [k, store.getSetting(k, def.fallback)])),
    models: providerById(store.getSetting('agent', 'claude')).models,
    efforts: providerById(store.getSetting('agent', 'claude')).efforts,
    providers: Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, { models: p.models, efforts: p.efforts, labels: p.labels ?? {}, defaultLlm: p.defaultLlm }])),
    autoEligible: AUTO_ELIGIBLE,
    riskPresets: RISK_PRESETS,
    autoScope: loadMyScope(), // 말투 분석이 뽑은 담당 업무 (설정 화면 안내용)
    codeNotes: countNotes(),
    projects: cachedProjects(parseDirs(store.getSetting('projectDirs', 'none')), parseKeywordMap(store.getSetting('projectKeywords', '{}'))), // 폴더별 키워드 (설정 화면용)
    openDrafts: store.listOpenDrafts(),
    watches: store.listWatches().map((w) => ({ ...w, last_text: w.last_text && oneLine(w.last_text), root_line: w.root_line && oneLine(w.root_line) })),
    channelNotes: store.listChannelNotes(), // 채널 ID → 채널 코멘트
    timers: engine?.timers() ?? { judge: {}, running: [], send: {} },
    slack: connector.connecting ? 'connecting' : engine ? 'connected' : 'off', // 화면의 연결 상태·다시 연결 버튼용
  }));
  // AI 실행 방식을 고를 때 그 CLI의 모델 목록을 다시 읽는다 (목록이 고정인 provider는 그대로)
  ipcMain.handle('agent:loadCatalog', async (_ev, id: string) => {
    await PROVIDERS[id]?.loadCatalog?.();
  });
  ipcMain.handle('settings:set', (_ev, key: string, value: string) => {
    const agentId = key === 'agent' ? value : store.getSetting('agent', 'claude');
    const err = validateSetting(key, value, agentId);
    if (err) throw new Error(err);
    store.setSetting(key, value);
    onChange();
  });
  ipcMain.handle('watch:setMode', (_ev, key: string, mode: WatchMode) => {
    store.setWatchMode(key, mode);
    onChange();
  });
  ipcMain.handle('watch:setName', (_ev, key: string, name: string | null) => {
    store.setWatchPinnedName(key, name);
    onChange();
  });
  ipcMain.handle('watch:setLlm', (_ev, key: string, model: string | null, effort: string | null) => {
    store.setWatchLlm(key, model, effort);
    onChange();
  });
  ipcMain.handle('watch:setNote', (_ev, key: string, note: string | null) => {
    store.setWatchNote(key, note);
    onChange();
  });
  ipcMain.handle('channel:setNote', (_ev, channel: string, note: string | null) => {
    store.setChannelNote(channel, note);
    onChange();
  });
  ipcMain.handle('watch:seen', (_ev, key: string, ts: string) => {
    if (store.markSeen(key, ts)) onChange();
  });
  ipcMain.handle('conversation:get', async (_ev, key: string) => {
    const w = store.getWatch(key);
    if (!w) throw new Error('감시 중인 대화가 아닙니다');
    const e = ready();
    const messages = await e.read(w.channel, w.root_ts);
    e.remember(key, messages, w.root_ts === null);
    const summary = store.latestSummary(key);
    // 화면에 보이는 가장 오래된 메시지보다 오래된 초안 기록은 보내지 않는다. 스레드 본문은 긴 스레드에서도 늘 맨 앞에 붙으므로 기준에서 뺀다
    const oldestShown = messages.find((m) => m.ts !== w.root_ts)?.ts ?? null;
    return {
      me: myUserId,
      messages: messages.map((m) => ({ ...m, blocks: toBlocks(m.text) })),
      drafts: store.listDraftsByKey(key, oldestShown).map((d) => ({ ...d, blocks: toBlocks(d.final_text ?? d.draft_text) })),
      summary: summary && summaryView(JSON.parse(summary.body), summary),
    };
  });
  // 위로 스크롤: before보다 오래된 메시지 한 페이지와 그 범위의 초안 기록
  ipcMain.handle('conversation:older', async (_ev, key: string, before: string) => {
    const w = store.getWatch(key);
    if (!w) throw new Error('감시 중인 대화가 아닙니다');
    ready();
    const page = await reader!.readOlder(w.channel, w.root_ts, before);
    const oldest = page.messages[0]?.ts ?? before;
    return {
      messages: page.messages.map((m) => ({ ...m, blocks: toBlocks(m.text) })),
      drafts: store.listDraftsByKey(key, oldest).map((d) => ({ ...d, blocks: toBlocks(d.final_text ?? d.draft_text) })),
      before: page.before,
    };
  });
  // 대화 목록 우클릭 메뉴. 항목은 여기에 추가한다
  ipcMain.handle('watch:contextMenu', (_ev, key: string) => {
    const w = store.getWatch(key);
    if (!w) return;
    const openApp = () => void shell.openExternal(buildDeepLink(teamId, w.channel, w.root_ts));
    Menu.buildFromTemplate([
      { label: '떠 있는 창으로 열기', click: () => openFloat(key) },
      { type: 'separator' as const },
      { label: '이름 고정·수정', click: () => win.webContents.send('watch:rename', key) },
      ...(w.pinned_name ? [{ label: '이름 고정 해제', click: () => { store.setWatchPinnedName(key, null); onChange(); } }] : []),
      { type: 'separator' as const },
      { label: 'Slack 앱에서 열기', enabled: teamId !== '', click: openApp },
      { label: '브라우저로 열기', enabled: teamUrl !== '', click: () => void shell.openExternal(buildPermalink(teamUrl, w.channel, w.root_ts)) },
      { type: 'separator' },
      {
        label: '원문 링크 복사',
        enabled: teamUrl !== '',
        click: () => {
          clipboard.writeText(buildPermalink(teamUrl, w.channel, w.root_ts));
          win.webContents.send('toast', '원문 링크를 복사했습니다');
        },
      },
      { type: 'separator' },
      { label: '보관', click: () => ready().archive(key) },
      {
        label: '대화창 삭제',
        click: async () => {
          const { response } = await dialog.showMessageBox(win, {
            type: 'warning',
            buttons: ['삭제', '취소'],
            defaultId: 1,
            cancelId: 1,
            message: '이 대화를 삭제할까요?',
            detail: 'DB에서 완전히 지워지고, 이후 이 대화의 메시지는 감지하지 않습니다.',
          });
          if (response === 0) ready().forget(key);
        },
      },
    ]).popup({ window: win });
  });
  ipcMain.handle('archive:list', () => store.listArchived());
  ipcMain.handle('archive:restore', (_ev, key: string) => ready().restore(key));
  ipcMain.handle('archive:delete', async (_ev, key: string) => {
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: ['삭제', '취소'],
      defaultId: 1,
      cancelId: 1,
      message: '보관한 대화를 삭제할까요?',
      detail: 'DB에서 완전히 지워지고, 이후 이 대화의 메시지는 감지하지 않습니다.',
    });
    if (response === 0) ready().forget(key);
  });
  ipcMain.handle('draft:request', (_ev, key: string, hint: string, withCode: boolean) => ready().requestDraft(key, hint, withCode));
  ipcMain.handle('notes:open', async () => {
    fs.mkdirSync(NOTES_DIR, { recursive: true });
    const err = await shell.openPath(NOTES_DIR);
    if (err) throw new Error(err);
  });
  // 설정의 "폴더 추가". 취소하면 빈 배열
  ipcMain.handle('dialog:pickFolders', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'multiSelections'] });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle('watch:openSlack', (_ev, key: string) => {
    const w = store.getWatch(key);
    if (w && teamId) return shell.openExternal(buildDeepLink(teamId, w.channel, w.root_ts));
  });
  ipcMain.handle('summary:run', (_ev, key: string) => ready().summarize(key));
  ipcMain.handle('summary:runStale', () => ready().summarizeStale());
  ipcMain.handle('work:clockIn', () => ready().clockIn());
  ipcMain.handle('link:add', (_ev, url: string) => ready().addLink(url));
  ipcMain.handle('draft:hold', (_ev, id: number) => ready().hold(id));
  ipcMain.handle('draft:send', (_ev, id: number, text: string) => ready().send(id, text));
  ipcMain.handle('message:reply', async (_ev, key: string, text: string, files: Attachment[] = []) => {
    const e = ready();
    return e.reply(key, text, await Promise.all(files.map(loadAttachment)));
  });
  ipcMain.handle('message:react', (_ev, key: string, ts: string, name: string, on: boolean) => ready().react(key, ts, name, on));
  // macOS 파일 이름은 자모가 풀린 NFD로 오기도 해서 Slack에 보일 이름은 NFC로 맞춘다
  ipcMain.handle('clipboard:files', async () => {
    const paths = await clipboardFilePaths().catch(() => []);
    return paths.filter((p) => fs.existsSync(p)).map((p) => ({ name: path.basename(p).normalize('NFC'), path: p, size: fs.statSync(p).size }));
  });
  ipcMain.handle('emoji:panel', () => app.showEmojiPanel());
  ipcMain.handle('draft:ignore', (_ev, id: number) => ready().ignore(id));

  // 첫 실행 설정
  ipcMain.handle('setup:status', async () => ({
    claude: await PROVIDERS.claude.check(),
    codex: await PROVIDERS.codex.check(),
    tokens: loadTokens() !== null,
    persona: hasPersona(),
    running: engine !== undefined,
  }));
  ipcMain.handle('setup:saveTokens', async (_ev, t: Tokens) => {
    const who = await verifyTokens(t);
    return { ...who, ...saveTokens(t) };
  });
  ipcMain.handle('setup:learn', async (_ev, months: number) => {
    const tokens = loadTokens();
    if (!tokens) throw new Error('Slack 토큰을 먼저 저장하세요');
    const log = (line: string) => win.webContents.send('setup:log', line);
    await collectPersona(tokens.userToken, months, 1000, log);
    log('말투 분석 중… (1~3분)');
    await analyzePersona(log, store.getSetting('agent', 'claude'));
  });
  ipcMain.handle('setup:start', () => start());
  ipcMain.handle('slack:reconnect', () => connect());
  ipcMain.handle('setup:manifest', (_ev, o: ManifestOptions) => {
    const m = buildManifest(o);
    return { yaml: toYaml(m), url: createAppUrl(m) };
  });
  ipcMain.handle('setup:scopes', () => SCOPES);
  // 메시지 속 링크: 클릭하면 기본 브라우저로, 우클릭하면 열기·복사 메뉴
  const safeUrl = (url: string) => {
    if (!/^(https?:|mailto:)/i.test(url)) throw new Error('열 수 없는 주소입니다');
    return url;
  };
  ipcMain.handle('link:open', (_ev, url: string) => shell.openExternal(safeUrl(url)));
  ipcMain.handle('link:contextMenu', (_ev, url: string, text: string) => {
    safeUrl(url);
    const items: Electron.MenuItemConstructorOptions[] = [
      { label: '링크 열기', click: () => void shell.openExternal(url) },
      { label: '링크 주소 복사', click: () => clipboard.writeText(url) },
    ];
    if (text && text !== url) items.push({ label: '링크 텍스트 복사', click: () => clipboard.writeText(text) });
    Menu.buildFromTemplate(items).popup();
  });
  ipcMain.handle('setup:copy', (_ev, text: string) => clipboard.writeText(text));
  // Slack 페이지만 연다
  ipcMain.handle('setup:openSlack', (_ev, url: string) => {
    if (!url.startsWith('https://api.slack.com/')) throw new Error('Slack 주소가 아닙니다');
    return shell.openExternal(url);
  });

  const icon = path.join(__dirname, '..', 'assets', 'icon.png');
  app.dock?.setIcon(icon);
  const isMac = process.platform === 'darwin';
  // 지난번 창 크기·위치로 연다
  const savedWindow = parseWindowState(store.getSetting('windowState', ''));
  const win = new BrowserWindow({
    ...restoreBounds(savedWindow, screen.getAllDisplays().map((d) => d.workArea)),
    minWidth: WINDOW_MIN.width,
    minHeight: WINDOW_MIN.height,
    icon,
    // macOS는 제목줄을 숨기고 신호등 버튼을 상단 바 위에 얹는다. Windows·Linux는 OS 기본 제목줄
    ...(isMac ? { titleBarStyle: 'hiddenInset' as const, trafficLightPosition: { x: 16, y: 18 } } : { autoHideMenuBar: true }),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#fcfcfc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      autoplayPolicy: 'no-user-gesture-required', // 알림 소리는 클릭 없이 재생한다
    },
  });
  // 광고 iframe 등에서 새 창을 열려고 하면 앱 창 대신 기본 브라우저로. 앱 화면 자체는 다른 주소로 이동하지 않는다
  if (savedWindow?.maximized) win.maximize();
  // 최대화 중에도 되돌릴 크기(normal bounds)를 저장한다
  let saveTimer: NodeJS.Timeout | undefined;
  const saveWindow = () => {
    clearTimeout(saveTimer);
    if (win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
    store.setSetting('windowState', JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() }));
  };
  const saveLater = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveWindow, 500);
  };
  win.on('resize', saveLater);
  win.on('move', saveLater);
  win.on('maximize', saveLater);
  win.on('unmaximize', saveLater);
  win.on('close', saveWindow);
  // 떠 있는 창이 남아 있어도 메인 창을 닫으면 앱을 끝낸다
  win.on('closed', () => app.quit());
  mainWin = win;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  await win.loadFile(path.join(__dirname, '..', 'static', 'index.html'));
  // 앱 아이콘 뱃지: macOS 독·Linux는 숫자, Windows는 작업 표시줄 아이콘에 빨간 점
  const redDot = (() => {
    const n = 16;
    const buf = Buffer.alloc(n * n * 4);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++)
        if ((x - 7.5) ** 2 + (y - 7.5) ** 2 <= 7.5 ** 2) buf.set([0x4d, 0x48, 0xe5, 0xff], (y * n + x) * 4); // BGRA
    return nativeImage.createFromBitmap(buf, { width: n, height: n });
  })();
  let lastBadge = -1;
  const updateBadge = () => {
    if (win.isDestroyed()) return; // 종료 중
    const count = badgeCount(store.listWatches());
    if (count === lastBadge) return;
    lastBadge = count;
    if (process.platform === 'win32') win.setOverlayIcon(count ? redDot : null, count ? `처리 필요 ${count}건` : '');
    else app.setBadgeCount(count);
    if (isMac) tray.setTitle(count ? String(count) : ''); // 메뉴 막대에서 아이콘 옆 숫자
    tray.setToolTip(count ? `Nunchi · 처리 필요 ${count}건` : 'Nunchi');
  };

  // 메뉴 막대(Windows·Linux는 알림 영역) 아이콘. macOS는 다크 모드에 맞춰 색이 바뀌는 템플릿 이미지를 쓴다
  const tray = new Tray(isMac ? path.join(__dirname, '..', 'assets', 'trayTemplate.png') : nativeImage.createFromPath(icon).resize({ width: 16, height: 16 }));
  const showMain = () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  const updateTrayMenu = () => {
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '메인 창 가져오기', click: showMain },
      { type: 'separator' },
      {
        label: '알림 소리',
        type: 'checkbox',
        checked: store.getSetting('notifySound', SETTINGS.notifySound.fallback) === 'on',
        click: (item) => {
          store.setSetting('notifySound', item.checked ? 'on' : 'off');
          onChange();
        },
      },
      { type: 'separator' },
      { label: '종료', click: () => app.quit() },
    ]));
  };
  // 새 메시지 알림. 소리는 OS 기본음 대신 앱의 샘플 소리를 화면에서 재생한다 (설정이 무음이면 소리 없이)
  const notify = (title: string, body: string) => {
    const n = new Notification({ title, body, silent: true });
    n.on('click', showMain);
    n.show();
    if (store.getSetting('notifySound', SETTINGS.notifySound.fallback) === 'on' && !win.isDestroyed()) win.webContents.send('sound:play');
  };
  // 떠 있는 채팅 창: 대화 key마다 하나. 앱이 끝나서 닫히는 창은 되살릴 목록에 남긴다
  const floats = new Map<string, BrowserWindow>();
  let floatList = parseFloatWindows(store.getSetting('floatWindows', ''));
  const saveFloatList = () => store.setSetting('floatWindows', JSON.stringify(floatList));
  let quitting = false;
  app.on('before-quit', () => { quitting = true; });
  // Windows 종료·로그오프는 before-quit 없이 창을 닫는다
  win.on('session-end', () => { quitting = true; });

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
      backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#fcfcfc',
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
      },
    });
    floats.set(key, fw);
    let timer: NodeJS.Timeout | undefined;
    const save = () => {
      clearTimeout(timer);
      if (fw.isDestroyed() || fw.isMinimized() || fw.isFullScreen()) return;
      floatList = upsertFloatWindow(floatList, { key, ...fw.getNormalBounds() });
      saveFloatList();
    };
    const saveLater = () => {
      clearTimeout(timer);
      timer = setTimeout(save, 500);
    };
    fw.on('resize', saveLater);
    fw.on('move', saveLater);
    fw.on('close', save); // 닫기 직전 0.5초 안에 옮긴 위치도 남긴다
    fw.on('session-end', () => { quitting = true; });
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

  // Dock 아이콘을 누르면 이전 상태를 유지한다: 메인 창을 숨겨 둔 채 떠 있는 창만 있으면 떠 있는 창만 앞으로 나온다.
  // 보이는 창이 하나도 없을 때만 메인 창을 꺼낸다. 메인 창은 Dock·메뉴 막대 메뉴의 '메인 창 가져오기'로 부른다
  app.on('activate', () => {
    if (win.isDestroyed()) return;
    const shown = [...floats.values()].filter((fw) => !fw.isDestroyed() && fw.isVisible() && !fw.isMinimized());
    if (win.isVisible() && !win.isMinimized()) return; // 메인 창이 보이면 macOS가 알아서 창들을 앞으로 올린다
    if (shown.length === 0) return showMain();
    for (const fw of shown) fw.moveTop();
    shown[shown.length - 1].focus();
  });
  if (isMac) app.dock?.setMenu(Menu.buildFromTemplate([{ label: '메인 창 가져오기', click: showMain }]));

  const onChange = () => {
    if (win.isDestroyed()) return; // 종료 중
    win.webContents.send('state:changed');
    // 보관·삭제·만료로 목록에서 빠진 대화의 떠 있는 창은 닫는다
    const live = new Set(store.listWatches().map((w) => w.key));
    for (const [key, fw] of floats) {
      if (live.has(key)) fw.webContents.send('state:changed');
      else fw.close();
    }
    updateBadge();
    updateTrayMenu();
  };
  updateBadge();
  updateTrayMenu();

  // 지난번에 떠 있던 창을 되살린다. 그사이 목록에서 빠진 대화는 건너뛴다
  floatList = pruneFloatWindows(floatList, new Set(store.listWatches().map((w) => w.key)));
  saveFloatList();
  for (const f of floatList) openFloat(f.key, f);

  // 자동 퇴근: 지난번 확인 뒤 퇴근 시각이 지났고 근무 중이면 퇴근 처리한다. 출근은 직접 누른다
  let lastClockCheck = new Date();
  setInterval(() => {
    const now = new Date();
    const at = store.getSetting('autoOffAt', 'none');
    if (at !== 'none' && store.getSetting('paused', 'off') === 'off' && crossedTime(lastClockCheck, now, at)) {
      store.setSetting('paused', 'on');
      new Notification({ title: '퇴근 처리했습니다', body: '출근을 누를 때까지 판단·초안·자동 전송을 멈춥니다' }).show();
      onChange();
    }
    lastClockCheck = now;
  }, 30_000);

  // 토큰과 말투 데이터가 준비돼야 Slack에 연결한다. 없으면 화면이 설정 단계를 보여준다
  async function start() {
    if (engine) return;
    await connect();
  }

  // 엔진이 이미 있으면 연결만 바꾸고 엔진(판단 예약 등)은 그대로 둔다
  async function connect() {
    if (!loadTokens()) throw new Error('Slack 토큰이 없습니다');
    if (!hasPersona()) throw new Error('말투 학습을 먼저 하세요');
    onChange();
    let gateway;
    try {
      gateway = await connector.connect();
    } finally {
      onChange();
    }
    if (!gateway) return; // 더 나중에 누른 다시 연결이 이겼다
    if (engine) return console.log(`Slack 다시 연결됨 (me=${gateway.myUserId})`);
    const persona = loadPersona();
    myUserId = gateway.myUserId;
    teamUrl = gateway.teamUrl;
    teamId = gateway.teamId;
    scopes = gateway.scopes;
    reader = createConversationReader(gateway.app.client, myUserId, () => parseGroups(store.getSetting('mentionGroups', 'none')));
    engine = createEngine({
      client: gateway.app.client,
      myUserId,
      store,
      readConversation: reader,
      persona,
      notify,
      onChange,
      // agent 설정으로 provider를 고른다. 기본값은 Claude
    });

    console.log(`Socket Mode 연결됨 (me=${myUserId})`);
    onChange();
  }

  // 저장된 모델이 CLI 카탈로그에만 있는 모델일 수 있어, 엔진을 켜기 전에 고른 provider의 목록을 읽어 둔다
  await providerById(store.getSetting('agent', 'claude'))
    .loadCatalog?.()
    .catch((err) => console.error('[agent] 모델 목록 읽기 실패, 기본 목록을 씁니다', err));
  if (loadTokens() && hasPersona()) await start();
}

// Windows 알림은 AppUserModelID가 있어야 뜬다 (개발 실행은 electron.exe 경로를 쓴다)
if (process.platform === 'win32') app.setAppUserModelId(process.execPath);

// 두 번 실행되면 같은 메시지에 자동 전송도 두 번 나간다. 이미 떠 있으면 그 창을 앞으로 가져오고 끝낸다
if (!app.requestSingleInstanceLock()) {
  console.log('눈치가 이미 실행 중입니다');
  app.quit();
} else {
  app.on('second-instance', () => {
    const win = mainWin && !mainWin.isDestroyed() ? mainWin : undefined;
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.whenReady().then(boot).catch((err) => {
    console.error(err);
    app.quit();
  });
}

app.on('window-all-closed', () => app.quit());
