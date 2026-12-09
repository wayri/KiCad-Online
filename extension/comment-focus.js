"use strict";

const KiCadCommentFocus = (() => {
  const coordinate = value => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e6;
  const point = value => value && coordinate(value.x) && coordinate(value.y);

  function areaCorners(area){
    if(!area||![area.x,area.y,area.width,area.height].every(coordinate)||area.width<=0||area.height<=0||!coordinate(area.x+area.width)||!coordinate(area.y+area.height))return null;
    return [{x:area.x,y:area.y},{x:area.x+area.width,y:area.y},{x:area.x+area.width,y:area.y+area.height},{x:area.x,y:area.y+area.height}];
  }
  function anchorPosition(anchor){
    if(point(anchor?.position))return {x:anchor.position.x,y:anchor.position.y};
    const corners=areaCorners(anchor?.area);return corners?{x:(corners[0].x+corners[2].x)/2,y:(corners[0].y+corners[2].y)/2}:null;
  }
  function projectArea(area,project){
    const corners=areaCorners(area);if(!corners||typeof project!=='function')return null;
    const pixels=corners.map(project);return pixels.every(p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.visible!==false)?pixels:null;
  }

  function hitArea(area, project, pixel) {
    const corners=projectArea(area,project);if(!corners||!point(pixel))return false;
    let inside=false;
    for(let i=0,j=corners.length-1;i<corners.length;j=i++){
      const a=corners[i],b=corners[j],dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
      const t=length?Math.max(0,Math.min(1,((pixel.x-a.x)*dx+(pixel.y-a.y)*dy)/length)):0;
      if(Math.hypot(pixel.x-a.x-t*dx,pixel.y-a.y-t*dy)<=3)return true;
      if((a.y>pixel.y)!==(b.y>pixel.y)&&pixel.x<(b.x-a.x)*(pixel.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
    }
    return inside;
  }

  function viewBox(position, bounds, options = {}) {
    const {width, height, pcb = false} = options || {};
    if (!point(position) || !coordinate(width) || !coordinate(height) || width <= 0 || height <= 0) return null;
    const minimum = pcb ? 8 : 20;
    let spanX = minimum, spanY = minimum;
    if (bounds != null) {
      if (!point(bounds) || !coordinate(bounds.w) || !coordinate(bounds.h) || bounds.w < 0 || bounds.h < 0 ||
          !coordinate(bounds.x + bounds.w) || !coordinate(bounds.y + bounds.h)) return null;
      const contentX = 2 * Math.max(Math.abs(position.x - bounds.x), Math.abs(position.x - bounds.x - bounds.w));
      const contentY = 2 * Math.max(Math.abs(position.y - bounds.y), Math.abs(position.y - bounds.y - bounds.h));
      const margin = Math.max(pcb ? 1 : 2, Math.max(contentX, contentY) * .15);
      spanX = Math.max(minimum, contentX + margin * 2);
      spanY = Math.max(minimum, contentY + margin * 2);
    }
    const aspect = width / height;
    if (spanX / spanY < aspect) spanX = spanY * aspect;
    else spanY = spanX / aspect;
    const box = {x: position.x - spanX / 2, y: position.y - spanY / 2, w: spanX, h: spanY};
    if (![box.x, box.y, box.w, box.h, box.x + box.w, box.y + box.h].every(value => Number.isFinite(value) && Math.abs(value) <= 4e6)) return null;
    return box;
  }

  function create({host, document: doc = globalThis.document, project, onReturn, onClose} = {}) {
    if (!host?.append || !doc?.createElement || typeof project !== 'function') throw new TypeError('Comment focus needs a host, document and projector.');
    const win = doc.defaultView, listeners = [];
    let anchor = null, disposed = false, visible = true, covered = false;
    const previousPosition = host.style.position;
    const position = win?.getComputedStyle?.(host)?.position || previousPosition || 'static';
    const positioned = position === 'static';
    if (positioned) host.style.position = 'relative';
    const make = (tag, className, style) => {
      const node = doc.createElement(tag); node.className = className;
      Object.assign(node.style, style); return node;
    };
    const overlay = make('div', 'comment-focus-overlay', {position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '40'});
    overlay.hidden = true;
    const ring = make('div', 'comment-focus-ring', {position: 'absolute',
      transform: 'translate(-50%, -50%)', pointerEvents: 'none'});
    ring.setAttribute('role', 'img');
    ring.textContent = '•';
    const chip = make('section', 'comment-focus-chip', {position: 'absolute', pointerEvents: 'auto'});
    chip.setAttribute('role', 'dialog');
    chip.setAttribute('aria-labelledby', 'drawingCommentTitle');
    const header = make('header', 'comment-focus-header', {});
    const label = make('h2', 'comment-focus-label', {}); label.id = 'drawingCommentTitle';
    const back = make('button', 'comment-focus-return', {}); back.type = 'button'; back.textContent = 'Sidebar';
    back.title = 'Open in sidebar'; back.setAttribute('aria-label', back.title);
    const dockIcon = win?.KiCadUIIcons?.icon('split-view');
    if (dockIcon) back.replaceChildren(dockIcon, Object.assign(doc.createElement('span'), {textContent:'Sidebar'}));
    const close = make('button', 'comment-focus-close', {}); close.type = 'button'; close.textContent = '×';
    close.title = 'Close comment'; close.setAttribute('aria-label', close.title);
    const body = make('div', 'comment-focus-body', {});
    header.append(label, back, close); chip.append(header, body); overlay.append(ring, chip); host.append(overlay);
    let attached = null;
    function clearContent() {
      if (attached) {
        const {node, parent, next} = attached;
        parent.insertBefore(node, next?.parentNode === parent ? next : null);
        attached = null;
      }
      body.replaceChildren();
    }
    function setContent(node, move = false) {
      if (attached?.node === node && node) return;
      clearContent();
      if (!node) return;
      if (move) attached = {node, parent: node.parentNode, next: node.nextSibling};
      body.append(node);
    }
    function hide() {anchor = null; overlay.hidden = true; ring.hidden = true; label.textContent = ''; clearContent();}
    function refresh() {
      if (disposed || !anchor) return false;
      let pixel;
      try {pixel = project(anchor);} catch {pixel = null;}
      const rect = host.getBoundingClientRect?.();
      const width = host.clientWidth || rect?.width || 0, height = host.clientHeight || rect?.height || 0;
      const onScreen = point(pixel) && pixel.visible !== false &&
        (!width || pixel.x >= 0 && pixel.x <= width) && (!height || pixel.y >= 0 && pixel.y <= height);
      overlay.hidden = !visible || !onScreen;
      ring.hidden = overlay.hidden || covered;
      if (overlay.hidden) return false;
      ring.style.left = pixel.x + 'px'; ring.style.top = pixel.y + 'px';
      const edge = 8, gap = 18, cardWidth = Math.min(460, (width || 476) - 2 * edge);
      const narrow = width > 0 && width < 450;
      const cardHeight = Math.max(0, Math.min(640, narrow ? Math.floor(height * .76) : Math.floor(height * .82), height - 2 * edge));
      const right = width - pixel.x, left = pixel.x, below = height - pixel.y;
      const preferredX = narrow ? pixel.x - cardWidth / 2
        : right >= cardWidth + gap || right >= left ? pixel.x + gap : pixel.x - gap - cardWidth;
      const preferredY = narrow ? below >= pixel.y ? pixel.y + gap : pixel.y - gap - cardHeight : pixel.y - 22;
      chip.style.width = Math.max(0, cardWidth) + 'px';
      chip.style.height = Math.max(0, cardHeight) + 'px';
      chip.style.left = Math.max(edge, Math.min(preferredX, width - cardWidth - edge)) + 'px';
      chip.style.top = Math.max(edge, Math.min(preferredY, height - cardHeight - edge)) + 'px';
      return true;
    }
    function show(value, caption = 'Comment location') {
      if (disposed || !value || typeof value !== 'object') {hide(); return false;}
      anchor = value;
      label.textContent = typeof caption === 'string' && caption.trim() ? caption.trim().slice(0, 200) : 'Comment location';
      label.title = label.textContent;
      ring.setAttribute('aria-label', label.textContent);
      return refresh();
    }
    const listen = (target, event, handler) => {
      if (!target?.addEventListener) return;
      target.addEventListener(event, handler); listeners.push(() => target.removeEventListener(event, handler));
    };
    listen(back, 'click', event => {event.stopPropagation?.(); hide(); onReturn?.();});
    listen(close, 'click', event => {event.stopPropagation?.(); hide(); onClose?.();});
    for (const type of ['pointerdown', 'click', 'dblclick', 'wheel', 'contextmenu']) {
      listen(chip, type, event => event.stopPropagation?.());
    }
    listen(chip, 'keydown', event => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.stopPropagation?.(); hide(); onClose?.();
      }
    });
    listen(win, 'resize', refresh); listen(host, 'scroll', refresh);
    const observer = typeof win?.ResizeObserver === 'function' ? new win.ResizeObserver(refresh) : null;
    observer?.observe(host);
    function dispose() {
      if (disposed) return;
      hide(); disposed = true;
      for (const remove of listeners) remove();
      observer?.disconnect(); overlay.remove();
      if (positioned && host.style.position === 'relative') host.style.position = previousPosition || '';
    }
    function setVisibility(showMarkers, hasSavedMarker) {
      visible = showMarkers; covered = hasSavedMarker; refresh();
    }
    return {show, refresh, hide, setContent, setVisibility, dispose};
  }
  return {viewBox, create,areaCorners,anchorPosition,projectArea,hitArea};
})();
if (typeof globalThis === 'object') globalThis.KiCadCommentFocus = KiCadCommentFocus;
if (typeof module === 'object' && module.exports) module.exports = KiCadCommentFocus;
