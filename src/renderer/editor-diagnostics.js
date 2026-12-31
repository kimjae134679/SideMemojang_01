/* App-local anomaly recorder. Never stores note text or a continuous key log. */
window.createEditorDiagnostics = function (editor, api, context) {
  let structure = '';
  let baseline = '', lastCaret = null, pending = null, composition = null;
  let actionDepth = 0, expectedUntil = 0, selectionTimer = null, expectedSelectionUntil = 0;
  let lastReport = '', lastReportAt = 0;
  const trail = [];
  const now = () => performance.now();
  const text = () => editor.textContent || '';
  const equivalent = (a, b) => a.replace(/\u00a0/g, ' ') === b.replace(/\u00a0/g, ' ');
  function trailingLinePlaceholder(before, start, end) {
    if(start!==end)return false;
    const sel=getSelection();if(!sel?.isCollapsed || !sel.rangeCount)return false;
    const caret=sel.getRangeAt(0),tail=document.createRange();
    let block=caret.startContainer.nodeType===1?caret.startContainer:caret.startContainer.parentElement;
    while(block!==editor && !block.matches('p,div,li,pre'))block=block.parentElement;
    // Only one final caret placeholder in the CURRENT block may disappear.
    // Do not assume this block is also the end of the whole memo.
    tail.selectNodeContents(block);tail.setStart(caret.startContainer,caret.startOffset);
    return offset(caret.startContainer,caret.startOffset)===start && tail.toString()==='\n' && !tail.cloneContents().querySelector('br,img,.pdf-attach,hr,ul,ol') && /pre|break-spaces/.test(getComputedStyle(editor).whiteSpace);
  }
  function offset(node, at) {
    if (!node || !editor.contains(node)) return null;
    try { const r = document.createRange(); r.selectNodeContents(editor); r.setEnd(node, at); return r.toString().length; } catch (_) { return null; }
  }
  function caret() {
    const s = getSelection();
    if (!s?.rangeCount) return null;
    const anchor = offset(s.anchorNode, s.anchorOffset), focus = offset(s.focusNode, s.focusOffset);
    return anchor === null || focus === null ? null : { anchor, focus };
  }
  // Text offsets cannot distinguish the two sides of a zero-text image.
  // Treat every attachment and BR as one position, retaining exact text in memory.
  // Chromium keeps an empty line editable with a terminal BR, sometimes
  // wrapped in the active inline formatting. A BR after text or before a
  // following sibling is real content, not a disposable placeholder.
  const blockTags='p,div,li,pre,blockquote,ul,ol';
  function inlineWrapper(node) {
    return node?.nodeType===1 && node.matches('span,b,strong,i,em,u,s,strike,font,a,mark,sub,sup') &&
      !node.matches('[contenteditable="false"],.cb,.image-wrap,.pdf-attach');
  }
  function inlineEmpty(node) {
    // Backspace can leave empty formatting wrappers on either side of the
    // placeholder. Never skip spaces, another BR or a non-editable object.
    if(node.nodeType===3)return !node.length;
    return inlineWrapper(node) && [...node.childNodes].every(inlineEmpty);
  }
  // Only the end of this block's own inline run, never a nested list,
  // image, checkbox or attached document.
  function lineEnd(block) {
    let n=block;
    do {
      n=[...n.childNodes].findLast(child=>!inlineEmpty(child));
    } while(inlineWrapper(n));
    return n;
  }
  function isCaretBreak(node) {
    let left=null;
    for(let edge=node;edge.parentElement;edge=edge.parentElement) {
      for(let n=edge.nextSibling;n;n=n.nextSibling)if(!inlineEmpty(n))return false;
      if(!left)for(let n=edge.previousSibling;n;n=n.previousSibling)if(!inlineEmpty(n)){left=n;break;}
      if(edge.parentElement!==editor && !edge.parentElement.matches(blockTags))continue;
      if(inlineWrapper(left))left=lineEnd(left);
      return !left || left.nodeName==='BR' || (left.nodeType===1 && left.matches(blockTags)) ||
        (left.nodeType===3 && left.data.endsWith('\n'));
    }
    return false;
  }
  function atoms(node) {
    if(node.nodeType===3)return node.data;
    if(node.nodeType===1) {
      if(node.matches('.image-resize-handle'))return '';
      if(node.matches('img'))return '\uFFFC';
      if(node.matches('.pdf-attach'))return '\uFFFD';
      if(node.matches('br'))return isCaretBreak(node)?'':'\n';
    }
    return [...node.childNodes].map(atoms).join('');
  }
  function position(node,at) {
    if(!node || !editor.contains(node))return null;
    // Count in the original tree: cloning a partial range changes BR parents
    // and turns a zero-width caret placeholder into a fictitious character.
    let total=0,found=false;
    const walk=current=>{
      if(found)return;
      if(current===node){if(current.nodeType===3)total+=Math.min(at,current.length);else for(const child of [...current.childNodes].slice(0,at))total+=atoms(child).length;found=true;return;}
      if(current.nodeType===3 || current.nodeType===1&&current.matches('img,.pdf-attach,br,.image-resize-handle')){total+=atoms(current).length;return;}
      for(const child of current.childNodes)walk(child);
    };walk(editor);return found?total:null;
  }
  function location() {
    const sel=getSelection();if(!sel?.rangeCount)return null;
    const anchor=position(sel.anchorNode,sel.anchorOffset),focus=position(sel.focusNode,sel.focusOffset);
    if(anchor===null || focus===null)return null;
    return {anchor,focus};
  }
  // A native paragraph merge can consume the end paragraph's terminal BR
  // without removing that line: its block still ends at the same next block.
  // Capture the actual nodes, not just a one-character length difference.
  function paragraphEdge(range) {
    if(!range || range.collapsed)return null;
    const block=n=>(n.nodeType===1?n:n.parentElement)?.closest('div,p,li,pre,blockquote');
    const first=block(range.startContainer),last=block(range.endContainer);
    if(!first || !last || first===last || first===editor || last===editor ||
       first.parentNode!==last.parentNode || !editor.contains(first) || !editor.contains(last))return null;
    const marker=lineEnd(last),previous=lineEnd(first);
    const terminal=n=>n?.nodeName==='BR' && !isCaretBreak(n);
    const at=terminal(marker)?position(marker,0):null;
    const end=position(range.endContainer,range.endOffset),local=end-position(last,0);
    const retain=terminal(previous) && local===0;
    const soft=end!==at && atoms(last)[local]==='\n';
    const rawLf=range.endContainer.nodeType===3 && range.endContainer.data[range.endOffset]==='\n';
    return at===null && !retain && !soft?null:{first,last,marker,at,previous,retain,soft,rawLf,parent:first.parentNode,next:last.nextSibling};
  }
  function joinedBefore(edge,before,start,end,data,actual) {
    if(!edge || start==null || end==null)return null;
    const {first,last,marker,at,previous,retain,parent,next}=edge;
    if(first.parentNode!==parent || !editor.contains(first) || (next && next.parentNode!==parent))return null;
    const matches=value=>equivalent(value.slice(0,start)+data+value.slice(end),actual);
    const target=start+data.length;
    if(at!==null && at>=end && before[at]==='\n' && !last.isConnected && !marker.isConnected) {
      // Enter can split the merged block once more. Check the retained right
      // edge and its precise location, including all unselected suffix text.
      const line=next?next.previousSibling:parent.lastChild;
      if((line===first || line===first.nextSibling && line?.nodeName===first.nodeName) &&
         position(line,line.childNodes.length)===at+target-end) {
        const merged=before.slice(0,at)+before.slice(at+1);
        if(matches(merged))return merged;
      }
    }
    // If the selection stops immediately BEFORE a real soft break, Chrome
    // may keep both paragraphs in place of that break. Both sides must meet
    // exactly at the intended insertion point, and the suffix must be intact.
    if(edge.soft && before[end]==='\n' && first.nextSibling===last && last.nextSibling===next &&
       position(first,first.childNodes.length)===target && position(last,0)===target) {
      const split=before.slice(0,end)+before.slice(end+1);
      if(matches(split)){edge.rawLfReplaced=edge.rawLf;return split;}
    }
    // IME ending exactly at the next paragraph's start can leave that
    // paragraph intact. Only its original adjoining BR qualifies.
    if(retain && first.nextSibling===last && lineEnd(first)===previous &&
       position(previous,0)===target && position(last,0)===target+1) {
      const intact=before.slice(0,end)+'\n'+before.slice(end);
      if(matches(intact))return intact;
    }
    return null;
  }
  function embeds() {return [...editor.querySelectorAll('img,.pdf-attach')];}
  let inputIntent=null,stableLocation=null,postInput=null,navigationSerial=0;
  const locationSame=(a,b)=>a&&b&&a.anchor===b.anchor&&a.focus===b.focus;
  function auditInput(intent,event) {
    if(!intent || intent.event.defaultPrevented)return;
    const actual=atoms(editor),actualCaret=location();
    const actualEmbeds=embeds();
    if(!intent.deleting && (intent.embeds.length!==actualEmbeds.length || intent.embeds.some((el,i)=>el!==actualEmbeds[i])))report('edit-contract-violation',{action:'attachment-order',inputType:intent.type,expectedImages:intent.embeds.length,actualImages:actualEmbeds.length,start:intent.start,end:intent.end});
    if(intent.breakBase!==null) {
      const candidates=[0,1,2].map(n=>intent.before.slice(0,intent.start)+'\n'.repeat(n)+intent.before.slice(intent.end));
      if(!candidates.some((v,n)=>equivalent(v,actual) || joinedBefore(intent.edge,intent.before,intent.start,intent.end,'\n'.repeat(n),actual)!==null))report('edit-contract-violation',{action:'linebreak-outside-range',inputType:intent.type,start:intent.start,end:intent.end,actualLength:actual.length});
      if(actual===intent.before && text()===intent.rawBefore && structureStamp()===intent.beforeStructure)report('edit-contract-violation',{action:'linebreak-not-applied',inputType:intent.type,start:intent.start,end:intent.end});
      const count=v=>(v.match(/[\uFFFC\uFFFD]/g)||[]).length;
      if(actualCaret && count(actual.slice(0,actualCaret.anchor))!==count(intent.before.slice(0,intent.start)))report('edit-contract-violation',{action:'linebreak-crossed-attachment',inputType:intent.type,start:intent.start,caret:actualCaret});
    }
    verifyInsertion(intent,actual,actualCaret,event.isComposing);
    watchCaret(actualCaret);
  }
  function watchCaret(actualCaret) {
    postInput={location:actualCaret,serial:navigationSerial,memoId:context().memoId,until:now()+500};
  }
  function verifyInsertion(intent,actual,actualCaret,isComposing) {
    if(intent.expected===null)return true;
    const contentOk=equivalent(intent.expected,actual) || (intent.alternate!==null && equivalent(intent.alternate,actual)) ||
      joinedBefore(intent.edge,intent.before,intent.start,intent.end,intent.expected.slice(intent.start,intent.start+intent.dataLength),actual)!==null;
    if(!contentOk)report('edit-contract-violation',{action:'edit-location-or-content',inputType:intent.type,start:intent.start,end:intent.end,expectedLength:intent.expected.length,actualLength:actual.length,caret:actualCaret});
    // IME may select the composing syllable. Committed inserts must end exactly
    // after the inserted data, on the same side of every attachment.
    const end=intent.start+intent.dataLength;
    const caretOk=isComposing || composition || (!intent.dataLength && !intent.deleting) || locationSame(actualCaret,{anchor:end,focus:end});
    if(!caretOk)report('edit-contract-violation',{action:'insert-caret',inputType:intent.type,expectedPosition:end,caret:actualCaret});
    return contentOk && caretOk;
  }
  // execCommand('insertText') dispatches input without beforeinput. Capture
  // the live range ourselves and apply the same contract as a native insert.
  function checkedInsertion(value,insert) {
    const live=location(),s=caret();
    if(!live || !s)return false;
    const start=Math.min(live.anchor,live.focus),end=Math.max(live.anchor,live.focus);
    const before=atoms(editor),head=before.slice(0,start)+value;
    const placeholder=before[end]==='\n' && trailingLinePlaceholder(text(),Math.min(s.anchor,s.focus),Math.max(s.anchor,s.focus));
    const intent={type:'insertText',start,end,before,edge:paragraphEdge(getSelection().getRangeAt(0)),dataLength:value.length,expected:head+before.slice(end),alternate:placeholder?head+before.slice(end+1):null};
    insert();
    const after=location(),ok=verifyInsertion(intent,atoms(editor),after,false);
    if(ok)watchCaret(after);
    return ok;
  }
  const same = (a, b) => a && b && a.anchor === b.anchor && a.focus === b.focus;
  function note(action, info = {}) {
    trail.push({ ms: Math.round(now()), action, ...info });
    if (trail.length > 32) trail.shift();
  }
  function report(type, details = {}) {
    const key = type + ':' + (details.action || details.inputType || '');
    if (lastReport === key && now() - lastReportAt < 1500) return;
    lastReport = key; lastReportAt = now();
    const end = now();
    const entry = { type, time: new Date().toISOString(), ...context(), details,
      events: trail.slice(-20).map(({ ms, ...rest }) => ({ agoMs: Math.max(0, Math.round(end - ms)), ...rest })) };
    try { Promise.resolve(api.recordEditorDiagnostic?.(entry)).catch(() => {}); } catch (_) {}
  }
  const structureCache=new WeakMap();
  function structureStamp() {
    // Hash only in memory. Never record memo text, HTML, image bytes or URLs.
    let hash=2166136261;
    for(const el of editor.querySelectorAll('*')) {
      if(el.closest('.image-resize-handle'))continue;
      const values=['src','href','style','data-checked','data-pdf-src'].map(a=>el.getAttribute(a)||'');
      let cached=structureCache.get(el);
      if(!cached || values.some((v,i)=>v!==cached.values[i])) {
        let local=2166136261;
        for(const value of [el.tagName,...values]) {for(let i=0;i<value.length;i++)local=Math.imul(local^value.charCodeAt(i),16777619);local=Math.imul(local^124,16777619);}
        cached={values,hash:local};structureCache.set(el,cached);
      }
      hash=Math.imul(hash^cached.hash,16777619);
    }
    return String(hash>>>0);
  }
  function accept(reason) {
    baseline = text(); structure = structureStamp(); lastCaret = caret(); stableLocation=location(); pending = null;
    expectedUntil = now() + 80; expectedSelectionUntil = 0;
    if (reason) note(reason);
  }
  function allow(reason) { expectedUntil = now() + 250; expectedSelectionUntil = now() + 2000; note(reason); }
  function action(name, fn, { preserveText = false, preserveCaret = false } = {}) {
    const before = text(), beforeCaret = caret(),beforeLocation=location(),beforeEmbeds=embeds();postInput=null; note(name); actionDepth++;
    let result;
    try { result = fn(); }
    finally {
      actionDepth--;
      const after = text(), afterCaret = caret();
      if(preserveText && (beforeEmbeds.length!==embeds().length || beforeEmbeds.some((el,i)=>el!==embeds()[i])))report('edit-contract-violation',{action:'format-attachment-order',expectedImages:beforeEmbeds.length,actualImages:embeds().length});
      if(preserveCaret && beforeLocation && location() && !locationSame(beforeLocation,location()))report('edit-contract-violation',{action:'format-attachment-side',before:beforeLocation,after:location()});
      if (preserveText && before !== after) report('format-text-changed', { action: name, beforeLength: before.length, afterLength: after.length });
      if (preserveCaret && beforeCaret && afterCaret && !same(beforeCaret, afterCaret)) report('format-caret-moved', { action: name, before: beforeCaret, after: afterCaret });
      accept();
    }
    return result;
  }
  editor.addEventListener('beforeinput', event => {
    const before = text(), s = caret(), ranges = event.getTargetRanges?.() || [];
    let start, end;
    if (ranges.length === 1) { start = offset(ranges[0].startContainer, ranges[0].startOffset); end = offset(ranges[0].endContainer, ranges[0].endOffset); }
    else if (s) { start = Math.min(s.anchor, s.focus); end = Math.max(s.anchor, s.focus); }
    let expected = null, alternate = null;
    const placeholder = trailingLinePlaceholder(before, start, end);
    if (composition && !composition.base && event.inputType === 'insertCompositionText' && start != null && end != null) {
      composition.base = { text: before, start, end, placeholder, event };
    }
    if (start != null && end != null && before.length < 500000) {
      if (['insertText', 'insertCompositionText', 'insertFromComposition', 'insertReplacementText'].includes(event.inputType) && typeof event.data === 'string') {
        expected = before.slice(0, start) + event.data + before.slice(end);
        if (placeholder) alternate = before.slice(0, start) + event.data + before.slice(end + 1);
      } else if (event.inputType.startsWith('delete') && end > start) expected = before.slice(0, start) + before.slice(end);
    }
    const atomicBefore=atoms(editor),live=location();
    let atomicStart=live?Math.min(live.anchor,live.focus):null,atomicEnd=live?Math.max(live.anchor,live.focus):null;
    if(ranges.length===1){atomicStart=position(ranges[0].startContainer,ranges[0].startOffset);atomicEnd=position(ranges[0].endContainer,ranges[0].endOffset);}
    const inserting=['insertText','insertCompositionText','insertFromComposition','insertReplacementText'].includes(event.inputType);
    if(inserting && live && !composition && (atomicStart!==Math.min(live.anchor,live.focus) || atomicEnd!==Math.max(live.anchor,live.focus)))report('edit-contract-violation',{action:'browser-target-moved',inputType:event.inputType,expectedPosition:Math.min(live.anchor,live.focus),actualPosition:atomicStart,start:atomicStart,end:atomicEnd});
    const edge=paragraphEdge(ranges.length===1?ranges[0]:getSelection()?.rangeCount?getSelection().getRangeAt(0):null);
    const atomicData=inserting && typeof event.data==='string'?event.data:edge && event.inputType.startsWith('delete')?'':null;
    const atomicExpected=atomicData!==null && atomicStart!==null && atomicEnd!==null ? atomicBefore.slice(0,atomicStart)+atomicData+atomicBefore.slice(atomicEnd):null;
    inputIntent={event,edge,rawBefore:before,type:event.inputType,start:atomicStart,end:atomicEnd,expected:atomicExpected,alternate:placeholder && atomicExpected!==null?atomicBefore.slice(0,atomicStart)+event.data+atomicBefore.slice(atomicEnd+1):null,dataLength:event.data?.length||0,embeds:embeds(),deleting:event.inputType.startsWith('delete'),before:atomicBefore,breakBase:['insertParagraph','insertLineBreak'].includes(event.inputType)?atomicBefore.slice(0,atomicStart)+atomicBefore.slice(atomicEnd):null,beforeStructure:structureStamp()};
    if(atomicExpected!==null && atomicExpected!==atomicBefore && !event.isComposing && !composition){const token=inputIntent;setTimeout(()=>{if(inputIntent===token && !token.event.defaultPrevented && atoms(editor)===token.before)report('edit-contract-violation',{action:'edit-not-applied',inputType:token.type,start:token.start,end:token.end,expectedLength:token.expected.length,actualLength:token.before.length});},1200);}
    pending = { expected, alternate, beforeLength: before.length, start, end, inputType: event.inputType, event };
    note('beforeinput', { inputType: event.inputType, dataLength: event.data?.length || 0, start, end, placeholder, composing: event.isComposing });
  }, true);
  editor.addEventListener('input', event => {
    const after = text(), p = pending;
    const intent=inputIntent;
    auditInput(intent,event);inputIntent=null;
    if(intent?.edge?.rawLfReplaced && p?.expected!=null && p.event===intent.event) {
      const at=p.expected.length-intent.rawBefore.length+p.end;
      if(p.expected[at]==='\n') {
        p.alternate=p.expected.slice(0,at)+p.expected.slice(at+1);
        if(composition?.base?.event===p.event)composition.base.rawLfReplaced=true;
      }
    }
    note('input', { inputType: event.inputType, length: after.length, composing: event.isComposing });
    if (!actionDepth && p && !p.event.defaultPrevented && p.expected !== null && !equivalent(p.expected, after) && (p.alternate === null || !equivalent(p.alternate, after))) {
      report('input-mismatch', { inputType: p.inputType, beforeLength: p.beforeLength, expectedLength: p.expected.length, actualLength: after.length, start: p.start, end: p.end, caret: caret(), composing: event.isComposing });
    }
    accept();
  }, true);
  editor.addEventListener('compositionstart', () => {
    composition = { memoId: context().memoId, started: now() };
    note('compositionstart'); accept();
  }, true);
  editor.addEventListener('compositionend', event => {
    note('compositionend', { dataLength: event.data?.length || 0, durationMs: composition ? Math.round(now() - composition.started) : 0 });
    const base = composition?.base;
    if (base && typeof event.data === 'string') {
      const expected = base.text.slice(0, base.start) + event.data + base.text.slice(base.end);
      const alternate = (base.placeholder || base.rawLfReplaced) ? base.text.slice(0, base.start) + event.data + base.text.slice(base.end + 1) : null;
      const actual = text();
      if (!equivalent(expected, actual) && (alternate === null || !equivalent(alternate, actual))) report('composition-mismatch', { beforeLength: base.text.length, expectedLength: expected.length, actualLength: actual.length, start: base.start, end: base.end, caret: caret() });
    }
    composition = null; accept();
  }, true);
  editor.addEventListener('keydown', event => {
    postInput=null;
    const shortcut = event.ctrlKey || event.metaKey || event.altKey;
    const navigation = /^(Arrow|Home|End|Page)/.test(event.key);
    // Printable key values are deliberately omitted, even from the memory ring.
    note('keydown', { key: shortcut ? event.code : navigation ? event.key : event.isComposing || event.keyCode === 229 ? 'IME' : 'typing', ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey, composing: event.isComposing });
    if(navigation || shortcut)navigationSerial++;
    if (navigation || shortcut || ['Backspace', 'Delete', 'Enter', 'Tab'].includes(event.key)) { expectedUntil = now() + 250; expectedSelectionUntil = now() + 2000; }
  }, true);
  document.addEventListener('pointerdown', () => {navigationSerial++;postInput=null;allow('pointer');}, true);
  document.addEventListener('pointermove', event => { if (event.buttons) expectedUntil = now() + 250; }, true);
  editor.addEventListener('focus', () => { allow('focus'); lastCaret = caret(); });
  editor.addEventListener('blur', () => { allow('blur'); lastCaret = null; });
  let drag=null;
  editor.addEventListener('dragstart',()=>{const sel=getSelection();if(!sel?.rangeCount)return;const part=sel.getRangeAt(0).cloneContents();drag={memoId:context().memoId,length:text().length,images:editor.querySelectorAll('img').length,selectedLength:part.textContent.length,selectedImages:part.querySelectorAll('img').length};note('dragstart');});
  editor.addEventListener('drop',event=>{
    if(!drag)return;
    const origin=drag,copy=event.ctrlKey || event.altKey;note('drop-in-editor');
    setTimeout(()=>{if(origin.memoId!==context().memoId)return;const expectedLength=origin.length+(copy?origin.selectedLength:0),expectedImages=origin.images+(copy?origin.selectedImages:0);if(text().length!==expectedLength || editor.querySelectorAll('img').length!==expectedImages)report('clipboard-mismatch',{action:'drag-move',expectedLength,actualLength:text().length,expectedImages,actualImages:editor.querySelectorAll('img').length});},0);
  });
  editor.addEventListener('dragend',()=>{drag=null;note('dragend');});
  editor.addEventListener('paste', () => allow('paste'), true);
  editor.addEventListener('cut', () => allow('cut'), true);
  editor.addEventListener('drop', () => allow('drop'), true);
  document.addEventListener('selectionchange', () => {
    // Consume an intentional move at event delivery, not when a delayed timer runs.
    const currentLocation=location();
    if(postInput && postInput.memoId===context().memoId && postInput.serial===navigationSerial && now()<postInput.until && currentLocation && !locationSame(postInput.location,currentLocation) && !composition && !actionDepth) {report('edit-contract-violation',{action:'post-input-caret-jump',before:postInput.location,after:currentLocation});postInput=null;}
    const semanticJump=stableLocation && currentLocation && !locationSame(stableLocation,currentLocation);
    const intentional = now() <= expectedUntil || now() <= expectedSelectionUntil;
    expectedSelectionUntil = 0;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      const next = caret();
      if (document.activeElement === editor && next && lastCaret && (!same(lastCaret, next) || semanticJump) && !composition && !actionDepth && !intentional && text() === baseline) {
        report('caret-jump', { before: lastCaret, after: next });
      }
      lastCaret = next;stableLocation=location();
    }, 0);
  });
  new MutationObserver(() => {
    const current = text(), nextStructure=structureStamp();
    if(current===baseline && nextStructure!==structure && !actionDepth)report('unexpected-structure-change',{images:editor.querySelectorAll('img').length,caret:caret(),composing:Boolean(composition)});
    structure=nextStructure;
    if (current !== baseline && !actionDepth) {
      // Native editing dispatches input before mutation observers. All app edits
      // must pass through action(), so unexplained text changes are actionable.
      report('unexpected-content-change', { beforeLength: baseline.length, afterLength: current.length, composing: Boolean(composition), caret: caret() });
      baseline = current; lastCaret = caret();
    }
  }).observe(editor, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['src','href','style','data-checked','data-pdf-src'] });
  window.addEventListener('error',()=>report('runtime-error',{action:'window-error'}));
  window.addEventListener('unhandledrejection',()=>report('runtime-error',{action:'unhandled-rejection'}));
  accept();
  return { note, report, accept, allow, action, checkedInsertion, model:{text:()=>atoms(editor),atoms,position,lineEnd,paragraphEdge,joinedBefore,caret:location,placeholder:()=>{const p=caret();return Boolean(p&&trailingLinePlaceholder(text(),Math.min(p.anchor,p.focus),Math.max(p.anchor,p.focus)));}} };
};
