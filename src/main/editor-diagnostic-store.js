const fs = require('fs');
const path = require('path');

const TYPES = new Set(['ime-range-drift', 'ime-recovery', 'edit-contract-violation', 'clipboard-failed', 'clipboard-mismatch', 'unexpected-structure-change', 'runtime-error', 'input-mismatch', 'composition-mismatch', 'caret-jump', 'unexpected-content-change', 'format-text-changed', 'format-caret-moved', 'format-state-mismatch', 'stale-selection', 'save-failed']);
const KEYS = new Set(['recovered', 'nodeType', 'generation', 'expectedPosition', 'actualPosition', 'images', 'expectedImages', 'actualImages', 'placeholder', 'expectedState', 'actualState', 'action', 'inputType', 'beforeLength', 'afterLength', 'expectedLength', 'actualLength', 'start', 'end', 'caret', 'before', 'after', 'anchor', 'focus', 'composing', 'dataLength', 'length', 'durationMs', 'agoMs', 'key', 'ctrl', 'shift', 'alt']);
function clean(value, depth = 0) {
  if (depth > 4) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') return value.slice(0, 100);
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => KEYS.has(key)).slice(0, 24).map(([key, v]) => [key, clean(v, depth + 1)]));
}

module.exports = function createDiagnosticStore(getDirectory, version, notify = () => {}) {
  let entries = null, timer = null, lastWriteError = null;
  const file = () => path.join(getDirectory(), 'editor-diagnostics.json');
  function load() {
    if (entries) return;
    entries = [];
    try {
      if (fs.statSync(file()).size > 2 * 1024 * 1024) return;
      const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
      if (Array.isArray(raw)) entries = raw.filter(e => TYPES.has(e?.type)).slice(-200);
    } catch (_) {}
  }
  function flush() {
    clearTimeout(timer); timer = null;
    if (!entries) return;
    try {
      fs.mkdirSync(getDirectory(), { recursive: true });
      const tmp = file() + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(entries)); fs.renameSync(tmp, file());
      lastWriteError = null;
    } catch (_) { lastWriteError = '진단 로그를 파일에 저장하지 못했습니다. 현재 실행 중에는 기록을 볼 수 있습니다.'; }
  }
  return {
    add(raw) {
      if (!raw || !TYPES.has(raw.type)) return false;
      load();
      const entry = { type: raw.type, time: new Date().toISOString(), version,
        memoId: String(raw.memoId || '').slice(0, 100), composing: Boolean(raw.composing),
        details: clean(raw.details), events: Array.isArray(raw.events) ? raw.events.slice(-20).map(e => clean(e)) : [] };
      const previous = entries.at(-1);
      if (previous?.type === entry.type && previous.details?.action === entry.details?.action && previous.details?.inputType === entry.details?.inputType && previous.memoId === entry.memoId && Date.now() - Date.parse(previous.time) < 1500) return false;
      entries.push(entry); entries = entries.slice(-200);
      if (!timer) { timer = setTimeout(flush, 400); timer.unref?.(); }
      notify(); return true;
    },
    list() { load(); return { entries: JSON.parse(JSON.stringify(entries)), error: lastWriteError }; },
    clear() { entries = []; flush(); notify(); return { entries: [], error: lastWriteError }; },
    flush
  };
};
