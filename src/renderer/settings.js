



const colorSaturationSlider = document.getElementById('colorSaturationSlider');
const colorSaturationValue = document.getElementById('colorSaturationValue');
const collapsedLengthSlider = document.getElementById('collapsedLengthSlider');
const collapsedLengthValue = document.getElementById('collapsedLengthValue');
const api = window.sideMemo;
let state;
let autoSaveTimer = null;
let isRendering = false;
let previewFrame=null,previewPatch={};
function previewSetting(key,value) {
  previewPatch[key]=value;
  if(previewFrame) return;
  previewFrame=requestAnimationFrame(()=>{previewFrame=null;api.previewSettings?.(previewPatch);previewPatch={};});
}

const fields = {
  alwaysOnTop: document.getElementById('alwaysOnTop'),
  collapseOnBlur: document.getElementById('collapseOnBlur'),
  collapsedFlatMode: document.getElementById('collapsedFlatMode'),
  collapsedTabsAlwaysVisible: document.getElementById('collapsedTabsAlwaysVisible'),
  showMemoTimestamps: document.getElementById('showMemoTimestamps'),
  spellcheck: document.getElementById('spellcheck'),
  launchAtStartup: document.getElementById('launchAtStartup'),
  position: document.getElementById('position'),
  windowPlacement: document.getElementById('windowPlacement'),
  width: document.getElementById('width'),
  height: document.getElementById('height'),
  colorSaturation: document.getElementById('colorSaturationSlider'),
  collapsedLengthScale: document.getElementById('collapsedLengthSlider')
};



function normalizeColorSaturation(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 100;
  return Math.max(0, Math.min(200, number));
}

function normalizeCollapsedLengthScale(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 100;
  return Math.max(20, Math.min(200, number));
}

function render() {
  if (!state) return;
  isRendering = true;
  const s = state.settings;
  fields.alwaysOnTop.checked = Boolean(s.alwaysOnTop);
  fields.collapseOnBlur.checked = s.collapseOnBlur !== false;
  fields.collapsedFlatMode.checked = Boolean(s.collapsedFlatMode);
  fields.collapsedTabsAlwaysVisible.checked = s.collapsedTabsAlwaysVisible !== false;
  fields.showMemoTimestamps.checked = Boolean(s.showMemoTimestamps);
  fields.spellcheck.checked = Boolean(s.spellcheck);
  fields.launchAtStartup.checked = Boolean(s.launchAtStartup);
  fields.position.value = s.position || 'right';
  if (fields.windowPlacement) fields.windowPlacement.value = s.windowPlacement === 'free' ? 'free' : 'dock';
  fields.width.value = s.width || 600;
  fields.height.value = s.height || 820;
  const saturation = normalizeColorSaturation(s.colorSaturation);
  if (fields.colorSaturation) fields.colorSaturation.value = String(saturation);
  if (colorSaturationValue) colorSaturationValue.textContent = `${saturation}%`;
  const collapsedLength = normalizeCollapsedLengthScale(s.collapsedLengthScale);
  if (fields.collapsedLengthScale) fields.collapsedLengthScale.value = String(collapsedLength);
  if (collapsedLengthValue) collapsedLengthValue.textContent = `${collapsedLength}%`;
  isRendering = false;
}

let dirtySettings={};
let settingsQueue=Promise.resolve();
async function saveNow() {
  clearTimeout(autoSaveTimer);
  if(previewFrame) {cancelAnimationFrame(previewFrame);previewFrame=null;previewPatch={};}
  const patch=dirtySettings; dirtySettings={};
  if(!Object.keys(patch).length) return settingsQueue;
  settingsQueue=settingsQueue.catch(()=>{}).then(async()=>{
    try { await api.updateSettings(patch); }
    catch(error) { dirtySettings={...patch,...dirtySettings}; alert('설정을 저장하지 못했습니다. 다시 변경하여 저장해 주세요.'); throw error; }
  });
  return settingsQueue;
}
function scheduleSave(delay=180) {
  clearTimeout(autoSaveTimer); autoSaveTimer=setTimeout(()=>saveNow().catch(()=>{}),delay);
}
Object.entries(fields).forEach(([key,field])=>{
  if(!field) return;
  const changed=()=>{
    if(isRendering) return;
    let value=field.type==='checkbox'?field.checked:field.type==='number'||field.type==='range'?Number(field.value):field.value;
    if(field.type==='number' && (!field.value || !Number.isFinite(value) || !field.checkValidity())) return;
    if(key==='colorSaturation') value=normalizeColorSaturation(value);
    if(key==='collapsedLengthScale') value=normalizeCollapsedLengthScale(value);
    if(state.settings[key]===value) return;
    state.settings[key]=value; dirtySettings[key]=value;
    if(field.type==='range' || field.type==='number') previewSetting(key,value);
    if(colorSaturationValue) colorSaturationValue.textContent=`${state.settings.colorSaturation ?? 100}%`;
    if(collapsedLengthValue) collapsedLengthValue.textContent=`${state.settings.collapsedLengthScale ?? 100}%`;
    scheduleSave(field.type==='range'||field.type==='number'?180:0);
  };
  field.addEventListener('input',changed);
  field.addEventListener('change',()=>{changed();saveNow().catch(()=>{});});
});
window.addEventListener('beforeunload',()=>saveNow().catch(()=>{}));

