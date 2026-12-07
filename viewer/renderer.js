const svg = document.getElementById('boardSvg');
const viewport = document.getElementById('viewport');
const boardLayer = document.getElementById('boardLayer');
const componentsLayer = document.getElementById('componentsLayer');

let view = { scale: 12, x: 120, y: 80 };
let currentLayer = 'Top';
let selectedKey = null;
let showSilk = true;
const BOTH_GAP = 10;

function applyView() { viewport.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.scale})`); }
function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

function isComponentDisabled(c) { return Boolean(c && c.assemblyDisabled); }

function getGroupKey(c) {
  // MASTER must not change BOM grouping. Disabled components stay in the same
  // Value/Footprint group and are only excluded from interaction/progress.
  return c.groupKey || `${c.layer}|${c.value}|${c.footprint}`;
}

function polarToPoint(cx, cy, r, angleDeg) {
  const a = angleDeg * Math.PI / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function outlineToPath(outline, offsetY = 0) {
  if (!Array.isArray(outline) || outline.length === 0) return '';

  // Формат v4: [{type:'line', x1,y1,x2,y2}, {type:'arc', cx,cy,r,a1,a2,...}]
  if (outline[0] && outline[0].type) {
    let d = '';
    outline.forEach((seg, i) => {
      if (seg.type === 'line') {
        if (i === 0) d += `M ${seg.x1} ${seg.y1 + offsetY} `;
        d += `L ${seg.x2} ${seg.y2 + offsetY} `;
      } else if (seg.type === 'arc') {
        const r = Number(seg.r || seg.radius || 0);
        let start = Number(seg.a1 ?? seg.start ?? 0);
        let end = Number(seg.a2 ?? seg.end ?? 0);
        const p1 = Number.isFinite(Number(seg.x1)) ? {x:Number(seg.x1), y:Number(seg.y1)} : polarToPoint(Number(seg.cx), Number(seg.cy), r, start);
        const p2 = Number.isFinite(Number(seg.x2)) ? {x:Number(seg.x2), y:Number(seg.y2)} : polarToPoint(Number(seg.cx), Number(seg.cy), r, end);
        if (i === 0) d += `M ${p1.x} ${p1.y + offsetY} `;
        // Altium arcs are in PCB coordinate direction; SVG uses screen coordinates,
        // so the sweep must be inverted to avoid concave corners.
        let sweep = end >= start ? 0 : 1;
        let delta = Math.abs(end - start);
        if (delta > 360) delta %= 360;
        const largeArc = delta > 180 ? 1 : 0;
        d += `A ${r} ${r} 0 ${largeArc} ${sweep} ${p2.x} ${p2.y + offsetY} `;
      }
    });
    return d + 'Z';
  }

  // Старый формат: массив точек [{x,y}, ...]
  return outline.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y + offsetY}`).join(' ') + ' Z';
}

function drawBoard(offsetX = 0, offsetY = 0, title = '', mirrored = false) {
  const b = PROJECT.board;
  const parent = mirrored
    ? el('g', { transform: `translate(${offsetX + b.width} ${offsetY}) scale(-1 1)` })
    : el('g', { transform: `translate(${offsetX} ${offsetY})` });
  if (Array.isArray(b.outline) && b.outline.length >= 2) {
    const path = outlineToPath(b.outline, 0);
    parent.appendChild(el('path', { class:'board-outline', d: path }));
  } else {
    parent.appendChild(rectEl('board-outline', 0, 0, b.width, b.height, b.cornerRadius || 3));
  }
  boardLayer.appendChild(parent);
  if (title) boardLayer.appendChild(el('text', { class:'layer-title', x:offsetX, y:offsetY - 2 })).textContent = title;
}

function pointsAttr(points) {
  return (points || []).map(p => `${Number(p.x || 0)},${Number(p.y || 0)}`).join(' ');
}

