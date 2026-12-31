const api = window.sideMemo;
let state;
let expanded = false;
let saveTimer = null;
let deletedMemo = null;
let deletedMemos = null;
let deletedIndex = 0;
let toastTimer = null;
let appearanceOpen = false;
let menuMemoId = null;

const app = document.getElementById('app');
const collapsedStack = document.getElementById('collapsedStack');
const closeButton = document.getElementById('closeButton');
const hidePanelButton = document.getElementById('hidePanelButton');
const settingsButton = document.getElementById('settingsButton');
const addMemoButton = document.getElementById('addMemoButton');
const tabLayoutButton = document.getElementById('tabLayoutButton');
const listButtonTop = document.getElementById('listButtonTop');
const memoTabs = document.getElementById('memoTabs');
const memoEditor = document.getElementById('memoEditor');
const memoColor = document.getElementById('memoColor');
const colorPalette = document.getElementById('colorPalette');
const saturationSlider = document.getElementById('saturationSlider');
const saturationValue = document.getElementById('saturationValue');
const appearanceCard = document.getElementById('appearanceCard');
const toggleAppearanceButton = document.getElementById('toggleAppearanceButton');
const boldButton = document.getElementById('boldButton');
const italicButton = document.getElementById('italicButton');
const underlineButton = document.getElementById('underlineButton');
const strikeButton = document.getElementById('strikeButton');
const textColorButton = document.getElementById('textColorButton');
const textColorMenu = document.getElementById('textColorMenu');
const textAppearanceCard = document.getElementById('textAppearanceCard');
const textColorInlinePalette = document.getElementById('textColorInlinePalette');
const customTextColor = document.getElementById('customTextColor');
let savedEditorRange = null;
const listButton = document.getElementById('listButton');
const memoMenu = document.getElementById('memoMenu');
const renameMemoButton = document.getElementById('renameMemoButton');
const deleteFromMenuButton = document.getElementById('deleteFromMenuButton');
const renameInline = document.getElementById('renameInline');
const menuActions = document.getElementById('menuActions');
const renameInput = document.getElementById('renameInput');
const cancelRenameButton = document.getElementById('cancelRenameButton');
const saveRenameButton = document.getElementById('saveRenameButton');
const toast = document.getElementById('toast');
const toastText = document.getElementById('toastText');
const undoDeleteButton = document.getElementById('undoDeleteButton');
const closeToastButton = document.getElementById('closeToastButton');
const listModal = document.getElementById('listModal');
const closeListButton = document.getElementById('closeListButton');
const memoListItems = document.getElementById('memoListItems');
const selectAllMemosButton = document.getElementById('selectAllMemosButton');
const deleteSelectedMemosButton = document.getElementById('deleteSelectedMemosButton');
const moveDisplayNext = document.getElementById('moveDisplayNext');
const dockSideButton = document.getElementById('dockSideButton');
const resizeHandle = document.getElementById('resizeHandle');
const fontSizeSelect = document.getElementById('fontSizeSelect');
const fontSizeInput = document.getElementById('fontSizeInput');
const alignLeftButton = document.getElementById('alignLeftButton');
const alignCenterButton = document.getElementById('alignCenterButton');
const alignRightButton = document.getElementById('alignRightButton');
const checklistButton = document.getElementById('checklistButton');
const findBar = document.getElementById('findBar');
const findInput = document.getElementById('findInput');
const findPrevButton = document.getElementById('findPrevButton');
const findNextButton = document.getElementById('findNextButton');
const findCountEl = document.getElementById('findCount');
const findCloseButton = document.getElementById('findCloseButton');
const copyMemoButton = document.getElementById('copyMemoButton');
const exportMemoButton = document.getElementById('exportMemoButton');
const charCount = document.getElementById('charCount');
const memoTimestamps = document.getElementById('memoTimestamps');
let selectedListIds = new Set();
const editorHistory = new Map();
let applyingHistory = false;
let pendingBoldInput = false;
let editorTypingGuard = false;
let editorTypingTimer = null;
let editorHistoryTimer = null, typingRun = null;
let historyCommitTimer = null;
let suppressCollapsedClick = false;
let findMatches = [];
let findIndex = -1;
let findOrigin = null, findTimer = null;
const findObserver = new MutationObserver(queueFindRefresh);
let panelResize = null;
let resizeFrame = null;
let latestResizeEvent = null;
let windowMousePassthrough = null;
let selectedImageWrap = null;
let selectedDivider = null;
let dividerDrag = null;
let cancelDividerDrag = ()=>{};
let pendingImageDelete = null;
let activeMemoDrag = null;
const imageDeleteDialog = document.getElementById('imageDeleteDialog');
let copiedImagePayload = null;
let editorMemoId = null;
let pendingFontSize = null;
let composing = false;
let compositionCommitTimer = null;
let compositionGeneration = 0;
let deferredEditorCommands = [];
const FONT_SIZE_SHORTCUTS = [null, 24, 20, 18, 16, 14, 12, 10, 9, 8];
const diagnostics = window.createEditorDiagnostics(memoEditor, api, () => ({ memoId: editorMemoId, composing }));
const imeGuard = window.createEditorImeGuard(memoEditor, diagnostics, () => ({memoId:editorMemoId,epoch:documentEpoch}));
function deferWhileComposing(command) {
  if (!composing && !compositionCommitTimer) return false;
  if (deferredEditorCommands.length < 20) deferredEditorCommands.push({ command, memoId: editorMemoId });
  diagnostics.note('format-deferred-for-ime');
  return true;
}
function finalizePendingFontSize() {
  if (composing || !pendingFontSize) return;
  diagnostics.action('font-size-commit',()=>memoEditor.querySelectorAll('[style*="xxx-large"]').forEach(el => { el.style.fontSize = `${pendingFontSize}pt`; }),{preserveText:true,preserveCaret:true});
}
function finishComposition() {
  clearTimeout(compositionCommitTimer); compositionCommitTimer = null;
  if (composing) return;
  imeGuard.finish();
  queueFindRefresh();
  finalizePendingFontSize();
  updateMemoContent(); updateCharCount(); saveEditorSelection(); updateFormatStates();
  const deferred = deferredEditorCommands; deferredEditorCommands = [];
  for (const entry of deferred) {
    if (entry.memoId === editorMemoId && document.activeElement === memoEditor) entry.command();
  }
}
function editorAction(name, command, options = {}) {
  if(selectedDivider?.isConnected && memoEditor.contains(selectedDivider))leaveDivider(selectedDivider,true);
  if (deferWhileComposing(() => editorAction(name, command, options))) return;
  return diagnostics.action(name, () => {
    const nativeCommand = name === 'strike' ? 'strikeThrough' : name;
    const checkToggle = ['bold', 'italic', 'underline', 'strikeThrough'].includes(nativeCommand);
    const before = checkToggle ? document.queryCommandState(nativeCommand) : null;
    const result = command();
    if (checkToggle && document.activeElement === memoEditor) {
      const actual = document.queryCommandState(nativeCommand);
      if (actual === before) diagnostics.report('format-state-mismatch', { action: nativeCommand, expectedState: !before, actualState: actual });
    }
    return result;
  }, options);
}
function runFontSize(pt) {
  if (!Number.isFinite(pt) || pt < 6 || pt > 96) return;
  return editorAction('font-size:' + pt, () => applyFontSize(pt), { preserveText: true, preserveCaret: true });
}
function toggleBoldExplicit() { return editorAction('bold', applyBold, { preserveText: true, preserveCaret: true }); }
function toggleStrikeExplicit() { return editorAction('strike', applyStrike, { preserveText: true, preserveCaret: true }); }
function runAlignment(command) { return editorAction(command, () => applyAlignment(command), { preserveText: true }); }
function runFormat(command, value = null) { return editorAction(command, () => applyFormat(command, value), { preserveText: command !== 'insertUnorderedList', preserveCaret: command !== 'insertUnorderedList' }); }
function runTextColor(color) { return editorAction('text-color', () => applyTextColor(color), { preserveText: true, preserveCaret: true }); }
function runChecklist() { return editorAction('checklist', applyChecklist); }
function handleFontSizeShortcut(event) {
  const match = /^(?:Digit|Numpad)([0-9])$/.exec(event.code || '');
  if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || !match) return false;
  event.preventDefault(); event.stopPropagation();
  if (!event.repeat) {
    const size = FONT_SIZE_SHORTCUTS[Number(match[1])] ?? parseFloat(getComputedStyle(memoEditor).fontSize) * 0.75;
    runFontSize(size);
  }
  return true;
}
let saveQueue = Promise.resolve();
let settingsBaseline = {};
let documentEpoch = 0;
function mergeSettings(next) {
  if (!next?.settings) return;
  const local = Object.fromEntries(Object.entries(state.settings || {}).filter(([k,v]) => v !== settingsBaseline[k]));
  settingsBaseline = { ...next.settings };
  state.settings = { ...next.settings, ...local };
}
function caretSnapshot() {
  const sel = getSelection();
  if (!sel?.rangeCount || !memoEditor.contains(sel.anchorNode) || !memoEditor.contains(sel.focusNode)) return null;
  const path = node => { const parts=[]; while(node !== memoEditor) { parts.unshift([...node.parentNode.childNodes].indexOf(node)); node=node.parentNode; } return parts; };
  return {anchor:path(sel.anchorNode), a:sel.anchorOffset, focus:path(sel.focusNode), f:sel.focusOffset, atomic:diagnostics.model.caret()};
}
function restoreCaret(point) {
  if (!point) return;
  const node = parts => parts.reduce((n,i)=>n?.childNodes[i],memoEditor);
  try {
    let a=node(point.anchor),f=node(point.focus),ao=point.a,fo=point.f;
    const valid=(n,at,expected)=>n && at<=(n.nodeType===3?n.length:n.childNodes.length) && (!point.atomic || diagnostics.model.position(n,at)===expected);
    // HTML serialization merges adjacent text nodes (notably Shift+Enter).
    // Keep semantic attachment-aware offsets when a saved DOM path changes.
    if(!valid(a,ao,point.atomic?.anchor) || !valid(f,fo,point.atomic?.focus)) {
      const anchor=editorPointAt(point.atomic?.anchor),focus=editorPointAt(point.atomic?.focus);
      if(!anchor || !focus)throw Error('history selection');
      [a,ao]=anchor;[f,fo]=focus;
    }
    getSelection().setBaseAndExtent(a,ao,f,fo);
  } catch (_) { diagnostics.report('stale-selection',{action:'restore-caret'}); }

  saveEditorSelection();
}

function updateHeaderControlIcons() {
  const position = state?.settings?.position === 'left' ? 'left' : 'right';
  if (dockSideButton) {
    const toRight = position === 'left';
    dockSideButton.dataset.side = toRight ? 'right' : 'left';
    const label = toRight ? '오른쪽에 붙이기' : '왼쪽에 붙이기';
    dockSideButton.title = label;
    dockSideButton.setAttribute('aria-label', label);
  }

  const verticalTabs = state?.settings?.memoTabLayout === 'vertical';
  if (tabLayoutButton) {
    // Show the current arrangement; the tooltip names the action.
    const layout = verticalTabs ? 'vertical' : 'horizontal';
    if (tabLayoutButton.dataset.layout !== layout) {
      tabLayoutButton.dataset.layout = layout;
      tabLayoutButton.innerHTML = verticalTabs
        ? '<svg viewBox="0 0 28 22" aria-hidden="true" focusable="false"><rect x="3" y="2" width="17" height="18" rx="2"></rect><rect x="19.5" y="3.5" width="5.5" height="4" rx="1"></rect><rect x="19.5" y="9" width="5.5" height="4" rx="1"></rect><rect x="19.5" y="14.5" width="5.5" height="4" rx="1"></rect></svg>'
        : '<svg viewBox="0 0 28 22" aria-hidden="true" focusable="false"><rect x="3" y="6" width="22" height="13" rx="2"></rect><rect x="5" y="2.5" width="5" height="4" rx="1"></rect><rect x="11.5" y="2.5" width="5" height="4" rx="1"></rect><rect x="18" y="2.5" width="5" height="4" rx="1"></rect></svg>';
    }
    tabLayoutButton.title = verticalTabs ? '가로 탭으로 변경' : '세로 탭으로 변경';
    tabLayoutButton.setAttribute('aria-label',tabLayoutButton.title);
  }
}

const WINDOW_HIT_SURFACE_SELECTOR = [
  '.panel-content',
  '.collapsed-memo-tab',
  '.collapsed-add-tab',
  '.collapsed-drag-handle',
  '.memo-menu',
  '.rename-inline',
  '.list-modal',
  '.image-delete-overlay',
  '.toast'
].join(',');

function setWindowMousePassthrough(ignore) {
  const next = Boolean(ignore) && !pendingImageDelete;
  if (windowMousePassthrough === next) return;
  windowMousePassthrough = next;
  try { api.setMousePassthrough(next); } catch (_) {}
}

function pointerIsOnVisibleMemoSurface(clientX, clientY) {
  const target = document.elementFromPoint(clientX, clientY);
  return Boolean(target && target.closest?.(WINDOW_HIT_SURFACE_SELECTOR));
}

function syncWindowMouseHitTest(event) {
  // The BrowserWindow is rectangular even though most of the collapsed window is
  // transparent. Only the actual memo/tab surfaces should consume clicks.
  setWindowMousePassthrough(!pointerIsOnVisibleMemoSurface(event.clientX, event.clientY));
}

