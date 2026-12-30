const { app, BrowserWindow, ipcMain, screen, globalShortcut, shell, Menu, Tray, dialog, nativeImage, clipboard } = require('electron');
const path = require('path');
const { fileURLToPath } = require('url');
const fs = require('fs');
const https = require('https');
const { spawn } = require('child_process');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (error) {
  autoUpdater = null;
}

const APP_NAME = '사이드메모장';
const APP_DEVELOPER = 'Seokryu';
const APP_CONTACT = 'kjseokryu@gmail.com';
const DATA_FILE = 'side-memojang-data.json';
const CURRENT_APP_VERSION = app.getVersion();
const diagnosticStore = require('./editor-diagnostic-store')(() => app.getPath('userData'), CURRENT_APP_VERSION, () => {
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.webContents.send('diagnostics:changed');
});
app.on('will-quit', () => diagnosticStore.flush());
const DISPLAY_APP_VERSION = CURRENT_APP_VERSION;

const TRUSTED_RENDERER_DIR = path.join(__dirname, '../renderer');
const MAX_IMPORT_FILE_BYTES = 256 * 1024 * 1024;
const MIN_WIDTH=280, MIN_HEIGHT=260;
let nativeDialogOpen=false;
let storageNotice='';
let flushSerial=0;
const flushRequests=new Map();
let quitFlushed=false;
let quitPending=false;
if (app.requestSingleInstanceLock && !app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on('second-instance', () => { if(panelWindow) setExpanded(true); });
function finite(value, fallback, min=-Infinity, max=Infinity) {
  const n=Number(value); return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;
}

function isTrustedRendererUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'file:') return false;
    const filePath = path.normalize(fileURLToPath(parsed));
    const trustedPath = path.normalize(TRUSTED_RENDERER_DIR);
    const relative = path.relative(trustedPath, filePath);
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
  } catch {
    return false;
  }
}

function isTrustedIpcEvent(event) {
  const senderUrl = event?.senderFrame?.url || event?.sender?.getURL?.() || '';
  return isTrustedRendererUrl(senderUrl);
}

function guardIpc(event) {
  if (!isTrustedIpcEvent(event)) {
    throw new Error('Blocked IPC call from untrusted renderer.');
  }
}

function lockDownWindowNavigation(win) {
  if (!win) return;
  win.webContents.setWindowOpenHandler(({ url }) => {
    safeOpenExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url)) {
      event.preventDefault();
      safeOpenExternal(url);
    }
  });
}


let panelWindow = null;
let settingsWindow = null;
let tray = null;
let appState = null;
let isExpanded = true;
let isQuitting = false;
let verticalSaveTimer = null;
let resizeSaveTimer = null;
let panelMousePassthrough = false;
let moveSaveTimer = null;

const DEFAULT_MEMO = { id: 'memo-1', title: '메모 1', content: '', color: 'purple' };

const DEFAULT_STATE = {
  version: 2,
  appVersion: DISPLAY_APP_VERSION,
  settings: {
    alwaysOnTop: true,
    collapseOnBlur: true,
    spellcheck: false,
    position: 'right',
    monitorMode: 'auto',
    fixedDisplayId: null,
    windowPlacement: 'dock',
    freeX: null,
    freeY: null,
    width: 600,
    collapsedWidth: 84,
    collapsedLengthScale: 100,
    collapsedFlatMode: true,
    collapsedTabsAlwaysVisible: true,
    showMemoTimestamps: false,
    height: 820,
    verticalRatio: 0.22,
    launchAtStartup: true,
    ignoredUpdateCoreVersion: null,
    memoTabLayout: 'horizontal'
  },
  memos: [DEFAULT_MEMO],
  activeMemoId: 'memo-1'
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function dataPath() {
  return path.join(app.getPath('userData'), DATA_FILE);
}

function normalizeMemo(memo, index) {
  const base = index === 0 ? clone(DEFAULT_MEMO) : { ...clone(DEFAULT_MEMO), id: `memo-${Date.now()}-${index}`, title: `메모 ${index + 1}` };
  const now = Date.now();
  return {
    ...base,
    ...memo,
    id: String(memo?.id || base.id),
    title: typeof memo?.title==='string' ? memo.title : base.title,
    content: typeof memo?.content==='string' ? memo.content : '',
    color: memo?.color || memo?.theme || 'purple',
    createdAt: memo?.createdAt || now,
    updatedAt: memo?.updatedAt || now
  };
}

function normalizeState(raw) {
  const base = clone(DEFAULT_STATE);
  const memos = Array.isArray(raw?.memos) && raw.memos.length
    ? raw.memos.map(normalizeMemo)
    : clone(base.memos);
  const ids=new Set();
  memos.forEach((m,i)=>{ if(ids.has(m.id)) m.id=`memo-${Date.now()}-${i}`; ids.add(m.id); });
  const activeMemoId = memos.some((memo) => memo.id === raw?.activeMemoId) ? raw.activeMemoId : memos[0].id;
  return {
    ...base,
    ...(raw || {}),
    version: 2,
    appVersion: DISPLAY_APP_VERSION,
    settings: {
      ...base.settings,
      ...(raw?.settings || {}),
      width: finite(raw?.settings?.width ?? base.settings.width, base.settings.width, MIN_WIDTH, 16384),
      height: finite(raw?.settings?.height ?? base.settings.height, base.settings.height, MIN_HEIGHT, 16384),
      collapsedWidth: finite(raw?.settings?.collapsedWidth ?? 84,84,84,500),
      collapsedLengthScale: finite(raw?.settings?.collapsedLengthScale ?? 100,100,20,200),
      colorSaturation: finite(raw?.settings?.colorSaturation ?? 100,100,0,200),
      position: raw?.settings?.position === "left" ? "left" : "right",
      monitorMode: raw?.settings?.monitorMode === "fixed" ? "fixed" : "auto",
      verticalRatio: finite(raw?.settings?.verticalRatio ?? base.settings.verticalRatio,base.settings.verticalRatio,0,1),
      windowPlacement: raw?.settings?.windowPlacement === 'free' ? 'free' : 'dock',
      freeX: raw?.settings?.freeX != null && Number.isFinite(Number(raw?.settings?.freeX)) ? Number(raw.settings.freeX) : null,
      freeY: raw?.settings?.freeY != null && Number.isFinite(Number(raw?.settings?.freeY)) ? Number(raw.settings.freeY) : null,
      spellcheck: Boolean(raw?.settings?.spellcheck ?? base.settings.spellcheck),
      ignoredUpdateCoreVersion: raw?.settings?.ignoredUpdateCoreVersion || null,
      memoTabLayout: raw?.settings?.memoTabLayout === 'vertical' ? 'vertical' : 'horizontal'
    },
    memos,
    activeMemoId
  };
}

function validateImport(raw) {
  if(!raw || typeof raw!=='object' || !Array.isArray(raw.memos) || !raw.memos.length || !raw.settings || typeof raw.settings!=='object') throw new Error('올바른 메모 백업 파일이 아닙니다.');
  const ids=new Set();
  for(const m of raw.memos) {
    if(!m || typeof m.id!=='string' || !m.id || ids.has(m.id) || typeof m.content!=='string' || typeof m.title!=='string') throw new Error('메모 형식 또는 ID가 올바르지 않습니다.');
    ids.add(m.id);
  }
  for(const k of ['width','height','collapsedWidth','collapsedLengthScale','colorSaturation','verticalRatio','freeX','freeY']) {
    if(raw.settings[k]!=null && (typeof raw.settings[k]!=='number' || !Number.isFinite(raw.settings[k]))) throw new Error(`설정값이 올바르지 않습니다: ${k}`);
  }
  for(const [k, allowed] of Object.entries({position:['left','right'],monitorMode:['auto','fixed'],windowPlacement:['dock','free'],memoTabLayout:['horizontal','vertical']})) {
    if(raw.settings[k]!=null && !allowed.includes(raw.settings[k])) throw new Error(`설정값이 올바르지 않습니다: ${k}`);
  }
  for(const k of ['alwaysOnTop','collapseOnBlur','spellcheck','launchAtStartup','collapsedFlatMode','collapsedTabsAlwaysVisible','showMemoTimestamps']) {
    if(raw.settings[k]!=null && typeof raw.settings[k]!=='boolean') throw new Error(`설정값이 올바르지 않습니다: ${k}`);
  }
  return raw;
}
function loadState() {
  const file=dataPath();
  if(!fs.existsSync(file)) return normalizeState(DEFAULT_STATE);
  try { return normalizeState(validateImport(JSON.parse(fs.readFileSync(file,'utf8')))); }
  catch(error) {
    // Keep the failed bytes before allowing a new save to replace this path.
    fs.copyFileSync(file,`${file}.corrupt-${Date.now()}`);
    if(fs.existsSync(file+'.bak')) {
      try { const recovered=normalizeState(validateImport(JSON.parse(fs.readFileSync(file+'.bak','utf8')))); storageNotice='저장 파일에 문제가 있어 직전 정상 백업을 복구했습니다. 손상 원본도 별도로 보관했습니다.'; return recovered; } catch(_) {}
    }
    storageNotice='저장 파일을 읽지 못했습니다. 손상 원본을 별도로 보관했습니다. 백업 파일을 가져와 복구할 수 있습니다.';
    return normalizeState(DEFAULT_STATE);
  }
}
function saveState() {
  const file=dataPath(), temp=file+'.tmp';
  const json=JSON.stringify(appState,null,2);
  if(Buffer.byteLength(json)>MAX_IMPORT_FILE_BYTES) throw new Error('전체 메모가 256MB 저장 한도를 초과했습니다.');
  fs.mkdirSync(app.getPath('userData'),{recursive:true});
  let fd;
  try {
    fd=fs.openSync(temp,'w'); fs.writeFileSync(fd,json,'utf8'); fs.fsyncSync(fd); fs.closeSync(fd); fd=null;
    if(fs.existsSync(file)) {
      try { validateImport(JSON.parse(fs.readFileSync(file,'utf8'))); fs.copyFileSync(file,file+'.bak'); } catch(error) { if(error.code) throw error; }
    }
    fs.renameSync(temp,file);
  } catch(error) { if(fd!=null) fs.closeSync(fd); try { fs.unlinkSync(temp); } catch(_) {} throw error; }
}
function requestEditorFlush() {
  if(!panelWindow || panelWindow.isDestroyed()) return Promise.resolve();
  const token=++flushSerial;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{flushRequests.delete(token);reject(new Error('메모 저장 응답이 없습니다. 다시 시도해 주세요.'));},10000);
    flushRequests.set(token,{resolve,reject,timer});
    panelWindow.webContents.send('editor:flush',token);
  });
}
ipcMain.on('editor:flushed',(event,token,ok)=>{
  if(!isTrustedIpcEvent(event) || event.sender!==panelWindow?.webContents) return;
  const pending=flushRequests.get(token); if(!pending) return;
  clearTimeout(pending.timer); flushRequests.delete(token);
  ok?pending.resolve():pending.reject(new Error('메모를 저장하지 못했습니다.'));
});
function applySettingsPatch(patch) {
  const old=appState.settings;
  const allowed=new Set([...Object.keys(DEFAULT_STATE.settings),'colorSaturation']);
  const clean=Object.fromEntries(Object.entries(patch || {}).filter(([k])=>allowed.has(k)));
  appState=normalizeState({...appState,settings:{...old,...clean}});
  saveState();
  if(old.launchAtStartup!==appState.settings.launchAtStartup) syncLaunchAtStartup(appState.settings.launchAtStartup);
  const geometry=['width','height','position','monitorMode','fixedDisplayId','windowPlacement','freeX','freeY','verticalRatio','collapsedLengthScale','collapsedFlatMode'];
  if(geometry.some(k=>old[k]!==appState.settings[k])) applyPanelBounds();
  else if(old.alwaysOnTop!==appState.settings.alwaysOnTop) panelWindow?.setAlwaysOnTop(Boolean(appState.settings.alwaysOnTop),'screen-saver');
  return appState;
}
function getTargetDisplay() {
  const displays = screen.getAllDisplays();
  if (appState.settings.monitorMode === 'fixed' && appState.settings.fixedDisplayId) {
    const fixed = displays.find((display) => String(display.id) === String(appState.settings.fixedDisplayId));
    if (fixed) return fixed;
  }
  if(panelWindow && !panelWindow.isDestroyed()) {
    const b=panelWindow.getBounds();
    const existing=displays.find(d=>b.x+b.width/2>=d.bounds.x && b.x+b.width/2<d.bounds.x+d.bounds.width && b.y+b.height/2>=d.bounds.y && b.y+b.height/2<d.bounds.y+d.bounds.height);
    if(existing) return existing;
  }
  const cursor = screen.getCursorScreenPoint();
  return screen.getDisplayNearestPoint(cursor) || screen.getPrimaryDisplay();
}