const checkUpdatesButton = document.getElementById('checkUpdates');
const updateStatusText = document.getElementById('updateStatusText');
const reinstallButton = document.getElementById('reinstallApp');
const reinstallStatusText = document.getElementById('reinstallStatusText');
const uninstallButton = document.getElementById('uninstallApp');
const openInstallFolderButton = document.getElementById('openInstallFolder');

function setUpdateStatus(message, type = 'neutral') {
  if (!updateStatusText) return;
  updateStatusText.textContent = message;
  updateStatusText.dataset.status = type;
}

function applyUpdateStatus(result) {
  if (!result) return;
  if (result.status === 'checking') {
    setUpdateStatus('업데이트 확인 중...\nGitHub Releases에서 최신 버전을 자동 확인하고 있습니다.', 'checking');
  } else if (result.status === 'available') {
    setUpdateStatus(`업데이트가 있습니다.\n현재 버전: ${result.currentVersion || ''}\n최신 버전: ${result.version || ''}`, 'available');
  } else if (result.status === 'latest') {
    setUpdateStatus(`최신 버전입니다.\n현재 버전: ${result.currentVersion || ''}\n확인된 최신 버전: ${result.version || result.currentVersion || ''}`, 'latest');
  } else if (result.status === 'downloaded') {
    setUpdateStatus(`업데이트 다운로드가 완료되었습니다.\n최신 버전: ${result.version || ''}`, 'available');
  } else if (result.status === 'ignored') {
    setUpdateStatus(`업데이트가 있지만 이번 버전은 알리지 않음 상태입니다.\n최신 버전: ${result.version || ''}`, 'ignored');
  } else if (result.status === 'development') {
    setUpdateStatus('개발 실행 상태입니다.\n설치된 빌드에서 자동 업데이트 확인이 작동합니다.', 'neutral');
  } else if (result.status === 'reinstalling') {
    const progressText = Number.isFinite(Number(result.progress)) ? ` ${Number(result.progress)}%` : '';
    setUpdateStatus(`완전 재설치 파일을 준비 중입니다.${progressText}`, 'checking');
    if (reinstallStatusText) { reinstallStatusText.textContent = `최신 설치 파일 다운로드 중...${progressText}`; reinstallStatusText.dataset.status = 'checking'; }
  } else if (result.status === 'reinstall-ready') {
    setUpdateStatus('재설치 파일 준비가 완료되었습니다. 설치 프로그램을 실행합니다.', 'available');
    if (reinstallStatusText) { reinstallStatusText.textContent = '다운로드 완료. 설치 프로그램을 실행합니다.'; reinstallStatusText.dataset.status = 'available'; }
  } else if (result.status === 'error') {
    setUpdateStatus(`업데이트 확인에 실패했습니다.${result.reason ? `\n${result.reason}` : ''}\n잠시 후 다시 확인해 주세요.`, 'error');
  } else if (result.status === 'idle') {
    setUpdateStatus('앱 실행 후 자동으로 업데이트를 확인합니다.', 'neutral');
  } else {
    setUpdateStatus('업데이트 상태를 확인하지 못했습니다.', 'error');
  }
}