function escapeHtml(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const COLOR_MAP = {
  purple: [151, 129, 214], violet: [139, 118, 196], indigo: [129, 137, 208],
  pink: [208, 143, 210], magenta: [210, 128, 171], rose: [213, 138, 151],
  red: [210, 124, 124], peach: [214, 154, 123], orange: [218, 151, 100],
  amber: [210, 166, 90], yellow: [217, 190, 107], lime: [184, 215, 112],
  green: [112, 190, 136], emerald: [95, 178, 151], mint: [126, 205, 174],
  teal: [99, 180, 171], cyan: [121, 196, 205], sky: [107, 173, 209],
  blue: [139, 173, 214], navy: [102, 137, 190], lavender: [177, 160, 220],
  slate: [150, 160, 174], gray: [196, 202, 210], dark: [81, 82, 88],
  ocean: [46, 94, 126], forest: [57, 100, 74], plum: [119, 70, 103], walnut: [121, 85, 53]
};
const COLOR_LABELS = {
  purple: '보라', violet: '진보라', indigo: '인디고', pink: '분홍', magenta: '마젠타',
  rose: '장미', red: '빨강', peach: '피치', orange: '주황', amber: '호박',
  yellow: '노랑', lime: '라임', green: '초록', emerald: '에메랄드',
  mint: '민트', teal: '청록', cyan: '민트블루', sky: '하늘',
  blue: '파랑', navy: '네이비', lavender: '라벤더', slate: '슬레이트',
  gray: '회색', dark: '다크', ocean: '심해', forest: '숲', plum: '자두', walnut: '호두'
};


// Retired swatches remain valid document colors.
const retiredSwatches = new Set(['violet', 'peach', 'emerald', 'sky']);
const paletteKeys = Object.keys(COLOR_MAP).filter(key => !retiredSwatches.has(key));
const darkColors = new Set(['dark', 'ocean', 'forest', 'plum', 'walnut']);
function setAppearancePanel(open) {
  appearanceOpen = Boolean(open);
  if (appearanceCard) appearanceCard.classList.toggle('collapsed-appearance', !appearanceOpen);
  if (toggleAppearanceButton) toggleAppearanceButton.classList.toggle('active', appearanceOpen);
}
function setTextColorPanel(open) {
  if (!textAppearanceCard) return;
  textAppearanceCard.hidden = !open;
  textAppearanceCard.classList.toggle('collapsed-appearance', !open);
  if (textColorButton) textColorButton.classList.toggle('active', open);
}
function closeTextColorPanel() { setTextColorPanel(false); }


function markEditorTyping() {
  editorTypingGuard = true;
  clearTimeout(editorTypingTimer);
  editorTypingTimer = setTimeout(() => {
    editorTypingGuard = false;
  }, 900);
}
function shouldSkipEditorSync() {
  return composing || Boolean(compositionCommitTimer) || (editorTypingGuard && document.activeElement === memoEditor);
}


function currentSaturation() {
  const value = Number(state?.settings?.colorSaturation);
  if (Number.isFinite(value)) return Math.max(0, Math.min(200, value));
  return 100;
}
function applySaturationSetting(value = null) {
  const nextValue = value === null || value === undefined ? currentSaturation() : Math.max(0, Math.min(200, Number(value)));
  app.style.setProperty('--theme-saturation', `${nextValue}%`);
  const wash = Math.max(0, Math.min(72, Math.round((100 - Math.min(nextValue, 100)) * 0.72)));
  app.style.setProperty('--theme-wash', `${wash}%`);
}

function currentCollapsedLengthScale() {
  const value = Number(state?.settings?.collapsedLengthScale);
  if (Number.isFinite(value)) return Math.max(20, Math.min(200, value));
  return 100;
}
function applyCollapsedLengthSetting(value = null) {
  const nextValue = value === null || value === undefined ? currentCollapsedLengthScale() : Math.max(20, Math.min(200, Number(value)));
  app.style.setProperty('--collapsed-length-scale', String(nextValue / 100));
}

function activeMemo() {
  return state.memos.find((memo) => memo.id === state.activeMemoId) || state.memos[0];
}
function normalizeStateMemoColors(nextState = state) {
  if (!nextState?.memos) return;
  nextState.memos.forEach((memo) => {
    memo.color = normalizeMemoColor(memo.color || 'purple');
  });
}
function normalizeMemoColor(color) {
  if (COLOR_MAP[color]) return color;
  return ['charcoal', 'midnight', 'espresso', 'graphite'].includes(color) ? 'dark' : 'purple';
}
function rgb(color) { return COLOR_MAP[normalizeMemoColor(color)] || COLOR_MAP.purple; }
function colorToRgba(color, opacity = 1) {
  const [r, g, b] = rgb(color);
  return `rgba(${r}, ${g}, ${b}, ${Number(opacity || 1)})`;
}
function textColor(color) {
  return darkColors.has(normalizeMemoColor(color)) ? '#f9fafb' : '#17171f';
}
function setThemeVars(memo = activeMemo()) {
  const color = normalizeMemoColor(memo.color || 'purple');
  if (memo.color !== color) memo.color = color;
  const isDarkTheme = darkColors.has(color);
  app.style.setProperty('--memo-bg', colorToRgba(color, 1));
  app.style.setProperty('--memo-strong', colorToRgba(color, 1));
  app.style.setProperty('--memo-soft', colorToRgba(color, isDarkTheme ? 0.32 : 0.24));
  app.style.setProperty('--memo-softer', colorToRgba(color, isDarkTheme ? 0.18 : 0.11));
  app.style.setProperty('--memo-wash', colorToRgba(color, isDarkTheme ? 0.12 : 0.055));
  app.style.setProperty('--memo-text', textColor(color));
  app.style.setProperty('--editor-text', textColor(color));
  app.classList.toggle('dark-theme', isDarkTheme);
  app.classList.toggle('free-position', state?.settings?.windowPlacement === 'free');
  app.dataset.theme = color;
  app.dataset.themeTone = isDarkTheme ? 'dark' : 'light';
  app.dataset.position = state?.settings?.position || 'right';
}

function closeAllFloatingUi() {
  finishImageDelete(false, false);
  api.hideTooltip?.();
  appearanceOpen = false;
  menuMemoId = null;
  if (memoMenu) memoMenu.hidden = true;
  if (renameInline) renameInline.hidden = true;
  if (textColorMenu) textColorMenu.hidden = true;
  closeTextColorPanel();
  if (listModal) listModal.hidden = true;
  if (toast) {
    toast.hidden = true;
    clearTimeout(toastTimer);
  }
  selectedListIds = new Set();
}
async function collapseCleanly() {
  closeAllFloatingUi();
  await api.expandPanel(false);
}

function setExpandedUi(next) {
  api.hideTooltip?.();
  expanded = Boolean(next);
  if(!expanded){cancelDividerDrag();clearSelectedDivider();closeFindBar();}
  windowMousePassthrough = null;
  setWindowMousePassthrough(false);
  app.classList.toggle('collapsed', !expanded);
  app.classList.toggle('expanded', expanded);
  app.classList.toggle('flat-collapsed', Boolean(state?.settings?.collapsedFlatMode));
  app.classList.toggle('peek-mode', state?.settings?.collapsedTabsAlwaysVisible === false);
  const verticalTabs = state?.settings?.memoTabLayout === 'vertical';
  app.classList.toggle('vertical-tabs', verticalTabs);
  updateHeaderControlIcons();
  app.classList.toggle('free-position', state?.settings?.windowPlacement === 'free');
  closeMemoMenu();
  closeRenameInline();
  if (!expanded) closeAllFloatingUi();
}
function titleFor(memo, index) {
  return memo.title?.trim() || `메모 ${index + 1}`;
}
function contentIsEmpty(html) {
  const value = String(html || '');
  if (/<(?:li\b|img\b|div\b[^>]*class=["'][^"']*(?:image-wrap|pdf-attach))/i.test(value)) return false;
  return !value.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, '').trim();
}
function applySpellcheckSetting() {
  if (!memoEditor) return;
  const enabled = Boolean(state?.settings?.spellcheck);
  memoEditor.spellcheck = enabled;
  memoEditor.setAttribute('spellcheck', enabled ? 'true' : 'false');
}

function historyFor(id) {
  if (!editorHistory.has(id)) editorHistory.set(id, { undo: [], redo: [] });
  return editorHistory.get(id);
}
function historySnapshot(memo = activeMemo()) {
  return { html: memo.content || '', caret: memo.id === editorMemoId ? caretSnapshot() : null, scroll: memoEditor.scrollTop };
}
function trimHistory(h) {
  let size=h.undo.reduce((n,e)=>n+e.html.length,0);
  while(h.undo.length>2 && (h.undo.length>100 || size>32*1024*1024)) size-=h.undo.shift().html.length;
}
function ensureEditorHistory(memo = activeMemo()) {
  const h=historyFor(memo.id),html=serializeEditorHtml();
  if(!h.undo.length)h.undo.push({...historySnapshot(memo),html});
  // A memo switched back into view has passed through the sanitizer again.
  else if(h.undo.at(-1).html!==html && sanitizeHtml(h.undo.at(-1).html)===html)h.undo.at(-1).html=html;
}
function sameHistoryHtml(a,b) {
  if(a===b)return true;
  // Cancelling IME on the only empty line can leave Chromium's caret BR.
  const blank=s=>s==='' || s==='<br>' || s==='<div><br></div>';
  return blank(a) && blank(b);
}
function recordEditorHistory(memo = activeMemo()) {
  if(applyingHistory) return;
  const h=historyFor(memo.id), entry=historySnapshot(memo);
  if(!sameHistoryHtml(h.undo.at(-1)?.html,entry.html)) { h.undo.push(entry); h.redo=[]; }
  else if(entry.caret) h.undo[h.undo.length-1]=entry;
  trimHistory(h);
}
function editorContentHasLargeEmbed(html = memoEditor?.innerHTML || '') {
  return /<img\b|data:image\/|data:application\/pdf/i.test(String(html || ''));
}
function clearEditorHistoryTimer() {
  clearTimeout(editorHistoryTimer);editorHistoryTimer=null;typingRun=null;
}
function scheduleEditorHistory(memo = activeMemo()) {
  clearEditorHistoryTimer();
  editorHistoryTimer=setTimeout(()=>{clearEditorHistoryTimer();recordEditorHistory(memo);},350);
}
function captureImmediateEditorHistory() {
  if (composing || compositionCommitTimer) return;
  clearEditorHistoryTimer();
  if(editorMemoId !== activeMemo().id) return;
  activeMemo().content=serializeEditorHtml();
  recordEditorHistory();
}
function beforeNativeEdit(type) {
  const sel=getSelection();
  // Only consecutive edits of one kind, at the previous caret, share the
  // 350ms typing group. Moving, replacing a selection or Enter splits it.
  if(editorHistoryTimer) {
    if(!typingRun || !sel.isCollapsed || typingRun.type!==type ||
        typingRun.node!==sel.anchorNode || typingRun.offset!==sel.anchorOffset)captureImmediateEditorHistory();
    return;
  }
  const last=historyFor(activeMemo().id).undo.at(-1);
  if(last && sameHistoryHtml(last.html,serializeEditorHtml()))last.caret=caretSnapshot();
}
function commitImmediateEditorHistory() {
  captureImmediateEditorHistory();
  persistSoon();
}
function placeCaretAtEnd(el) {
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  } catch (_) {}
}
async function applyEditorHtml(entry) {
  applyingHistory=true;
  try {
    diagnostics.action('history-restore',()=>{
      cancelDividerDrag();clearSelectedDivider();
      clearSelectedImage();savedEditorRange=null;pendingFontSize=null;
      memoEditor.innerHTML=sanitizeHtml(entry.html);normalizeEditorLineEnds();
      refreshImageResizeHandles();
      // Link attributes and style property order may have been normalized.
      // Store the exact DOM representation so the next capture is a no-op.
      activeMemo().content=entry.html=serializeEditorHtml();
      memoEditor.classList.toggle('empty',contentIsEmpty(entry.html));
      memoEditor.focus();
      if(entry.caret)restoreCaret(entry.caret);else placeCaretAtEnd(memoEditor);
      memoEditor.scrollTop=entry.scroll || 0;
    });
  } finally { applyingHistory=false; }
  updateCharCount();updateFormatStates();
  await persistNow();
}
function deferHistory(command) {
  if(!composing) {
    if(compositionCommitTimer)finishComposition();
    return false;
  }
  deferWhileComposing(command);
  if(historyCommitTimer)return true;
  const memoId=editorMemoId,epoch=documentEpoch,generation=compositionGeneration;
  // A cancelled native shortcut need not commit its preedit. Give the IME
  // first chance to end, then ask Chromium to settle it without editing DOM.
  historyCommitTimer=setTimeout(()=>{
    historyCommitTimer=null;
    if(!composing || generation!==compositionGeneration || memoId!==editorMemoId || epoch!==documentEpoch ||
       document.activeElement!==memoEditor || !document.hasFocus())return;
    memoEditor.blur();
    if(document.activeElement===document.body && document.hasFocus() && memoId===editorMemoId && epoch===documentEpoch)
      memoEditor.focus({preventScroll:true});
  },300);
  return true;
}
async function undoEditor() {
  if(deferHistory(undoEditor))return;
  captureImmediateEditorHistory();
  const h=historyFor(activeMemo().id);
  if(h.undo.length<=1)return;
  h.redo.push(h.undo.pop());
  await applyEditorHtml(h.undo.at(-1));
}
async function redoEditor() {
  if(deferHistory(redoEditor))return;
  const h=historyFor(activeMemo().id);
  if(!h.redo.length)return; // Don't cancel an unrelated pending typing group.
  captureImmediateEditorHistory(); // A real edit since undo starts a new branch.
  if(!h.redo.length)return;
  const entry=h.redo.pop();h.undo.push(entry);
  await applyEditorHtml(entry);
}
function inHistoryScope() {
  if(!document.hasFocus() || !expanded || pendingImageDelete || !listModal.hidden || !renameInline.hidden)return false;
  const owner=document.activeElement;
  return owner===memoEditor || (owner?.matches('.format-actions button,#textColorInlinePalette button') && editorHasFocusOrSelection());
}
function handleHistoryShortcut(event) {
  if(event.defaultPrevented || event.altKey || !(event.ctrlKey || event.metaKey) || !inHistoryScope())return false;
  const key=event.code?.startsWith('Key')?event.code.slice(3).toLowerCase():event.key.toLowerCase();
  if(key!=='z' && (key!=='y' || event.shiftKey))return false;
  event.preventDefault();event.stopPropagation();
  if(!event.repeat || (!composing && !compositionCommitTimer)) {
    if(key==='z' && !event.shiftKey)undoEditor();else redoEditor();
  }
  return true;
}
// Docked windows move only along their monitor's edge. Free windows use the
// native titlebar drag region. Buttons never start either kind of custom drag.
function bindVerticalDrag(root, mode) {
  const collapsed=mode==='collapsed', bottom=mode==='bottom';
  let d=null, frame=0;
  function send(y,commit){api.setVerticalPosition(y,d.offset,commit).then(next=>{if(next)mergeSettings(next);}).catch(()=>{});}
  root.addEventListener('pointerdown',e=>{
    if(d || e.button!==0 || !e.isPrimary) return;
    if(collapsed ? !e.target.closest('.collapsed-drag-handle') :
      (!expanded || (!bottom && (app.classList.contains('free-position') || e.target.closest('button,input,select,a')))))return;
    e.preventDefault();e.stopPropagation();
    d={id:e.pointerId,start:e.screenY,y:e.screenY,offset:e.clientY,moved:false};
    root.setPointerCapture(e.pointerId);
  });
  root.addEventListener('pointermove',e=>{
    if(!d || d.id!==e.pointerId)return;
    d.y=e.screenY;if(!d.moved && Math.abs(d.y-d.start)<4)return;
    d.moved=true;if(collapsed)suppressCollapsedClick=true;
    document.body.classList.add('is-dragging-position');e.preventDefault();
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(d)send(d.y,false);});
  });
  function end(cancel,e){
    if(!d || (e?.pointerId!=null && e.pointerId!==d.id))return;
    cancelAnimationFrame(frame);frame=0;
    if(d.moved)send(cancel?d.start:(e?.screenY??d.y),true);
    const id=d.id;d=null;
    if(root.hasPointerCapture(id))root.releasePointerCapture(id);
    document.body.classList.remove('is-dragging-position');
    if(collapsed)setTimeout(()=>{suppressCollapsedClick=false;},80);
  }
  root.addEventListener('pointerup',e=>end(false,e));
  root.addEventListener('pointercancel',e=>end(true,e));
  root.addEventListener('lostpointercapture',e=>end(true,e));
  window.addEventListener('blur',()=>end(true));
  document.addEventListener('keydown',e=>{if(d&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();end(true);}},true);
}

function bindMemoReorder(container,selector,horizontal=()=>false) {
  let drag=null,suppressUntil=0;
  const items=()=>[...container.querySelectorAll(selector)];
  const finish=(commit)=>{
    if(!drag) return;
    const d=drag;drag=null;activeMemoDrag=null;cancelAnimationFrame(d.frame);
    if(container.hasPointerCapture(d.pointerId))container.releasePointerCapture(d.pointerId);
    d.ghost?.remove();d.item.classList.remove('memo-drag-source');document.body.classList.remove('is-memo-dragging');
    if(!d.moved) return;
    suppressUntil=performance.now()+180;
    if(commit) {
      const ids=items().map(el=>el.dataset.id),map=new Map(state.memos.map(m=>[m.id,m]));
      if(ids.length===state.memos.length && ids.every(id=>map.has(id))) {
        state.memos=ids.map(id=>map.get(id));persistSoon();
      }
    }
    render();
  };
  const move=()=>{
    if(!drag?.moved) return;
    const d=drag,rect=container.getBoundingClientRect(),h=horizontal();
    d.ghost.style.left=`${d.x-d.offsetX}px`;d.ghost.style.top=`${d.y-d.offsetY}px`;
    const scrollEl=container.querySelector('.collapsed-list') || container;
    const coordinate=h?d.x:d.y,lo=h?rect.left:rect.top,hi=h?rect.right:rect.bottom;
    const delta=coordinate<lo+24?-7:coordinate>hi-24?7:0;
    if(h) scrollEl.scrollLeft+=delta;else scrollEl.scrollTop+=delta;
    const peers=items().filter(el=>el!==d.item);
    const before=peers.find(el=>{const b=el.getBoundingClientRect();return coordinate<(h?b.left+b.width/2:b.top+b.height/2);});
    const parent=d.item.parentNode;
    if((before && d.item.nextElementSibling!==before) || (!before && d.item!==parent.lastElementChild)) {
      const old=new Map(items().map(el=>[el,el.getBoundingClientRect()]));
      parent.insertBefore(d.item,before || null);
      for(const el of items()) {
        const from=old.get(el),to=el.getBoundingClientRect();
        if(el!==d.item && from && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
          el.getAnimations().forEach(a=>a.cancel());
          el.animate([{translate:`${from.left-to.left}px ${from.top-to.top}px`},{translate:'0px 0px'}],{duration:170,easing:'cubic-bezier(.2,.8,.2,1)'});
        }
      }
    }
    d.frame=requestAnimationFrame(move);
  };
  container.addEventListener('pointerdown',e=>{
    const item=e.target.closest(selector);
    if(e.button!==0 || !item || e.target.closest('input,.memo-tab-menu,.memo-list-rename,.memo-list-delete')) return;
    const box=item.getBoundingClientRect();
    drag={item,pointerId:e.pointerId,x:e.clientX,y:e.clientY,startX:e.clientX,startY:e.clientY,offsetX:e.clientX-box.left,offsetY:e.clientY-box.top,moved:false};
  });
  document.addEventListener('pointermove',e=>{
    if(!drag || e.pointerId!==drag.pointerId) return;
    drag.x=e.clientX;drag.y=e.clientY;
    if(!drag.moved && Math.hypot(drag.x-drag.startX,drag.y-drag.startY)<6) return;
    e.preventDefault();
    if(!drag.moved) {
      drag.moved=true;activeMemoDrag=container;api.hideTooltip?.();container.setPointerCapture?.(e.pointerId);
      const b=drag.item.getBoundingClientRect(),ghost=drag.item.cloneNode(true);
      ghost.removeAttribute('id');ghost.classList.add('memo-drag-ghost');ghost.style.width=`${b.width}px`;ghost.style.height=`${b.height}px`;
      document.body.append(ghost);drag.ghost=ghost;drag.item.classList.add('memo-drag-source');document.body.classList.add('is-memo-dragging');move();
    }
  },{passive:false});
  document.addEventListener('pointerup',e=>{if(drag?.pointerId===e.pointerId)finish(true);});
  document.addEventListener('pointercancel',e=>{if(drag?.pointerId===e.pointerId)finish(false);});
  document.addEventListener('keydown',e=>{if(drag && e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();finish(false);}},true);
  window.addEventListener('blur',()=>finish(false));
  container.addEventListener('click',e=>{if(performance.now()<suppressUntil){e.preventDefault();e.stopImmediatePropagation();}},true);
}
function bindCollapsedTooltips() {
  let timer=null,target=null;
  const hide=()=>{clearTimeout(timer);target=null;api.hideTooltip?.();};
  collapsedStack.addEventListener('pointermove',e=>{
    const el=e.target.closest('[data-tooltip]');
    if(el===target) return;hide();
    if(!el || expanded || activeMemoDrag || collapsedStack.hasPointerCapture(e.pointerId)) return;
    target=el;timer=setTimeout(()=>{
      if(target!==el || !el.isConnected || expanded) return;
      const b=el.getBoundingClientRect();
      api.showTooltip?.(el.dataset.tooltip,{x:b.x,y:b.y,width:b.width,height:b.height});
    },550);
  });
  collapsedStack.addEventListener('pointerleave',hide);
  document.addEventListener('pointerdown',hide,true);
  window.addEventListener('blur',hide);
  document.addEventListener('visibilitychange',hide);
}