function getDockHorizontalBounds(display) {
  const bounds = display.bounds;
  const area = display.workArea;

  // Windows auto-hidden taskbars can leave a tiny 1~8 DIP activation strip in
  // workArea. Docking to workArea in that case produces the visible seam the
  // user sees at the physical monitor edge. Ignore only tiny reserved strips;
  // keep respecting a real, permanently visible vertical taskbar.
  const leftInset = Math.max(0, area.x - bounds.x);
  const rightInset = Math.max(0, (bounds.x + bounds.width) - (area.x + area.width));
  const AUTOHIDE_STRIP_MAX = 8;

  return {
    left: leftInset <= AUTOHIDE_STRIP_MAX ? bounds.x : area.x,
    right: rightInset <= AUTOHIDE_STRIP_MAX
      ? bounds.x + bounds.width
      : area.x + area.width
  };
}

function panelBounds(expanded = isExpanded) {
  const display = getTargetDisplay();
  const area = display.workArea;
  const dockHorizontal = getDockHorizontalBounds(display);
  const maxExpandedWidth = Math.max(MIN_WIDTH, area.width - 16);
  const maxExpandedHeight = Math.max(MIN_HEIGHT, area.height - 16);
  const flatCollapsed = Boolean(appState.settings.collapsedFlatMode);
  const collapsedScale = Math.min(200, Math.max(20, Number(appState.settings.collapsedLengthScale ?? 100))) / 100;
  // 접힌 탭은 투명도를 자르는 방식이 아니라 실제 창 폭과 탭 폭을 같이 늘린다.
  // 오른쪽/왼쪽 도킹 모두 둥근 끝은 유지하고 가운데 평평한 영역만 자연스럽게 길어진다.
  const collapsedBaseWidth = flatCollapsed ? 44 : 82;
  const collapsedVisualWidth = Math.round(Math.min(190, Math.max(flatCollapsed ? 24 : 34, collapsedBaseWidth * collapsedScale)));
  const collapsedSidePadding = 10;
  const collapsedWidth = collapsedVisualWidth + collapsedSidePadding;
  const width = expanded ? Math.min(maxExpandedWidth, Math.max(MIN_WIDTH, appState.settings.width)) : collapsedWidth;
  const memoCount = Math.max(1, appState.memos.length);
  // 접힌 상태의 창 높이는 CSS의 실제 탭 높이와 버튼 높이에 맞춰 계산한다.
  // 이전 계산이 작아서 작은 접힘 모드에서 ... 버튼이 잘리는 문제가 있었다.
  const collapsedHeightRaw = flatCollapsed
    ? (memoCount * 58) + 104
    : (memoCount * 52) + 104;
  const collapsedHeight = Math.min(area.height - 24, Math.max(flatCollapsed ? 178 : 158, collapsedHeightRaw));
  const height = expanded ? Math.min(maxExpandedHeight, Math.max(MIN_HEIGHT, appState.settings.height)) : collapsedHeight;
  if (expanded && appState.settings.windowPlacement === 'free') {
    const fallbackX = area.x + Math.round((area.width - width) / 2);
    const fallbackY = area.y + Math.round((area.height - height) / 2);
    const minX = area.x + 4;
    const minY = area.y + 4;
    const maxX = Math.max(minX, area.x + area.width - width - 4);
    const maxY = Math.max(minY, area.y + area.height - height - 4);
    const x = Math.min(maxX, Math.max(minX, Math.round(Number(appState.settings.freeX ?? fallbackX))));
    const y = Math.min(maxY, Math.max(minY, Math.round(Number(appState.settings.freeY ?? fallbackY))));
    return { x, y, width, height };
  }
  const x = appState.settings.position === 'left'
    ? dockHorizontal.left
    : dockHorizontal.right - width;
  const maxY = Math.max(area.y, area.y + area.height - height - 8);
  const minY = area.y + 8;
  const ratio = Math.min(1, Math.max(0, Number(appState.settings.verticalRatio ?? 0.22)));
  const y = Math.round(minY + (maxY - minY) * ratio);
  return { x, y: Math.min(maxY, Math.max(minY, y)), width, height };
}