if (checkUpdatesButton) {
  checkUpdatesButton.addEventListener('click', async () => {
    checkUpdatesButton.disabled = true;
    setUpdateStatus('업데이트 확인 중...\nGitHub Releases에서 최신 버전을 확인하고 있습니다.', 'checking');
    try {
      const result = await api.checkForUpdates();
      if (result?.status === 'available') {
        setUpdateStatus(`업데이트가 있습니다.\n현재 버전: ${result.currentVersion || ''}\n최신 버전: ${result.version || ''}`, 'available');
      } else if (result?.status === 'latest') {
        setUpdateStatus(`최신 버전입니다.\n현재 버전: ${result.currentVersion || ''}\n확인된 최신 버전: ${result.version || result.currentVersion || ''}`, 'latest');
      } else if (result?.status === 'ignored') {
        setUpdateStatus(`업데이트가 있지만 이번 버전은 알리지 않음 상태입니다.\n최신 버전: ${result.version || ''}`, 'ignored');
      } else if (result?.reason === 'development mode') {
        setUpdateStatus('개발 모드에서는 업데이트 확인이 제한됩니다.\n설치된 빌드에서 다시 확인하세요.', 'error');
      } else {
        applyUpdateStatus(result);
      }
    } catch (error) {
      setUpdateStatus('업데이트 확인에 실패했습니다.\n잠시 후 다시 확인해 주세요.', 'error');
    } finally {
      checkUpdatesButton.disabled = false;
    }
  });
}


if (reinstallButton) {
  reinstallButton.addEventListener('click', async () => {
    reinstallButton.disabled = true;
    if (reinstallStatusText) {
      reinstallStatusText.textContent = '재설치 준비 중...';
      reinstallStatusText.dataset.status = 'checking';
    }
    try {
      const result = await api.reinstallLatest();
      if (result?.status === 'cancelled') {
        if (reinstallStatusText) {
          reinstallStatusText.textContent = '재설치가 취소되었습니다.';
          reinstallStatusText.dataset.status = 'neutral';
        }
      } else if (result?.status === 'development') {
        if (reinstallStatusText) {
          reinstallStatusText.textContent = '개발 모드에서는 사용할 수 없습니다. Setup.exe로 설치한 앱에서 실행하세요.';
          reinstallStatusText.dataset.status = 'error';
        }
      } else if (!result?.ok) {
        if (reinstallStatusText) {
          reinstallStatusText.textContent = `재설치 준비 실패${result?.reason ? `: ${result.reason}` : ''}`;
          reinstallStatusText.dataset.status = 'error';
        }
      }
    } catch (error) {
      if (reinstallStatusText) {
        reinstallStatusText.textContent = '재설치 준비에 실패했습니다.';
        reinstallStatusText.dataset.status = 'error';
      }
    } finally {
      reinstallButton.disabled = false;
    }
  });
}

if (uninstallButton) {
  uninstallButton.addEventListener('click', async () => {
    uninstallButton.disabled = true;
    try {
      const result = await api.uninstallApp();
      if (!result?.ok && result?.status !== 'cancelled') {
        alert(result?.reason || '프로그램 삭제를 시작하지 못했습니다.');
      }
    } catch (_) {
      alert('프로그램 삭제를 시작하지 못했습니다.');
    } finally {
      uninstallButton.disabled = false;
    }
  });
}

if (openInstallFolderButton) {
  openInstallFolderButton.addEventListener('click', async () => {
    openInstallFolderButton.disabled = true;
    try {
      const result = await api.openInstallFolder();
      if (!result?.ok) alert(result?.reason || '설치 폴더를 열지 못했습니다.');
    } catch (_) {
      alert('설치 폴더를 열지 못했습니다.');
    } finally {
      openInstallFolderButton.disabled = false;
    }
  });
}

const contactEmail = document.getElementById('contactEmail');
if (contactEmail) {
  contactEmail.addEventListener('click', (event) => {
    event.preventDefault();
    api.openLink('mailto:kjseokryu@gmail.com');
  });
}
document.getElementById('exportData').addEventListener('click', async () => {try {await saveNow(); await api.exportData();} catch(error) {alert(error.message || '내보내기에 실패했습니다.');}});
document.getElementById('importData').addEventListener('click', async () => {
  let imported;
  try { await saveNow(); imported=await api.importData(); } catch(error) {alert(error.message || '가져오기에 실패했습니다.'); return;}
  if (imported) {
    state = imported;
    render();
  }
});
document.getElementById('resetData').addEventListener('click', async () => {
  if (!confirm('모든 메모와 설정을 초기화할까요?')) return;
  try { await saveNow(); state=await api.resetData(); } catch(error) {alert(error.message || '초기화에 실패했습니다.'); return;}
  render();
});

if (api.onUpdateStatus) {
  api.onUpdateStatus((payload) => {
    applyUpdateStatus(payload);
  });
}