function updateCharCount() {
  if (!charCount) return;
  const memo = activeMemo();
  const raw = String(memo?.content || '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
  const count = raw.replace(/[\n\r]/g, '').length;
  charCount.textContent = count > 0 ? `${count}자` : '';
}

function displayFontSize() {
  fontSizeInput.value=fontSizeSelect.value?fontSizeSelect.value+'pt':'';
  fontSizeInput.placeholder=fontSizeSelect.options[0].textContent;
}
function bindFontSizeControl() {
  const control=fontSizeInput.parentElement;
  let target=null,dirty=false,initial='';
  function remember() {
    const point=caretSnapshot();
    if(point)saveEditorSelection();
    if(point || !target)target={point,memoId:editorMemoId,epoch:documentEpoch};
  }
  function finish(raw,returnFocus) {
    const saved=target;target=null;dirty=false;
    const match=String(raw).trim().match(/^(\d{1,2}(?:\.\d)?)\s*(?:pt)?$/i);
    const pt=match?Number(match[1]):NaN,valid=pt>=6 && pt<=96;
    displayFontSize();
    if(!saved || saved.memoId!==editorMemoId || saved.epoch!==documentEpoch ||
       (!valid && !returnFocus) || !expanded || !document.hasFocus() || composing)return;
    if(compositionCommitTimer)finishComposition();
    // A text field has its own selection. Restore the editor's range and
    // direction before formatting, never the input's selection or a new memo.
    diagnostics.action('font-size-target',()=>{
      if(saved.point) {
        memoEditor.focus({preventScroll:true});
        restoreCaret(saved.point);
      } else {
        restoreEditorSelection();
        memoEditor.focus({preventScroll:true});
      }
    });
    if(valid)runFontSize(pt);else updateFormatStates();
  }
  // Commit before other controls' mousedown handlers preserve the selection.
  // A blur-only commit would run after a toolbar click, or steal a new caret.
  document.addEventListener('pointerdown',event=>{
    if(target && document.activeElement===fontSizeInput && !control.contains(event.target))
      finish(dirty?fontSizeInput.value:'',true);
  },true);
  control.addEventListener('pointerdown',remember);
  memoEditor.addEventListener('blur',event=>{if(control.contains(event.relatedTarget))remember();});
  fontSizeInput.addEventListener('focus',()=>{
    if(!target)remember();
    initial=fontSizeInput.value;dirty=false;fontSizeInput.select();
  });
  fontSizeInput.addEventListener('input',()=>{dirty=fontSizeInput.value!==initial;});
  fontSizeInput.addEventListener('keydown',event=>{
    // A changed size accepts Tab like Enter. With no edit, keyboard users
    // can still Tab to the preset dropdown or Shift+Tab to the previous tool.
    const commitTab=dirty && event.key==='Tab' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
    if(event.isComposing || event.keyCode===229 || (!commitTab && !['Enter','Escape'].includes(event.key)))return;
    event.preventDefault();event.stopPropagation();
    finish(event.key!=='Escape' && dirty?fontSizeInput.value:'',true);
  });
  fontSizeInput.addEventListener('blur',event=>{
    if(!target)return;
    if(event.relatedTarget===fontSizeSelect) {dirty=false;displayFontSize();return;}
    finish(dirty?fontSizeInput.value:'',false);
  });
  fontSizeSelect.addEventListener('focus',()=>{if(!target)remember();});
  fontSizeSelect.addEventListener('change',()=>{
    if(!target)remember();
    finish(fontSizeSelect.value,true);
  });
  fontSizeSelect.addEventListener('blur',event=>{if(!control.contains(event.relatedTarget))target=null;});
}

function applyFontSize(pt) {
  restoreEditorSelection();
  memoEditor.focus();
  captureImmediateEditorHistory();
  pendingFontSize = pt;
  memoEditor.style.setProperty('--pending-font-size', `${pt}pt`);
  document.execCommand('styleWithCSS', false, true);
  document.execCommand('fontSize', false, '7');
  finalizePendingFontSize();
  markEditorTyping();
  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection();
  updateFormatStates();
}

function applyAlignment(command) {
  captureImmediateEditorHistory();
  restoreEditorSelection();
  memoEditor.focus();
  document.execCommand('styleWithCSS', false, true);
  document.execCommand(command, false, null);
  markEditorTyping();
  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection();
  updateFormatStates();
}

function selectedListItems() {
  const info=getEditorSelection(); if(!info) return [];
  const {range}=info;
  if(range.collapsed) {
    const el=range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement;
    const li=el.closest('li'); return li && memoEditor.contains(li)?[li]:[];
  }
  return [...memoEditor.querySelectorAll('li')].filter(li=>{
    const r=document.createRange(); r.selectNodeContents(li);
    return range.compareBoundaryPoints(Range.END_TO_START,r)<0 && range.compareBoundaryPoints(Range.START_TO_END,r)>0;
  });
}
function removeChecklistMarker(li) {
  const marker=li.querySelector(':scope > .cb'); if(!marker) return;
  const next=marker.nextSibling; marker.remove();
  if(next?.nodeType===3 && next.data.startsWith(' ')) next.deleteData(0,1);
}
function applyChecklist() {
  restoreEditorSelection(); memoEditor.focus(); captureImmediateEditorHistory();
  let items=selectedListItems();
  const info=getEditorSelection(); if(!info) return;
  // Let Chromium split the selected paragraphs without replacing their contents.
  const startEl=info.range.startContainer.nodeType===1?info.range.startContainer:info.range.startContainer.parentElement;
  const endEl=info.range.endContainer.nodeType===1?info.range.endContainer:info.range.endContainer.parentElement;
  const fragment=info.range.cloneContents();
  const walker=document.createTreeWalker(fragment,NodeFilter.SHOW_TEXT);
  let textNode,outsideList=false;
  while(textNode=walker.nextNode()) if(textNode.textContent.trim() && !textNode.parentElement?.closest('li')) outsideList=true;
  const sameItem=startEl.closest('li') && startEl.closest('li')===endEl.closest('li');
  if(!items.length || (!sameItem && outsideList)) {
    document.execCommand('insertUnorderedList'); items=selectedListItems();
  }
  const remove=items.length && items.every(li=>li.querySelector(':scope > .cb'));
  for(const li of items) {
    if(remove) {removeChecklistMarker(li);continue;}
    if(li.querySelector(':scope > .cb')) continue;
    const marker=document.createElement('span'); marker.className='cb';
    marker.contentEditable='false'; marker.dataset.checked='false'; marker.textContent='☐';
    const space=document.createTextNode(' '); li.prepend(marker,space);
    if(info.range.collapsed && items.length===1) {
      const range=document.createRange();range.setStartAfter(space);range.collapse(true);
      getSelection().removeAllRanges();getSelection().addRange(range);
    }
  }
  markEditorTyping(); updateMemoContent(); commitImmediateEditorHistory();
  saveEditorSelection(); updateFormatStates();
}

function clearFindHighlights() {
  CSS.highlights.delete('memo-find');
  CSS.highlights.delete('memo-current');
  findMatches = []; findIndex = -1;
}
function rememberFindOrigin() {
  const sel = getSelection();
  if (!memoEditor.contains(sel.anchorNode) || !memoEditor.contains(sel.focusNode)) return;
  // A live Range follows ordinary DOM edits; remember direction for backward selections.
  findOrigin = {range:sel.getRangeAt(0).cloneRange(), backwards:sel.direction === 'backward' ||
    (!sel.isCollapsed && sel.anchorNode === sel.getRangeAt(0).endContainer && sel.anchorOffset === sel.getRangeAt(0).endOffset),
    top:memoEditor.scrollTop, left:memoEditor.scrollLeft};
}
function closeFindBar(returnToEditor = false) {
  if (findBar.hidden) return;
  const origin = findOrigin;
  findObserver.disconnect(); clearTimeout(findTimer); findTimer = null;
  findBar.hidden = true; clearFindHighlights(); findCountEl.textContent = ''; findOrigin = null;
  if (!returnToEditor) return;
  diagnostics.allow('find-close');
  memoEditor.focus({preventScroll:true});
  if (origin && memoEditor.contains(origin.range.commonAncestorContainer)) {
    const r = origin.range, sel = getSelection();
    const [a,b] = origin.backwards ? ['end','start'] : ['start','end'];
    sel.setBaseAndExtent(r[a+'Container'],r[a+'Offset'],r[b+'Container'],r[b+'Offset']);
    memoEditor.scrollTop = origin.top; memoEditor.scrollLeft = origin.left;
    saveEditorSelection();
  }
}
// Compare against the top docking position even when the bar is currently below.
function placeFindOverlay() {
  if (findBar.hidden) return;
  const sel = getSelection();
  const range = document.activeElement === memoEditor && sel.rangeCount && memoEditor.contains(sel.focusNode)
    ? sel.getRangeAt(0) : (findMatches[findIndex] || findOrigin?.range);
  const stage = memoEditor.parentElement.getBoundingClientRect(), bar = findBar.getBoundingClientRect();
  const top = stage.top+6, end = top+bar.height;
  const obscures = range && Array.from(range.getClientRects()).some(r => r.right>=bar.left-3 && r.left<bar.right+3 && r.bottom>top-3 && r.top<end+3);
  findBar.classList.toggle('dock-below', Boolean(obscures));
}
function showFindMatch(scroll) {
  const range = findMatches[findIndex];
  findCountEl.textContent = findInput.value ? (range ? (findIndex+1)+' / '+findMatches.length : '0 / 0') : '';
  for (const button of [findPrevButton,findNextButton]) button.disabled = !range;
  findBar.classList.toggle('no-matches', !!findInput.value && !range);
  if (!range) {placeFindOverlay(); return;}
  const current = new Highlight(range); current.priority = 1;
  CSS.highlights.set('memo-current', current);
  if (!scroll) {placeFindOverlay(); return;}
  const box = range.getBoundingClientRect(), area = memoEditor.getBoundingClientRect();
  if (box.top < area.top || box.bottom > area.bottom) memoEditor.scrollTop += box.top-area.top-(area.height-box.height)/2;
  if (box.left < area.left || box.right > area.right) memoEditor.scrollLeft += box.left-area.left-8;
  placeFindOverlay();
}
function highlightFindMatches(query, {scroll=true, anchor=null, previous=0}={}) {
  clearTimeout(findTimer); findTimer = null; findObserver.takeRecords();
  clearFindHighlights();
  if (!query) { showFindMatch(false); return; }
  // Match literal text with original UTF-16 offsets (case-folding a whole string
  // can change its length). Inline formatting is transparent; structural breaks aren't.
  const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
  const all = new Highlight();
  let parts = [], size = 0;
  const flush = () => {
    if (!size) return;
    const line = parts.map(p=>p.node.data).join('');
    let i=0, j=0; pattern.lastIndex=0;
    for (let m; (m=pattern.exec(line));) {
      const start=m.index, end=start+m[0].length;
      while (parts[i].end<=start) i++;
      j=Math.max(i,j); while(parts[j].end<end) j++;
      const r=document.createRange();
      r.setStart(parts[i].node, start-parts[i].start); r.setEnd(parts[j].node, end-parts[j].start);
      findMatches.push(r); all.add(r);
    }
    parts=[]; size=0;
  };
  function visit(node) {
    if (node.nodeType===Node.TEXT_NODE) {
      if(node.length){ parts.push({node,start:size,end:size+node.length}); size+=node.length; }
      return;
    }
    if (node.nodeType!==Node.ELEMENT_NODE) return;
    if (node.matches('br,hr,img,[hidden],[contenteditable="false"],script,style')) { flush(); return; }
    const block=node.matches('p,div,li,ul,ol,blockquote,pre,h1,h2,h3,h4,h5,h6,section,article,tr,td,th');
    if (block) flush();
    for (const child of node.childNodes) visit(child);
    if (block) flush();
  }
  visit(memoEditor);
  CSS.highlights.set('memo-find',all);
  if (findMatches.length) {
    const near=anchor ? findMatches.findIndex(r=>r.comparePoint(anchor.startContainer,anchor.startOffset)<=0 && !(r.endContainer===anchor.startContainer && r.endOffset===anchor.startOffset)) : -1;
    findIndex=near>=0 ? near : Math.max(0,Math.min(previous,findMatches.length-1));
  }
  showFindMatch(scroll);
}
function navigateFind(direction) {
  if (findTimer || findObserver.takeRecords().length) highlightFindMatches(findInput.value,{previous:findIndex,scroll:false});
  if (!findMatches.length) return;
  findIndex=(findIndex+direction+findMatches.length)%findMatches.length;
  showFindMatch(true);
}
function queueFindRefresh() {
  if (findBar.hidden || !findInput.value || composing) return;
  clearTimeout(findTimer);
  findTimer=setTimeout(()=>highlightFindMatches(findInput.value,{scroll:false,previous:findIndex}),45);
}
function openFindBar() {
  const wasHidden=findBar.hidden, fromEditor=document.activeElement===memoEditor;
  if (fromEditor) rememberFindOrigin();
  const selected=fromEditor && findOrigin && !findOrigin.range.collapsed ? getSelection().toString() : '';
  if (selected && !/[\r\n]/.test(selected)) findInput.value=selected;
  findBar.hidden=false;
  if (wasHidden) findObserver.observe(memoEditor,{subtree:true,childList:true,characterData:true});
  findInput.focus({preventScroll:true}); findInput.select();
  if (wasHidden || selected) highlightFindMatches(findInput.value,{anchor:findOrigin?.range});
}

async function duplicateMemo() {
  const src = state.memos.find((m) => m.id === menuMemoId) || activeMemo();
  if (!src) return;
  const now = Date.now();
  const copy = { ...src, id: `memo-${now}-${crypto.randomUUID()}`, title: `${src.title || '메모'} 복사본`, createdAt: now, updatedAt: now };
  const srcIdx = state.memos.findIndex((m) => m.id === src.id);
  state.memos.splice(srcIdx + 1, 0, copy);
  state.activeMemoId = copy.id;
  closeMemoMenu();
  render();
  await persistNow();
}

async function exportCurrentMemo() {
  const memo = state.memos.find((m) => m.id === menuMemoId) || activeMemo();
  if (!memo) return;
  closeMemoMenu();
  await api.exportMemoFile(memo.title || '메모', memo.content || '');
}

// The layout and native hit targets move immediately. Only their painted glyphs
// settle, and only when a control appears, disappears or changes toolbar rows.
function bindResizeMotion() {
  const head=document.querySelector('.explorer-titlebar'), bar=document.querySelector('.format-actions');
  const controls=[...bar.querySelectorAll('button')], reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const playing=new Map();
  let last=null;
  function stop(){for(const animation of playing.values()) animation.cancel();playing.clear();}
  function settle(el,x,y){
    if(!el) return;
    playing.get(el)?.cancel();
    const a=el.animate([{translate:x+'px '+y+'px',opacity:.62},{translate:'0 0',opacity:1}],
      {duration:155,easing:'cubic-bezier(.2,.75,.25,1)'});
    a.id='memo-resize-settle';playing.set(el,a);
    const clear=()=>{if(playing.get(el)===a)playing.delete(el);};a.onfinish=clear;a.oncancel=clear;
  }
  function measure(){
    if(!expanded || reduce.matches || !head.offsetWidth) {last=null;stop();return;}
    const w=head.clientWidth,h=document.documentElement.clientHeight;
    if(last && last.w===w && last.h===h)return;
    const top=bar.firstElementChild.offsetTop, rows=controls.map(el=>el.offsetTop-top);
    const next={w,h,rows};
    const prev=last;last=next;
    if(!prev)return;
    controls.forEach((el,i)=>{
      const delta=prev.rows[i]-rows[i];
      if(Math.abs(delta)>10)settle(el.firstElementChild,0,Math.sign(delta)*6);
    });
  }
  const observer=new ResizeObserver(measure);
  observer.observe(head);observer.observe(bar);observer.observe(document.documentElement);
  reduce.addEventListener('change',()=>{stop();last=null;measure();});
}

function bindPanelResize() {
  if (!resizeHandle) return;
  const flushResizeMove = () => {
    resizeFrame = null;
    if (!panelResize || !latestResizeEvent) return;
    const dx = latestResizeEvent.screenX - panelResize.startX;
    const dy = latestResizeEvent.screenY - panelResize.startY;
    const fromRight = (state?.settings?.position || 'right') === 'right';
    const nextWidth = fromRight ? panelResize.startWidth - dx : panelResize.startWidth + dx;
    const nextHeight = panelResize.startHeight + dy;
    api.setPanelSize(nextWidth, nextHeight, false).then((next) => {
      if (next) mergeSettings(next);
    }).catch(() => {});
  };

  const startResize = (event) => {
    if (event.button !== 0 || panelResize || !event.isPrimary) return;
    event.preventDefault();
    event.stopPropagation();
    panelResize = {
      pointerId: event.pointerId,
      startX: event.screenX,
      startY: event.screenY,
      startWidth: window.innerWidth,
      startHeight: window.innerHeight
    };
    latestResizeEvent = null;
    document.body.classList.add('is-resizing-panel');
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveResize = (event) => {
    if (!panelResize || event.pointerId !== panelResize.pointerId) return;
    event.preventDefault();
    latestResizeEvent = { screenX: event.screenX, screenY: event.screenY };
    if (!resizeFrame) resizeFrame = requestAnimationFrame(flushResizeMove);
  };

  const endResize = (event) => {
    if (!panelResize || event.pointerId !== panelResize.pointerId) return;
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
    const dx = event.type==='pointercancel'?0:event.screenX - panelResize.startX;
    const dy = event.type==='pointercancel'?0:event.screenY - panelResize.startY;
    const fromRight = (state?.settings?.position || 'right') === 'right';
    const nextWidth = fromRight ? panelResize.startWidth - dx : panelResize.startWidth + dx;
    const nextHeight = panelResize.startHeight + dy;
    if (resizeFrame) cancelAnimationFrame(resizeFrame);
    resizeFrame = null;
    latestResizeEvent = null;
    document.body.classList.remove('is-resizing-panel');
    api.setPanelSize(nextWidth, nextHeight, true).then((next) => {
      if (next) {
        mergeSettings(next);
        render();
      }
    }).catch(() => {});
    panelResize = null;
  };
  resizeHandle.addEventListener('pointerdown',startResize);
  resizeHandle.addEventListener('pointermove',moveResize);
  resizeHandle.addEventListener('pointerup',endResize);
  resizeHandle.addEventListener('pointercancel',endResize);
}

function clearSelectedImage() {
  if (selectedImageWrap) selectedImageWrap.classList.remove('image-selected');
  selectedImageWrap = null;
}

function selectImageWrap(wrap) {
  if (!wrap || !memoEditor.contains(wrap)) return;
  clearSelectedImage();clearSelectedDivider();
  selectedImageWrap = wrap;
  wrap.classList.add('image-selected');
}

function imagePayloadFromWrap(wrap) {
  const img = wrap?.querySelector('img');
  if (!img?.src) return null;
  return { dataUrl: img.src, width: img.offsetWidth || parseFloat(img.style.width) || 300 };
}

// Clipboard events own the system clipboard; no stale in-memory image fallback.
function clipboardRange() {
  if(selectedDivider?.isConnected && memoEditor.contains(selectedDivider)){const r=document.createRange();r.selectNode(selectedDivider);return r;}
  if (selectedImageWrap?.isConnected) { const r=document.createRange();r.selectNode(selectedImageWrap);return r; }
  const info=getEditorSelection(); if(!info)return null;
  const r=info.range.cloneRange();if(!r.collapsed)return r;
  // With no selection, copy/cut the current paragraph (including its line break).
  let block=r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement;
  while(block!==memoEditor && !block.matches('p,div,li,pre,blockquote')) block=block.parentElement;
  if(block!==memoEditor) { r.selectNode(block);return r; }
  const node=r.startContainer;
  if(node.nodeType===3) { const value=node.data,at=r.startOffset;const start=value.lastIndexOf('\n',at-1)+1;let end=value.indexOf('\n',at);if(end<0)end=value.length;else end++;r.setStart(node,start);r.setEnd(node,end); }
  return r;
}
function clipboardHtml(range) {
  let fragment=range.cloneContents(),parent=range.commonAncestorContainer;
  if(parent.nodeType!==1) parent=parent.parentElement;
  while(parent && parent!==memoEditor) {const shell=parent.cloneNode(false);shell.append(fragment);fragment=shell;parent=parent.parentElement;}
  const box=document.createElement('div');box.append(fragment);restoreEditorLineEnds(box);
  box.querySelectorAll('.image-resize-handle').forEach(n=>n.remove());
  box.querySelectorAll('hr').forEach(n=>{n.classList.remove('divider-selected');if(!n.getAttribute('class'))n.removeAttribute('class');});
  box.querySelectorAll('.image-selected').forEach(n=>n.classList.remove('image-selected'));
  return sanitizeHtml(box.innerHTML);
}
function clipboardPlainText(box,range) {
  const start=range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement;
  const item=start.closest('li');let partial=false;
  if(item && memoEditor.contains(item)){
    const before=document.createRange();before.selectNodeContents(item);before.setEnd(range.startContainer,range.startOffset);
    partial=before.toString().length>0 || before.cloneContents().querySelector('br,img,.pdf-attach')!==null;
  }
  let first=true;
  const block=n=>n.nodeType===1 && n.matches('p,div,pre,blockquote,ul,ol,li');
  function render(node,depth=0){
    if(node.nodeType===3)return node.data;
    if(node.nodeType!==1)return '';
    if(node.matches('.image-resize-handle'))return '';
    if(node.matches('br'))return '\n';
    if(node.matches('ul,ol'))return [...node.childNodes].map(n=>render(n,depth+1)).join('');
    if(node.matches('li')){
      const children=[...node.childNodes],own=children.filter(n=>!(n.nodeType===1&&n.matches('ul,ol'))),nested=children.filter(n=>n.nodeType===1&&n.matches('ul,ol'));
      // Clipboard ancestor shells must not invent an unselected parent bullet.
      if(!own.some(n=>n.nodeType===3?n.data.length:n.nodeType===1))return nested.map(n=>render(n,depth)).join('');
      const level=Math.max(1,depth),list=node.parentElement;
      const indent=(isBullet(node)?EDITOR_TAB:'  ').repeat(level-1);
      let marker=level===1?'•':'◦';
      if(list?.matches('ol'))marker=([...list.children].filter(n=>n.matches('li')).indexOf(node)+1)+'.';
      const omit=first&&partial;first=false;
      let text=own.map(n=>render(n,depth)).join('').replace(/\n$/,'');
      const prefix=omit?'':indent+(node.querySelector(':scope > .cb')?'':marker+' '),continuation=indent+'  ';
      text=prefix+text.replace(/\n/g,'\n'+continuation)+'\n';
      return text+nested.map(n=>render(n,depth)).join('');
    }
    let text='';for(const child of node.childNodes){if(block(child)&&text&&!text.endsWith('\n'))text+='\n';text+=render(child,depth);}
    if(node!==box && node.matches('p,div,pre,blockquote')&&!text.endsWith('\n'))text+='\n';
    return text;
  }
  return render(box).replace(/\u00a0/g,' ');
}
function handleClipboardCopy(event,cut=false) {
  if(composing || compositionCommitTimer) {event.preventDefault();diagnostics.report('clipboard-failed',{action:'composition-active'});return;}
  const range=clipboardRange();if(!range || range.collapsed)return;
  event.preventDefault();
  const html=clipboardHtml(range),box=document.createElement('div');box.innerHTML=html;
  const text=clipboardPlainText(box,range) || range.toString() || '';
  try {
    event.clipboardData.setData('text/html',html);
    event.clipboardData.setData('text/plain',text);
    if(event.clipboardData.getData('text/html')!==html || event.clipboardData.getData('text/plain')!==text){diagnostics.report('clipboard-mismatch',{action:'copy-list-text',expectedLength:text.length,actualLength:event.clipboardData.getData('text/plain').length});throw new Error('clipboard-write');}
  } catch(_) {diagnostics.report('clipboard-failed',{action:cut?'cut':'copy'});showToast('복사하지 못했습니다. 원본은 유지됩니다.');return;}
  diagnostics.note(cut?'cut':'copy',{length:text.length,images:box.querySelectorAll('img').length});
  if(!cut)return;
  if(box.querySelector('img')) {requestImageDelete({range},true);return;}
  deleteClipboardRange(range);
}
function deleteClipboardRange(range) {
  const expected=memoEditor.textContent;const removed=range.cloneContents().textContent.length;const beforeImages=memoEditor.querySelectorAll('img').length;
  diagnostics.action('cut',()=>{
    captureImmediateEditorHistory();clearSelectedImage();range.deleteContents();range.collapse(true);
    getSelection().removeAllRanges();getSelection().addRange(range);
    if(memoEditor.textContent.length!==expected.length-removed || memoEditor.querySelectorAll('img').length!==beforeImages)diagnostics.report('clipboard-mismatch',{action:'cut',expectedLength:expected.length-removed,actualLength:memoEditor.textContent.length});
    updateMemoContent();commitImmediateEditorHistory();saveEditorSelection();
  });
}
function pasteRichClipboard(html) {
  if(html.length>32*1024*1024){diagnostics.report('clipboard-failed',{action:'paste-too-large',length:html.length});showToast('붙여넣을 내용이 너무 큽니다. 나누어 복사해 주세요.');return false;}
  const clean=sanitizeHtml(html);if(!clean)return false;
  const info=getEditorSelection();if(!info)return false;
  const r=info.range,box=document.createElement('div');box.innerHTML=clean;
  const before=document.createRange();before.selectNodeContents(memoEditor);before.setEnd(r.startContainer,r.startOffset);
  const tail=document.createRange();tail.selectNodeContents(memoEditor);tail.setStart(r.endContainer,r.endOffset);
  const expected=before.cloneContents().textContent+box.textContent+tail.cloneContents().textContent;
  const images=memoEditor.querySelectorAll('img').length-r.cloneContents().querySelectorAll('img').length+box.querySelectorAll('img').length;
  return diagnostics.action('paste',()=>{
    captureImmediateEditorHistory();saveEditorSelection();clearSelectedImage();
    // Verify the literal imported text before the live DOM converts final
    // line feeds. A bare empty editor BR must not add a trailing blank block.
    const blockPaste=box.querySelector('div,p,li,pre,blockquote,ul,ol') && sameHistoryHtml('',memoEditor.innerHTML);
    const ok=insertHtmlAtSelection(clean,blockPaste);refreshImageResizeHandles();
    if(!ok || memoEditor.textContent!==expected || memoEditor.querySelectorAll('img').length!==images)diagnostics.report('clipboard-mismatch',{action:'paste',expectedLength:expected.length,actualLength:memoEditor.textContent.length,expectedImages:images,actualImages:memoEditor.querySelectorAll('img').length});
    updateMemoContent();commitImmediateEditorHistory();saveEditorSelection();updateFormatStates();
    return ok;
  });
}

function insertImageDataUrl(dataUrl, initialWidth) {
  restoreEditorSelection();
  memoEditor.focus();
  captureImmediateEditorHistory();

  const wrap = document.createElement('div');
  wrap.className = 'image-wrap';
  wrap.setAttribute('contenteditable', 'false');
  const img = document.createElement('img');
  img.src = dataUrl;
  img.style.width = `${initialWidth || 300}px`;
  wrap.appendChild(img);

  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && memoEditor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(wrap);
    range.setStartAfter(wrap);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    memoEditor.appendChild(wrap);
    placeCaretAtEnd(memoEditor);
  }

  addResizeHandleToWrap(wrap);
  selectImageWrap(wrap);
  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection(); diagnostics.accept('insert-media');
}

function insertPdfAttach(dataUrl, name) {
  restoreEditorSelection();
  captureImmediateEditorHistory();
  memoEditor.focus();
  const div = document.createElement('div');
  div.className = 'pdf-attach';
  div.setAttribute('contenteditable', 'false');
  div.setAttribute('data-pdf-src', dataUrl);
  div.setAttribute('data-pdf-name', name);
  div.innerHTML = `<span class="pdf-attach-icon">📄</span><span class="pdf-attach-name">${escapeHtml(name)}</span><span class="pdf-attach-hint">클릭하여 열기</span>`;
  const br = document.createElement('br');

  const sel = window.getSelection();
  if (sel && sel.rangeCount > 0 && memoEditor.contains(sel.getRangeAt(0).commonAncestorContainer)) {
    const range = sel.getRangeAt(0);
    range.deleteContents();
    range.insertNode(br);
    range.insertNode(div);
    range.setStartAfter(br);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  } else {
    memoEditor.appendChild(div);
    memoEditor.appendChild(br);
    placeCaretAtEnd(memoEditor);
  }

  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection(); diagnostics.accept('insert-media');
}

async function pickAndInsertMedia() {
  if (!api.pickMediaFile) return;
  saveEditorSelection();
  const memoId=activeMemo().id, epoch=documentEpoch, range=savedEditorRange?.cloneRange();
  const result = await api.pickMediaFile();
  if (!result) return;
  if(memoId!==activeMemo().id || epoch!==documentEpoch) { showToast('메모가 변경되어 삽입을 취소했습니다.'); return; }
  savedEditorRange=range;
  if (result.error === 'too-large') { showToast('파일이 너무 큽니다. (최대 10MB)'); return; }
  if (result.error) { showToast('파일을 읽지 못했습니다.'); return; }
  if (result.mime === 'application/pdf') {
    insertPdfAttach(result.dataUrl, result.name);
  } else {
    insertImageDataUrl(result.dataUrl, 300);
  }
}

function addResizeHandleToWrap(wrap) {
  const image = wrap.querySelector('img');
  if (image) {
    image.removeAttribute('title');
    delete image.dataset.moveBound;
  }
  if (wrap.querySelector('.image-resize-handle')) return;
  const handle = document.createElement('div');
  handle.className = 'image-resize-handle';
  wrap.appendChild(handle);

  handle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const img = wrap.querySelector('img');
    if (!img) return;
    captureImmediateEditorHistory();
    const startX = event.clientX;
    const startWidth = img.offsetWidth || 300;
    handle.setPointerCapture(event.pointerId);

    const onMove = (e) => {
      const newWidth = Math.max(60, startWidth + (e.clientX - startX));
      img.style.width = `${newWidth}px`;diagnostics.accept('image-resize');
    };
    const onUp = (e) => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      if(e.type==='pointercancel') img.style.width=`${startWidth}px`;
      updateMemoContent(); commitImmediateEditorHistory();diagnostics.accept('image-resize-complete');
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  });
}