function drawBoardPrimitive(item) {
  const type = String(item.type || 'line').toLowerCase();
  let node;
  if (type === 'line' || type === 'track') {
    node = el('line', { class:'board-silk', x1:item.x1||0, y1:item.y1||0, x2:item.x2||0, y2:item.y2||0 });
  } else if (type === 'arc') {
    const cx = Number(item.cx || 0), cy = Number(item.cy || 0), r = Number(item.r || item.radius || 0);
    const a1 = Number(item.a1 ?? item.start ?? 0), a2 = Number(item.a2 ?? item.end ?? 0);
    const p1 = polarToPoint(cx, cy, r, a1);
    const p2 = polarToPoint(cx, cy, r, a2);
    let delta = Math.abs(a2 - a1);
    if (delta > 360) delta %= 360;
    const largeArc = delta > 180 ? 1 : 0;
    const sweep = a2 >= a1 ? 1 : 0;
    node = el('path', { class:'board-silk', d:`M ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArc} ${sweep} ${p2.x} ${p2.y}` });
  } else if (type === 'polygon' || type === 'region') {
    node = el('polygon', { class:'board-silk-fill', points: pointsAttr(item.points) });
  } else if (type === 'text' || type === 'string') {
    node = el('text', { class:'board-silk-text', x:item.x||0, y:item.y||0, transform:`rotate(${Number(item.rotation||0)} ${Number(item.x||0)} ${Number(item.y||0)})` });
    node.textContent = String(item.text || item.value || '');
    const size = Number(item.size || item.height || 1.0);
    if (size > 0) node.style.fontSize = `${size}px`;
  } else if (type === 'rect' || type === 'fill') {
    node = rectEl('board-silk-fill', item.x||0, item.y||0, item.w||item.width||1, item.h||item.height||1, item.rx||0);
    if (item.rotation) node.setAttribute('transform', `rotate(${Number(item.rotation||0)} ${Number(item.x||0)} ${Number(item.y||0)})`);
  } else {
    node = el('g');
  }
  const width = Number(item.width || item.strokeWidth || 0);
  if (width > 0 && node.style) node.style.strokeWidth = Math.max(width, 0.9);
  return node;
}

function drawBoardOverlay(layer, offsetX = 0, offsetY = 0, mirrored = false) {
  const key = String(layer).toLowerCase();
  const items = PROJECT.board?.overlays?.[key] || [];
  if (!items.length) return;
  const b = PROJECT.board;
  const g = mirrored
    ? el('g', { transform: `translate(${offsetX + b.width} ${offsetY}) scale(-1 1)` })
    : el('g', { transform: `translate(${offsetX} ${offsetY})` });
  items.forEach(item => g.appendChild(drawBoardPrimitive(item)));
  boardLayer.appendChild(g);
}


