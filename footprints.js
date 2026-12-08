const SVG_NS = 'http://www.w3.org/2000/svg';

function el(name, attrs = {}) {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function rectEl(cls, x, y, w, h, rx = 0) {
  const r = el('rect', { class: cls, x, y, width: w, height: h });
  if (rx) r.setAttribute('rx', rx);
  return r;
}

function circleEl(cls, cx, cy, r) { return el('circle', { class: cls, cx, cy, r }); }

const Footprints = {
  '0402': () => chip2(-1.05, -0.50, 0.55, 1.0, 0.6, 0.36),
  '0603': () => chip2(-1.55, -0.75, 0.85, 1.5, 0.95, 0.55),
  '0805': () => chip2(-2.00, -1.00, 1.05, 2.0, 1.25, 0.75),
  '1206': () => chip2(-2.70, -1.25, 1.25, 2.5, 1.65, 0.95),
  'SOIC8': () => soic(8),
  'SOIC14': () => soic(14),
  'SOT23': () => sot23(),
  'CONN4': () => connector(4),
};

function chip2(padX, padY, padW, padH, bodyW2, bodyH2) {
  const g = el('g');
  g.appendChild(rectEl('pad', padX, padY, padW, padH, .08));
  g.appendChild(rectEl('pad', -padX - padW, padY, padW, padH, .08));
  g.appendChild(rectEl('body', -bodyW2, -bodyH2, bodyW2 * 2, bodyH2 * 2, .08));
  return g;
}

function soic(pins) {
  const g = el('g');
  const perSide = pins / 2;
  const pitch = 1.27;
  const bodyH = (perSide - 1) * pitch + 2.0;
  for (let i=0; i<perSide; i++) {
    const y = -((perSide - 1) * pitch) / 2 + i * pitch;
    g.appendChild(rectEl('pad', -3.3, y-.35, 1.1, .7, .05));
    g.appendChild(rectEl('pad',  2.2, y-.35, 1.1, .7, .05));
  }
  g.appendChild(rectEl('body', -2.2, -bodyH/2, 4.4, bodyH, .12));
  return g;
}

function sot23() {
  const g = el('g');
  g.appendChild(rectEl('pad', -1.45, -1.25, .9, .7, .05));
  g.appendChild(rectEl('pad', .55, -1.25, .9, .7, .05));
  g.appendChild(rectEl('pad', -.45, .55, .9, .7, .05));
  g.appendChild(rectEl('body', -1.2, -0.8, 2.4, 1.6, .10));
  return g;
}

function connector(pins) {
  const g = el('g');
  const pitch = 2.0;
  const start = -((pins - 1) * pitch) / 2;
  for (let i=0; i<pins; i++) g.appendChild(rectEl('pad', start + i*pitch - .55, -0.75, 1.1, 1.5, .08));
  g.appendChild(rectEl('body', start - 1.0, -1.7, (pins - 1) * pitch + 2.0, 3.4, .1));
  return g;
}


function inferPadShape(p, w, h) {
  const shapeKind = String(p.shapeKind || p.kind || p.padKind || '').toLowerCase();
  const shape = String(p.shape || p.padShape || '').toLowerCase();
  const crPct = Number(p.crPct ?? p.cornerRadiusPct ?? p.roundness ?? NaN);
  const hole = Number(p.hole || p.holeSize || 0);
  const nearCircle = Math.abs(w - h) <= Math.max(0.04, Math.max(w, h) * 0.08);

  if (shapeKind) return shapeKind;
  if (shape.includes('circle') || shape.includes('round')) return nearCircle ? 'circle' : 'oval';
  if (shape.includes('oval') || shape.includes('obround')) return 'oval';
  if (shape.includes('rounded')) return 'roundedRect';

  // Для сквозных контактных площадок квадратный вид почти всегда хуже читается.
  // Если в JSON не пришла явная форма, показываем PTH как круг/овал.
  if (hole > 0.02) return nearCircle ? 'circle' : 'oval';

  if (Number.isFinite(crPct)) {
    if (crPct >= 90) return nearCircle ? 'circle' : 'oval';
    if (crPct > 0) return 'roundedRect';
  }
  return 'rect';
}

function drawPad(p) {
  const w = Math.max(Number(p.w || p.width || 0.6), 0.1);
  const h = Math.max(Number(p.h || p.height || 0.6), 0.1);
  const x = Number(p.x || 0);
  const y = Number(p.y || 0);
  const crPct = Number(p.crPct ?? p.cornerRadiusPct ?? p.roundness ?? NaN);
  const kind = inferPadShape(p, w, h);

  let pad;
  if (kind === 'circle') {
    pad = circleEl('pad', 0, 0, Math.max(w, h) / 2);
  } else {
    let rx = 0;
    if (kind === 'oval' || kind === 'obround') rx = Math.min(w, h) / 2;
    else if (kind === 'roundedrect' || kind === 'roundedRect'.toLowerCase()) {
      rx = Number.isFinite(crPct) && crPct > 0
        ? Math.max(0, Math.min(100, crPct)) / 100 * Math.min(w, h) / 2
        : Math.min(w, h) * 0.22;
    } else if (Number.isFinite(crPct) && crPct > 0) {
      rx = Math.max(0, Math.min(100, crPct)) / 100 * Math.min(w, h) / 2;
    }
    pad = rectEl('pad', -w/2, -h/2, w, h, rx);
  }

  const g = el('g', { transform: `translate(${x} ${y}) rotate(${Number(p.rotation || 0)})` });
  g.appendChild(pad);

  const hole = Number(p.hole || p.holeSize || 0);
  if (hole > 0.02) {
    g.appendChild(circleEl('pad-hole', 0, 0, hole / 2));
    g.appendChild(circleEl('tht-marker', 0, 0, Math.max(0.09, Math.min(hole / 2 + 0.07, Math.min(w, h) * 0.24))));
  }
  return g;
}

function makeThroughHolePadsOnly(component) {
  const g = el('g');
  (component.pads || []).filter(p => Number(p.hole || p.holeSize || 0) > 0.02 || p.isThroughHole).forEach(p => g.appendChild(drawPad(p)));
  return g;
}

function hasThroughHolePads(component) {
  return Array.isArray(component.pads) && component.pads.some(p => Number(p.hole || p.holeSize || 0) > 0.02 || p.isThroughHole);
}

function pointsAttr(points) {
  return (points || []).map(p => `${Number(p.x || 0)},${Number(p.y || 0)}`).join(' ');
}

function drawPrimitive(item, cls = 'graphic') {
  const type = String(item.type || 'rect').toLowerCase();
  let node;
  if (type === 'circle') {
    node = circleEl(cls, item.x || item.cx || 0, item.y || item.cy || 0, item.r || item.radius || 0.5);
  } else if (type === 'line' || type === 'track') {
    node = el('line', { class: cls, x1:item.x1||0, y1:item.y1||0, x2:item.x2||0, y2:item.y2||0 });
  } else if (type === 'arc') {
    const cx = Number(item.cx || 0), cy = Number(item.cy || 0), r = Number(item.r || item.radius || 0);

    // Altium can draw a polarity/orientation dot as an almost zero-length Arc
    // whose visible diameter comes from LineWidth + round caps. The exporter
    // explicitly classifies that primitive; do not infer it here from Ref/value.
    if (cls === 'silk' &&
        item.markerRole === 'orientationDot' &&
        item.markerRender === 'strokeDot') {
      const dotRadius = Math.max(0, Number(item.dotRadius || 0));
      node = circleEl('silk silk-library-dot', cx, cy, dotRadius);
      return node;
    }

    const a1 = Number(item.a1 ?? item.start ?? 0), a2 = Number(item.a2 ?? item.end ?? 0);
    const rawDelta = Math.abs(a2 - a1);
    const normalizedDelta = rawDelta % 360;
    const isFullCircle =
      item.fullCircle === true ||
      rawDelta >= 359.9 ||
      (rawDelta > 0.0001 && normalizedDelta < 0.0001);

    if (isFullCircle) {
      // SVG cannot draw a 360-degree arc with one A command because start=end.
      // A real Altium circle is Arc(StartAngle=0, EndAngle=360).
      //
      // In PCB libraries the same pin-1/polarity dot is commonly authored in
      // two different ways:
      //   1) a filled Region/Fill;
      //   2) a small 360-degree Arc.
      //
      // Region/Fill was already rendered solid, while the Arc inherited
      // `.silk { fill:none }` and therefore looked like a hollow ring.
      // Normalize ONLY small full circles from a component footprint so both
      // library constructions have the same visual result. Coordinates and
      // radius stay exactly as exported from Altium.
      // Only the exporter may classify a real footprint orientation/polarity
      // marker. Do not infer it here from size alone: that was the source of
      // extra balls from Mechanical/service circles.
      const isLibraryDot = cls === 'silk' && item.markerRole === 'orientationDot';
      node = circleEl(isLibraryDot ? `${cls} silk-library-dot` : cls, cx, cy, r);
    } else {
      const p1 = polarToLocal(cx, cy, r, a1);
      const p2 = polarToLocal(cx, cy, r, a2);
      const delta = normalizedDelta;
      const largeArc = delta > 180 ? 1 : 0;
      const sweep = a2 >= a1 ? 1 : 0;
      node = el('path', { class: cls, d:`M ${p1.x} ${p1.y} A ${r} ${r} 0 ${largeArc} ${sweep} ${p2.x} ${p2.y}` });
    }
  } else if (type === 'polyline') {
    node = el('polyline', { class: cls, points: pointsAttr(item.points) });
  } else if (type === 'polygon' || type === 'region') {
    node = el('polygon', { class: cls + (cls === 'silk' ? ' silk-fill' : ''), points: pointsAttr(item.points) });
  } else if (type === 'text' || type === 'string') {
    const x = Number(item.x || 0);
    const y = Number(item.y || 0);
    const rotation = Number(item.rotation || 0);
    const classes = cls === 'silk'
      ? `silk-text${item.role === 'designator' ? ' silk-designator' : ''}`
      : cls;
    node = el('text', { class: classes, x, y, transform:`rotate(${rotation} ${x} ${y})` });
    node.textContent = String(item.text || item.value || '');
    const size = Number(item.size || item.height || 1.0);
    if (size > 0) node.style.fontSize = `${Math.max(size, 0.65)}px`;
    if (item.strokeWidth) node.style.strokeWidth = Math.max(Number(item.strokeWidth), 0.03);
  } else if (type === 'rect' || type === 'fill') {
    const w = Number(item.w || item.width || 1);
    const h = Number(item.h || item.height || 1);
    const hasCenter = Number.isFinite(Number(item.cx)) && Number.isFinite(Number(item.cy));
    const cx = hasCenter ? Number(item.cx) : Number(item.x || 0);
    const cy = hasCenter ? Number(item.cy) : Number(item.y || 0);
    const x = hasCenter ? cx - w/2 : cx;
    const y = hasCenter ? cy - h/2 : cy;
    node = rectEl(cls + (type === 'fill' && cls === 'silk' ? ' silk-fill' : ''), x, y, w, h, item.rx||0.05);
    if (item.rotation) node.setAttribute('transform', `rotate(${Number(item.rotation||0)} ${hasCenter ? cx : x} ${hasCenter ? cy : y})`);
  } else {
    node = el('g');
  }
  const width = Number(item.width || item.strokeWidth || 0);
  if (cls === 'silk') {
    node.style.strokeWidth = Math.max(width, 0.9);
  } else if (width > 0 && (cls === 'graphic' || cls === 'body')) {
    node.style.strokeWidth = width;
  }
  return node;
}

function polarToLocal(cx, cy, r, angleDeg) {
  const a = angleDeg * Math.PI / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function getPadBounds(p) {
  const w = Math.max(Number(p.w || p.width || 0.6), 0.1);
  const h = Math.max(Number(p.h || p.height || 0.6), 0.1);
  const x = Number(p.x || 0);
  const y = Number(p.y || 0);
  return { x, y, w, h, minX:x-w/2, maxX:x+w/2, minY:y-h/2, maxY:y+h/2 };
}

function unionBounds(items) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  items.forEach(b => {
    minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY);
    maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
  });
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY, w:maxX-minX, h:maxY-minY };
}

