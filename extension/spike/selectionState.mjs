export function selectionNetNames(selection = {}, board = {}) {
  const nets = new Set(Array.isArray(selection.netNames) ? selection.netNames.filter(value => typeof value === 'string' && value) : []);
  for (const code of Array.isArray(selection.netCodes) ? selection.netCodes : []) {
    if (code === 0 || code === '0' || code == null || code === '') continue;
    const name = board.nets?.[String(code)];
    if (name) nets.add(name);
    else if (typeof code === 'string' && !/^\d+$/.test(code)) nets.add(code);
  }
  return nets;
}

/** Match saved geometry identities without treating net zero as a connected net. */
export function selectionMatcher(selection = {}, board = {}) {
  const strings = values => new Set(Array.isArray(values) ? values.filter(v => typeof v === 'string' && v) : []);
  const references = strings(selection.references), uuids = strings(selection.uuids);
  const nets = selectionNetNames(selection, board);
  // A selected net includes the bodies of parts whose saved pads belong to it.
  const connectedParts = new Set();
  if(nets.size)for (const pad of board.pads || []) if (nets.has(pad.net) && pad.ref) connectedParts.add(pad.ref);
  const hasRefs = references.size > 0, hasNets = nets.size > 0, hasUuids = uuids.size > 0, hasConnected = connectedParts.size > 0;
  if (!hasRefs && !hasNets && !hasUuids && !hasConnected) return () => false;
  return record => {
    if (!record) return false;
    if (hasRefs && record.ref && references.has(record.ref)) return true;
    if (hasNets && record.net && nets.has(record.net)) return true;
    if (hasUuids) {
      if (record.uuid && uuids.has(record.uuid)) return true;
      const id = record.id;
      if (typeof id === 'string') {
        if (uuids.has(id)) return true;
        const colon = id.indexOf(':');
        if (colon > 0 && uuids.has(id.slice(0, colon))) return true;
      }
    }
    if (hasConnected && record.ref && connectedParts.has(record.ref) && (record.type === 'Component' || typeof record.library === 'string')) return true;
    return false;
  };
}

/** Highlight geometry reveals hidden copper, but may not intercept saved objects. */
export function pickSavedGeometry(raycaster, native, revealed, mode) {
  const pick = objects => {
    if (!objects.length) return null;
    let footprintPad=null;
    for (const hit of raycaster.intersectObjects(objects, false)) {
      const {records, record} = hit.object.userData;
      const saved = records?.[hit.instanceId] || record;
      if (!selectableRecord(saved, mode)) continue;
      const result={hit,record:saved};
      if(mode==='part'&&selectableRecord(saved,'pin')){
        footprintPad??=result;
        continue;
      }
      return footprintPad&&footprintPad.record.ref!==saved.ref?footprintPad:result;
    }
    return footprintPad;
  };
  const source = pick(native);
  if (source && source.record.type !== 'Board') return source;
  return pick(revealed) || source;
}

/** Pinching or dragging must never become a tap when the final finger lifts. */
export function tapGesture(limit = 6) {
  const pointers = new Map(); let blocked = false;
  return {
    down(event) { if (!pointers.size) blocked = false; pointers.set(event.pointerId, [event.clientX, event.clientY]); if (pointers.size > 1) blocked = true; },
    move(event) { const start = pointers.get(event.pointerId); if (start && Math.hypot(event.clientX-start[0], event.clientY-start[1]) >= limit) blocked = true; },
    up(event) { const start = pointers.get(event.pointerId); const tap = Boolean(start && !blocked && pointers.size === 1 && Math.hypot(event.clientX-start[0], event.clientY-start[1]) < limit); pointers.delete(event.pointerId); return tap; },
    cancel(event) { pointers.delete(event.pointerId); blocked = true; }
  };
}

/** Native contextmenu can arrive before right-drag movement. Pick only on release. */
export function selectionGesture({onPick,onContextMenu,isHeld=()=>false},limit=6){
  const tap=tapGesture(limit);
  return {
    down:event=>tap.down(event),move:event=>tap.move(event),cancel:event=>tap.cancel(event),
    up(event,{select=true}={}){const tapped=tap.up(event);if(select&&tapped&&!isHeld()){if(event.button===0)onPick(event);else if(event.button===2)onContextMenu(event);}return tapped;},
    context(event){event.preventDefault?.();if(event.button!==2&&!isHeld())onContextMenu(event);}
  };
}

/** Long press is exclusive with orbit, pinch and tap, including cancelled touches. */
export function holdGesture(open, { later = setTimeout, clear = clearTimeout, delay = 550, limit = 8 } = {}) {
  const pointers = new Set(); let timer = null, start = null, held = false;
  const stop = () => { if (timer !== null) clear(timer); timer = null; };
  return {
    down(event) {
      if (!pointers.size) held = false;
      pointers.add(event.pointerId); stop();
      if (event.pointerType !== 'touch' || pointers.size !== 1) return;
      start = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY };
      timer = later(() => { timer = null; held = true; open(start); }, delay);
    },
    move(event) { if (start?.pointerId === event.pointerId && Math.hypot(event.clientX-start.clientX,event.clientY-start.clientY) >= limit) stop(); },
    up(event) { stop(); pointers.delete(event.pointerId); return held; },
    isHeld() { return held; },
    dispose() { stop(); pointers.clear(); start = null; }
  };
}

/** Picking modes never replace a saved terminal with its component body. */
export function selectableRecord(record, mode = 'all') {
  if (!record) return false;
  const terminal = record.type === 'Pad' || (typeof record.ref === 'string' && typeof record.name === 'string' && Array.isArray(record.at) && Number.isFinite(record.width) && Number.isFinite(record.height));
  if (mode === 'pin') return terminal;
  if (mode === 'object') return terminal || !(record.type === 'Component' || typeof record.library === 'string');
  if (mode === 'part') return terminal || record.type === 'Component' || typeof record.library === 'string';
  if (mode === 'net') return typeof record.net === 'string' && Boolean(record.net);
  return true;
}