function localFootprintBounds(c) {
  const pads = Array.isArray(c.pads) ? c.pads : [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  pads.forEach(p => {
    const x = Number(p.x || 0), y = Number(p.y || 0);
    const w = Math.max(Number(p.w || p.width || 0.6), 0.1);
    const h = Math.max(Number(p.h || p.height || 0.6), 0.1);
    minX = Math.min(minX, x - w/2); maxX = Math.max(maxX, x + w/2);
    minY = Math.min(minY, y - h/2); maxY = Math.max(maxY, y + h/2);
  });
  if (!pads.length || !Number.isFinite(minX)) {
    const fp = String(c.footprint || '').toUpperCase();
    if (fp.includes('1206')) return { minX:-2.8, maxX:2.8, minY:-1.4, maxY:1.4 };
    if (fp.includes('0805')) return { minX:-2.2, maxX:2.2, minY:-1.1, maxY:1.1 };
    return { minX:-1.7, maxX:1.7, minY:-.9, maxY:.9 };
  }
  return { minX, minY, maxX, maxY };
}

function labelPosition(c) {
  const b = localFootprintBounds(c);
  const h = b.maxY - b.minY;
  const rot = ((Number(c.rot || 0) % 360) + 360) % 360;
  if ((rot > 45 && rot < 135) || (rot > 225 && rot < 315)) {
    return { x: c.x + h/2 + 1.6, y: c.y };
  }
  return { x: c.x, y: c.y - h/2 - 1.25 };
}

function makeHitBox(c) {
  const b = localFootprintBounds(c);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const pad = Math.max(0.12, Math.min(0.35, Math.max(w, h) * 0.07));
  return rectEl('hitbox', b.minX - pad, b.minY - pad, w + pad * 2, h + pad * 2, 0.08);
}

function sideOffsetForLayer(layer) {
  return currentLayer === 'Both' && layer === 'Bottom'
    ? { x: PROJECT.board.width + BOTH_GAP, y: 0 }
    : { x: 0, y: 0 };
}
function componentOffsetX(c) { return sideOffsetForLayer(c.layer).x; }
function componentOffsetY(c) { return sideOffsetForLayer(c.layer).y; }
function visibleComponents() { return currentLayer === 'Both' ? PROJECT.components : PROJECT.components.filter(c => c.layer === currentLayer); }

function isBottomMirrored(c) { return c.layer === 'Bottom'; }
function displayX(c, x) { return componentOffsetX(c) + (isBottomMirrored(c) ? PROJECT.board.width - x : x); }
function displayY(c, y) { return componentOffsetY(c) + y; }

function padOnlyOffsetForLayer(layer) {
  return sideOffsetForLayer(layer);
}

function drawThroughPadsOnlyFor(c, layer) {
  if (!hasThroughHolePads(c)) return;
  const off = padOnlyOffsetForLayer(layer);
  const g = el('g', { class: 'component tht-only' });
  if (layer === 'Bottom') {
    g.setAttribute('transform', `translate(${off.x + PROJECT.board.width - c.x} ${off.y + c.y}) scale(-1 1) rotate(${c.rot})`);
  } else {
    g.setAttribute('transform', `translate(${off.x + c.x} ${off.y + c.y}) rotate(${c.rot})`);
  }
  g.appendChild(makeThroughHolePadsOnly(c));
  componentsLayer.appendChild(g);
}

function drawComponentDesignator(c) {
  const d = c.designator;
  if (!d || d.visible === false || !String(d.text || c.ref || '').trim()) return;

  const ox = componentOffsetX(c);
  const oy = componentOffsetY(c);
  const bottom = isBottomMirrored(c);
  const x = ox + (bottom ? PROJECT.board.width - Number(d.x || 0) : Number(d.x || 0));
  const y = oy + Number(d.y || 0);
  // Altium Bottom designators normally have MirrorFlag set. The board view is
  // already mirrored spatially, so glyphs must stay readable; only angle changes sign.
  const rotation = bottom ? -Number(d.rotation || 0) : Number(d.rotation || 0);
  const key = getGroupKey(c);
  const node = el('text', {
    class: `silk-text silk-designator component-designator ${isComponentDisabled(c) ? 'assembly-disabled' : ''} ${(!isComponentDisabled(c) && selectedKey === key) ? 'selected' : ''}`,
    x, y,
    'data-ref': c.ref,
    'data-key': key,
    transform: `rotate(${rotation} ${x} ${y})`
  });
  node.textContent = String(d.text || c.ref || '');
  const size = Number(d.size || 1);
  if (size > 0) node.style.fontSize = `${Math.max(size, 0.65)}px`;
  if (d.strokeWidth) node.style.strokeWidth = Math.max(Number(d.strokeWidth), 0.03);
  componentsLayer.appendChild(node);
}

function drawFullComponent(c) {
    const key = getGroupKey(c);
    const g = el('g', { class: `component ${isComponentDisabled(c) ? 'assembly-disabled' : ''} ${(!isComponentDisabled(c) && selectedKey === key) ? 'selected' : ''}` });
    g.dataset.ref = c.ref;
    g.dataset.key = key;
    const ox = componentOffsetX(c);
    const oy = componentOffsetY(c);

    if (isBottomMirrored(c)) {
      g.setAttribute('transform', `translate(${ox + PROJECT.board.width - c.x} ${oy + c.y}) scale(-1 1) rotate(${c.rot})`);
    } else {
      g.setAttribute('transform', `translate(${ox + c.x} ${oy + c.y}) rotate(${c.rot})`);
    }

    g.appendChild(makeHitBox(c));
    g.appendChild(makeFootprint(c));
    componentsLayer.appendChild(g);
    drawComponentDesignator(c);
}

function drawComponents() {
  clear(componentsLayer);

  // Сквозные pads показываем на обоих слоях. Если компонент физически на Top,
  // на Bottom будет отрисован только его THT-pad без silk/body/designator.
  if (currentLayer === 'Top') {
    PROJECT.components.filter(c => c.layer !== 'Top').forEach(c => drawThroughPadsOnlyFor(c, 'Top'));
  } else if (currentLayer === 'Bottom') {
    PROJECT.components.filter(c => c.layer !== 'Bottom').forEach(c => drawThroughPadsOnlyFor(c, 'Bottom'));
  } else if (currentLayer === 'Both') {
    PROJECT.components.filter(c => c.layer !== 'Top').forEach(c => drawThroughPadsOnlyFor(c, 'Top'));
    PROJECT.components.filter(c => c.layer !== 'Bottom').forEach(c => drawThroughPadsOnlyFor(c, 'Bottom'));
  }

  visibleComponents().forEach(c => {
    drawFullComponent(c);
  });
}

function renderBoard() {
  clear(boardLayer); clear(componentsLayer);
  if (currentLayer === 'Both') {
    drawBoard(0, 0, 'TOP', false);
    drawBoardOverlay('Top', 0, 0, false);
    drawBoard(PROJECT.board.width + BOTH_GAP, 0, 'BOT', true);
    drawBoardOverlay('Bottom', PROJECT.board.width + BOTH_GAP, 0, true);
  } else {
    const mirrored = currentLayer === 'Bottom';
    drawBoard(0, 0, currentLayer === 'Bottom' ? 'BOT' : 'TOP', mirrored);
    drawBoardOverlay(currentLayer, 0, 0, mirrored);
  }
  drawComponents(); applyView();
}

function boardBounds() {
  const w = currentLayer === 'Both'
    ? PROJECT.board.width * 2 + BOTH_GAP
    : PROJECT.board.width;
  return { x:0, y:-4, width:w, height:PROJECT.board.height + 4 };
}

function fitView() {
  const wrap = document.getElementById('canvasWrap');
  const b = boardBounds();
  const s = Math.min((wrap.clientWidth - 70) / b.width, (wrap.clientHeight - 70) / b.height);
  view.scale = Math.max(2, Math.min(80, s));
  view.x = (wrap.clientWidth - b.width * view.scale) / 2;
  view.y = (wrap.clientHeight - b.height * view.scale) / 2 + 12;
  applyView();
}

function zoomAt(clientX, clientY, factor) {
  const rect = svg.getBoundingClientRect();
  const sx = clientX - rect.left;
  const sy = clientY - rect.top;
  const bx = (sx - view.x) / view.scale;
  const by = (sy - view.y) / view.scale;
  const newScale = Math.max(2, Math.min(100, view.scale * factor));
  view.x = sx - bx * newScale;
  view.y = sy - by * newScale;
  view.scale = newScale;
  applyView();
}

function centerOnKey(key) {
  const comps = visibleComponents().filter(x => getGroupKey(x) === key && !isComponentDisabled(x));
  if (!comps.length) return;
  const wrap = document.getElementById('canvasWrap');
  const cx = comps.reduce((a,c)=>a+displayX(c, c.x),0)/comps.length;
  const cy = comps.reduce((a,c)=>a+displayY(c, c.y),0)/comps.length;
  view.scale = Math.max(view.scale, 22);
  view.x = wrap.clientWidth / 2 - cx * view.scale;
  view.y = wrap.clientHeight / 2 - cy * view.scale;
  applyView();
}

const activePointers = new Map();
let dragging = false;
let gestureMoved = false;
let multiPointerGesture = false;
let pinchLastDistance = 0;
let pinchLastMid = null;
let lastTapTime = 0;
let lastTapPoint = null;

const POINTER_DRAG_THRESHOLD_PX = 5;

function pointerDistance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function pointerMidpoint(a, b) {
  return { x:(a.x + b.x) / 2, y:(a.y + b.y) / 2 };
}

function componentNodeFromTarget(target) {
  if (!target || !target.closest) return null;
  return target.closest('.component[data-key], .component-designator[data-key]');
}

function componentKeyFromTarget(target) {
  const node = componentNodeFromTarget(target);
  return node ? node.dataset.key : null;
}

function componentRefFromTarget(target) {
  const node = componentNodeFromTarget(target);
  return node ? node.dataset.ref : null;
}

function beginPinchIfNeeded() {
  if (activePointers.size < 2) return;
  const pts = [...activePointers.values()].slice(0, 2);
  pinchLastDistance = Math.max(1, pointerDistance(pts[0], pts[1]));
  pinchLastMid = pointerMidpoint(pts[0], pts[1]);
}

svg.addEventListener('wheel', e => {
  e.preventDefault();
  zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 0.88);
}, { passive:false });

