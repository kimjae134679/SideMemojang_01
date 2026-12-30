const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sideMemo', {
  showTooltip: (text,rect) => ipcRenderer.send('tooltip:show',text,rect),
  hideTooltip: () => ipcRenderer.send('tooltip:hide'),
  previewSettings: patch => ipcRenderer.send('settings:preview',patch),
  copyImage: dataUrl => ipcRenderer.invoke('media:copy-image',dataUrl),
  onFlush: callback => ipcRenderer.on('editor:flush',(_event,token)=>callback(token)),
  flushDone: (token,ok) => ipcRenderer.send('editor:flushed',token,ok),
  recordEditorDiagnostic: entry => ipcRenderer.invoke('diagnostics:record', entry),
  getEditorDiagnostics: () => ipcRenderer.invoke('diagnostics:list'),
  clearEditorDiagnostics: () => ipcRenderer.invoke('diagnostics:clear'),
  onEditorDiagnosticsChanged: callback => {
    const listener = () => callback();
    ipcRenderer.on('diagnostics:changed', listener);
    return () => ipcRenderer.removeListener('diagnostics:changed', listener);
  },
  getState: () => ipcRenderer.invoke('state:get'),
  setState: (state) => ipcRenderer.invoke('state:set', state),
  expandPanel: (expanded) => ipcRenderer.invoke('panel:expand', expanded),
  togglePanel: () => ipcRenderer.invoke('panel:toggle'),
  hidePanel: () => ipcRenderer.invoke('panel:hide'),
  setMousePassthrough: (ignore) => ipcRenderer.send('panel:set-mouse-passthrough', Boolean(ignore)),
  setVerticalPosition: (screenY, grabOffset, commit = false) => ipcRenderer.invoke('panel:set-vertical-position', screenY, grabOffset, commit),
  setPanelSize: (width, height, commit = false) => ipcRenderer.invoke('panel:set-size', width, height, commit),
  expandForMenu: (menuWidth) => ipcRenderer.invoke('panel:expand-for-menu', menuWidth),
  restoreAfterMenu: () => ipcRenderer.invoke('panel:restore-after-menu'),

  updateSettings: (settings) => ipcRenderer.invoke('settings:updateSettings', settings),
  onSettingsChanged: (callback) => {
    const listener = (_event, patch, state) => callback(patch, state);
    ipcRenderer.on('settings:changed', listener);
    return () => ipcRenderer.removeListener('settings:changed', listener);
  },
  updateSetting: (key, value) => ipcRenderer.invoke('settings:updateSetting', key, value),
  openSettings: () => ipcRenderer.invoke('settings:open'),
  openLink: (url) => ipcRenderer.invoke('link:open', url),
  listDisplays: () => ipcRenderer.invoke('display:list'),
  moveDisplay: (direction) => ipcRenderer.invoke('display:move', direction),
  toggleDockSide: () => ipcRenderer.invoke('display:toggle-dock-side'),
  exportData: () => ipcRenderer.invoke('data:export'),
  importData: () => ipcRenderer.invoke('data:import'),
  resetData: () => ipcRenderer.invoke('data:reset'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  getUpdateStatus: () => ipcRenderer.invoke('update:getStatus'),
  reinstallLatest: () => ipcRenderer.invoke('update:reinstall'),
  uninstallApp: () => ipcRenderer.invoke('app:uninstall'),
  openInstallFolder: () => ipcRenderer.invoke('app:open-install-folder'),
  onUpdateStatus: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('update:status', listener);
    return () => ipcRenderer.removeListener('update:status', listener);
  },
  exportMemoFile: (title, content) => ipcRenderer.invoke('memo:export-single', { title, content }),
  pickMediaFile: () => ipcRenderer.invoke('media:pick-file'),
  openPdfTemp: (base64Data) => ipcRenderer.invoke('media:open-pdf-temp', base64Data),
  onStateChanged: (callback) => {
    const listener = (_event, state, meta) => callback(state, meta);
    ipcRenderer.on('state:changed', listener);
    return () => ipcRenderer.removeListener('state:changed', listener);
  },
  onExpanded: (callback) => {
    const listener = (_event, expanded) => callback(expanded);
    ipcRenderer.on('panel:expanded', listener);
    return () => ipcRenderer.removeListener('panel:expanded', listener);
  }
});