function setVerticalPositionFromPointer(screenY, grabOffset, commit = false) {
  if (!panelWindow || !appState) return appState;
  const display = getTargetDisplay();
  const area = display.workArea;
  const bounds = panelWindow.getBounds();
  const height = bounds.height;
  const minY = area.y + 8;
  const maxY = Math.max(minY, area.y + area.height - height - 8);
  const nextY = Math.min(maxY, Math.max(minY, Math.round(Number(screenY) - Number(grabOffset || 0))));
  const ratio = maxY === minY ? 0 : (nextY - minY) / (maxY - minY);
  appState.settings.verticalRatio = Math.min(1, Math.max(0, ratio));
  if (isExpanded && appState.settings.windowPlacement === 'free') {
    appState.settings.freeX = bounds.x;
    appState.settings.freeY = nextY;
  }
  panelWindow.setBounds({ ...bounds, y: nextY }, false);

  // 드래그 중에는 매 프레임 렌더러를 다시 그리지 않는다.
  // 이전 버전의 끊김은 pointermove마다 저장+broadcast를 하면서 창이 재렌더링돼서 생겼다.
  clearTimeout(verticalSaveTimer);
  if (commit) {
    saveState();
    broadcastState();
  } else {
    verticalSaveTimer = setTimeout(() => saveState(), 180);
  }
  return appState;
}


function setPanelSize(width, height, commit = false) {
  if (!panelWindow || !appState) return appState;
  const display = getTargetDisplay();
  const area = display.workArea;
  const current = panelWindow.getBounds();
  const nextWidth = Math.min(Math.max(280, Math.round(Number(width) || appState.settings.width)), Math.max(280, area.width - 4));
  const nextHeight = Math.min(Math.max(260, Math.round(Number(height) || appState.settings.height)), Math.max(MIN_HEIGHT, area.height - 16));
  appState.settings.width = nextWidth;
  appState.settings.height = nextHeight;

  // 크기 조절 때는 상단 y를 고정한다. 아래쪽만 늘어나고 줄어든다.
  // 좌/우 붙임 상태에 따라 화면 가장자리도 고정한다.
  const freePlacement = appState.settings.windowPlacement === 'free' && isExpanded;
  const dockHorizontal = getDockHorizontalBounds(display);
  const x = freePlacement
    ? Math.min(Math.max(area.x + 4, current.x), Math.max(area.x + 4, area.x + area.width - nextWidth - 4))
    : (appState.settings.position === 'left' ? dockHorizontal.left : dockHorizontal.right - nextWidth);
  const minY = area.y + 8;
  const maxY = Math.max(minY, area.y + area.height - nextHeight - 8);
  const y = Math.min(maxY, Math.max(minY, current.y));
  const ratio = maxY === minY ? 0 : (y - minY) / (maxY - minY);
  appState.settings.verticalRatio = Math.min(1, Math.max(0, ratio));
  if (freePlacement) {
    appState.settings.freeX = x;
    appState.settings.freeY = y;
  }
  panelWindow.setBounds({ x, y, width: nextWidth, height: nextHeight }, false);
  panelWindow.setOpacity(1);
  panelWindow.setAlwaysOnTop(Boolean(appState.settings.alwaysOnTop), 'screen-saver');

  clearTimeout(resizeSaveTimer);
  if (commit) {
    saveState();
    broadcastState();
  } else {
    resizeSaveTimer = setTimeout(() => saveState(), 180);
  }
  return appState;
}

function applyPanelBounds() {
  hideMemoTooltip();
  if (!panelWindow) return;
  panelWindow.setBounds(panelBounds(), false);
  panelWindow.setOpacity(1);
  panelWindow.setAlwaysOnTop(Boolean(appState.settings.alwaysOnTop), 'screen-saver');
}

function setPanelMousePassthrough(ignore) {
  if (!panelWindow || panelWindow.isDestroyed()) return false;
  const next = Boolean(ignore);
  if (panelMousePassthrough === next) return next;
  panelMousePassthrough = next;
  try {
    // On Windows, forward:true keeps mouse-move events flowing to Chromium while
    // clicks pass through the transparent part of the BrowserWindow. The renderer
    // can therefore turn hit testing back on as soon as the pointer reaches a
    // visible memo surface.
    panelWindow.setIgnoreMouseEvents(next, next ? { forward: true } : undefined);
  } catch (error) {
    console.error('Failed to update panel mouse passthrough:', error);
    panelMousePassthrough = false;
    return false;
  }
  return next;
}

function rememberFreePanelPosition(commit = false) {
  if (!panelWindow || !appState || !isExpanded || appState.settings.windowPlacement !== 'free') return;
  const bounds = panelWindow.getBounds();
  appState.settings.freeX = bounds.x;
  appState.settings.freeY = bounds.y;
  clearTimeout(moveSaveTimer);
  if (commit) {
    saveState();
    broadcastState();
  } else {
    moveSaveTimer = setTimeout(() => saveState(), 220);
  }
}

function setExpanded(next) {
  isExpanded = Boolean(next);
  setPanelMousePassthrough(false);
  applyPanelBounds();
  if (panelWindow && !panelWindow.isVisible()) panelWindow.showInactive();
  if (panelWindow) panelWindow.webContents.send('panel:expanded', isExpanded);
}

function hidePanelWindow() {
  if (!panelWindow || panelWindow.isDestroyed()) return false;
  panelWindow.hide();
  return true;
}

function forceShowPanelOnStartup() {
  if (!panelWindow || panelWindow.isDestroyed()) return;

  const restoreAlwaysOnTop = Boolean(appState?.settings?.alwaysOnTop);
  try {
    isExpanded = true;
    applyPanelBounds();
    panelWindow.show();
    panelWindow.moveTop();
    panelWindow.focus();
    panelWindow.setAlwaysOnTop(true, 'screen-saver');
    setTimeout(() => {
      if (!panelWindow || panelWindow.isDestroyed()) return;
      panelWindow.setAlwaysOnTop(restoreAlwaysOnTop, 'screen-saver');
    }, 1200);
    panelWindow.webContents.send('panel:expanded', true);
  } catch (_) {}
}

function createPanelWindow() {
  panelWindow = new BrowserWindow({
    ...panelBounds(isExpanded),
    frame: false,
    resizable: false,
    movable: true,
    show: false,
    skipTaskbar: true,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    alwaysOnTop: appState.settings.alwaysOnTop,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  panelWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  panelMousePassthrough = false;
  lockDownWindowNavigation(panelWindow);
  panelWindow.once('ready-to-show', forceShowPanelOnStartup);
  panelWindow.on('closed', () => { panelMousePassthrough = false; });
  panelWindow.on('blur', () => {
    if (nativeDialogOpen || !appState.settings.collapseOnBlur) return;
    setExpanded(false);
  });
  panelWindow.on('move', () => rememberFreePanelPosition(false));
}

function createSettingsWindow() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 560,
    height: 620,
    title: `${APP_NAME} 설정`,
    resizable: true,
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });
  settingsWindow.loadFile(path.join(__dirname, '../renderer/settings.html'));
  lockDownWindowNavigation(settingsWindow);
  settingsWindow.on('closed', () => { settingsWindow = null; });
}