svg.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;

  // Remember the ORIGINAL hit target before pointer capture retargets later
  // events to the SVG. This makes component selection identical on mouse,
  // stylus and touch browsers.
  activePointers.set(e.pointerId, {
    x:e.clientX,
    y:e.clientY,
    startX:e.clientX,
    startY:e.clientY,
    componentKey: componentKeyFromTarget(e.target),
    componentRef: componentRefFromTarget(e.target)
  });

  try { svg.setPointerCapture(e.pointerId); } catch (_) {}

  if (activePointers.size === 1) {
    gestureMoved = false;
    multiPointerGesture = false;
    pinchLastDistance = 0;
    pinchLastMid = null;
  } else if (activePointers.size === 2) {
    multiPointerGesture = true;
    gestureMoved = true;
    beginPinchIfNeeded();
  }

  dragging = true;
  svg.classList.add('dragging');
});

svg.addEventListener('pointermove', e => {
  const state = activePointers.get(e.pointerId);
  if (!state) return;

  const prevX = state.x;
  const prevY = state.y;
  state.x = e.clientX;
  state.y = e.clientY;

  if (activePointers.size >= 2) {
    const pts = [...activePointers.values()].slice(0, 2);
    const dist = Math.max(1, pointerDistance(pts[0], pts[1]));
    const mid = pointerMidpoint(pts[0], pts[1]);

    if (pinchLastMid) {
      view.x += mid.x - pinchLastMid.x;
      view.y += mid.y - pinchLastMid.y;
    }

    if (pinchLastDistance > 0) {
      const factor = Math.max(0.75, Math.min(1.33, dist / pinchLastDistance));
      if (Math.abs(factor - 1) > 0.002) zoomAt(mid.x, mid.y, factor);
      else applyView();
    }

    pinchLastDistance = dist;
    pinchLastMid = mid;
    multiPointerGesture = true;
    gestureMoved = true;
    return;
  }

  const totalMove = Math.hypot(e.clientX - state.startX, e.clientY - state.startY);
  if (!gestureMoved && totalMove < POINTER_DRAG_THRESHOLD_PX) return;

  gestureMoved = true;
  view.x += e.clientX - prevX;
  view.y += e.clientY - prevY;
  applyView();
});