function makeAutoSilkFromPads(padBounds) {
  const b = unionBounds(padBounds);
  if (!b) return null;
  // Silk — это именно сборочный контур вокруг посадочного места.
  // Делаем его компактным: только вокруг pads + небольшой зазор, без огромных body.
  const gap = 0.28;
  return rectEl('silk auto-silk', b.minX-gap, b.minY-gap, b.w+gap*2, b.h+gap*2, 0.08);
}

function footprintFromGeometry(component) {
  const g = el('g');
  const pads = component.pads || [];
  const bodies = component.body || [];
  const graphics = component.graphics || [];
  const silk = component.silk || component.silks || component.overlay || [];
  const silkGeometry = silk.filter(gr => !(String(gr.type || '').toLowerCase() === 'text' && gr.role === 'designator'));
  const padBounds = [];

  pads.forEach(p => {
    padBounds.push(getPadBounds(p));
    g.appendChild(drawPad(p));
  });

  // Body/graphics оставляем тонкими и спокойными. Яркий монтажный контур — это silk.
  bodies.forEach(b => g.appendChild(drawPrimitive(b, 'body')));
  graphics.forEach(gr => g.appendChild(drawPrimitive(gr, 'graphic')));

  if (showSilk) {
    if (silkGeometry.length) {
      silkGeometry.forEach(gr => g.appendChild(drawPrimitive(gr, 'silk')));
    } else {
      const autoSilk = makeAutoSilkFromPads(padBounds);
      if (autoSilk) g.appendChild(autoSilk);
    }
  }

  if (pads.length && !bodies.length && !graphics.length && !showSilk) {
    // Когда silk выключен, всё равно оставляем очень тонкий неяркий body,
    // чтобы компонент не был только набором площадок.
    const b = unionBounds(padBounds);
    if (b) {
      const inset = 0.05;
      g.appendChild(rectEl('body auto-body', b.minX - inset, b.minY - inset, b.w + inset*2, b.h + inset*2, .06));
    }
  }

  return g;
}

function normalizeFootprintName(name) {
  const n = String(name || '').toUpperCase().replace(/[ _-]/g, '');
  if (n.includes('0402') || n.includes('1005')) return '0402';
  if (n.includes('0603') || n.includes('1608')) return '0603';
  if (n.includes('0805') || n.includes('2012')) return '0805';
  if (n.includes('1206') || n.includes('3216')) return '1206';
  if (n.includes('SOT23')) return 'SOT23';
  if (n.includes('SOIC14')) return 'SOIC14';
  if (n.includes('SOIC8')) return 'SOIC8';
  if (n.includes('CONN4') || n.includes('HDR4')) return 'CONN4';
  return name;
}

function makeFootprint(input) {
  const component = typeof input === 'object' ? input : { footprint: input };
  if ((Array.isArray(component.pads) && component.pads.length) ||
      (Array.isArray(component.body) && component.body.length) ||
      (Array.isArray(component.graphics) && component.graphics.length) ||
      (Array.isArray(component.silk) && component.silk.length) ||
      (Array.isArray(component.overlay) && component.overlay.length)) {
    return footprintFromGeometry(component);
  }
  const key = normalizeFootprintName(component.footprint);
  return (Footprints[key] || Footprints['0603'])();
}
