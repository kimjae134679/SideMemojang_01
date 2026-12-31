/* A composition transaction owns its original text range until native commit.
 * Do not write DOM or move selection during composition. Repair only a proven
 * duplicate at settled commit, never infer note text from key presses. */
window.createEditorImeGuard = function(editor, diagnostics, context) {
  const model=diagnostics.model;
  let session=null,ended=null,intentSerial=0,generation=0,editKeys=0;
  const equivalent=(a,b)=>a.replace(/\u00a0/g,' ')===b.replace(/\u00a0/g,' ');
  function rangeAt(start,end) {
    const points=[];let at=0;
    function visit(node) {
      if(node.nodeType===3){points.push({node,start:at,end:at+node.length});at+=node.length;return;}
      if(node.nodeType===1 && node.matches('.image-resize-handle'))return;
      if(node.nodeType===1 && node.matches('img,.pdf-attach,br')){const length=model.atoms(node).length;points.push({node,start:at,end:at+length,atom:true});at+=length;return;}
      for(const child of node.childNodes)visit(child);
    }
    visit(editor);
    function point(offset,endPoint) {
      const text=points.find(p=>!p.atom && (offset>=p.start && (offset<p.end || endPoint&&offset===p.end)));
      if(text)return [text.node,offset-text.start];
      const left=points.findLast(p=>!p.atom && offset===p.end);if(left)return [left.node,left.node.length];
      const atom=points.find(p=>p.atom && p.end>p.start && (offset===p.start || offset===p.end));
      if(atom)return [atom.node.parentNode,[...atom.node.parentNode.childNodes].indexOf(atom.node)+(offset===atom.end?1:0)];
      if(offset===at)return [editor,editor.childNodes.length];
      return null;
    }
    const a=point(start,false),b=point(end,true);if(!a||!b)return null;
    try{const r=document.createRange();r.setStart(...a);r.setEnd(...b);return r;}catch(_){return null;}
  }
  // Windows IME can immediately reselect the just-committed syllable,
  // delete it and insert its replacement. This is neither a user Backspace
  // nor a drifting caret. Only yield to the exact live AND native target.
  function replacingCommit(event,item) {
    if(event.inputType!=='deleteContentBackward' || !item.base || !item.commit ||
       item.keySerial!==editKeys || item.navigated || item.serial!==intentSerial ||
       item.memoId!==context().memoId || item.epoch!==context().epoch)return false;
    const ranges=event.getTargetRanges?.(),caret=model.caret();
    if(ranges?.length!==1 || !caret || caret.anchor===caret.focus)return false;
    const {before,start,end,original}=item.base,actual=model.text();
    const a=Math.min(caret.anchor,caret.focus),b=Math.max(caret.anchor,caret.focus);
    if(a<start || b!==start+item.commit.length || model.position(ranges[0].startContainer,ranges[0].startOffset)!==a ||
       model.position(ranges[0].endContainer,ranges[0].endOffset)!==b)return false;
    return [before,original].some(text=>text!=null && equivalent(actual,text.slice(0,start)+item.commit+text.slice(end)));
  }
  function finish() {
    let item=ended;ended=null;
    if(item?.chain?.base && item.chain.commits.length>1 && !item.navigated && item.serial===intentSerial)item={...item,base:item.chain.base,commit:item.chain.commits.join(''),updates:item.chain.updates,chainDrift:item.chain.drift,linebreakLoss:item.chain.linebreakLoss};
    if(!item || session || item.memoId!==context().memoId || item.epoch!==context().epoch || !item.base || typeof item.commit!=='string' || !item.commit)return;
    const moved=item.navigated || item.serial!==intentSerial;
    let {before,start,end}=item.base;const actual=model.text();
    if(item.base.original && equivalent(actual,item.base.original.slice(0,start)+item.commit+item.base.original.slice(end)))before=item.base.original;
    const prefix=before.slice(0,start),suffix=before.slice(end),expected=prefix+item.commit+suffix;
    let restored=false;
    const lostBreak=item.linebreakLoss && prefix.endsWith('\n') && !actual.startsWith(prefix) && actual.startsWith(prefix.slice(0,-1));
    const actualPrefix=lostBreak?prefix.slice(0,-1):prefix,repairStart=actualPrefix.length;
    if(!equivalent(actual,expected) && actual.startsWith(actualPrefix) && actual.endsWith(suffix)) {
      const part=actual.slice(actualPrefix.length,actual.length-suffix.length),history=[...new Set(item.updates.filter(Boolean))];
      // Require an identifiable duplicated commit or IME preedit fragment.
      // Different text, attachments, or changes outside the original range are
      // reported but are never rewritten by this repair.
      const candidates=new Set([item.commit+item.commit]);
      for(const previous of history)if(previous!==item.commit){candidates.add(previous+item.commit);candidates.add(item.commit+previous);}
      if(item.commit.length<=512)for(const previous of history)for(let i=0;i<=item.commit.length;i++)candidates.add(item.commit.slice(0,i)+previous+item.commit.slice(i));
      // A continuous IME chain may insert the next syllable before a duplicated
      // preedit. Reorder only an affected region made entirely of observed IME
      // states, with all committed syllables present and no user navigation.
      if(item.chainDrift && part.length>=item.commit.length && part.length<=512 && item.chain.commits.every(t=>!t||part.includes(t))) {const dp=new Uint8Array(part.length+1);dp[0]=1;for(let i=0;i<part.length;i++)if(dp[i])for(const token of history)if(part.startsWith(token,i))dp[i+token.length]=1;if(dp[part.length])candidates.add(part);}
      const range=rangeAt(repairStart,repairStart+part.length);
      const currentCaret=model.caret(),keep=getSelection()?.rangeCount?getSelection().getRangeAt(0).cloneRange():null;
      const outside=currentCaret && (Math.max(currentCaret.anchor,currentCaret.focus)<repairStart || Math.min(currentCaret.anchor,currentCaret.focus)>repairStart+part.length);
      if((!moved || outside) && candidates.has(part) && range && !range.cloneContents().querySelector('img,.pdf-attach,hr') && model.position(range.startContainer,range.startOffset)===repairStart) {
        diagnostics.action('ime-duplicate-recovery',()=>{
          range.deleteContents();const node=document.createTextNode(item.commit);if(lostBreak){const fragment=document.createDocumentFragment();fragment.append(document.createElement('br'),node);range.insertNode(fragment);}else range.insertNode(node);if(moved&&keep){getSelection().removeAllRanges();getSelection().addRange(keep);}else getSelection().setPosition(node,node.length);
        });restored=true;
      }
    }
    const current=model.text(),caret=model.caret(),position=start+item.commit.length;
    if(!moved && equivalent(current,expected) && caret && (caret.anchor!==position || caret.focus!==position)) {
      const range=rangeAt(position,position);if(range){diagnostics.action('ime-caret-recovery',()=>{getSelection().removeAllRanges();getSelection().addRange(range);});restored=true;}
    }
    if(restored)diagnostics.report('ime-recovery',{action:'settled-commit',recovered:true,start,end,expectedLength:expected.length,actualLength:model.text().length,expectedPosition:position,caret:model.caret()});
    else if(!equivalent(current,expected))diagnostics.report('ime-range-drift',{action:'unresolved-commit',recovered:false,start,end,expectedLength:expected.length,actualLength:current.length,caret});
    return restored;
  }
  document.addEventListener('pointerdown',()=>{intentSerial++;if(session)session.navigated=true;if(ended)ended.navigated=true;},true);
  editor.addEventListener('keydown',event=>{if(!['Control','Shift','Alt','Meta'].includes(event.key))editKeys++;if(/^(Arrow|Home|End|Page)/.test(event.key) || (event.ctrlKey||event.metaKey) && (event.code==='KeyA'||event.key?.toLowerCase()==='a')){intentSerial++;if(session)session.navigated=true;if(ended)ended.navigated=true;}},true);
  editor.addEventListener('paste',()=>{ended=null;},true);
  editor.addEventListener('cut',()=>{ended=null;},true);
  editor.addEventListener('blur',()=>{intentSerial++;if(session)session.navigated=true;if(ended)ended.navigated=true;});
  editor.addEventListener('compositionstart',()=>{
    // A fast next syllable must invalidate, not execute, the old finalizer.
    const previous=ended,entry=model.caret();let chain=null;
    if(previous && !previous.navigated && previous.serial===intentSerial && previous.memoId===context().memoId && previous.epoch===context().epoch && previous.chain?.commits.length<16)chain=previous.chain;
    if(!chain)chain={base:null,commits:[],updates:[],drift:false,linebreakLoss:false};
    if(chain.base && entry && entry.anchor!==chain.base.start+chain.commits.join('').length)chain.drift=true;
    ended=null;session={...context(),serial:intentSerial,generation:++generation,entry,base:null,updates:[],navigated:false,linebreakLoss:false,chain};
    diagnostics.note('ime-transaction-start',{generation});
  },true);
  editor.addEventListener('beforeinput',event=>{
    if(!session) {
      if(!ended || /Composition/.test(event.inputType))return;
      if(event.inputType==='insertText' && event.data===ended.commit && ended.keySerial===editKeys)return;
      if(replacingCommit(event,ended)){ended=null;return;}
      const commands={insertText:'insertText',insertParagraph:'insertParagraph',insertLineBreak:'insertLineBreak',deleteContentBackward:'delete',deleteContentForward:'forwardDelete'};
      const command=commands[event.inputType];
      if(ended.navigated || ended.serial!==intentSerial || !command || !event.cancelable){ended=null;return;}
      // Settle before the NEXT ordinary edit, then reissue that edit against the
      // corrected live caret. Never let a stale native range delete elsewhere.
      if(!finish())return;
      event.preventDefault();
      diagnostics.action('ime-following-edit',()=>{if(!document.execCommand(command,false,event.inputType==='insertText'?(event.data||''):null))diagnostics.report('ime-range-drift',{action:'following-edit-failed',inputType:event.inputType});});
      return;
    }
    if(!/Composition/.test(event.inputType))return;
    const ranges=event.getTargetRanges?.()||[],caret=model.caret();let start=caret?Math.min(caret.anchor,caret.focus):null,end=caret?Math.max(caret.anchor,caret.focus):null;
    if(ranges.length===1){start=model.position(ranges[0].startContainer,ranges[0].startOffset);end=model.position(ranges[0].endContainer,ranges[0].endOffset);}
    if(start===null||end===null)return;
    if(!session.base){
      if(session.entry && (start!==Math.min(session.entry.anchor,session.entry.focus) || end!==Math.max(session.entry.anchor,session.entry.focus)))diagnostics.report('ime-range-drift',{action:'initial-range',expectedPosition:Math.min(session.entry.anchor,session.entry.focus),actualPosition:start,start,end});
      const original=model.text(),placeholder=model.placeholder() && start===end && original[start]==='\n';
      const edge=model.paragraphEdge(ranges.length===1?ranges[0]:getSelection()?.rangeCount?getSelection().getRangeAt(0):null);
      session.base={edge,before:placeholder?original.slice(0,start)+original.slice(start+1):original,original:placeholder?original:null,start,end};
      if(!session.chain.base)session.chain.base=session.base;
    }
    else if(!session.navigated) {
      const base=session.base,expectedEnd=base.start+(session.updates.at(-1)||'').length;
      if(start===base.start-1 && base.before[start]==='\n'){session.linebreakLoss=true;session.chain.linebreakLoss=true;}
      if(start!==base.start || end!==expectedEnd){session.chain.drift=true;}
      if(start!==base.start || end!==expectedEnd)diagnostics.report('ime-range-drift',{action:'native-replacement-range',start,end,expectedPosition:base.start,actualPosition:start,expectedLength:expectedEnd-base.start,actualLength:end-start,generation:session.generation,caret});
    }
    if(typeof event.data==='string'){session.updates.push(event.data);if(session.updates.length>32)session.updates.shift();session.chain.updates.push(event.data);if(session.chain.updates.length>64)session.chain.updates.shift();}
    diagnostics.note('ime-update',{start,end,dataLength:event.data?.length||0,nodeType:getSelection()?.anchorNode?.nodeType,generation:session.generation});
  },true);
  editor.addEventListener('input',event=>{
    const item=session;if(!item?.base || !event.isComposing || item.navigated)return;
    const value=item.updates.at(-1);if(typeof value!=='string')return;
    const expected=item.base.before.slice(0,item.base.start)+value+item.base.before.slice(item.base.end),actual=model.text(),original=item.base.original;
    if(equivalent(expected,actual) || (original && equivalent(original.slice(0,item.base.start)+value+original.slice(item.base.end),actual)))return;
    const joined=model.joinedBefore(item.base.edge,item.base.before,item.base.start,item.base.end,value,actual);
    // Rebase only a verified redundant paragraph marker. Never touch the
    // composing node or move the caret while the IME still owns its range.
    if(joined!==null){item.base.before=joined;item.base.edge=null;return;}
    diagnostics.report('ime-range-drift',{action:'preedit-result',start:item.base.start,end:item.base.end,expectedLength:expected.length,actualLength:actual.length,caret:model.caret(),generation:item.generation});
  },true);
  editor.addEventListener('compositionend',event=>{
    if(session){session.chain.commits.push(typeof event.data==='string'?event.data:'');ended={...session,commit:event.data,keySerial:editKeys};}session=null;diagnostics.note('ime-transaction-end',{generation,dataLength:event.data?.length||0});
  },true);
  return {finish,cancel(){session=null;ended=null;generation++;intentSerial++;}};
};