function finishPointer(e) {
  const state = activePointers.get(e.pointerId);
  if (!state) return;

  const pointerCountBeforeRelease = activePointers.size;
  const totalMove = Math.hypot(e.clientX - state.startX, e.clientY - state.startY);
  const isTap = pointerCountBeforeRelease === 1 &&
                !multiPointerGesture &&
                !gestureMoved &&
                totalMove < POINTER_DRAG_THRESHOLD_PX;

  activePointers.delete(e.pointerId);
  try { svg.releasePointerCapture(e.pointerId); } catch (_) {}

  if (activePointers.size >= 2) {
    beginPinchIfNeeded();
  } else if (activePointers.size === 1) {
    // A finger remains after pinch: do not reinterpret it as a tap.
    pinchLastDistance = 0;
    pinchLastMid = null;
    multiPointerGesture = true;
    gestureMoved = true;
  } else {
    dragging = false;
    svg.classList.remove('dragging');

    if (isTap) {
      if (state.componentRef && typeof handleBoardComponentTap === 'function') {
        handleBoardComponentTap(state.componentRef, state.componentKey);
      } else if (state.componentKey) {
        selectKey(state.componentKey);
      } else {
        clearSelection();
      }

      // Unified double-tap/double-click zoom based on pointerup. Keeping this
      // here avoids relying on browser-specific synthesized click behavior.
      const now = Date.now();
      const point = {x:e.clientX, y:e.clientY};
      const closeEnough = lastTapPoint &&
        Math.hypot(point.x-lastTapPoint.x, point.y-lastTapPoint.y) < 28;
      if (now - lastTapTime < 320 && closeEnough) {
        zoomAt(point.x, point.y, 1.8);
        lastTapTime = 0;
        lastTapPoint = null;
      } else {
        lastTapTime = now;
        lastTapPoint = point;
      }
    }

    gestureMoved = false;
    multiPointerGesture = false;
    pinchLastDistance = 0;
    pinchLastMid = null;
  }
}

svg.addEventListener('pointerup', finishPointer);
svg.addEventListener('pointercancel', e => {
  activePointers.delete(e.pointerId);
  if (activePointers.size === 0) {
    dragging = false;
    gestureMoved = false;
    multiPointerGesture = false;
    pinchLastDistance = 0;
    pinchLastMid = null;
    svg.classList.remove('dragging');
  }
});

// Native click/dblclick are deliberately not used for selection. Pointer
// events above are the single source of truth for mouse + touch + pen.
let resizeFitTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(resizeFitTimer);
  resizeFitTimer = setTimeout(() => {
    if (typeof isMobileLayout === 'function' && isMobileLayout() &&
        document.body.classList.contains('mobile-view-bom')) return;
    fitView();
  }, 100);
});