function registerShortcut() {
  // 단축키 기능은 제거했다. 이전 버전에서 등록된 단축키가 남지 않도록 해제만 한다.
  globalShortcut.unregisterAll();
}


function getVersionCore(version) {
  const text = String(version || '').trim().replace(/^v/i, '');
  const match = text.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function getVersionCoreKey(version) {
  const core = getVersionCore(version);
  return core ? core.join('.') : null;
}

function compareVersionCore(a, b) {
  const aa = getVersionCore(a);
  const bb = getVersionCore(b);
  if (!aa || !bb) return 0;
  for (let i = 0; i < 3; i += 1) {
    if (aa[i] > bb[i]) return 1;
    if (aa[i] < bb[i]) return -1;
  }
  return 0;
}

function isRealUpdateVersion(latestVersion) {
  // v1.0.0.01 같은 세부 빌드는 앞 3자리(1.0.0)가 같으므로 업데이트 알림을 띄우지 않는다.
  return compareVersionCore(latestVersion, CURRENT_APP_VERSION) > 0;
}

function markUpdateCoreIgnored(version) {
  if (!appState) return;
  appState.settings.ignoredUpdateCoreVersion = getVersionCoreKey(version);
  saveState();
  broadcastState();
}

function clearIgnoredUpdateIfNeeded(latestVersion) {
  if (!appState?.settings?.ignoredUpdateCoreVersion) return;
  const latestCore = getVersionCoreKey(latestVersion);
  if (latestCore && latestCore !== appState.settings.ignoredUpdateCoreVersion) {
    appState.settings.ignoredUpdateCoreVersion = null;
    saveState();
    broadcastState();
  }
}


async function showUpdateDialogOnTop(options) {
  const parent = (
    settingsWindow && !settingsWindow.isDestroyed() && settingsWindow.isVisible()
      ? settingsWindow
      : panelWindow && !panelWindow.isDestroyed()
        ? panelWindow
        : null
  );

  let previousAlwaysOnTop = false;

  try {
    if (parent) {
      previousAlwaysOnTop = parent.isAlwaysOnTop();
      if (parent.isMinimized()) parent.restore();
      parent.show();
      parent.focus();
      parent.setAlwaysOnTop(true, 'screen-saver');
    }

    if (parent) {
      return await dialog.showMessageBox(parent, options);
    }

    return await dialog.showMessageBox(options);
  } finally {
    try {
      if (parent && !parent.isDestroyed()) {
        parent.setAlwaysOnTop(previousAlwaysOnTop);
      }
    } catch {
      // ignore restore errors
    }
  }
}



const GITHUB_OWNER = 'kimjae134679';
const GITHUB_REPO = 'SideMemojang_01';

function httpsJson(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: {
        'User-Agent': `side-memojang/${CURRENT_APP_VERSION}`,
        'Accept': 'application/vnd.github+json'
      }
    }, (response) => {
      const status = Number(response.statusCode || 0);
      if (status >= 300 && status < 400 && response.headers.location && redirects < 5) {
        response.resume();
        resolve(httpsJson(response.headers.location, redirects + 1));
        return;
      }
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => {
        if (status < 200 || status >= 300) {
          reject(new Error(`GitHub 응답 오류 (${status})`));
          return;
        }
        try { resolve(JSON.parse(body)); }
        catch { reject(new Error('GitHub 응답을 해석하지 못했습니다.')); }
      });
    });
    request.setTimeout(30000, () => request.destroy(new Error('GitHub 연결 시간이 초과되었습니다.')));
    request.on('error', reject);
  });
}

function downloadFile(url, destination, onProgress, redirects = 0) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, {
      headers: { 'User-Agent': `side-memojang/${CURRENT_APP_VERSION}` }
    }, (response) => {
      const status = Number(response.statusCode || 0);
      if (status >= 300 && status < 400 && response.headers.location && redirects < 8) {
        response.resume();
        resolve(downloadFile(response.headers.location, destination, onProgress, redirects + 1));
        return;
      }
      if (status < 200 || status >= 300) {
        response.resume();
        reject(new Error(`설치 파일 다운로드 오류 (${status})`));
        return;
      }
      const total = Number(response.headers['content-length'] || 0);
      let received = 0;
      const file = fs.createWriteStream(destination);
      response.on('data', (chunk) => {
        received += chunk.length;
        if (total > 0 && typeof onProgress === 'function') onProgress(Math.round((received / total) * 100));
      });
      response.pipe(file);
      file.on('finish', () => file.close(() => resolve(destination)));
      file.on('error', (error) => {
        response.destroy();
        try { fs.unlinkSync(destination); } catch (_) {}
        reject(error);
      });
    });
    request.setTimeout(120000, () => request.destroy(new Error('설치 파일 다운로드 시간이 초과되었습니다.')));
    request.on('error', reject);
  });
}