function refreshImageResizeHandles() {
  memoEditor.querySelectorAll('.image-wrap').forEach(addResizeHandleToWrap);
}

function sanitizeHtml(html) {
  const wrapper = document.createElement('div');
  wrapper.innerHTML = String(html || '');

  const blockedTags = 'script, style, iframe, object, embed, svg, math, link, meta, base, form, input, button, textarea, select, option, video, audio, canvas';
  wrapper.querySelectorAll(blockedTags).forEach((node) => node.remove());

  wrapper.querySelectorAll('*').forEach((el) => {
    [...el.attributes].forEach((attr) => {
      const name = attr.name.toLowerCase();
      const value = String(attr.value || '').trim();

      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
        return;
      }

      if (name === 'src' && el.tagName.toLowerCase() === 'img') {
        if (value.startsWith('data:image/')) {
          // keep valid image data URL
        } else {
          el.removeAttribute(attr.name);
        }
        return;
      }

      if (name === 'data-pdf-src') {
        if (el.classList.contains('pdf-attach') && value.startsWith('data:application/pdf;base64,')) {
          // keep
        } else {
          el.removeAttribute(attr.name);
        }
        return;
      }

      if (name === 'data-pdf-name' && el.classList.contains('pdf-attach')) {
        return;
      }

      if (name === 'style') {
        const tag = el.tagName.toLowerCase();
        if (tag === 'img') {
          const widthMatch = value.match(/(?:^|;)\s*width\s*:\s*(\d+(?:\.\d+)?px)\s*(?:;|$)/);
          if (widthMatch) el.setAttribute('style', `width: ${widthMatch[1]};`);
          else el.removeAttribute(attr.name);
          return;
        }
        const colorMatch = value.match(/(?:^|;)\s*color\s*:\s*(#[0-9a-fA-F]{3,8}|rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)|[a-zA-Z]+)\s*(?:;|$)/);
        const fontSizeMatch = value.match(/(?:^|;)\s*font-size\s*:\s*(\d+(?:\.\d+)?(?:pt|px))\s*(?:;|$)/);
        const textAlignMatch = value.match(/(?:^|;)\s*text-align\s*:\s*(-webkit-)?(left|center|right|justify)\s*(?:;|$)/);
        const weight = value.match(/(?:^|;)\s*font-weight\s*:\s*(bold|normal|[1-9]00)\s*(?:;|$)/i);
        const italic = value.match(/(?:^|;)\s*font-style\s*:\s*(italic|normal)\s*(?:;|$)/i);
        const decoration = value.match(/(?:^|;)\s*text-decoration(?:-line)?\s*:\s*((?:underline|line-through|none)(?:\s+(?:underline|line-through))?)\s*(?:;|$)/i);
        const parts = [];
        if(weight) parts.push(`font-weight: ${weight[1]}`);
        if(italic) parts.push(`font-style: ${italic[1]}`);
        if(decoration) parts.push(`text-decoration: ${decoration[1]}`);
        if (colorMatch) parts.push(`color: ${colorMatch[1]}`);
        if (fontSizeMatch) parts.push(`font-size: ${fontSizeMatch[1]}`);
        if (textAlignMatch) parts.push(`text-align: ${textAlignMatch[2]}`);
        if (parts.length) el.setAttribute('style', parts.join('; ') + ';');
        else el.removeAttribute(attr.name);
        return;
      }

      if (name === 'href') {
        try {
          const url = new URL(value, window.location.href);
          const allowed = ['http:', 'https:', 'mailto:'];
          if (!allowed.includes(url.protocol.toLowerCase())) {
            el.removeAttribute(attr.name);
          } else {
            el.setAttribute('href', url.toString());
          }
        } catch {
          el.removeAttribute(attr.name);
        }
        return;
      }

      if(name==='color' && el.tagName==='FONT' && /^(#[0-9a-f]{3,8}|[a-z]+|rgb\([\d,\s]+\))$/i.test(value)) return;
      const allowedAttributes = ['class', 'title', 'contenteditable', 'data-checked'];
      if (!allowedAttributes.includes(name)) el.removeAttribute(attr.name);
    });
    // Rebuild rel after removing original attributes, regardless of their order.
    if(el.hasAttribute('href'))el.setAttribute('rel','noopener noreferrer');
  });
  // Unwrap <mark> elements (find highlights) — keep text, strip the mark tag
  wrapper.querySelectorAll('mark').forEach((el) => {
    while (el.firstChild) el.parentNode.insertBefore(el.firstChild, el);
    el.remove();
  });
  return wrapper.innerHTML;
}
// A literal terminal LF in a pre-wrapped paragraph makes Chromium's next
// composition replace the *preceding* line boundary. Expose that one LF as
// an editable BR in the live DOM only. Keep all preceding soft breaks and
// restore the original LF in detached save, history and clipboard clones.
function normalizeEditorLineEnds() {
  if(composing || compositionCommitTimer || !memoEditor.textContent.includes('\n'))return false;
  let changed=false;
  for(const block of memoEditor.querySelectorAll('div,p,li,pre,blockquote')) {
    const end=diagnostics.model.lineEnd(block);
    if(end?.nodeType!==3 || !end.data.endsWith('\n') || block.closest('[contenteditable="false"]'))continue;
    const br=document.createElement('br');br.dataset.editorLf='';
    if(end.length===1)end.replaceWith(br);
    else {end.deleteData(end.length-1,1);end.after(br);}
    changed=true;
  }
  return changed;
}
function restoreEditorLineEnds(clone) {
  clone.querySelectorAll('br[data-editor-lf]').forEach(node=>node.replaceWith('\n'));
}
function syncEditorFromMemo() {
  if(pendingImageDelete && pendingImageDelete.memoId!==state.activeMemoId) finishImageDelete(false,false);
  const memo=activeMemo(), switched=editorMemoId!==memo.id;
  // The live DOM owns the current memo. Settings/save notifications must never
  // recreate it: doing so discards the browser IME and collapsed typing style.
  if(!switched) return;
  if(switched) {
    cancelDividerDrag();clearSelectedDivider();
    const previous=state.memos.find(m=>m.id===editorMemoId);
    if(previous) {
      const current = serializeEditorHtml();
      if (previous.content !== current) { previous.content=current; previous.updatedAt=Date.now(); }
      recordEditorHistory(previous);
    }
    clearEditorHistoryTimer();clearTimeout(historyCommitTimer);historyCommitTimer=null;
    clearSelectedImage(); closeFindBar();
    savedEditorRange=null; pendingFontSize=null; editorTypingGuard=false;
    imeGuard.cancel();composing=false; clearTimeout(compositionCommitTimer); compositionCommitTimer=null; deferredEditorCommands=[];
  }
  const html=sanitizeHtml(memo.content || '');
  if(switched || sanitizeHtml(serializeEditorHtml())!==html) {
    const caret=switched?null:caretSnapshot(), scroll=memoEditor.scrollTop;
    memoEditor.innerHTML=html;normalizeEditorLineEnds();refreshImageResizeHandles();
    if(caret) restoreCaret(caret);
    memoEditor.scrollTop=switched?0:scroll;
  }
  editorMemoId=memo.id; ensureEditorHistory(memo); diagnostics.accept('memo-switch');
  memoEditor.classList.toggle('empty',contentIsEmpty(html)); updateCharCount();
}
function serializeEditorHtml() {
  const clone = memoEditor.cloneNode(true);restoreEditorLineEnds(clone);
  // Serialize the requested size without touching the live IME node.
  if (pendingFontSize) clone.querySelectorAll('[style*="xxx-large"]').forEach(el => { el.style.fontSize = `${pendingFontSize}pt`; });
  clone.querySelectorAll('.image-resize-handle').forEach((node) => node.remove());
  clone.querySelectorAll('hr').forEach(n=>{n.classList.remove('divider-selected');if(!n.getAttribute('class'))n.removeAttribute('class');});
  clone.querySelectorAll('.image-selected').forEach((node) => node.classList.remove('image-selected'));
  clone.querySelectorAll('mark').forEach(node => node.replaceWith(...node.childNodes));
  return clone.innerHTML;
}

function updateMemoContent() {
  if (applyingHistory || composing || compositionCommitTimer) return;
  if(!insideEditorTransaction && normalizeEditorLineEnds())diagnostics.accept('line-end-normalized');
  markEditorTyping();
  const memo = activeMemo();
  if (!memo) return;
  memo.content = serializeEditorHtml();
  memo.updatedAt = Date.now();
  memoEditor.classList.toggle('empty', contentIsEmpty(memo.content));
  // Only recordEditorHistory may discard redo, after a real change commits.
  scheduleEditorHistory(memo);
  updateTimestampDisplay();
  persistSoon();
}
function makeMemoButton(memo, index, className) {
  const button = document.createElement('button');
  button.className = className + (memo.id === state.activeMemoId ? ' active' : '');
  button.dataset.id=memo.id;
  if(className.includes('collapsed')) {button.dataset.tooltip=titleFor(memo,index);button.setAttribute('aria-label',titleFor(memo,index));}
  else button.title = titleFor(memo, index);
  const tabColor = normalizeMemoColor(memo.color || 'purple');
  const tabBackground = colorToRgba(tabColor, 1);
  button.style.setProperty('--tab-bg', tabBackground);
  button.style.setProperty('--tab-text', textColor(tabColor));
  button.style.setProperty('--tab-outline', colorToRgba(tabColor, 1));
  button.style.setProperty('--tab-border', colorToRgba(tabColor, 1));
  button.style.background = tabBackground;
  button.style.color = textColor(tabColor);

  if (className.includes('collapsed')) {
    const collapsedTitle = document.createElement('span');
    collapsedTitle.textContent = titleFor(memo, index);
    button.appendChild(collapsedTitle);
    button.addEventListener('click', (event) => {
      if (suppressCollapsedClick) { event.preventDefault(); event.stopPropagation(); return; }
      pendingBoldInput = false;
      editorTypingGuard = false;
      state.activeMemoId = memo.id;
      render();
      persistSoon();
      api.expandPanel(true);
    });
    button.addEventListener('contextmenu', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const bottom = event.clientY - 8;
      menuExpandedForCollapsed = true;
      await api.expandForMenu(420);
      openMemoMenu({ _collapsedCtx: true, bottom }, memo.id);
    });
    return button;
  }

  const title = document.createElement('span');
  title.className = 'memo-tab-title';
  title.textContent = titleFor(memo, index);
  const menu = document.createElement('button');
  menu.type = 'button';
  menu.className = 'memo-tab-menu';
  menu.title = '이름 변경 / 삭제';
  menu.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="13" cy="8" r="1.3"/></svg>';
  menu.addEventListener('click', (event) => {
    event.stopPropagation();
    openMemoMenu(menu, memo.id);
  });
  button.append(title, menu);
  button.addEventListener('click', () => {
    closeMemoMenu();
    pendingBoldInput = false;
    editorTypingGuard = false;
    state.activeMemoId = memo.id;
    render();
    persistSoon();
  });
  // 세로 탭에서는 점 메뉴가 숨겨지므로 우클릭으로 동일한 메뉴를 연다.
  // 가로 탭에서도 동일하게 동작해 사용법을 일관되게 유지한다.
  button.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    openMemoMenu(button, memo.id);
  });
  return button;
}
function openMemoMenu(anchorOrRect, memoId) {
  menuMemoId = memoId;
  const rect = anchorOrRect?.getBoundingClientRect ? anchorOrRect.getBoundingClientRect() : anchorOrRect;
  memoMenu.style.visibility = 'hidden';
  memoMenu.style.left = '-9999px';
  memoMenu.style.top = '0px';
  menuActions.hidden = false;
  renameInline.hidden = true;
  memoMenu.hidden = false;
  requestAnimationFrame(() => {
    const menuW = memoMenu.offsetWidth || 360;
    const menuH = memoMenu.offsetHeight || 50;
    const isLeft = (state?.settings?.position || 'right') === 'left';
    let left;
    if (rect?._collapsedCtx) {
      left = 10;
    } else {
      left = isLeft ? (rect?.left ?? 10) : (rect?.right ?? window.innerWidth) - menuW;
    }
    let top = (rect?.bottom ?? 80) + 8;
    left = Math.max(10, Math.min(left, window.innerWidth - menuW - 10));
    top = Math.max(10, Math.min(top, window.innerHeight - menuH - 10));
    memoMenu.style.left = `${left}px`;
    memoMenu.style.top = `${top}px`;
    memoMenu.style.visibility = '';
  });
}
let menuExpandedForCollapsed = false;
function closeMemoMenu() {
  memoMenu.hidden = true;
  renameInline.hidden = true;
  menuActions.hidden = false;
  if (menuExpandedForCollapsed) {
    menuExpandedForCollapsed = false;
    api.restoreAfterMenu?.();
  }
}
function openRenamePanel() {
  const memo = state.memos.find((item) => item.id === menuMemoId) || activeMemo();
  renameInput.value = memo.title || '';
  menuActions.hidden = true;
  renameInline.hidden = false;
  memoMenu.hidden = false;
  setTimeout(() => { renameInput.focus(); renameInput.select(); }, 0);
}
function closeRenameInline() {
  renameInline.hidden = true;
  menuActions.hidden = false;
}
async function saveRename() {
  const value = renameInput.value.trim();
  const memo = state.memos.find((item) => item.id === menuMemoId);
  if (memo && value) memo.title = value;
  closeMemoMenu();
  render();
  await persistNow();
}
function renderCollapsedStack() {
  if(activeMemoDrag===collapsedStack) return;
  api.hideTooltip?.();
  const oldScroll=collapsedStack.querySelector('.collapsed-list')?.scrollTop || 0;
  collapsedStack.innerHTML = '';
  const list = document.createElement('div');
  list.className = 'collapsed-list';
  state.memos.forEach((memo, index) => list.appendChild(makeMemoButton(memo, index, 'collapsed-memo-tab')));
  collapsedStack.appendChild(list);
  const add = document.createElement('button');
  add.className = 'collapsed-add-tab';
  add.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10"/></svg>';
  add.dataset.tooltip = '메모 추가';
  add.setAttribute('aria-label','메모 추가');
  add.addEventListener('click', (event) => { event.stopPropagation(); if (suppressCollapsedClick) return; addMemo(); });
  collapsedStack.appendChild(add);
  const dragHandle = document.createElement('button');
  dragHandle.className = 'collapsed-drag-handle';
  dragHandle.type = 'button';
  dragHandle.dataset.tooltip = '위아래 위치 조절';
  dragHandle.setAttribute('aria-label', '위아래 위치 조절');
  dragHandle.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="13" cy="8" r="1.3"/></svg>';
  collapsedStack.appendChild(dragHandle);
  list.scrollTop=oldScroll;
}
function renderTabs() {
  if(activeMemoDrag===memoTabs) return;
  const scroll=memoTabs.scrollLeft, top=memoTabs.scrollTop;
  memoTabs.innerHTML = '';
  state.memos.forEach((memo, index) => memoTabs.appendChild(makeMemoButton(memo, index, 'memo-tab')));
  memoTabs.scrollLeft=scroll; memoTabs.scrollTop=top;
}
function renderPalette() {
  colorPalette.innerHTML = '';
  const current = normalizeMemoColor(activeMemo().color || 'purple');
  const options = paletteKeys.map(key => new Option(COLOR_LABELS[key],key));
  if (retiredSwatches.has(current)) options.push(new Option(COLOR_LABELS[current]+' (기존 색상)',current));
  memoColor.replaceChildren(...options); memoColor.value = current;
  paletteKeys.forEach((key) => {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'color-swatch' + (key === current ? ' selected' : '');
    swatch.title = COLOR_LABELS[key] || key;
    swatch.setAttribute('aria-label',swatch.title);
    swatch.setAttribute('aria-pressed',String(key === current));
    swatch.style.background = colorToRgba(key, 1);
    swatch.addEventListener('click', () => {
      activeMemo().color = key;
      memoColor.value = key;
      setThemeVars(activeMemo());
      render();
      persistSoon();
    });
    colorPalette.appendChild(swatch);
  });
}