api.onStateChanged((next,meta) => {
  if(meta?.replace) { clearTimeout(autoSaveTimer); dirtySettings={}; }
  state={...next,settings:{...next.settings,...dirtySettings}};
  const active=document.activeElement;
  const key=Object.keys(fields).find(k=>fields[k]===active);
  const value=key?(active.type==='checkbox'?active.checked:active.value):null;
  render();
  if(key && !meta?.replace) { if(active.type==='checkbox') active.checked=value; else active.value=value; }
});

(async function init() {
  state = await api.getState();
  if (api.getUpdateStatus) {
    try {
      const updateStatus = await api.getUpdateStatus();
      applyUpdateStatus(updateStatus);
    } catch (_) {}
  }

  const versionLabel = document.getElementById('appVersionLabel');
  if (versionLabel && state?.appVersion) versionLabel.textContent = `사이드메모장 v${state.appVersion}`;
  render();
})();


const editorLogSection = document.getElementById('editorLogSection');
const editorLogEntries = document.getElementById('editorLogEntries');
const editorLogStatus = document.getElementById('editorLogStatus');
let editorLogs = [];
const diagnosticLabels = {
  'ime-range-drift': '한글 조합 범위·커서 이동 이상',
  'ime-recovery': '한글 중복·커서 자동 복구',
  'edit-contract-violation': '편집 예상 위치·결과 위반',
  'clipboard-failed': '복사·붙여넣기 처리 실패',
  'clipboard-mismatch': '붙여넣기 결과 불일치',
  'unexpected-structure-change': '예상하지 않은 이미지·서식 변경',
  'runtime-error': '편집기 실행 오류',
  'input-mismatch': '입력 예상 결과와 실제 본문 불일치',
  'composition-mismatch': '한글 조합 결과 불일치',
  'caret-jump': '예상하지 않은 커서 이동',
  'unexpected-content-change': '입력 동작 없이 본문 변경',
  'format-text-changed': '서식 적용 중 본문 변경',
  'format-caret-moved': '서식 적용 중 선택 위치 이동',
  'format-state-mismatch': '서식 단축키와 실제 적용 상태 불일치',
  'stale-selection': '유효하지 않은 선택 위치',
  'save-failed': '메모 저장 실패'
};
async function refreshEditorLogs() {
  try {
    const result = await api.getEditorDiagnostics();
    editorLogs = result.entries || [];
    document.getElementById('editorLogCount').textContent = editorLogs.length ? `(${editorLogs.length})` : '';
    editorLogEntries.replaceChildren();
    editorLogStatus.textContent = result.error || (editorLogs.length ? '아래 기록을 펼치면 직전 동작과 위치 변화를 볼 수 있습니다.' : '감지된 이상 기록이 없습니다.');
    for (const entry of [...editorLogs].reverse()) {
      const item = document.createElement('details'); item.className = 'editor-log-entry';
      const summary = document.createElement('summary');
      summary.textContent = `${new Date(entry.time).toLocaleString('ko-KR')} · ${diagnosticLabels[entry.type] || entry.type}`;
      const body = document.createElement('pre'); body.textContent = JSON.stringify(entry, null, 2);
      item.append(summary, body); editorLogEntries.append(item);
    }
  } catch (_) { editorLogStatus.textContent = '로그를 불러오지 못했습니다. 새로고침을 눌러 주세요.'; }
}
editorLogSection.addEventListener('toggle', () => { if (editorLogSection.open) refreshEditorLogs(); });
document.getElementById('refreshEditorLogs').addEventListener('click', refreshEditorLogs);
document.getElementById('copyEditorLogs').addEventListener('click', async () => {
  await refreshEditorLogs();
  try {
    await navigator.clipboard.writeText('===== COPY LOG START =====\nSideMemojang v' + (state?.appVersion || '1.2.3') + ' 입력 진단\n' + JSON.stringify(editorLogs, null, 2) + '\n===== COPY LOG END =====');
    editorLogStatus.textContent = '로그를 복사했습니다.';
  } catch (_) { editorLogStatus.textContent = '클립보드에 복사하지 못했습니다.'; }
});
document.getElementById('clearEditorLogs').addEventListener('click', async () => {
  try { await api.clearEditorDiagnostics(); await refreshEditorLogs(); }
  catch (_) { editorLogStatus.textContent = '로그를 비우지 못했습니다.'; }
});
api.onEditorDiagnosticsChanged?.(() => { if (editorLogSection.open) refreshEditorLogs(); });