async function reinstallLatestVersion() {
  if (!app.isPackaged) {
    return { ok: false, status: 'development', reason: '개발 모드에서는 재설치를 실행할 수 없습니다.' };
  }

  const confirmation = await showUpdateDialogOnTop({
    type: 'warning',
    title: '사이드메모장 완전 재설치',
    message: '최신 설치 파일을 다시 내려받아 재설치할까요?',
    detail: '프로그램 파일을 새로 설치합니다. 저장된 메모와 설정은 유지됩니다.\n\n다운로드가 끝나면 앱이 종료되고 설치 프로그램이 실행됩니다.',
    buttons: ['재설치 시작', '취소'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  });
  if (confirmation.response !== 0) return { ok: false, status: 'cancelled' };

  try {
    broadcastUpdateStatus({ status: 'reinstalling', progress: 0, message: '최신 설치 파일 정보를 확인 중입니다.' });
    const release = await httpsJson(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`);
    const assets = Array.isArray(release?.assets) ? release.assets : [];
    const installer = assets.find((asset) => /setup.*\.exe$/i.test(asset?.name || ''))
      || assets.find((asset) => /\.exe$/i.test(asset?.name || ''));
    if (!installer?.browser_download_url) throw new Error('최신 릴리스에서 설치 파일(.exe)을 찾지 못했습니다.');

    const safeName = String(installer.name || `side-memojang-setup-${release.tag_name || 'latest'}.exe`).replace(/[\\/:*?"<>|]/g, '_');
    const destination = path.join(app.getPath('temp'), safeName);
    try { fs.unlinkSync(destination); } catch (_) {}

    let lastProgress = -1;
    await downloadFile(installer.browser_download_url, destination, (progress) => {
      if (progress === lastProgress) return;
      lastProgress = progress;
      broadcastUpdateStatus({ status: 'reinstalling', progress, message: `재설치 파일 다운로드 중... ${progress}%` });
    });

    broadcastUpdateStatus({ status: 'reinstall-ready', progress: 100, message: '다운로드 완료. 설치 프로그램을 실행합니다.' });
    await requestEditorFlush();
    const child = spawn(destination, [], { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    isQuitting = true;
    setTimeout(() => app.quit(), 500);
    return { ok: true, status: 'reinstall-ready' };
  } catch (error) {
    const reason = summarizeUpdateError(error);
    broadcastUpdateStatus({ status: 'error', reason, message: '완전 재설치 준비에 실패했습니다.' });
    await showUpdateDialogOnTop({
      type: 'error',
      title: '재설치 실패',
      message: '최신 설치 파일을 준비하지 못했습니다.',
      detail: reason,
      buttons: ['확인']
    });
    return { ok: false, status: 'error', reason };
  }
}

async function uninstallApplicationFiles() {
  if (!app.isPackaged) {
    return { ok: false, status: 'development', reason: '개발 모드에서는 삭제할 수 없습니다.' };
  }

  const confirmation = await showUpdateDialogOnTop({
    type: 'warning',
    title: '사이드메모장 삭제',
    message: '사이드메모장 프로그램 파일을 삭제할까요?',
    detail: '설치된 프로그램 파일만 제거합니다. 저장된 메모와 설정 데이터는 그대로 유지됩니다.',
    buttons: ['프로그램 삭제', '취소'],
    defaultId: 1,
    cancelId: 1,
    noLink: true
  });
  if (confirmation.response !== 0) return { ok: false, status: 'cancelled' };

  const installDir = path.dirname(process.execPath);
  const entries = fs.readdirSync(installDir);
  const uninstallerName = entries.find((name) => /^Uninstall .+\.exe$/i.test(name));
  if (uninstallerName) {
    await requestEditorFlush();
    syncLaunchAtStartup(false);
    // 정식 NSIS 설치본은 NSIS 제거기를 직접 실행한다.
    // _?= 경로를 넘기지 않아 제거기가 임시 위치에서 실행되고 설치 폴더까지 정리하게 둔다.
    const uninstallerPath = path.join(installDir, uninstallerName);
    const child = spawn(uninstallerPath, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      cwd: app.getPath('temp')
    });
    child.unref();
  } else {
    return {ok:false,status:'portable',reason:'이 실행본에는 제거기가 없습니다. 앱을 종료한 뒤 실행 파일을 직접 삭제해 주세요. 메모 데이터는 유지됩니다.'};
  }

  isQuitting = true;
  BrowserWindow.getAllWindows().forEach((win) => {
    try { win.destroy(); } catch (_) {}
  });
  setTimeout(() => app.quit(), 50);
  setTimeout(() => app.exit(0), 500);
  return { ok: true, status: 'uninstalling' };
}

let lastUpdateStatus = null;

function broadcastUpdateStatus(payload) {
  const message = {
    checkedAt: new Date().toISOString(),
    currentVersion: DISPLAY_APP_VERSION,
    ...(payload || {})
  };
  lastUpdateStatus = message;
  BrowserWindow.getAllWindows().forEach((win) => {
    try { win.webContents.send('update:status', message); } catch (_) {}
  });
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientUpdateError(error) {
  const text = String(error?.message || error || '').toLowerCase();
  return text.includes('504')
    || text.includes('timeout')
    || text.includes('timed out')
    || text.includes('gateway')
    || text.includes('econnreset')
    || text.includes('enetunreach')
    || text.includes('eai_again')
    || text.includes('network')
    || text.includes('fetch failed');
}

function summarizeUpdateError(error) {
  const text = String(error?.message || error || '').replace(/\r?\n/g, ' ').trim();
  if (!text) return '알 수 없는 오류';
  if (text.includes('504') || /gateway\s*time-?out/i.test(text)) {
    return 'GitHub 응답 지연 또는 504 Gateway Time-out';
  }
  if (/timeout|timed out/i.test(text)) return 'GitHub 응답 시간 초과';
  if (/network|fetch failed|econnreset|enetunreach|eai_again/i.test(text)) return '네트워크 연결 문제';
  return text.length > 220 ? `${text.slice(0, 220)}...` : text;
}

function setupAutoUpdater() {
  if (!autoUpdater) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  // 개인/미서명 빌드에서 업데이트 설치 시 서명 검증 오류를 막기 위한 설정
  // electron-updater는 false 값을 무시하므로, 항상 정상(null)을 반환하는 함수로 덮어쓴다.
  // Preserve electron-updater signature verification.

  autoUpdater.on('update-available', async (info) => {
    const latestVersion = info?.version || info?.tag || '';
    const latestCore = getVersionCoreKey(latestVersion);
    clearIgnoredUpdateIfNeeded(latestVersion);

    if (!isRealUpdateVersion(latestVersion)) return;
    if (latestCore && appState?.settings?.ignoredUpdateCoreVersion === latestCore) {
      broadcastUpdateStatus({ status: 'ignored', version: latestVersion, message: '업데이트가 있지만 이번 버전은 알리지 않음 상태입니다.' });
      return;
    }

    broadcastUpdateStatus({ status: 'available', version: latestVersion, message: '업데이트가 있습니다.' });

    const result = await showUpdateDialogOnTop({
      type: 'info',
      title: '업데이트 발견',
      message: `사이드메모장 ${latestVersion} 업데이트가 있습니다.`,
      detail: `현재 버전: ${DISPLAY_APP_VERSION}\n새 버전: ${latestVersion}\n\n업데이트를 받을까요?`,
      buttons: ['업데이트', '다음 버전까지 알리지 않음', '나중에'],
      defaultId: 0,
      cancelId: 2,
      noLink: true
    });

    if (result.response === 1) {
      markUpdateCoreIgnored(latestVersion);
      return;
    }
    if (result.response !== 0) return;

    try {
      await autoUpdater.downloadUpdate();
    } catch (error) {
      showUpdateDialogOnTop({
        type: 'error',
        title: '업데이트 실패',
        message: '업데이트 다운로드에 실패했습니다.',
        detail: String(error?.message || error),
        buttons: ['확인']
      });
    }
  });

  autoUpdater.on('update-downloaded', async (info) => {
    const latestVersion = info?.version || '';
    broadcastUpdateStatus({ status: 'downloaded', version: latestVersion, message: '업데이트 다운로드가 완료되었습니다.' });
    const result = await showUpdateDialogOnTop({
      type: 'info',
      title: '업데이트 준비 완료',
      message: `사이드메모장 ${latestVersion || ''} 업데이트 다운로드가 완료되었습니다.`,
      detail: '지금 재시작하면 업데이트가 설치됩니다.',
      buttons: ['지금 재시작해서 설치', '나중에'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });
    if (result.response === 0) {
      try { await requestEditorFlush(); saveState(); } catch(error) { dialog.showErrorBox('업데이트 전 저장 실패',error.message); return; }
      quitFlushed=true;
      isQuitting = true;
      autoUpdater.quitAndInstall(false, true);
    }
  });

  autoUpdater.on('error', (error) => {
    console.error('Auto update error:', error);
    broadcastUpdateStatus({
      status: 'error',
      reason: summarizeUpdateError(error),
      rawReason: String(error?.message || error),
      message: '업데이트 확인에 실패했습니다.'
    });
  });
}

async function checkForUpdates({ manual = false } = {}) {
  broadcastUpdateStatus({ status: 'checking', message: manual ? '수동으로 업데이트를 확인 중입니다.' : '앱 실행 후 자동으로 업데이트를 확인 중입니다.' });

  if (!autoUpdater) {
    const payload = { ok: false, status: 'error', reason: 'electron-updater is not installed', currentVersion: DISPLAY_APP_VERSION };
    broadcastUpdateStatus({ ...payload, message: '업데이트 기능을 사용할 수 없습니다.' });
    if (manual) {
      showUpdateDialogOnTop({
        type: 'warning',
        title: '업데이트 확인 불가',
        message: 'electron-updater가 설치되어 있지 않습니다.',
        detail: 'npm install 후 다시 실행하거나 빌드하세요.',
        buttons: ['확인']
      });
    }
    return payload;
  }

  if (!app.isPackaged) {
    const payload = { ok: false, status: 'development', reason: 'development mode', currentVersion: DISPLAY_APP_VERSION };
    broadcastUpdateStatus({ ...payload, message: '개발 실행 상태라 자동 업데이트 확인을 건너뜁니다.' });
    if (manual) {
      showUpdateDialogOnTop({
        type: 'info',
        title: '개발 모드',
        message: '개발 모드에서는 자동 업데이트를 확인하지 않습니다.',
        detail: 'Setup.exe로 설치한 빌드에서 작동합니다.',
        buttons: ['확인']
      });
    }
    return payload;
  }

  // win-unpacked/압축 실행본에는 electron-builder의 app-update.yml이 없을 수 있다.
  // 이 경우 오류를 띄우지 않고 GitHub 최신 릴리스 정보만 직접 확인한다.
  const updateMetadataPath = path.join(process.resourcesPath, 'app-update.yml');
  if (!fs.existsSync(updateMetadataPath)) {
    try {
      const release = await httpsJson(`https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`);
      const latestVersion = String(release?.tag_name || release?.name || '').replace(/^v/i, '').trim();
      const isAvailable = latestVersion && isRealUpdateVersion(latestVersion);
      const payload = {
        ok: true,
        status: isAvailable ? 'available' : 'latest',
        version: latestVersion || DISPLAY_APP_VERSION,
        currentVersion: DISPLAY_APP_VERSION,
        portable: true
      };
      broadcastUpdateStatus({
        ...payload,
        message: isAvailable
          ? `새 버전 ${latestVersion}이 있습니다. 설치형 버전에서 업데이트할 수 있습니다.`
          : '현재 최신 버전을 사용 중입니다.'
      });
      if (manual) {
        await showUpdateDialogOnTop({
          type: isAvailable ? 'info' : 'info',
          title: isAvailable ? '업데이트 있음' : '업데이트 확인 완료',
          message: isAvailable ? `새 버전 ${latestVersion}이 있습니다.` : '현재 최신 버전을 사용 중입니다.',
          detail: isAvailable
            ? '현재 실행 중인 압축 실행본에서는 자동 설치를 지원하지 않습니다. 정식 Setup.exe 버전을 사용해 주세요.'
            : `현재 버전: ${DISPLAY_APP_VERSION}`,
          buttons: ['확인']
        });
      }
      return payload;
    } catch (error) {
      const reason = summarizeUpdateError(error);
      const payload = { ok: false, status: 'error', reason, currentVersion: DISPLAY_APP_VERSION, portable: true };
      broadcastUpdateStatus({ ...payload, message: 'GitHub 업데이트 정보를 확인하지 못했습니다.' });
      if (manual) {
        await showUpdateDialogOnTop({
          type: 'warning',
          title: '업데이트 확인 실패',
          message: 'GitHub 업데이트 정보를 확인하지 못했습니다.',
          detail: reason,
          buttons: ['확인']
        });
      }
      return payload;
    }
  }

  const maxAttempts = manual ? 3 : 3;
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      if (attempt > 1) {
        broadcastUpdateStatus({
          status: 'checking',
          attempt,
          maxAttempts,
          message: `GitHub 응답이 불안정해서 다시 확인 중입니다. (${attempt}/${maxAttempts})`
        });
      }

      const result = await autoUpdater.checkForUpdates();
      const latestVersion = result?.updateInfo?.version || '';
      const latestCore = getVersionCoreKey(latestVersion);
      const isAvailable = latestVersion && isRealUpdateVersion(latestVersion);
      const isIgnored = isAvailable && latestCore && appState?.settings?.ignoredUpdateCoreVersion === latestCore;

      if (isIgnored) {
        const payload = { ok: true, status: 'ignored', version: latestVersion, currentVersion: DISPLAY_APP_VERSION };
        broadcastUpdateStatus({ ...payload, message: '업데이트가 있지만 이번 버전은 알리지 않음 상태입니다.' });
        return payload;
      }

      if (isAvailable) {
        const payload = { ok: true, status: 'available', version: latestVersion, currentVersion: DISPLAY_APP_VERSION };
        broadcastUpdateStatus({ ...payload, message: '업데이트가 있습니다.' });
        return payload;
      }

      const payload = { ok: true, status: 'latest', version: latestVersion || DISPLAY_APP_VERSION, currentVersion: DISPLAY_APP_VERSION };
      broadcastUpdateStatus({ ...payload, message: '최신 버전입니다.' });

      if (manual) {
        showUpdateDialogOnTop({
          type: 'info',
          title: '업데이트 확인',
          message: '현재 최신 버전입니다.',
          detail: `현재 버전: ${DISPLAY_APP_VERSION}${latestVersion ? `\n확인된 최신 버전: ${latestVersion}` : ''}`,
          buttons: ['확인']
        });
      }

      return payload;
    } catch (error) {
      lastError = error;
      const transient = isTransientUpdateError(error);
      const reason = summarizeUpdateError(error);

      if (attempt < maxAttempts && transient) {
        broadcastUpdateStatus({
          ok: false,
          status: 'checking',
          reason,
          attempt,
          maxAttempts,
          message: `GitHub 응답 지연. 잠시 후 다시 확인합니다. (${attempt}/${maxAttempts})`
        });
        await wait(2500 * attempt);
        continue;
      }

      const payload = {
        ok: false,
        status: 'error',
        reason,
        rawReason: String(error?.message || error),
        currentVersion: DISPLAY_APP_VERSION
      };
      broadcastUpdateStatus({ ...payload, message: '업데이트 확인에 실패했습니다.' });

      if (manual) {
        showUpdateDialogOnTop({
          type: 'warning',
          title: '업데이트 확인 실패',
          message: '업데이트 정보를 확인하지 못했습니다.',
          detail: `${reason}\n\nGitHub 서버가 잠시 응답하지 않을 수 있습니다. 잠시 후 다시 눌러보세요.`,
          buttons: ['확인']
        });
      }
      return payload;
    }
  }

  const reason = summarizeUpdateError(lastError);
  const payload = { ok: false, status: 'error', reason, currentVersion: DISPLAY_APP_VERSION };
  broadcastUpdateStatus({ ...payload, message: '업데이트 확인에 실패했습니다.' });
  return payload;
}

function createTray() {
  if (tray) return;

  const iconPath = path.join(__dirname, '../../assets/icon.ico');
  let trayIcon = nativeImage.createFromPath(iconPath);
  if (trayIcon.isEmpty()) {
    trayIcon = nativeImage.createFromPath(path.join(__dirname, '../../assets/trayTemplate.png'));
  }

  tray = new Tray(trayIcon);
  tray.setToolTip(`${APP_NAME} v${DISPLAY_APP_VERSION}\nDeveloped by ${APP_DEVELOPER}\n${APP_CONTACT}`);

  const rebuildMenu = () => {
    const template = [
      {
        label: isExpanded ? '접기' : '펼치기',
        click: () => {
          if (panelWindow && !panelWindow.isVisible()) setExpanded(true);
          else setExpanded(!isExpanded);
          rebuildMenu();
        }
      },
      {
        label: '설정 열기',
        click: () => createSettingsWindow()
      },
      { type: 'separator' },
      {
        label: '업데이트 확인',
        click: () => checkForUpdates({ manual: true })
      },
      { type: 'separator' },
      {
        label: '종료',
        click: () => {
          isQuitting = true;
          app.quit();
        }
      }
    ];
    tray.setContextMenu(Menu.buildFromTemplate(template));
  };

  tray.on('click', () => {
    if (panelWindow && !panelWindow.isVisible()) setExpanded(true);
    else setExpanded(!isExpanded);
    rebuildMenu();
  });
  tray.on('double-click', () => {
    setExpanded(true);
    rebuildMenu();
  });

  rebuildMenu();
}


function toggleDockSide() {
  appState.settings.position = appState.settings.position === 'left' ? 'right' : 'left';
  saveState();
  applyPanelBounds();
  broadcastState();
  return appState;
}

function moveToAdjacentDisplay(direction) {
  const displays = screen.getAllDisplays().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  if (displays.length <= 1) return { moved: false, displayCount: displays.length };
  const current = getTargetDisplay();
  let index = displays.findIndex((display) => String(display.id) === String(current.id));
  if (index < 0) index = 0;
  const step = direction === 'left' ? -1 : 1;
  const next = displays[(index + step + displays.length) % displays.length];
  appState.settings.monitorMode = 'fixed';
  appState.settings.fixedDisplayId = next.id;
  saveState();
  applyPanelBounds();
  broadcastState();
  return { moved: true, displayCount: displays.length, displayId: next.id };
}

function safeOpenExternal(rawUrl) {
  try {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return false;
    const url = new URL(trimmed.startsWith('www.') ? `https://${trimmed}` : trimmed);
    const protocol = url.protocol.toLowerCase();
    const allowed = ['http:', 'https:', 'mailto:'];
    if (!allowed.includes(protocol)) return false;
    if ((protocol === 'http:' || protocol === 'https:') && !url.hostname) return false;
    shell.openExternal(url.toString());
    return true;
  } catch {
    return false;
  }
}

function syncLaunchAtStartup(enabled) {
  app.setLoginItemSettings({ openAtLogin: Boolean(enabled), path: process.execPath });
}

function broadcastState(meta={}) {
  if (panelWindow) panelWindow.webContents.send('state:changed', appState,meta);
  if (settingsWindow) settingsWindow.webContents.send('state:changed', appState,meta);
}

ipcMain.handle('diagnostics:record', (event, entry) => {
  guardIpc(event);
  if (event.sender !== panelWindow?.webContents) throw new Error('편집기에서만 기록할 수 있습니다.');
  return diagnosticStore.add(entry);
});
ipcMain.handle('diagnostics:list', event => { guardIpc(event); return diagnosticStore.list(); });
ipcMain.handle('diagnostics:clear', event => { guardIpc(event); return diagnosticStore.clear(); });

ipcMain.handle('state:get', (event) => { guardIpc(event); return appState; });
ipcMain.handle('state:set', (event, nextState) => {
  guardIpc(event);
  const fromSettings=(event.senderFrame?.url || event.sender?.getURL?.() || '').endsWith('/settings.html');
  if(fromSettings) throw new Error('설정은 변경된 필드만 저장해야 합니다.');
  const before=appState;
  try {
    const count=appState.memos.length;
    appState=normalizeState({...appState,memos:nextState.memos,activeMemoId:nextState.activeMemoId});
    applySettingsPatch(nextState.settings);
    if(!isExpanded && count!==appState.memos.length) applyPanelBounds();
    // Own save acknowledgements never broadcast an old editor snapshot.
    if(settingsWindow) settingsWindow.webContents.send('state:changed',appState);
    return appState;
  } catch(error) { appState=before; throw error; }
});

ipcMain.handle('panel:expand', (event, expanded) => { guardIpc(event); return setExpanded(expanded); });
ipcMain.handle('panel:toggle', (event) => { guardIpc(event); return setExpanded(!isExpanded); });
ipcMain.handle('panel:hide', (event) => { guardIpc(event); return hidePanelWindow(); });
ipcMain.on('panel:set-mouse-passthrough', (event, ignore) => {
  if (!isTrustedIpcEvent(event)) return;
  if (!panelWindow || panelWindow.isDestroyed() || event.sender !== panelWindow.webContents) return;
  setPanelMousePassthrough(ignore);
});
ipcMain.handle('panel:set-vertical-position', (event, screenY, grabOffset, commit) => { guardIpc(event); const next=setVerticalPositionFromPointer(screenY, grabOffset, commit); return next && {settings:next.settings}; });
ipcMain.handle('panel:set-size', (event, width, height, commit) => { guardIpc(event); return setPanelSize(width, height, commit); });
ipcMain.handle('panel:expand-for-menu', (event, menuWidth) => {
  guardIpc(event);
  if (!panelWindow || isExpanded) return;
  const display = getTargetDisplay();
  const area = display.workArea;
  const targetWidth = Math.min(Math.round(Number(menuWidth) || 420) + 20, area.width - 8);
  const bounds = panelWindow.getBounds();
  const isLeft = appState.settings.position === 'left';
  const dockHorizontal = getDockHorizontalBounds(display);
  const x = isLeft ? dockHorizontal.left : dockHorizontal.right - targetWidth;
  panelWindow.setBounds({ ...bounds, x, width: targetWidth }, false);
});
ipcMain.handle('panel:restore-after-menu', (event) => {
  guardIpc(event);
  if (!panelWindow || isExpanded) return;
  applyPanelBounds();
});
ipcMain.handle('settings:open', (event) => { guardIpc(event); return createSettingsWindow(); });
ipcMain.handle('display:move', (event, direction) => { guardIpc(event); return moveToAdjacentDisplay(direction); });
ipcMain.handle('display:toggle-dock-side', (event) => { guardIpc(event); return toggleDockSide(); });
ipcMain.handle('link:open', (event, url) => { guardIpc(event); return safeOpenExternal(url); });
ipcMain.handle('display:list', (event) => { guardIpc(event); return screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea })); });
ipcMain.handle('data:export', async (event) => {
  guardIpc(event);
  await requestEditorFlush();
  const result = await dialog.showSaveDialog({
    title: '사이드메모장 데이터 내보내기',
    defaultPath: 'side-memojang-data.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePath) return false;
  const json=JSON.stringify(appState,null,2);
  if(Buffer.byteLength(json)>MAX_IMPORT_FILE_BYTES) throw new Error('백업은 최대 256MB까지 지원합니다.');
  fs.writeFileSync(result.filePath, json, 'utf8');
  return true;
});
ipcMain.handle('data:import', async (event) => {
  guardIpc(event);
  const result = await dialog.showOpenDialog({
    title: '사이드메모장 데이터 가져오기',
    properties: ['openFile'],
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (result.canceled || !result.filePaths[0]) return null;
  const stat = fs.statSync(result.filePaths[0]);
  if (stat.size > MAX_IMPORT_FILE_BYTES) throw new Error('Import file is too large.');
  const imported = JSON.parse(fs.readFileSync(result.filePaths[0], 'utf8'));
  validateImport(imported);
  await requestEditorFlush();
  const previous=appState;
  appState = normalizeState(imported);
  try { saveState(); } catch(error) { appState=previous; throw error; }
  syncLaunchAtStartup(appState.settings.launchAtStartup);
  registerShortcut();
  applyPanelBounds();
  broadcastState({replace:true});
  return appState;
});
ipcMain.handle('data:reset', async (event) => {
  guardIpc(event);
  await requestEditorFlush();
  const previous=appState;
  appState = normalizeState(DEFAULT_STATE);
  try { saveState(); } catch(error) { appState=previous; throw error; }
  syncLaunchAtStartup(appState.settings.launchAtStartup);
  registerShortcut();
  applyPanelBounds();
  broadcastState({replace:true});
  return appState;
});

ipcMain.handle('update:check', (event) => { guardIpc(event); return checkForUpdates({ manual: true }); });
ipcMain.handle('update:getStatus', (event) => { guardIpc(event); return lastUpdateStatus || { status: 'idle', currentVersion: DISPLAY_APP_VERSION, message: '아직 업데이트 확인 전입니다.' }; });
ipcMain.handle('update:reinstall', (event) => { guardIpc(event); return reinstallLatestVersion(); });
ipcMain.handle('app:uninstall', (event) => { guardIpc(event); return uninstallApplicationFiles(); });
ipcMain.handle('app:open-install-folder', async (event) => {
  guardIpc(event);
  try {
    const installDir = app.isPackaged ? path.dirname(process.execPath) : app.getAppPath();
    const errorMessage = await shell.openPath(installDir);
    if (errorMessage) return { ok: false, reason: errorMessage, path: installDir };
    return { ok: true, path: installDir };
  } catch (error) {
    return { ok: false, reason: error?.message || '설치 폴더를 열지 못했습니다.' };
  }
});

ipcMain.handle('memo:export-single', async (event, { title, content }) => {
  guardIpc(event);
  const safeName = String(title || '메모').replace(/[<>:"/\\|?*]/g, '_').trim() || '메모';
  const result = await dialog.showSaveDialog({
    title: '메모 내보내기',
    defaultPath: `${safeName}.txt`,
    filters: [
      { name: '텍스트', extensions: ['txt'] },
      { name: 'Markdown', extensions: ['md'] }
    ]
  });
  if (result.canceled || !result.filePath) return false;
  const plainText = String(content || '')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<\/div>/gi, '\n').replace(/<\/(li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n').trim();
  fs.writeFileSync(result.filePath, plainText, 'utf8');
  return true;
});

const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
ipcMain.handle('media:pick-file', async (event) => {
  guardIpc(event);
  nativeDialogOpen=true;
  let result;
  try { result = await dialog.showOpenDialog(panelWindow, {
    title: '이미지 또는 PDF 삽입',
    properties: ['openFile'],
    filters: [
      { name: '이미지', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
      { name: 'PDF', extensions: ['pdf'] },
      { name: '모든 미디어', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'pdf'] }
    ]
  }); } finally { nativeDialogOpen=false; panelWindow?.focus(); }
  if (result.canceled || !result.filePaths.length) return null;
  const filePath = result.filePaths[0];
  const ext = path.extname(filePath).toLowerCase().slice(1);
  try {
    const stat = fs.statSync(filePath);
    if (stat.size > MAX_MEDIA_BYTES) return { error: 'too-large', ext };
    const data = fs.readFileSync(filePath);
    const base64 = data.toString('base64');
    const mimeMap = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', pdf: 'application/pdf' };
    const mime = mimeMap[ext] || 'application/octet-stream';
    return { dataUrl: `data:${mime};base64,${base64}`, mime, ext, name: path.basename(filePath) };
  } catch {
    return { error: 'read-failed' };
  }
});

ipcMain.handle('media:open-pdf-temp', async (event, base64Data) => {
  guardIpc(event);
  try {
    const tmpPath = path.join(app.getPath('temp'), `sidememojang-${Date.now()}.pdf`);
    fs.writeFileSync(tmpPath, Buffer.from(base64Data, 'base64'));
    await shell.openPath(tmpPath);
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('media:copy-image',(event,dataUrl)=>{
  guardIpc(event);
  if(typeof dataUrl!=='string' || !/^data:image\/(png|jpeg|gif|webp);base64,/i.test(dataUrl) || dataUrl.length>15*1024*1024) return false;
  const image=nativeImage.createFromDataURL(dataUrl); if(image.isEmpty()) return false;
  clipboard.writeImage(image); return true;
});
// Slider previews update only settings, without copying note bodies or writing every frame.
ipcMain.on('settings:preview',(event,patch)=>{
  guardIpc(event);
  const limits={colorSaturation:[0,200],collapsedLengthScale:[20,200],width:[MIN_WIDTH,1600],height:[MIN_HEIGHT,1600]};
  const clean={};
  for(const [key,range] of Object.entries(limits)) {
    if(!Object.prototype.hasOwnProperty.call(patch || {},key)) continue;
    const value=Number(patch[key]);if(Number.isFinite(value))clean[key]=Math.max(range[0],Math.min(range[1],value));
  }
  Object.assign(appState.settings,clean);
  if(['width','height','collapsedLengthScale'].some(k=>k in clean))applyPanelBounds();
  panelWindow?.webContents.send('settings:changed',clean);
});

// A dedicated, non-interactive tooltip cannot leave a native Windows title popup behind.
let tooltipWindow=null,tooltipAnchor=null,tooltipWatch=null,tooltipSerial=0,tooltipReady=null;
function hideMemoTooltip() {
  tooltipSerial++;tooltipAnchor=null;clearInterval(tooltipWatch);tooltipWatch=null;
  if(tooltipWindow && !tooltipWindow.isDestroyed()) tooltipWindow.hide();
}
function tooltipPointerInside() {
  if(!tooltipAnchor || !panelWindow || panelWindow.isDestroyed() || !panelWindow.isVisible() || isExpanded) return false;
  const p=screen.getCursorScreenPoint(),b=panelWindow.getBounds(),r=tooltipAnchor;
  return p.x>=b.x+r.x && p.x<b.x+r.x+r.width && p.y>=b.y+r.y && p.y<b.y+r.y+r.height;
}
ipcMain.on('tooltip:hide',event=>{guardIpc(event);hideMemoTooltip();});
ipcMain.on('tooltip:show',async(event,text,rect)=>{
  guardIpc(event);hideMemoTooltip();
  if(event.sender!==panelWindow?.webContents || typeof text!=='string' || !rect || !['x','y','width','height'].every(k=>Number.isFinite(rect[k]))) return;
  tooltipAnchor=rect;if(!tooltipPointerInside()){tooltipAnchor=null;return;}
  const serial=tooltipSerial;
  if(!tooltipWindow || tooltipWindow.isDestroyed()) {
    tooltipWindow=new BrowserWindow({width:240,height:32,show:false,frame:false,transparent:true,focusable:false,skipTaskbar:true,resizable:false,alwaysOnTop:true,webPreferences:{preload:path.join(__dirname,'../preload/tooltip.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
    tooltipWindow.setIgnoreMouseEvents(true);
    tooltipWindow.setAlwaysOnTop(true,'screen-saver');
    tooltipReady=tooltipWindow.loadFile(path.join(__dirname,'../renderer/tooltip.html'));
  }
  try {await tooltipReady;} catch(error) {hideMemoTooltip();return;
  }
  if(serial!==tooltipSerial || !tooltipPointerInside()) return;
  const b=panelWindow.getBounds(),area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width=Math.min(280,Math.max(88,[...text.slice(0,80)].reduce((w,c)=>w+(c.charCodeAt(0)>255?13:7),24)));
  const preferLeft=b.x>area.x+area.width/2;
  const x=Math.max(area.x,Math.min(area.x+area.width-width,preferLeft?b.x+rect.x-width-7:b.x+rect.x+rect.width+7));
  const y=Math.max(area.y,Math.min(area.y+area.height-32,b.y+rect.y+(rect.height-32)/2));
  tooltipWindow.setBounds({x:Math.round(x),y:Math.round(y),width,height:32});
  tooltipWindow.webContents.send('tooltip:text',text.slice(0,80));tooltipWindow.showInactive();
  tooltipWatch=setInterval(()=>{if(!tooltipPointerInside()) hideMemoTooltip();},80);
});
ipcMain.handle('settings:updateSetting', (event,key,value)=>{
  guardIpc(event); const before=appState;
  try { applySettingsPatch({[key]:value}); } catch(error) {appState=before;throw error;}
  broadcastState(); return appState;
});
ipcMain.handle('settings:updateSettings', (event,settings)=>{
  guardIpc(event); const before=appState;
  try { applySettingsPatch(settings); } catch(error) {appState=before;throw error;}
  broadcastState(); return appState;
});


app.whenReady().then(() => {
  app.setName(APP_NAME);
  appState = loadState();
  // 앱을 새로 켤 때는 트레이에 숨어 있는 것처럼 보이지 않도록 항상 화면 위쪽에 펼쳐서 띄운다.
  // 사용 중 위/아래 이동은 그대로 가능하지만, 다음 실행 때 다시 위쪽으로 정렬된다.
  isExpanded = true;
  appState.settings.verticalRatio = 0.02;
  syncLaunchAtStartup(appState.settings.launchAtStartup);
  setupAutoUpdater();
  createPanelWindow();
  if(storageNotice) panelWindow.once('ready-to-show',()=>dialog.showMessageBox(panelWindow,{type:'warning',message:storageNotice}));
  createTray();
  registerShortcut();
  // 앱 실행 후 창/트레이가 안정적으로 뜬 다음 자동 업데이트를 확인한다.
  setTimeout(() => checkForUpdates({ manual: false }), 3000);

  screen.on('display-added', applyPanelBounds);
  screen.on('display-removed', applyPanelBounds);
  screen.on('display-metrics-changed', applyPanelBounds);
});

app.on('before-quit', (event) => {
  if(quitFlushed) { isQuitting=true; return; }
  event.preventDefault();
  if(quitPending) return;
  quitPending=true;
  requestEditorFlush().then(()=>{saveState();quitFlushed=true;isQuitting=true;app.quit();}).catch(error=>{
    isQuitting=false; dialog.showErrorBox('종료 전 저장 실패',error.message);
  }).finally(()=>{quitPending=false;});
});
app.on('window-all-closed', (event) => {
  if (!isQuitting) event.preventDefault();
});
app.on('will-quit', () => globalShortcut.unregisterAll());