function renderListModal() {
  if (!memoListItems || activeMemoDrag===memoListItems) return;
  memoListItems.innerHTML = '';

  state.memos.forEach((memo, index) => {
    const row = document.createElement('div');
    row.className = 'memo-list-row' + (memo.id === state.activeMemoId ? ' active' : '');
    row.dataset.id = memo.id;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.dataset.id = memo.id;
    checkbox.checked = selectedListIds.has(memo.id);
    checkbox.addEventListener('click', (event) => event.stopPropagation());
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selectedListIds.add(memo.id);
      else selectedListIds.delete(memo.id);
    });

    const dot = document.createElement('span');
    dot.className = 'memo-list-color';
    dot.style.background = colorToRgba(memo.color || 'purple', 1);

    const text = document.createElement('button');
    text.className = 'memo-list-title';
    text.textContent = titleFor(memo, index);
    text.title = '이 메모 열기';
    text.addEventListener('click', () => {
      pendingBoldInput = false;
      editorTypingGuard = false;
      state.activeMemoId = memo.id;
      closeListModal();
      render();
      persistSoon();
    });

    text.title='클릭하여 열기 · 드래그 또는 Alt+↑/↓로 순서 변경';
    text.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
    text.addEventListener('keydown',e=>{
      if(!e.altKey || !['ArrowUp','ArrowDown'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      const from=state.memos.findIndex(m=>m.id===memo.id),to=from+(e.key==='ArrowUp'?-1:1);
      if(from<0 || to<0 || to>=state.memos.length)return;
      state.memos.splice(to,0,state.memos.splice(from,1)[0]);render();persistSoon();
      memoListItems.children[to]?.querySelector('.memo-list-title')?.focus();
    });
    const rename = document.createElement('button');
    rename.className = 'memo-list-rename';
    rename.textContent = '변경';
    rename.type = 'button';
    rename.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await renameMemoFromList(memo.id);
    });

    const del = document.createElement('button');
    del.className = 'memo-list-delete';
    del.textContent = '삭제';
    del.type = 'button';
    del.addEventListener('click', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      await deleteMemosByIds([memo.id]);
    });

    row.append(checkbox, dot, text, rename, del);
    memoListItems.appendChild(row);
  });
}

async function renameMemoFromList(id) {
  const memo = state.memos.find((item) => item.id === id);
  if (!memo) return;

  const currentName = memo.title || '제목 없음';
  const nextName = prompt('메모 이름 변경', currentName);
  if (nextName === null) return;

  const trimmed = nextName.trim();
  if (!trimmed) return;

  memo.title = trimmed;
  await persistNow();
  render();
  renderListModal();
  listModal.hidden=false;
}


function openListModal() {
  selectedListIds = new Set();
  closeMemoMenu();
  closeRenameInline();
  if (textColorMenu) textColorMenu.hidden = true;
  appearanceOpen = false;
  renderListModal();
  listModal.hidden = false;
}
function closeListModal() {
  listModal.hidden = true;
  selectedListIds = new Set();
}
async function deleteMemosByIds(ids) {
  const uniqueIds = [...new Set((ids || []).filter(Boolean))];
  const targets = uniqueIds.filter((id) => state.memos.some((memo) => memo.id === id));
  if (!targets.length) {
    showToast('선택된 메모가 없습니다.');
    return;
  }
  if (state.memos.length - targets.length < 1) {
    showToast('마지막 메모는 삭제할 수 없습니다. 최소 1개는 남겨야 해요.');
    return;
  }

  const before = state.memos.map((memo, index) => ({ memo: { ...memo }, index }));
  const removed = before.filter((item) => targets.includes(item.memo.id));
  const activeDeleted = targets.includes(state.activeMemoId);

  state.memos = state.memos.filter((memo) => !targets.includes(memo.id));
  if (activeDeleted) state.activeMemoId = state.memos[0]?.id;

  deletedMemo = null;
  deletedMemos = removed;
  deletedIndex = removed[0]?.index || 0;
  selectedListIds = new Set([...selectedListIds].filter((id) => !targets.includes(id)));

  render();
  if (!listModal.hidden) renderListModal();
  await persistNow();
  showToast(`${targets.length}개 메모가 삭제되었습니다.`, true);
}

function render() {
  const memo = activeMemo();
  app.classList.toggle('flat-collapsed', Boolean(state?.settings?.collapsedFlatMode));
  app.classList.toggle('peek-mode', state?.settings?.collapsedTabsAlwaysVisible === false);
  const verticalTabs = state?.settings?.memoTabLayout === 'vertical';
  app.classList.toggle('vertical-tabs', verticalTabs);
  updateHeaderControlIcons();
  setThemeVars(memo);
  applySaturationSetting();
  applyCollapsedLengthSetting();
  applySpellcheckSetting();
  renderCollapsedStack();
  renderTabs();
  renderPalette();
  syncEditorFromMemo();
  memoColor.value = memo.color || 'purple';
  const sat = currentSaturation();
  if (saturationSlider) saturationSlider.value = sat;
  if (saturationValue) saturationValue.textContent = `${sat}%`;
  setAppearancePanel(appearanceOpen);
  renderTextColorInlinePalette();
  updateCharCount();
  if (!expanded) closeAllFloatingUi();
  else if (listModal && !listModal.hidden) renderListModal();
  updateTimestampDisplay();
}
function persistNow() {
  diagnostics.note('save-request');
  clearTimeout(saveTimer); saveTimer=null;
  const epoch=documentEpoch;
  const priorBaseline={...settingsBaseline};
  const payload=JSON.parse(JSON.stringify(state));
  payload.memos=payload.memos.map(m=>({...m,content:sanitizeHtml(m.content || '')}));
  payload.settings=Object.fromEntries(Object.entries(state.settings || {}).filter(([k,v])=>v!==settingsBaseline[k]));
  settingsBaseline={...settingsBaseline,...payload.settings};
  const operation=saveQueue.catch(()=>{}).then(async()=>{
    if(epoch!==documentEpoch) return;
    await api.setState(payload);
  });
  saveQueue=operation;
  operation.catch(()=>{ diagnostics.report('save-failed'); settingsBaseline=priorBaseline; showToast('저장에 실패했습니다. Ctrl+S로 다시 저장해 주세요.'); });
  return operation;
}
function persistSoon() {
  clearTimeout(saveTimer);
  saveTimer=setTimeout(()=>persistNow().catch(()=>{}),180);
}
function formatTimestamp(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function updateTimestampDisplay() {
  if (!memoTimestamps) return;
  if (!state?.settings?.showMemoTimestamps) { memoTimestamps.textContent = ''; return; }
  const memo = activeMemo();
  if (!memo) { memoTimestamps.textContent = ''; return; }
  const created = formatTimestamp(memo.createdAt);
  const updated = formatTimestamp(memo.updatedAt);
  if (created === updated) {
    memoTimestamps.textContent = `생성 ${created}`;
  } else {
    memoTimestamps.textContent = `생성 ${created}  ·  수정 ${updated}`;
  }
}

function newMemo() {
  const now = Date.now();
  return { id: `memo-${now}-${crypto.randomUUID()}`, title: `메모 ${state.memos.length + 1}`, content: '', color: ['purple','yellow','mint','blue','pink'][state.memos.length % 5], createdAt: now, updatedAt: now };
}
async function addMemo() {
  const memo = newMemo();
  state.memos.push(memo);
  pendingBoldInput = false;
  editorTypingGuard = false;
  state.activeMemoId = memo.id;
  appearanceOpen = false;
  render();
  await persistNow();
  api.expandPanel(true);
}
function showToast(message, canUndo=false) {
  if (!expanded) { menuExpandedForCollapsed=false; setExpandedUi(true); api.expandPanel(true); }
  undoDeleteButton.hidden=!canUndo;
  toast.querySelector('.toast-icon').textContent=canUndo?'↶':'!';
  toast.setAttribute('role', canUndo?'status':'alert');
  toastText.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; deletedMemo = null; deletedMemos = null; }, 5000);
}
async function undoDelete() {
  if (deletedMemos && deletedMemos.length) {
    deletedMemos
      .slice()
      .sort((a, b) => a.index - b.index)
      .forEach((item) => {
        state.memos.splice(Math.min(item.index, state.memos.length), 0, item.memo);
      });
    state.activeMemoId = deletedMemos[0].memo.id;
    deletedMemos = null;
    deletedMemo = null;
    toast.hidden = true;
    render();
    await persistNow();
    return;
  }
  if (!deletedMemo) return;
  state.memos.splice(Math.min(deletedIndex, state.memos.length), 0, deletedMemo);
  state.activeMemoId = deletedMemo.id;
  deletedMemo = null;
  deletedMemos = null;
  toast.hidden = true;
  render();
  await persistNow();
}
async function deleteSelectedMemo() {
  if (state.memos.length <= 1) {
    showToast('마지막 메모는 삭제할 수 없습니다.');
    memoMenu.hidden = true;
    return;
  }
  const targetId = menuMemoId;
  const index = state.memos.findIndex((item) => item.id === targetId);
  if (index < 0) {
    memoMenu.hidden = true;
    return;
  }
  memoMenu.hidden = true;
  const memo = state.memos[index];
  const wasActive = state.activeMemoId === memo.id;
  deletedMemo = { ...memo };
  deletedMemos = null;
  deletedIndex = index;
  state.memos = state.memos.filter((item) => item.id !== memo.id);
  if (wasActive) state.activeMemoId = state.memos[Math.max(0, index - 1)]?.id || state.memos[0].id;
  render();
  await persistNow();
  showToast(`${memo.title || '메모'}가 삭제되었습니다.`, true);
}


function normalizeTextColorPreviewSwatches() {
  if (!textColorInlinePalette) return;
  textColorInlinePalette.querySelectorAll('button[data-color]').forEach((button) => {
    const color = button.dataset.color;
    if (!color) return;
    button.style.setProperty('--text-swatch-color', color);
    button.style.backgroundColor = color;
    button.textContent = '';
    button.setAttribute('aria-label', button.title || color);
  });
}

function renderTextColorInlinePalette() {
  normalizeTextColorPreviewSwatches();
  if (!textColorInlinePalette || textColorInlinePalette.dataset.bound === '1') return;
  textColorInlinePalette.querySelectorAll('button[data-color]').forEach((button) => {
    button.addEventListener('mousedown', (event) => {
      event.preventDefault(); event.stopPropagation(); saveEditorSelection();
    });
    button.addEventListener('click', (event) => {
      event.preventDefault(); event.stopPropagation(); runTextColor(button.dataset.color);
    });
  });
  textColorInlinePalette.dataset.bound = '1';
}

function editorContentRange() {
  const range = document.createRange();
  range.selectNodeContents(memoEditor);
  return range;
}

function clampRangeToEditor(range) {
  if (!range || !memoEditor) return null;
  const bounds = editorContentRange();
  try {
    // Selection can start a few pixels outside contenteditable when the user drags
    // all the way to the first/last character. Clamp that partial selection to the
    // editor instead of treating it as an invalid outside selection.
    if(memoEditor.contains(range.startContainer) && memoEditor.contains(range.endContainer)) return range.cloneRange();
    if (range.compareBoundaryPoints(Range.START_TO_END, bounds) <= 0) return null;
    if (range.compareBoundaryPoints(Range.END_TO_START, bounds) >= 0) return null;

    const fixed = range.cloneRange();
    if (fixed.compareBoundaryPoints(Range.START_TO_START, bounds) < 0) {
      fixed.setStart(bounds.startContainer, bounds.startOffset);
    }
    if (fixed.compareBoundaryPoints(Range.END_TO_END, bounds) > 0) {
      fixed.setEnd(bounds.endContainer, bounds.endOffset);
    }
    return fixed;
  } catch (_) {
    return memoEditor.contains(range.commonAncestorContainer) ? range.cloneRange() : null;
  }
}

// A DOM endpoint *after* a paragraph's last BR has no rendered caret.
// Chromium targets the position before it, but can start composition twice
// and retain the first preedit. Canonicalize only this endpoint, before IME.
function visibleEditorPoint(node,offset) {
  if(node.nodeType!==1 || !offset || offset!==node.childNodes.length ||
     node===memoEditor || !memoEditor.contains(node))return null;
  const block=node.closest('div,p,li,pre,blockquote');
  const br=block && diagnostics.model.lineEnd(block);
  if(br?.nodeName!=='BR' || !node.contains(br))return null;
  return [br.parentNode,[...br.parentNode.childNodes].indexOf(br)];
}
function saveEditorSelection() {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  if(!composing && !compositionCommitTimer && document.activeElement===memoEditor &&
     memoEditor.contains(selection.anchorNode) && memoEditor.contains(selection.focusNode)) {
    const a=visibleEditorPoint(selection.anchorNode,selection.anchorOffset);
    const f=visibleEditorPoint(selection.focusNode,selection.focusOffset);
    if(a || f)selection.setBaseAndExtent(...(a || [selection.anchorNode,selection.anchorOffset]),
      ...(f || [selection.focusNode,selection.focusOffset]));
  }
  const range = clampRangeToEditor(selection.getRangeAt(0));
  if (range) savedEditorRange = range;
}
function restoreEditorSelection() {
  const selection = window.getSelection();
  if (!selection || composing || compositionCommitTimer) return;
  // Reinstalling an unchanged live range clears Chromium's pending bold/size
  // state and can interrupt IME. Leave a live, focused range exactly as it is.
  if (document.activeElement === memoEditor && selection.rangeCount &&
      memoEditor.contains(selection.anchorNode) && memoEditor.contains(selection.focusNode)) {
    saveEditorSelection(); return;
  }
  if (!savedEditorRange || !memoEditor.contains(savedEditorRange.startContainer) || !memoEditor.contains(savedEditorRange.endContainer)) return;
  const range = savedEditorRange.cloneRange();
  memoEditor.focus({ preventScroll: true });
  const live = selection.rangeCount ? selection.getRangeAt(0) : null;
  if (!live || live.startContainer !== range.startContainer || live.startOffset !== range.startOffset || live.endContainer !== range.endContainer || live.endOffset !== range.endOffset) {
    selection.removeAllRanges(); selection.addRange(range);
  }
}

function wrapSelectionWithTag(tagName) {
  restoreEditorSelection();
  memoEditor.focus();
  const info = getEditorSelection();
  if (!info || info.range.collapsed) return false;

  const { selection, range } = info;
  const wrapper = document.createElement(tagName);
  try {
    const fragment = range.extractContents();
    wrapper.appendChild(fragment);
    range.insertNode(wrapper);

    const nextRange = document.createRange();
    nextRange.selectNodeContents(wrapper);
    selection.removeAllRanges();
    selection.addRange(nextRange);
    return true;
  } catch (_) {
    try {
      document.execCommand(tagName.toLowerCase() === 'b' ? 'bold' : tagName, false, null);
      return true;
    } catch (_) {
      return false;
    }
  }
}

function applyBold() {
  captureImmediateEditorHistory();
  restoreEditorSelection();
  memoEditor.focus();

  pendingBoldInput = false;
  try { document.execCommand('styleWithCSS', false, false); } catch (_) {}
  try { document.execCommand('bold', false, null); } catch (_) {}

  markEditorTyping();
  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection();
  updateFormatStates();
}

function applyFormat(command, value = null) {
  captureImmediateEditorHistory();
  restoreEditorSelection();
  memoEditor.focus();

  if (command === 'insertUnorderedList') {
    const items=selectedListItems();
    if(items.some(li=>li.querySelector(':scope > .cb'))) {
      items.forEach(removeChecklistMarker);
      updateMemoContent(); commitImmediateEditorHistory(); saveEditorSelection(); updateFormatStates(); return;
    }
  }

  document.execCommand(command, false, value);
  markEditorTyping();
  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection();
  updateFormatStates();
}
function applyTextColor(color) {
  captureImmediateEditorHistory();
  if (!savedEditorRange) return;
  restoreEditorSelection();
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return;
  memoEditor.focus();
  document.execCommand('foreColor', false, color);
  markEditorTyping();
  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection();
  updateFormatStates();
}


function getEditorSelection() {
  const selection = window.getSelection();
  if (!selection || selection.rangeCount === 0) return null;
  const range = clampRangeToEditor(selection.getRangeAt(0));
  if (!range) return null;

  // Keep the live browser selection inside the editor as well. This makes
  // Ctrl+B/I/U/S reliable when a drag selection began just outside the first
  // character or ended just outside the final character.
  const live = selection.getRangeAt(0);
  const differs = live.startContainer !== range.startContainer ||
    live.startOffset !== range.startOffset ||
    live.endContainer !== range.endContainer ||
    live.endOffset !== range.endOffset;
  if (differs) {
    selection.removeAllRanges();
    selection.addRange(range.cloneRange());
  }
  return { selection, range: selection.getRangeAt(0) };
}

function hasNonEmptyEditorSelection() {
  const info = getEditorSelection();
  return Boolean(info && !info.range.collapsed && info.selection.toString().length > 0);
}

function insertHtmlAtSelection(html,replaceEmpty=false) {
  restoreEditorSelection();
  memoEditor.focus();
  const info = getEditorSelection();
  if (!info) return false;
  const { selection, range } = info;
  if(replaceEmpty)range.selectNodeContents(memoEditor);
  range.deleteContents();

  const template = document.createElement('template');
  template.innerHTML = sanitizeHtml(html);
  const fragment = template.content;
  const lastNode = fragment.lastChild;

  range.insertNode(fragment);

  if (lastNode) {
    const nextRange = document.createRange();
    nextRange.setStartAfter(lastNode);
    // Fall back to the structural boundary for ordinary rich text. Chromium
    // otherwise paints the caret inside a pasted list but leaves the DOM
    // selection outside it, so the very next Tab would type three spaces.
    let end=lastNode;
    while(end.nodeType===1 && end.lastChild && !end.matches('[contenteditable="false"],.pdf-attach,.image-wrap'))end=end.lastChild;
    const el=end.nodeType===1?end:end.parentElement;
    if(end.nodeType===3 && end.data.endsWith('\n')) {
      // A terminal newline in pre-wrap is a caret stop, not a position
      // beyond that stop. Match Ctrl+End, but never skip a mid-line break.
      let edge=end;
      while(!edge.nextSibling && edge.parentElement!==memoEditor && !edge.parentElement.matches('p,div,li,pre,blockquote'))edge=edge.parentElement;
      if(!edge.nextSibling)nextRange.setStart(end,end.length-1);
    } else if(el?.closest('li')) {
      if(end.nodeType===3)nextRange.setStart(end,end.length);
      else if(el.matches('br'))nextRange.setStartBefore(el);
      else if(el.matches('li'))nextRange.setStart(el,0);
      else nextRange.setStartAfter(el);
    }
    nextRange.collapse(true);
    selection.removeAllRanges();
    selection.addRange(nextRange);
  }

  return true;
}

function adjacentImage(range, backward) {
  let node=range.startContainer, offset=range.startOffset;
  if(node.nodeType===Node.TEXT_NODE) {
    if(backward ? offset!==0 : offset!==node.length) return null;
  } else {
    const children=[...node.childNodes];
    const candidates=backward ? children.slice(0,offset).reverse() : children.slice(offset);
    for(const child of candidates) {
      const image=edgeImage(child,backward);
      if(image !== undefined) return image;
    }
  }
  while(node && node!==memoEditor) {
    let sibling=backward?node.previousSibling:node.nextSibling;
    while(sibling) {
      const image=edgeImage(sibling,backward);
      if(image !== undefined) return image;
      sibling=backward?sibling.previousSibling:sibling.nextSibling;
    }
    node=node.parentNode;
  }
  return null;
}
function edgeImage(node,backward) {
  // Undefined means a zero-width DOM artifact that can be skipped; null means
  // actual text, a line break, or another attachment that must not be crossed.
  if(node.nodeType===Node.COMMENT_NODE) return undefined;
  if(node.nodeType===Node.TEXT_NODE) return node.length ? null : undefined;
  if(node.nodeType!==Node.ELEMENT_NODE) return null;
  if(node.matches('img')) return node;
  if(node.matches('.image-wrap')) return node.querySelector('img');
  if(node.matches('.image-resize-handle')) return undefined;
  if(node.matches('br,hr,.pdf-attach,[contenteditable="false"]')) return null;
  const children=[...node.childNodes]; if(backward) children.reverse();
  for(const child of children) {
    const image=edgeImage(child,backward);
    if(image !== undefined) return image;
  }
  // Empty inline formatting spans have no visible content. Empty blocks are
  // real blank lines, and should be removed by normal text deletion first.
  return getComputedStyle(node).display==='inline' ? undefined : null;
}
function prepareImageTypingBoundary(event) {
  if(composing || compositionCommitTimer || event.ctrlKey || event.metaKey || event.altKey)return;
  if(!(event.keyCode===229 || event.key?.length===1 || event.key==='Enter'))return;
  const sel=getSelection();if(!sel?.isCollapsed || !sel.rangeCount)return;
  const r=sel.getRangeAt(0);if(r.startContainer.nodeType!==1 || !memoEditor.contains(r.startContainer))return;
  const next=r.startContainer.childNodes[r.startOffset];
  if(!next || next.nodeType!==1 || !next.matches('.image-wrap,img'))return;
  // Chromium otherwise retargets text typed before a noneditable image to its
  // far side. Give the intended side its own editable line before IME begins.
  diagnostics.action('prepare-image-input',()=>{
    captureImmediateEditorHistory();const line=document.createElement('p');line.append(document.createElement('br'));next.before(line);
    const caret=document.createRange();caret.setStart(line,0);caret.collapse(true);sel.removeAllRanges();sel.addRange(caret);clearSelectedImage();saveEditorSelection();
  });
}
function imageDeleteTarget(backward=false) {
  if(selectedImageWrap?.isConnected) return {image:selectedImageWrap.querySelector('img')};
  const info=getEditorSelection(); if(!info) return null;
  const range=info.range.cloneRange();
  if(!range.collapsed) return range.cloneContents().querySelector('img')?{range}:null;
  const image=adjacentImage(range,backward); return image?{image}:null;
}
function requestImageDelete(target, cut=false) {
  if(!target || (!target.image && !target.range)) return false;
  pendingImageDelete={...target,cut,memoId:activeMemo().id,epoch:documentEpoch,caret:caretSnapshot()};
  document.getElementById('imageDeleteMessage').textContent=target.range
    ?'이미지가 포함된 선택 내용을 지울까요?':'이미지를 지울까요?';
  imageDeleteDialog.hidden=false;
  setWindowMousePassthrough(false);
  document.getElementById('confirmImageDelete').focus();
  return true;
}
function removeImageOnly(image) {
  const wrap=image.closest('.image-wrap');
  const caret=document.createRange(); caret.setStartBefore(wrap || image); caret.collapse(true);
  image.remove();
  if(wrap) {
    wrap.querySelectorAll('.image-resize-handle').forEach(el=>el.remove());
    // Old notes can have subsequent paragraphs inside the image wrapper.
    // Unwrap those children instead of deleting the wrapper with its text.
    if(!wrap.querySelector('img')) wrap.replaceWith(...wrap.childNodes);
  }
  getSelection().removeAllRanges();getSelection().addRange(caret);
}
function finishImageDelete(confirm, focus=true) {
  const pending=pendingImageDelete; if(!pending) return;
  pendingImageDelete=null; imageDeleteDialog.hidden=true;
  setWindowMousePassthrough(false);
  if(pending.memoId!==activeMemo().id || pending.epoch!==documentEpoch) return;
  if(focus) {memoEditor.focus(); if(pending.caret) restoreCaret(pending.caret);}
  if(!confirm) return;
  if(pending.image && !memoEditor.contains(pending.image)) return;
  if(pending.range && !memoEditor.contains(pending.range.commonAncestorContainer)) return;
  captureImmediateEditorHistory();

  clearSelectedImage();
  if(pending.image) removeImageOnly(pending.image);
  else {
    pending.range.deleteContents(); pending.range.collapse(true);
    getSelection().removeAllRanges();getSelection().addRange(pending.range);
  }
  markEditorTyping();updateMemoContent();commitImmediateEditorHistory();saveEditorSelection();
  diagnostics.accept('image-delete');
}
function handleEditorEmbedDelete(event) {
  if(!['Backspace','Delete'].includes(event.key)) return false;
  const target=imageDeleteTarget(event.key==='Backspace'); if(!target) return false;
  event.preventDefault();event.stopPropagation();requestImageDelete(target);return true;
}

function updateFormatStates() {
  if (composing || compositionCommitTimer) return;
  const sel=getSelection();
  if(fontSizeSelect && sel?.rangeCount && memoEditor.contains(sel.anchorNode)) {
    const range=sel.getRangeAt(0), sizes=new Set();
    if(!range.collapsed) {
      const walker=document.createTreeWalker(memoEditor,NodeFilter.SHOW_TEXT); let n;
      while(n=walker.nextNode()) if(n.length && range.intersectsNode(n)) sizes.add(Math.round(parseFloat(getComputedStyle(n.parentElement).fontSize)*0.75*10)/10);
    } else {
      let node=sel.anchorNode; if(node.nodeType===3) node=node.parentElement;
      sizes.add(pendingFontSize || Math.round(parseFloat(getComputedStyle(node).fontSize)*0.75*10)/10);
    }
    fontSizeSelect.querySelectorAll('[data-current]').forEach(n=>n.remove());
    fontSizeSelect.options[0].textContent=sizes.size===1?'pt':'혼합';
    if(sizes.size===1) {
      const size=[...sizes][0], value=String(size);
      if(![...fontSizeSelect.options].some(o=>o.value===value)) { const o=new Option(`${size}pt`,value); o.dataset.current='1'; fontSizeSelect.add(o); }
      fontSizeSelect.value=value;
    } else fontSizeSelect.value='';
    if(document.activeElement!==fontSizeInput)displayFontSize();
  }
  const states = [
    [boldButton, 'bold'],
    [italicButton, 'italic'],
    [underlineButton, 'underline'],
    [strikeButton, 'strikeThrough']
  ];
  states.forEach(([button, command]) => {
    if (!button) return;
    let active = false;
    try { active = document.queryCommandState(command); } catch (_) {}
    button.classList.toggle('format-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  const alignStates = [
    [alignLeftButton, 'justifyLeft'],
    [alignCenterButton, 'justifyCenter'],
    [alignRightButton, 'justifyRight']
  ];
  alignStates.forEach(([button, command]) => {
    if (!button) return;
    let active = false;
    try { active = document.queryCommandState(command); } catch (_) {}
    button.classList.toggle('format-active', active);
  });
}
function editorHasFocusOrSelection() {
  const selection = window.getSelection();
  if (document.activeElement === memoEditor) return true;
  if (selection && selection.rangeCount) return memoEditor.contains(selection.getRangeAt(0).commonAncestorContainer);
  return Boolean(savedEditorRange);
}
function isKeyX(event) {
  return event.code === 'KeyX' || String(event.key || '').toLowerCase() === 'x';
}

function applyStrike() {
  captureImmediateEditorHistory();
  // Use the live range first so Ctrl+Shift+X works even when the selection
  // reaches the very first character. savedEditorRange can otherwise lag one event.
  saveEditorSelection();
  restoreEditorSelection();
  memoEditor.focus();

  let applied = false;
  try {
    document.execCommand('styleWithCSS', false, false);
    applied = document.execCommand('strikeThrough', false, null) !== false;
  } catch (_) {}

  // Chromium normally supports strikeThrough, but keep a fallback for a
  // non-empty range in case execCommand refuses the command.
  if (!applied && hasNonEmptyEditorSelection()) {
    wrapSelectionWithTag('s');
  }

  markEditorTyping();
  updateMemoContent();
  commitImmediateEditorHistory();
  saveEditorSelection();
  updateFormatStates();
}

function handleEditorShortcut(event) {
  if(event.altKey) return false;
  const key = event.code?.startsWith('Key') ? event.code.slice(3).toLowerCase() : String(event.key || '').toLowerCase();
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return false;
  if (event.repeat && ['b', 'i', 'u', 'x'].includes(key)) { event.preventDefault(); event.stopPropagation(); return true; }
  if((composing || event.isComposing) && !['b','i','u','x'].includes(key)) return false;
  if(event.shiftKey && key==='i') { event.preventDefault(); event.stopPropagation(); pickAndInsertMedia(); return true; }

  // Check the physical X key too. This is more reliable with Korean IME and
  // shifted keyboard input than depending on event.key alone.
  if (event.shiftKey && isKeyX(event)) {
    event.preventDefault();
    event.stopPropagation();
    toggleStrikeExplicit();
    return true;
  }

  if (!event.shiftKey && key === 'b') { event.preventDefault(); event.stopPropagation(); saveEditorSelection(); toggleBoldExplicit(); return true; }
  if (!event.shiftKey && key === 'i') { event.preventDefault(); event.stopPropagation(); saveEditorSelection(); runFormat('italic'); return true; }
  if (!event.shiftKey && key === 'u') { event.preventDefault(); event.stopPropagation(); saveEditorSelection(); runFormat('underline'); return true; }
  return false;
}


function getCurrentTextNodeInfo() {
  const selection = window.getSelection();
  if (!selection || !selection.rangeCount || !selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  let node = range.startContainer;
  let offset = range.startOffset;

  if (node.nodeType !== Node.TEXT_NODE) return null;

  if (!node || node.nodeType !== Node.TEXT_NODE) return null;
  return { selection, range: selection.getRangeAt(0), node, offset, text: node.nodeValue || '' };
}

function replaceTextBeforeCaret(length, replacement) {
  const info = getCurrentTextNodeInfo();
  if (!info || info.offset < length) return false;

  const { selection, node, offset, text } = info;
  node.nodeValue = text.slice(0, offset - length) + replacement + text.slice(offset);

  const nextRange = document.createRange();
  nextRange.setStart(node, offset - length + replacement.length);
  nextRange.collapse(true);
  selection.removeAllRanges();
  selection.addRange(nextRange);

  markEditorTyping();
  updateMemoContent();
  saveEditorSelection(); diagnostics.accept('auto-text-rule');
  return true;
}

function lineTextBeforeCaret() {
  const info = getCurrentTextNodeInfo();
  if (!info) return '';
  const before = info.text.slice(0, info.offset);
  const lastBreak = Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r'));
  return before.slice(lastBreak + 1);
}

function isLineStartDashOnly() {
  return lineTextBeforeCaret() === '-';
}

function clearSelectedDivider() {
  if(selectedDivider){selectedDivider.classList.remove('divider-selected');if(!selectedDivider.getAttribute('class'))selectedDivider.removeAttribute('class');}selectedDivider=null;
}
function selectDivider(hr) {
  if(!hr || !memoEditor.contains(hr))return;
  clearSelectedDivider();clearSelectedImage();selectedDivider=hr;hr.classList.add('divider-selected');
  memoEditor.focus({preventScroll:true});const r=document.createRange();r.selectNode(hr);getSelection().removeAllRanges();getSelection().addRange(r);saveEditorSelection();diagnostics.allow('divider-select');
}
function leaveDivider(hr,after) {
  diagnostics.action('divider-caret',()=>{
    clearSelectedDivider();let node=after?hr.nextSibling:hr.previousSibling;
    if(!node || node.nodeType!==1 || node.matches('hr,.image-wrap,.pdf-attach,[contenteditable="false"]')) {
      captureImmediateEditorHistory();node=document.createElement('p');node.append(document.createElement('br'));after?hr.after(node):hr.before(node);updateMemoContent();commitImmediateEditorHistory();
    }
    memoEditor.focus({preventScroll:true});const r=document.createRange();r.selectNodeContents(node);r.collapse(after);getSelection().removeAllRanges();getSelection().addRange(r);saveEditorSelection();
  });
}
function handleDividerKey(event) {
  if(!selectedDivider)return false;
  if(!selectedDivider.isConnected || !memoEditor.contains(selectedDivider)){clearSelectedDivider();return false;}
  if(event.isComposing || composing){clearSelectedDivider();return false;}
  const mod=event.ctrlKey || event.metaKey,key=event.key;
  if(['Control','Shift','Alt','Meta'].includes(key))return false;
  const shortcut=event.code?.startsWith('Key')?event.code.slice(3).toLowerCase():key.toLowerCase();
  if(mod && ['c','x'].includes(shortcut) && !(event.shiftKey && shortcut==='x'))return false;
  if(mod){if(['b','i','u'].includes(shortcut) || (event.shiftKey && ['x','i'].includes(shortcut)))leaveDivider(selectedDivider,true);else clearSelectedDivider();return false;}
  const hr=selectedDivider;
  if(['Backspace','Delete'].includes(key)) {
    event.preventDefault();event.stopPropagation();diagnostics.action('divider-delete',()=>{captureImmediateEditorHistory();const r=document.createRange();r.setStartBefore(hr);r.collapse(true);clearSelectedDivider();hr.remove();getSelection().removeAllRanges();getSelection().addRange(r);updateMemoContent();commitImmediateEditorHistory();saveEditorSelection();},{preserveText:true});return true;
  }
  if(['Escape','Enter','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(key)) {
    event.preventDefault();event.stopPropagation();leaveDivider(hr,!['ArrowUp','ArrowLeft'].includes(key));return true;
  }
  if(key.length===1 || event.keyCode===229)leaveDivider(hr,true);
  return false;
}
function bindDividerControls() {
  const marker=document.createElement('div');marker.className='divider-drop-marker';marker.hidden=true;document.body.append(marker);
  let ignoreClickUntil=0;
  function targetAt(x,y) {
    const bounds=memoEditor.getBoundingClientRect();if(x<bounds.left || x>bounds.right || y<bounds.top || y>bounds.bottom)return null;
    let node=document.elementFromPoint(x,y);
    if(node===memoEditor){const r=document.caretRangeFromPoint?.(x,y);node=r?.startContainer;if(node===memoEditor)node=memoEditor.childNodes[r.startOffset]||memoEditor.lastChild;}
    if(!node || !memoEditor.contains(node) || node===memoEditor)return null;
    while(node.parentNode!==memoEditor)node=node.parentNode;
    if(node===dividerDrag?.source)return null;
    let box;if(node.nodeType===1)box=node.getBoundingClientRect();else {const r=document.createRange();r.selectNode(node);box=r.getBoundingClientRect();}
    const before=y<box.top+box.height/2;return {node,before,y:before?box.top:box.bottom,left:bounds.left+8,width:bounds.width-16};
  }
  function update() {
    const drag=dividerDrag;if(!drag || !drag.moved)return;
    const box=memoEditor.getBoundingClientRect();if(drag.y<box.top+28)memoEditor.scrollTop-=8;else if(drag.y>box.bottom-28)memoEditor.scrollTop+=8;
    drag.target=targetAt(drag.x,drag.y);marker.hidden=!drag.target;
    if(drag.target){marker.style.left=drag.target.left+'px';marker.style.top=drag.target.y+'px';marker.style.width=drag.target.width+'px';}
    drag.frame=requestAnimationFrame(update);
  }
  function finish(commit) {
    const drag=dividerDrag;if(!drag)return;dividerDrag=null;cancelAnimationFrame(drag.frame);marker.hidden=true;document.body.classList.remove('divider-dragging');
    try{drag.source.releasePointerCapture(drag.pointerId);}catch(_){}
    if(!commit || !drag.moved || !drag.target || drag.memoId!==activeMemo().id || drag.epoch!==documentEpoch || !memoEditor.contains(drag.source) || drag.target.node.parentNode!==memoEditor)return;
    const ref=drag.target.before?drag.target.node:drag.target.node.nextSibling;if(ref===drag.source || ref===drag.source.nextSibling)return;
    ignoreClickUntil=performance.now()+200;
    diagnostics.action('divider-move',()=>{
      captureImmediateEditorHistory();const count=memoEditor.querySelectorAll('hr').length;memoEditor.insertBefore(drag.source,ref);selectDivider(drag.source);
      updateMemoContent();commitImmediateEditorHistory();saveEditorSelection();
      if(memoEditor.querySelectorAll('hr').length!==count || drag.source.nextSibling!==ref)diagnostics.report('edit-contract-violation',{action:'divider-move'});
    },{preserveText:true});
  }
  cancelDividerDrag=()=>finish(false);
  memoEditor.addEventListener('pointerdown',event=>{
    const hr=event.target.closest('hr');if(!hr || !memoEditor.contains(hr) || event.button!==0 || composing || compositionCommitTimer)return;
    event.preventDefault();event.stopPropagation();finish(false);selectDivider(hr);
    dividerDrag={source:hr,pointerId:event.pointerId,memoId:activeMemo().id,epoch:documentEpoch,startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,moved:false,target:null,frame:0};
    try{hr.setPointerCapture(event.pointerId);}catch(_){}
  });
  document.addEventListener('pointermove',event=>{const drag=dividerDrag;if(!drag || event.pointerId!==drag.pointerId)return;drag.x=event.clientX;drag.y=event.clientY;
    if(!drag.moved && Math.hypot(drag.x-drag.startX,drag.y-drag.startY)>5){drag.moved=true;document.body.classList.add('divider-dragging');update();}event.preventDefault();});
  document.addEventListener('pointerup',event=>{if(dividerDrag && event.pointerId===dividerDrag.pointerId){event.preventDefault();if(dividerDrag.moved)dividerDrag.target=targetAt(event.clientX,event.clientY);finish(true);}});
  document.addEventListener('pointercancel',event=>{if(dividerDrag && event.pointerId===dividerDrag.pointerId)finish(false);});
  memoEditor.addEventListener('lostpointercapture',event=>{if(dividerDrag && event.target===dividerDrag.source)finish(false);});
  document.addEventListener('keydown',event=>{if(dividerDrag && event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();finish(false);}},true);
  window.addEventListener('blur',()=>finish(false));
  memoEditor.addEventListener('click',event=>{if(performance.now()<ignoreClickUntil){event.preventDefault();event.stopImmediatePropagation();}},true);
  memoEditor.addEventListener('dragstart',event=>{if(event.target.closest('hr'))event.preventDefault();});
}

function convertDashLineToDivider(event) {
  if(event.inputType!=='insertText' || !event.data?.endsWith('-') || event.isComposing || composing || compositionCommitTimer)return false;
  const info=getEditorSelection();if(!info || !info.range.collapsed)return false;
  const live=info.range;
  let block=live.startContainer.nodeType===1?live.startContainer:live.startContainer.parentElement;
  while(block!==memoEditor && !block.matches('p,div,li,pre,blockquote'))block=block.parentElement;
  const caretElement=live.startContainer.nodeType===1?live.startContainer:live.startContainer.parentElement;
  if(caretElement.closest('code') || block.matches('li,pre') || block.closest('pre,.image-wrap,.pdf-attach'))return false;
  const plain=node=>node.nodeType===3?node.data:node.nodeType===1&&node.matches('br')?'\n':node.nodeType===1&&node.matches('img,.pdf-attach')?'\uFFFC':[...node.childNodes].map(plain).join('');
  const prefix=document.createRange();prefix.selectNodeContents(block);prefix.setEnd(live.startContainer,live.startOffset);
  const before=plain(prefix.cloneContents()),whole=plain(block),start=before.lastIndexOf('\n')+1;
  if(before.slice(start)!=='---' || whole.slice(before.length).split('\n')[0]!=='')return false;
  const walker=document.createTreeWalker(block,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{acceptNode(n){if(n.nodeType===3 || n.nodeType===1&&n.matches('br,img,.pdf-attach'))return NodeFilter.FILTER_ACCEPT;return NodeFilter.FILTER_SKIP;}});
  let at=0,begin=null;
  while(walker.nextNode()) {const node=walker.currentNode,length=node.nodeType===3?node.data.length:1;if(node.nodeType===3 && start>=at && start<at+length){begin={node,offset:start-at};break;}at+=length;}
  if(!begin)return false;
  event.preventDefault();event.stopPropagation();
  diagnostics.action('dash-line-divider',()=>{
    captureImmediateEditorHistory();const range=live.cloneRange();range.setStart(begin.node,begin.offset);getSelection().removeAllRanges();getSelection().addRange(range);
    const previousImages=memoEditor.querySelectorAll('img').length;
    const ok=document.execCommand('insertHTML',false,'<hr><p><br></p>');
    if(!ok || previousImages!==memoEditor.querySelectorAll('img').length)diagnostics.report('edit-contract-violation',{action:'divider-conversion'});
    updateMemoContent();commitImmediateEditorHistory();saveEditorSelection();updateCharCount();
  });
  return true;
}

// Native list nodes provide hanging indents, continuation lines, and clipboard structure.
const EDITOR_TAB='   ';
function measureListTab() {
  // The editor uses a proportional system font: 3ch or a fixed em value
  // is not the width of three spaces. Measure outside the editable DOM.
  const probe=document.createElement('span');
  probe.style.cssText='position:absolute;visibility:hidden;white-space:pre';
  probe.style.font=getComputedStyle(memoEditor).font;
  probe.textContent=EDITOR_TAB;
  document.body.append(probe);
  const step=probe.getBoundingClientRect().width;
  probe.remove();
  if(step>0)memoEditor.style.setProperty('--list-tab-step',step+'px');
}
function isBullet(li) {
  return li?.parentElement?.matches('ul') && !li.querySelector(':scope > .cb');
}
function editorListDepth(li) {
  let depth=0;
  for(let el=li?.parentElement;el && el!==memoEditor;el=el.parentElement)if(el.matches('ul,ol'))depth++;
  return depth;
}
function literalListPrefix(shortcut=false) {
  const info=getEditorSelection();if(!info?.range.collapsed)return null;
  let block=info.range.startContainer.nodeType===1?info.range.startContainer:info.range.startContainer.parentElement;
  if(block.closest('li,pre,code,.image-wrap,.pdf-attach,[contenteditable="false"]'))return null;
  while(block!==memoEditor && !block.matches('p,div,blockquote'))block=block.parentElement;
  const plain=n=>n.nodeType===3?n.data:n.nodeType===1&&n.matches('br')?'\n':n.nodeType===1&&n.matches('img,.pdf-attach')?'\uFFFC':[...n.childNodes].map(plain).join('');
  const prefix=document.createRange();prefix.selectNodeContents(block);prefix.setEnd(info.range.startContainer,info.range.startOffset);
  const before=plain(prefix.cloneContents()),lineStart=before.lastIndexOf('\n')+1,line=before.slice(lineStart);
  const match=shortcut?line.match(/^([-•○◦])$/):line.match(/^([•○◦])[ \u00a0]+/);
  if(!match)return null;
  const points=[];let at=0;
  const walk=n=>{if(n.nodeType===3){points.push({node:n,start:at,end:at+n.length});at+=n.length;}else if(n.nodeType===1&&n.matches('br,img,.pdf-attach'))at++;else for(const c of n.childNodes)walk(c);};walk(block);
  const a=points.find(p=>lineStart>=p.start && lineStart<p.end),end=lineStart+match[0].length,b=points.find(p=>end>p.start&&end<=p.end);
  if(!a||!b || a.node.parentElement.closest('pre,code,.image-wrap,.pdf-attach,[contenteditable="false"]'))return null;
  const range=document.createRange();range.setStart(a.node,lineStart-a.start);range.setEnd(b.node,end-b.start);
  const head=document.createRange();head.selectNodeContents(memoEditor);head.setEnd(range.startContainer,range.startOffset);
  return {range,marker:match[1],start:head.toString().length,length:range.toString().length};
}
let insideEditorTransaction=false;
function editorInputTransaction(action,edit,verify) {
  return diagnostics.action(action,()=>{
    captureImmediateEditorHistory();
    const html=serializeEditorHtml(),point=caretSnapshot(),text=memoEditor.textContent;
    const embeds=[...memoEditor.querySelectorAll('img,.pdf-attach')].map(n=>n.outerHTML);
    let ok=false;
    try {insideEditorTransaction=true;edit();ok=embeds.length===memoEditor.querySelectorAll('img,.pdf-attach').length && embeds.every((v,i)=>v===memoEditor.querySelectorAll('img,.pdf-attach')[i].outerHTML) && verify(text);}
    catch(_){ok=false;}
    finally {insideEditorTransaction=false;}
    if(!ok){const actualLength=memoEditor.textContent.length;memoEditor.innerHTML=html;normalizeEditorLineEnds();refreshImageResizeHandles();restoreCaret(point);diagnostics.report('edit-contract-violation',{action,expectedLength:text.length,actualLength,recovered:true});showToast(action==='plain-tab'?'Tab 입력을 적용하지 못해 원래 내용을 유지했습니다.':'목록 변경을 적용하지 못해 원래 내용을 유지했습니다.');}
    markEditorTyping();updateMemoContent();commitImmediateEditorHistory();saveEditorSelection();updateFormatStates();
    return ok;
  });
}
function editorPointAt(position,scope=memoEditor) {
  if(!Number.isFinite(position) || position<0)return null;
  let at=0,point=null;
  const walk=node=>{
    if(point)return;
    if(node.nodeType===3){if(node.length && position>=at && position<=at+node.length)point=[node,position-at];at+=node.length;return;}
    if(node.nodeType===1 && node.matches('.image-resize-handle'))return;
    if(node.nodeType===1 && node.matches('br,img,.pdf-attach')){const length=diagnostics.model.atoms(node).length;if(position===at || position===at+length)point=[node.parentNode,[...node.parentNode.childNodes].indexOf(node)+(position>at?1:0)];at+=length;return;}
    for(const child of node.childNodes)walk(child);
  };walk(scope);
  return point || (position===at?[scope,scope.childNodes.length]:null);
}
function setListCaret(position,scope) {
  const point=editorPointAt(position,scope);if(!point)throw Error('list caret');
  getSelection().setPosition(...point);
}

function promoteLiteralList(prefix) {
  const caret=getSelection().getRangeAt(0),tail=prefix.range.cloneRange();tail.setEnd(caret.startContainer,caret.startOffset);
  const position=diagnostics.model.atoms(tail.cloneContents()).length-prefix.length;
  getSelection().removeAllRanges();getSelection().addRange(prefix.range);
  if(!document.execCommand('delete'))throw Error('list marker delete');
  if(!document.execCommand('insertUnorderedList'))throw Error('list conversion');
  if(['○','◦'].includes(prefix.marker) && !document.execCommand('indent'))throw Error('hollow list');
  const node=getSelection().anchorNode,li=(node.nodeType===1?node:node.parentElement).closest('li');
  if(!li)throw Error('missing promoted item');
  setListCaret(position,li);
}
function listSelectionLocation() {
  const sel=getSelection();if(!sel?.rangeCount)return null;
  const point=(node,at)=>{const r=document.createRange();r.selectNodeContents(memoEditor);r.setEnd(node,at);return {text:r.toString().length,images:r.cloneContents().querySelectorAll('img,.pdf-attach').length};};
  const a=point(sel.anchorNode,sel.anchorOffset),f=point(sel.focusNode,sel.focusOffset);
  // Native indentation can consume a zero-text BR placeholder. Compare actual
  // characters and attachment sides rather than that transient caret sentinel.
  return {anchor:a.text,focus:f.text,images:{anchor:a.images,focus:f.images}};
}
// Chromium's Backspace can merge a blank item into its predecessor. Its
// native outdent may also put LI directly inside LI on pasted nested lists.
// Move the original nodes instead, splitting only the current list around
// this item. Preserve the exact caret (including its inline formatting).
function moveBullet(li,backward) {
  const sel=getSelection(),node=sel.anchorNode,offset=sel.anchorOffset;
  // Moving a DOM node resets Chromium's pending typing style. Restore only
  // changed toggles on this collapsed caret; leave existing markup alone.
  const marks=['bold','italic','underline','strikeThrough'].map(mark=>[mark,document.queryCommandState(mark)]);
  const size=pendingFontSize && document.queryCommandValue('fontSize')==='7';
  const color=document.queryCommandValue('foreColor');
  function restore(target) {
    sel.setPosition(target,offset);
    for(const [mark,on] of marks)if(document.queryCommandState(mark)!==on)document.execCommand(mark);
    if(size && document.queryCommandValue('fontSize')!=='7')document.execCommand('fontSize',false,'7');
    if(color && document.queryCommandValue('foreColor')!==color)document.execCommand('foreColor',false,color);
  }
  if(!backward) {
    // Native indent drops a trailing Shift+Enter and moves the caret back.
    const wrapper=document.createElement('ul');
    li.before(wrapper);wrapper.append(li);
    restore(node);
    return true;
  }
  const list=li.parentElement,parent=list.parentElement;
  const nested=editorListDepth(li)>1;
  if(nested && !parent.matches('ul,ol,li'))return false;
  const tail=list.cloneNode(false);
  while(li.nextSibling)tail.append(li.nextSibling);
  const line=nested?li:document.createElement('div');
  if(!nested) {
    if(li.hasAttribute('style'))line.style.cssText=li.style.cssText;
    while(li.firstChild)line.append(li.firstChild);
    if(!line.firstChild)line.append(document.createElement('br'));
    li.remove();
  }
  const anchor=parent.matches('li')?parent:list;
  anchor.after(line);
  if(tail.hasChildNodes())line.after(tail);
  if(!list.hasChildNodes())list.remove();
  restore(node===li?line:node);
  return true;
}
function handleListIndent(backward=false) {
  const items=selectedListItems(),prefix=items.length?null:literalListPrefix();
  if(!items.length && !prefix)return false;
  let expectedDepth=null,target=null,expectedSelection=null;
  editorInputTransaction(backward?'list-outdent':'list-indent',()=>{
    if(prefix)promoteLiteralList(prefix);
    const node=getSelection().anchorNode,li=(node.nodeType===1?node:node.parentElement).closest('li');
    target=li || selectedListItems()[0];
    expectedDepth=Math.max(0,editorListDepth(target)+(backward?-1:1));
    diagnostics.note('list-depth-target',{expectedPosition:expectedDepth,before:diagnostics.model.caret()});
    expectedSelection=listSelectionLocation();saveEditorSelection();
    const sel=getSelection();
    if(sel.isCollapsed && isBullet(li) && moveBullet(li,backward))return;
    const range=sel.getRangeAt(0);
    const reverse=!sel.isCollapsed && sel.anchorNode===range.endContainer && sel.anchorOffset===range.endOffset;
    if(!document.execCommand(backward?'outdent':'indent'))throw Error('list depth');
    if(reverse && !sel.isCollapsed) {
      const moved=sel.getRangeAt(0);
      sel.setBaseAndExtent(moved.endContainer,moved.endOffset,moved.startContainer,moved.startOffset);
    }
  },before=>{
    const node=getSelection().anchorNode,li=(node.nodeType===1?node:node.parentElement).closest('li'),depth=editorListDepth(target?.isConnected?target:li);
    if(depth!==expectedDepth){diagnostics.report('edit-contract-violation',{action:'list-depth',expectedPosition:expectedDepth,actualPosition:depth});return false;}
    const actualSelection=listSelectionLocation();
    if(expectedSelection && JSON.stringify(actualSelection)!==JSON.stringify(expectedSelection)){diagnostics.report('edit-contract-violation',{action:'list-selection',before:expectedSelection,after:actualSelection});return false;}
    return memoEditor.textContent===(prefix?before.slice(0,prefix.start)+before.slice(prefix.start+prefix.length):before);
  });
  return true;
}
// Between consecutive soft breaks Chromium can turn insertParagraph
// into another BR. Move the untouched suffix and its inline shells instead.
function splitBetweenListBreaks(li,range) {
  const node=range.startContainer,at=range.startOffset;
  const br=node.nodeType===3?(at===node.length?node.nextSibling:null):node.childNodes[at];
  const left=br?.previousSibling;
  if(br?.nodeName!=='BR' || !diagnostics.model.atoms(br) ||
     !(left?.nodeName==='BR' || left?.nodeType===3 && left.data.endsWith('\n')))return false;
  const parent=br.parentNode,next=li.cloneNode(false),tail=document.createRange();
  tail.selectNodeContents(li);tail.setStartBefore(br);
  next.append(tail.extractContents());
  parent.append(document.createElement('br'));li.after(next);
  getSelection().setPosition(br.parentNode,[...br.parentNode.childNodes].indexOf(br));
  return true;
}
function handleBulletKey(event) {
  const backspace=event.key==='Backspace' || event.inputType==='deleteContentBackward';
  const enter=event.key==='Enter';
  if((!backspace && !enter) || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || selectedImageWrap)return false;
  const range=getEditorSelection()?.range;
  if(!range?.collapsed)return false;
  const el=range.startContainer.nodeType===1?range.startContainer:range.startContainer.parentElement;
  const li=el.closest('li');
  if(!isBullet(li))return false;
  const placeholder=li.textContent.endsWith('\n') && diagnostics.model.placeholder();
  const empty=(!li.textContent || (placeholder && li.textContent==='\n')) && !li.querySelector('img,.pdf-attach,hr,ul,ol,[contenteditable="false"]') && li.querySelectorAll('br').length<=1;
  if(backspace && !empty) {
    const lead=document.createRange();
    lead.selectNodeContents(li);lead.setEnd(range.startContainer,range.startOffset);
    // Keep normal deletion inside the body, including spaces and soft breaks.
    if(lead.toString() || lead.cloneContents().querySelector('br,img,.pdf-attach,hr,ul,ol'))return false;
  }
  event.preventDefault();event.stopPropagation();
  if(backspace || empty)return handleListIndent(true);
  const depth=editorListDepth(li),count=memoEditor.querySelectorAll('li').length;
  const position=listSelectionLocation();
  // The trailing caret newline stays in the previous item after the split.
  if(placeholder) {position.anchor++;position.focus++;}
  editorInputTransaction('list-enter',()=>{
    if(!splitBetweenListBreaks(li,range) && !document.execCommand('insertParagraph'))throw Error('list paragraph');
  },before=>{
    const sel=getSelection(),node=sel.anchorNode;
    const next=(node.nodeType===1?node:node.parentElement).closest('li');
    return sel.isCollapsed && isBullet(next) && editorListDepth(next)===depth &&
      memoEditor.querySelectorAll('li').length===count+1 && memoEditor.textContent===before &&
      JSON.stringify(listSelectionLocation())===JSON.stringify(position);
  });
  return true;
}
function insertEditorTab(backward) {
  if(handleListIndent(backward))return;
  let ok=false;
  editorInputTransaction('plain-tab',()=>{
    ok=diagnostics.checkedInsertion(EDITOR_TAB,()=>document.execCommand('insertText',false,EDITOR_TAB));
  },()=>ok);
}
function handleListLineBreak(event) {
  if(event.key!=='Enter' || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey)return false;
  const info=getEditorSelection();if(!info)return false;
  const element=n=>n.nodeType===1?n:n.parentElement;
  let li=element(info.range.startContainer).closest('li');
  if(li!==element(info.range.endContainer).closest('li'))return false;
  const prefix=li?null:literalListPrefix();if(!li && !prefix)return false;
  event.preventDefault();event.stopPropagation();
  editorInputTransaction('list-soft-break',()=>{
    if(prefix)promoteLiteralList(prefix);
    const current=getSelection().getRangeAt(0),start=element(current.startContainer).closest('li');
    if(!start)throw Error('missing list item');
    li=start;
    const count=memoEditor.querySelectorAll('li').length,html=serializeEditorHtml(),before=diagnostics.model.text(),a=diagnostics.model.position(current.startContainer,current.startOffset),b=diagnostics.model.position(current.endContainer,current.endOffset);
    if(!document.execCommand('insertLineBreak'))throw Error('list linebreak');
    const after=diagnostics.model.text(),caret=getSelection();
    if(serializeEditorHtml()===html || memoEditor.querySelectorAll('li').length!==count || element(caret.anchorNode).closest('li')!==li || ![0,1,2].some(n=>after===before.slice(0,a)+'\n'.repeat(n)+before.slice(b)))throw Error('list continuation range');
  },()=>Boolean(li?.isConnected));
  return true;
}

function handleEditorInputRules(event) {
  if(handleListLineBreak(event))return true;
  // In lists Tab changes level; ordinary text retains its three-space Tab.
  if (event.key === 'Tab') {
    event.preventDefault();
    event.stopPropagation();
    insertEditorTab(event.shiftKey);
    return true;
  }

  // -> 를 입력하는 순간 → 로 변환
  if (event.key === '>') {
    const info = getCurrentTextNodeInfo();
    if (info && info.offset >= 1 && info.text.slice(info.offset - 1, info.offset) === '-') {
      event.preventDefault();
      event.stopPropagation();
      replaceTextBeforeCaret(1, '→');
      return true;
    }
  }

  // - / filled / hollow bullet + Space creates a real list, not a text glyph.
  if(event.key===' ' || event.key==='Spacebar') {
    const prefix=literalListPrefix(true);
    if(prefix) {
      event.preventDefault();event.stopPropagation();
      editorInputTransaction('list-shortcut',()=>promoteLiteralList(prefix),before=>memoEditor.textContent===before.slice(0,prefix.start)+before.slice(prefix.start+prefix.length));
      return true;
    }
  }

  return false;
}


function handleGlobalEditorTab(event) {
  if (event.key !== 'Tab') return;
  if (document.activeElement === memoEditor) {
    if(compositionCommitTimer && !event.isComposing && !composing)finishComposition();
    if(composing || compositionCommitTimer){
      event.preventDefault();event.stopPropagation();const backward=event.shiftKey;
      deferWhileComposing(()=>insertEditorTab(backward));return;
    }
    if(selectedDivider?.isConnected && memoEditor.contains(selectedDivider))leaveDivider(selectedDivider,true);
    handleEditorInputRules(event);
  }
}


async function refreshStateFromDiskForSettings() {
  try {
    if (!api?.getState && !api?.loadState) return;
    const nextState = await (api.getState?.() || api.loadState?.());
    if (!nextState?.settings) return;
    mergeSettings(nextState);
    applySaturationSetting();
  } catch (_) {}
}

function bind() {
  document.getElementById('cancelImageDelete').addEventListener('click',()=>finishImageDelete(false));
  document.getElementById('confirmImageDelete').addEventListener('click',()=>finishImageDelete(true));
  imageDeleteDialog.addEventListener('click',e=>{if(e.target===imageDeleteDialog) finishImageDelete(false);});
  document.addEventListener('keydown',event=>{
    if(!pendingImageDelete) return;
    if(['Escape','Enter',' ','Delete','Backspace'].includes(event.key)) {
      event.preventDefault();event.stopImmediatePropagation();
      if(!event.repeat) finishImageDelete(event.key!=='Escape');
    } else if(event.key==='Tab') {
      event.preventDefault();event.stopImmediatePropagation();
      const cancel=document.getElementById('cancelImageDelete'),ok=document.getElementById('confirmImageDelete');
      (document.activeElement===ok?cancel:ok).focus();
    } else {event.stopImmediatePropagation();}
  },true);
  const toolbar=document.querySelector('.format-actions');
  toolbar?.addEventListener('wheel',event=>{ if(toolbar.scrollWidth>toolbar.clientWidth) { event.preventDefault(); toolbar.scrollLeft+=event.deltaY || event.deltaX; } },{passive:false});
  // Per-pixel-like click-through: transparent BrowserWindow padding/gaps must not
  // block apps on the other monitor. Electron forwards mousemove while ignored,
  // so moving back over a visible tab immediately restores normal hit testing.
  document.addEventListener('mousemove', syncWindowMouseHitTest, true);
  document.addEventListener('mouseleave', () => {setWindowMousePassthrough(true);api.hideTooltip?.();});

  api.onSettingsChanged?.((patch, nextState) => {
    if(patch) {Object.assign(state.settings,patch);Object.assign(settingsBaseline,patch);}
    if (nextState?.settings) {
      mergeSettings(nextState);
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'colorSaturation')) {
      state.settings = state.settings || {};
      state.settings.colorSaturation = patch.colorSaturation;
      applySaturationSetting(patch.colorSaturation);
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'collapsedLengthScale')) {
      state.settings = state.settings || {};
      state.settings.collapsedLengthScale = patch.collapsedLengthScale;
      applyCollapsedLengthSetting(patch.collapsedLengthScale);
      renderCollapsedStack();
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'collapsedFlatMode')) {
      app.classList.toggle('flat-collapsed', Boolean(patch.collapsedFlatMode));
      applyCollapsedLengthSetting();
      renderCollapsedStack();
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'collapsedTabsAlwaysVisible')) {
      app.classList.toggle('peek-mode', patch.collapsedTabsAlwaysVisible === false);
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'showMemoTimestamps')) {
      updateTimestampDisplay();
    }
  });

  window.addEventListener('focus', refreshStateFromDiskForSettings);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshStateFromDiskForSettings(); });
  document.addEventListener('keydown', handleGlobalEditorTab, true);
  const titlebar=document.querySelector('.explorer-titlebar'),brand=titlebar.querySelector('.brand-lockup');
  const syncBrand=()=>{const style=getComputedStyle(titlebar);
    const w=titlebar.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
    titlebar.style.setProperty('--brand-width',brand.offsetWidth+'px');
    titlebar.style.setProperty('--brand-share',String(Math.max(0,Math.min(1,(w-292)/128))));
  };
  const brandObserver=new ResizeObserver(syncBrand);brandObserver.observe(titlebar);brandObserver.observe(brand);
  bindVerticalDrag(collapsedStack,'collapsed');bindVerticalDrag(titlebar,'title');
  const windowMoveGrip=document.getElementById('windowMoveGrip');
  bindVerticalDrag(windowMoveGrip,'bottom');
  windowMoveGrip.addEventListener('keydown',e=>{
    if(e.key!=='ArrowUp' && e.key!=='ArrowDown')return;
    e.preventDefault();e.stopPropagation();
    api.setVerticalPosition(window.screenY+(e.key==='ArrowUp'?-1:1)*(e.shiftKey?32:8),0,true).then(mergeSettings).catch(()=>{});
  });
  bindMemoReorder(collapsedStack,'.collapsed-memo-tab');
  bindMemoReorder(memoTabs,'.memo-tab',()=>state.settings.memoTabLayout!=='vertical');
  bindMemoReorder(memoListItems,'.memo-list-row');
  bindCollapsedTooltips();
  bindPanelResize();
  bindResizeMotion();
  hidePanelButton?.addEventListener('click', () => api.hidePanel());
  closeButton.addEventListener('click', collapseCleanly);
  moveDisplayNext?.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); api.moveDisplay('right'); });
  dockSideButton?.addEventListener('click', async (event) => { event.preventDefault(); event.stopPropagation(); const next = await api.toggleDockSide(); if (next) { mergeSettings(next); render(); } });
  settingsButton.addEventListener('click', () => api.openSettings());
  tabLayoutButton?.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    state.settings = state.settings || {};
    state.settings.memoTabLayout = state.settings.memoTabLayout === 'vertical' ? 'horizontal' : 'vertical';
    render();
    await persistNow();
  });
  listButtonTop.addEventListener('click', openListModal);
  closeListButton.addEventListener('click', closeListModal);
  listModal.addEventListener('click', (event) => { if (event.target === listModal) closeListModal(); });
  selectAllMemosButton.addEventListener('click', () => {
    const allSelected = state.memos.every((memo) => selectedListIds.has(memo.id));
    selectedListIds = allSelected ? new Set() : new Set(state.memos.map((memo) => memo.id));
    renderListModal();
  });
  deleteSelectedMemosButton.addEventListener('click', async () => {
    const checkedIds = [...memoListItems.querySelectorAll('input[type=checkbox]:checked')].map((input) => input.dataset.id);
    await deleteMemosByIds(checkedIds.length ? checkedIds : [...selectedListIds]);
  });
  addMemoButton.addEventListener('click', addMemo);
  memoTabs.addEventListener('wheel', (event) => {
    if (event.shiftKey) {
      event.preventDefault();
      memoTabs.scrollLeft += event.deltaY;
    }
  }, { passive: false });

  toggleAppearanceButton.addEventListener('click', (event) => { event.preventDefault(); event.stopPropagation(); const next = !appearanceOpen; closeTextColorPanel(); appearanceOpen = next; render(); });

  // Toolbar clicks must not collapse the contenteditable selection. Preserve it
  // on mousedown for every formatting control, not only the color/font-size UI.
  [boldButton, italicButton, underlineButton, strikeButton, alignLeftButton, alignCenterButton, alignRightButton, listButton, checklistButton].forEach((button) => {
    button?.addEventListener('mousedown', (event) => {
      event.preventDefault();
      saveEditorSelection();
    });
  });

  boldButton.addEventListener('click', () => toggleBoldExplicit());
  italicButton.addEventListener('click', () => runFormat('italic'));
  underlineButton.addEventListener('click', () => runFormat('underline'));
  strikeButton?.addEventListener('click', () => toggleStrikeExplicit());
  textColorButton?.addEventListener('mousedown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    saveEditorSelection();
  });
  textColorButton?.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    saveEditorSelection();
    const willOpen = !textAppearanceCard || textAppearanceCard.hidden;
    appearanceOpen = false;
    setAppearancePanel(false);
    renderTextColorInlinePalette();
    setTextColorPanel(willOpen);
  });

  listButton?.addEventListener('click', () => runFormat('insertUnorderedList'));
  renameMemoButton.addEventListener('click', openRenamePanel);
  deleteFromMenuButton.addEventListener('click', deleteSelectedMemo);
  cancelRenameButton.addEventListener('click', closeRenameInline);
  saveRenameButton.addEventListener('click', saveRename);
  renameInput.addEventListener('keydown', (event) => { if (event.key === 'Enter') saveRename(); if (event.key === 'Escape') { event.stopPropagation(); closeRenameInline(); } });
  undoDeleteButton.addEventListener('click', undoDelete);
  closeToastButton.addEventListener('click', () => { toast.hidden = true; deletedMemo = null; deletedMemos = null; });
  memoEditor.addEventListener('compositionstart', () => {
    // Native composition has already started: never flush a previous syllable
    // here. In particular, styling its reused node corrupts Windows IME ranges.
    clearTimeout(compositionCommitTimer);compositionCommitTimer=null;compositionGeneration++;
    captureImmediateEditorHistory(); composing=true; clearSelectedImage();
    // Hide the hint before IME inserts its first glyph. Saving remains deferred
    // until composition ends; only the editor's presentation changes here.
    memoEditor.classList.remove('empty');
    clearTimeout(saveTimer); clearEditorHistoryTimer();
  });
  memoEditor.addEventListener('compositionend', () => {
    clearTimeout(historyCommitTimer);historyCommitTimer=null;
    composing=false;
    // Chromium may emit the final input after compositionend in the same turn.
    // Wait for it before styling, saving, history, or a deferred Ctrl+B.
    clearTimeout(compositionCommitTimer);
    const generation=++compositionGeneration,memoId=editorMemoId,epoch=documentEpoch;
    compositionCommitTimer=setTimeout(()=>{
      const settle=()=>{if(!composing && generation===compositionGeneration && memoId===editorMemoId && epoch===documentEpoch && compositionCommitTimer)finishComposition();};
      requestAnimationFrame(settle);
      // Hidden/occluded Electron windows may not produce animation frames.
      // Keep a bounded fallback; the generation check still protects a new IME.
      compositionCommitTimer=setTimeout(settle,32);
    },0);
  });
  memoEditor.addEventListener('input', event => {
    if (event.isComposing || composing || compositionCommitTimer) return;
    clearSelectedDivider();
    if(convertDashLineToDivider(event))return;
    clearSelectedImage(); finalizePendingFontSize();
    updateMemoContent(); updateCharCount();
    const sel=getSelection();
    if(sel.isCollapsed && ['insertText','deleteContentBackward','deleteContentForward'].includes(event.inputType))
      typingRun={type:event.inputType,node:sel.anchorNode,offset:sel.anchorOffset};
  });
  bindDividerControls();
  memoEditor.addEventListener('click', (event) => {
    const hr=event.target.closest('hr');if(hr && memoEditor.contains(hr)){event.preventDefault();return;}
    clearSelectedDivider();
    const imageWrap = event.target.closest('.image-wrap');
    if (imageWrap && memoEditor.contains(imageWrap)) {
      event.preventDefault();
      selectImageWrap(imageWrap);
      return;
    }
    clearSelectedImage();
    const cb = event.target.closest('.cb');
    if (cb && memoEditor.contains(cb)) {
      event.preventDefault();
      captureImmediateEditorHistory();
      const checked = cb.getAttribute('data-checked') === 'true';
      cb.setAttribute('data-checked', String(!checked));
      cb.textContent = !checked ? '☑' : '☐'; diagnostics.accept('checklist-toggle');
      updateMemoContent();
      return;
    }
    const link = event.target.closest('a[href]');
    if (link && memoEditor.contains(link)) {
      event.preventDefault();
      const url = link.getAttribute('href');
      if (url && (url.startsWith('http://') || url.startsWith('https://'))) api.openLink(url);
    }
    const pdfAttach = event.target.closest('.pdf-attach');
    if (pdfAttach && memoEditor.contains(pdfAttach)) {
      event.preventDefault();
      const src = pdfAttach.getAttribute('data-pdf-src');
      if (src && api.openPdfTemp) {
        const base64 = src.split(',')[1];
        if (base64) api.openPdfTemp(base64);
      }
    }
  });

  // Chromium can target the last edited contenteditable when a different
  // field has exhausted its own native undo stack. Intercept that stale
  // target before editor listeners see a selection belonging to another field.
  document.addEventListener('beforeinput',event=>{
    if(event.target!==memoEditor || event.defaultPrevented || !event.cancelable ||
       !['historyUndo','historyRedo'].includes(event.inputType))return;
    event.preventDefault();event.stopPropagation();
    if(!inHistoryScope())return;
    event.inputType==='historyUndo'?undoEditor():redoEditor();
  },true);
  memoEditor.addEventListener('beforeinput', (event) => {
    if(event.defaultPrevented)return;
    if (event.isComposing || composing || compositionCommitTimer || /Composition/.test(event.inputType)) return;
    if(event.inputType.startsWith('delete')) {
      if(handleBulletKey(event))return;
      const target=imageDeleteTarget(event.inputType.includes('Backward'));
      if(target) {event.preventDefault();requestImageDelete(target);return;}
    }
    clearSelectedImage();
    beforeNativeEdit(event.inputType);
  });

  memoEditor.addEventListener('keydown', (event) => {
    // The physical KeyZ/KeyY can arrive as Process (229) on Korean IME.
    if(handleHistoryShortcut(event))return;
    if(handleDividerKey(event))return;
    prepareImageTypingBoundary(event);
    if (handleFontSizeShortcut(event)) return;
    if(event.isComposing || composing || event.keyCode === 229) { handleEditorShortcut(event); return; }
    const key = event.code?.startsWith('Key') ? event.code.slice(3).toLowerCase() : event.key.toLowerCase();
    const mod = event.ctrlKey || event.metaKey;
    if(selectedImageWrap && !memoEditor.contains(selectedImageWrap)) clearSelectedImage();
    if(event.key==='Escape' && selectedImageWrap) { event.preventDefault(); event.stopPropagation(); clearSelectedImage(); return; }
    if(selectedImageWrap && !(mod && ['c','x'].includes(key)) && !['Delete','Backspace','Control','Shift','Alt','Meta'].includes(event.key)) clearSelectedImage();
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key)) pendingFontSize=null;


    if(compositionCommitTimer && !['Control','Shift','Alt','Meta'].includes(event.key))finishComposition();
    if(handleBulletKey(event))return;
    if (handleEditorEmbedDelete(event)) return;
    if (handleEditorShortcut(event)) return;
    handleEditorInputRules(event);
  }, true);
  memoEditor.addEventListener('keyup', event => { if (event.isComposing || composing || compositionCommitTimer) return; saveEditorSelection(); updateFormatStates(); });
  memoEditor.addEventListener('mouseup', () => { pendingFontSize=null; saveEditorSelection(); updateFormatStates(); });
  memoEditor.addEventListener('focus', () => { if (!composing) updateFormatStates(); });
  memoEditor.addEventListener('blur', () => { editorTypingGuard = false; });
  memoEditor.addEventListener('copy', event=>handleClipboardCopy(event));
  memoEditor.addEventListener('cut', event=>handleClipboardCopy(event,true));
  memoEditor.addEventListener('paste', (event) => {
    if(composing || compositionCommitTimer) {event.preventDefault();diagnostics.report('clipboard-failed',{action:'paste-during-composition'});return;}
    const rich=event.clipboardData?.getData('text/html');
    if(rich) {event.preventDefault();pasteRichClipboard(rich);return;}
    const items = [...(event.clipboardData?.items || [])];
    const imageItem = items.find((item) => item.type.startsWith('image/'));
    if (imageItem) {
      event.preventDefault();
      const file = imageItem.getAsFile();
      if (!file) return;
      if(file.size>10*1024*1024) { showToast('파일이 너무 큽니다. (최대 10MB)'); return; }
      saveEditorSelection();
      const originId=activeMemo().id, epoch=documentEpoch, range=savedEditorRange?.cloneRange();
      const reader = new FileReader();
      reader.onload = (e) => {
        if(originId!==activeMemo().id || epoch!==documentEpoch) { diagnostics.report('clipboard-failed',{action:'stale-image-paste'});showToast('메모가 변경되어 삽입을 취소했습니다.'); return; }
        savedEditorRange=range;
        insertImageDataUrl(e.target.result, 300);
        updateCharCount();
      };
      reader.onerror=()=>diagnostics.report('clipboard-failed',{action:'image-read'});
      reader.readAsDataURL(file);
      return;
    }
    const text = event.clipboardData.getData('text/plain');
    event.preventDefault();
    if(!text)return;
    captureImmediateEditorHistory();
    diagnostics.allow('paste-text');
    const urlPattern = /(https?:\/\/[^\s]+)/g;
    if (urlPattern.test(text)) {
      const html = text.split(/(https?:\/\/[^\s]+)/g).map((part,i)=>i%2?`<a href="${escapeHtml(part)}" rel="noopener noreferrer">${escapeHtml(part)}</a>`:escapeHtml(part).replace(/\r?\n/g,'<br>')).join('');
      document.execCommand('insertHTML', false, sanitizeHtml(html));
    } else {
      document.execCommand('insertText', false, text);
    }
    markEditorTyping();
    updateMemoContent();
    commitImmediateEditorHistory();diagnostics.accept('paste-text');
    updateCharCount();
  });
  memoColor.addEventListener('change', () => {
    activeMemo().color = memoColor.value;
    render();
    persistSoon();
  });
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.image-wrap')) clearSelectedImage();
    if (!event.target.closest('.memo-menu') && !event.target.closest('.memo-tab-menu')) {
      memoMenu.hidden = true;
      closeRenameInline();
    }
    if (!event.target.closest('#textColorMenu') && !event.target.closest('#textColorButton') && textColorMenu) textColorMenu.hidden = true;
  });
  document.addEventListener('keydown', (event) => {
    if(event.defaultPrevented || handleHistoryShortcut(event))return;
    const key=event.code?.startsWith('Key')?event.code.slice(3).toLowerCase():event.key.toLowerCase();
    const mod=event.ctrlKey || event.metaKey;
    const findScope=expanded && listModal.hidden && renameInline.hidden && !pendingImageDelete &&
      (!event.target.closest('input,select,textarea') || findBar.contains(event.target));
    if (findScope && mod && !event.altKey && !event.shiftKey && key==='f') {
      event.preventDefault();
      if (composing || compositionCommitTimer) deferWhileComposing(openFindBar);
      else if (!event.isComposing) openFindBar();
      return;
    }
    if (event.isComposing || composing || event.keyCode===229) return;
    if (findScope && !event.altKey && (event.key==='F3' || (mod && key==='g'))) {
      event.preventDefault();
      if (findBar.hidden) openFindBar(); else navigateFind(event.shiftKey ? -1 : 1);
      return;
    }
    if (findScope && !findBar.hidden && event.key==='Escape') {
      event.preventDefault(); closeFindBar(findBar.contains(document.activeElement)); return;
    }
    if(event.target.closest('input,select,textarea')) return;
    if(event.key==='Escape') {
      event.preventDefault();
      if(!listModal.hidden) { closeListModal(); return; }
      if(!memoMenu.hidden) { closeMemoMenu(); return; }
      if(appearanceOpen || !textAppearanceCard.hidden) { setAppearancePanel(false); closeTextColorPanel(); return; }
      collapseCleanly(); return;
    }
    if(mod && key==='s') { event.preventDefault(); persistNow().catch(()=>{}); return; }
    if(mod && key==='n') { event.preventDefault(); addMemo(); return; }
    if(editorHasFocusOrSelection()) handleEditorShortcut(event);
  });

  bindFontSizeControl();

  alignLeftButton?.addEventListener('click', () => runAlignment('justifyLeft'));
  alignCenterButton?.addEventListener('click', () => runAlignment('justifyCenter'));
  alignRightButton?.addEventListener('click', () => runAlignment('justifyRight'));
  checklistButton?.addEventListener('click', () => runChecklist());
  copyMemoButton?.addEventListener('click', duplicateMemo);
  exportMemoButton?.addEventListener('click', exportCurrentMemo);
  document.getElementById('insertMediaButton')?.addEventListener('click', () => pickAndInsertMedia());

  if (findBar) {
    new ResizeObserver(placeFindOverlay).observe(memoEditor);
    memoEditor.addEventListener('scroll',placeFindOverlay,{passive:true});
    document.addEventListener('selectionchange',()=>{if(!findBar.hidden && document.activeElement===memoEditor) placeFindOverlay();});
    memoEditor.addEventListener('blur', e=>{if(findBar.contains(e.relatedTarget)) rememberFindOrigin();});
    findInput.addEventListener('input', () => highlightFindMatches(findInput.value,{anchor:findOrigin?.range}));
    findInput.addEventListener('keydown', event => {
      if (!event.isComposing && event.keyCode!==229 && event.key==='Enter') {
        event.preventDefault(); navigateFind(event.shiftKey ? -1 : 1);
      }
    });
    for (const [button,step] of [[findPrevButton,-1],[findNextButton,1]]) {
      button.addEventListener('mousedown', event=>event.preventDefault());
      button.addEventListener('click', ()=>{navigateFind(step);findInput.focus({preventScroll:true});});
    }
    findCloseButton.addEventListener('click', ()=>closeFindBar(true));
  }

  if (saturationSlider) {
    saturationSlider.addEventListener('input', () => {
      const value = Number(saturationSlider.value);
      applySaturationSetting(value);
      if (saturationValue) saturationValue.textContent = `${value}%`;
    });
    saturationSlider.addEventListener('change', () => {
      if (!state.settings) state.settings = {};
      state.settings.colorSaturation = Number(saturationSlider.value);
      persistSoon();
    });
  }

  api.onStateChanged((next, meta) => {
    diagnostics.note(meta?.replace ? 'state-replace' : 'settings-state');
    if(meta?.replace) {
      imeGuard.cancel();composing=false; clearTimeout(compositionCommitTimer); compositionCommitTimer=null; deferredEditorCommands=[];
      documentEpoch++; clearTimeout(saveTimer);clearEditorHistoryTimer();
      clearTimeout(historyCommitTimer);historyCommitTimer=null;
      editorHistory.clear(); deletedMemo=null; deletedMemos=null; editorMemoId=null;
      state=next; settingsBaseline={...next.settings};
    } else mergeSettings(next);
    normalizeStateMemoColors(state); render();
  });
  api.onFlush?.(async token => {
    try { if (composing) throw new Error('IME active'); if (compositionCommitTimer) finishComposition(); if(editorMemoId===activeMemo().id) activeMemo().content=serializeEditorHtml(); await persistNow(); api.flushDone(token,true); }
    catch(_) { api.flushDone(token,false); }
  });
  api.onExpanded(setExpandedUi);
}
(async function init() {
  state = await api.getState();
  settingsBaseline={...state.settings};
  normalizeStateMemoColors(state);
  measureListTab();
  bind();
  render();
  setExpandedUi(false);
})();
