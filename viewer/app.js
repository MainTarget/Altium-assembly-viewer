const list = document.getElementById('componentList');
const search = document.getElementById('search');
const stats = document.getElementById('stats');
const progressKey = 'pcb-assembly-viewer-progress-v100-svg';

function getSafeStorage() {
  const candidates = [];
  try { candidates.push(window.localStorage); } catch (_) {}
  try { candidates.push(window.sessionStorage); } catch (_) {}

  for (const candidate of candidates) {
    try {
      const probe = '__pcb_av_storage_probe__';
      candidate.setItem(probe, '1');
      candidate.removeItem(probe);
      return candidate;
    } catch (_) {}
  }
  return null;
}

const progressStorage = getSafeStorage();

function loadProgress() {
  if (!progressStorage) return {};
  try {
    const parsed = JSON.parse(progressStorage.getItem(progressKey) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

let progress = loadProgress();

function saveProgress() {
  if (!progressStorage) return;
  try { progressStorage.setItem(progressKey, JSON.stringify(progress)); }
  catch (_) {}
}


function safeFileStem(s) {
  return String(s || 'assembly')
    .replace(/[^a-z0-9а-яё_-]+/gi, '_')
    .replace(/^_+|_+$/g, '') || 'assembly';
}

function downloadTextFile(filename, text) {
  const blob = new Blob([text], {type:'text/plain;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function exportProgressTxt() {
  const clean = {};
  PROJECT.components.forEach(c => {
    if (isComponentDisabled(c)) return;
    const p = progress[c.ref];
    if (!p || (!p.picked && !p.placed)) return;
    clean[c.ref] = {
      picked: Boolean(p.picked),
      placed: Boolean(p.placed)
    };
  });

  const payload = {
    schema: 'pcb-assembly-progress-v1',
    project: String(PROJECT.name || ''),
    rev: String(PROJECT.rev || ''),
    savedAt: new Date().toISOString(),
    progress: clean
  };

  downloadTextFile(
    `${safeFileStem(PROJECT.name)}_progress.txt`,
    JSON.stringify(payload, null, 2)
  );
}

function normalizeImportedProgress(raw) {
  const source = raw && raw.schema === 'pcb-assembly-progress-v1'
    ? raw.progress
    : raw;

  if (!source || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('В файле нет корректного объекта progress.');
  }

  const known = new Set(PROJECT.components.map(c => String(c.ref)));
  const next = {};
  let count = 0;

  Object.entries(source).forEach(([ref, state]) => {
    if (!known.has(String(ref)) || !state || typeof state !== 'object') return;
    const c = findComponentByRef(ref);
    if (!c || isComponentDisabled(c)) return;

    const picked = Boolean(state.picked);
    const placed = Boolean(state.placed);
    if (!picked && !placed) return;

    next[String(ref)] = { picked, placed };
    count++;
  });

  return { progress: next, count };
}

async function importProgressTxt(file) {
  const text = await file.text();
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (_) {
    throw new Error('TXT должен содержать JSON прогресса, созданный кнопкой SAVE.');
  }

  if (raw && raw.schema === 'pcb-assembly-progress-v1') {
    const projectMismatch = raw.project && String(raw.project) !== String(PROJECT.name || '');
    const revMismatch = raw.rev && String(raw.rev) !== String(PROJECT.rev || '');
    if ((projectMismatch || revMismatch) &&
        !confirm(`Файл прогресса создан для другого проекта/ревизии:\n${raw.project || '?'} / ${raw.rev || '?'}\n\nИмпортировать всё равно?`)) {
      return;
    }
  }

  const normalized = normalizeImportedProgress(raw);
  progress = normalized.progress;
  saveProgress();
  selectedKey = null;
  renderBoard();
  renderList();

  alert(`Прогресс загружен. Позиций с сохранённым состоянием: ${normalized.count}.`);
}

function initProgressIo() {
  const saveBtn = document.getElementById('saveProgressBtn');
  const loadBtn = document.getElementById('loadProgressBtn');
  const input = document.getElementById('progressFile');

  if (saveBtn) saveBtn.addEventListener('click', exportProgressTxt);
  if (loadBtn && input) loadBtn.addEventListener('click', () => {
    input.value = '';
    input.click();
  });
  if (input) input.addEventListener('change', async e => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try { await importProgressTxt(file); }
    catch (err) { alert('LOAD progress error: ' + (err?.message || err)); }
  });
}


function isMobileLayout() {
  return window.matchMedia && window.matchMedia('(max-width: 820px)').matches;
}

let mobileView = 'bom';
let masterMode = false;


const uiSettingsKey = `pcb-assembly-viewer-ui-v1:master:${String(PROJECT.name || 'project')}`;

function loadUiSettings() {
  if (!progressStorage) return { showHidden:false };
  try {
    const parsed = JSON.parse(progressStorage.getItem(uiSettingsKey) || '{}');
    return { showHidden: Boolean(parsed && parsed.showHidden) };
  } catch (_) {
    return { showHidden:false };
  }
}

let showHiddenInBom = loadUiSettings().showHidden;

function saveUiSettings() {
  if (!progressStorage) return;
  try {
    progressStorage.setItem(uiSettingsKey, JSON.stringify({ showHidden:showHiddenInBom }));
  } catch (_) {}
}

function setShowHiddenInBom(value) {
  showHiddenInBom = Boolean(value);
  const toggle = document.getElementById('showHiddenToggle');
  if (toggle) toggle.checked = showHiddenInBom;
  saveUiSettings();
  selectedKey = null;
  renderBoard();
  renderList();
}

function openSettings() {
  const modal = document.getElementById('settingsModal');
  const toggle = document.getElementById('showHiddenToggle');
  if (!modal) return;
  if (toggle) toggle.checked = showHiddenInBom;
  modal.hidden = false;
  document.body.classList.add('settings-open');
  if (toggle) requestAnimationFrame(() => toggle.focus());
}

function closeSettings() {
  const modal = document.getElementById('settingsModal');
  if (!modal || modal.hidden) return;
  modal.hidden = true;
  document.body.classList.remove('settings-open');
  const btn = document.getElementById('settingsBtn');
  if (btn) btn.focus();
}

function initSettingsUi() {
  const modal = document.getElementById('settingsModal');
  const openBtn = document.getElementById('settingsBtn');
  const closeBtn = document.getElementById('settingsCloseBtn');
  const toggle = document.getElementById('showHiddenToggle');

  if (toggle) {
    toggle.checked = showHiddenInBom;
    toggle.addEventListener('change', () => setShowHiddenInBom(toggle.checked));
  }
  if (openBtn) openBtn.addEventListener('click', openSettings);
  if (closeBtn) closeBtn.addEventListener('click', closeSettings);
  document.querySelectorAll('.settings-action').forEach(btn => {
    btn.addEventListener('click', () => setTimeout(closeSettings, 0));
  });
  if (modal) {
    modal.addEventListener('click', e => {
      if (e.target === modal) closeSettings();
    });
  }
}


function setMobileView(view, options = {}) {
  mobileView = view === 'pcb' ? 'pcb' : 'bom';
  const mobile = isMobileLayout();

  document.body.classList.toggle('mobile-view-bom', mobile && mobileView === 'bom');
  document.body.classList.toggle('mobile-view-pcb', mobile && mobileView === 'pcb');

  updateMobilePcbInfo();

  document.querySelectorAll('[data-mobile-view]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mobileView === mobileView);
    btn.setAttribute('aria-pressed', btn.dataset.mobileView === mobileView ? 'true' : 'false');
  });

  if (!mobile) return;

  if (mobileView === 'pcb') {
    requestAnimationFrame(() => {
      renderBoard();
      if (options.centerSelected && selectedKey) centerOnKey(selectedKey);
      else if (options.fit !== false) fitView();
    });
  } else if (selectedKey) {
    scrollSelectedRowIntoView();
  }
}

function initMobileUi() {
  document.querySelectorAll('[data-mobile-view]').forEach(btn => {
    btn.addEventListener('click', () => setMobileView(btn.dataset.mobileView));
  });

  const mq = window.matchMedia ? window.matchMedia('(max-width: 820px)') : null;
  const sync = () => {
    if (mq && mq.matches) setMobileView(mobileView, { fit: mobileView === 'pcb' });
    else {
      document.body.classList.remove('mobile-view-bom', 'mobile-view-pcb');
      requestAnimationFrame(fitView);
    }
  };

  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', sync);
    else if (mq.addListener) mq.addListener(sync);
  }
  sync();
}


function selectedMobileGroup() {
  if (!selectedKey) return null;
  return groupVisibleComponents().find(g => g.key === selectedKey) || null;
}

function updateMobilePcbInfo() {
  const box = document.getElementById('mobilePcbInfo');
  const valueEl = document.getElementById('mobilePcbInfoValue');
  const pickedEl = document.getElementById('mobilePickedCheck');
  const placedEl = document.getElementById('mobilePlacedCheck');
  if (!box || !valueEl || !pickedEl || !placedEl) return;

  const group = selectedMobileGroup();
  const active = group ? group.components.filter(c => !isComponentDisabled(c)) : [];

  if (!group || !active.length) {
    box.classList.remove('has-selection');
    valueEl.textContent = '';
    pickedEl.checked = false;
    pickedEl.indeterminate = false;
    placedEl.checked = false;
    placedEl.indeterminate = false;
    pickedEl.disabled = true;
    placedEl.disabled = true;
    return;
  }

  valueEl.textContent = repairMojibake(group.value || '');

  const picked = groupState(group, 'picked');
  const placed = groupState(group, 'placed');

  pickedEl.checked = picked.checked;
  pickedEl.indeterminate = picked.indeterminate;
  placedEl.checked = placed.checked;
  placedEl.indeterminate = placed.indeterminate;
  pickedEl.disabled = false;
  placedEl.disabled = false;

  box.classList.add('has-selection');
}

function initMobileProgressCard() {
  const pickedEl = document.getElementById('mobilePickedCheck');
  const placedEl = document.getElementById('mobilePlacedCheck');
  if (!pickedEl || !placedEl) return;

  pickedEl.addEventListener('change', e => {
    e.stopPropagation();
    const group = selectedMobileGroup();
    if (!group) return;
    setGroupProgress(group, 'picked', pickedEl.checked);
    renderList();
    renderBoard();
    updateMobilePcbInfo();
  });

  placedEl.addEventListener('change', e => {
    e.stopPropagation();
    const group = selectedMobileGroup();
    if (!group) return;
    setGroupProgress(group, 'placed', placedEl.checked);
    renderList();
    renderBoard();
    updateMobilePcbInfo();
  });
}

function decodeWin1251Mojibake(str) {
  // Altium/DelphiScript иногда сохраняет русские строки как байты Windows-1251,
  // которые браузер читает как Latin-1/ANSI: "êÎì" вместо "кОм".
  // Пытаемся восстановить такие строки на стороне Viewer.
  const s = String(str ?? '');
  if (!/[\u00C0-\u00FF]/.test(s)) return s;
  try {
    const bytes = new Uint8Array([...s].map(ch => {
      const c = ch.charCodeAt(0);
      return c <= 255 ? c : 63;
    }));
    const decoded = new TextDecoder('windows-1251').decode(bytes);
    const score = (decoded.match(/[А-Яа-яЁё]/g) || []).length;
    if (score > 0) return decoded;
  } catch (e) {}
  return s;
}

function parseResistorFromMpn(s) {
  const text = String(s ?? '');
  const m = text.match(/\b(RC\d{4})([FGJK])R?-07([0-9RKM]+)L?\b/i);
  if (!m) return '';
  const tolMap = { F:'±1%', G:'±2%', J:'±5%', K:'±10%' };
  const code = m[3].toUpperCase();
  let value = '';
  if (code.includes('R')) value = code.replace('R', ',') + ' Ом';
  else if (code.endsWith('K')) value = code.slice(0, -1).replace('.', ',') + ' кОм';
  else if (code.endsWith('M')) value = code.slice(0, -1).replace('.', ',') + ' МОм';
  else if (/^\d{3}$/.test(code)) {
    const n = Number(code[0] + code[1]) * Math.pow(10, Number(code[2]));
    value = n >= 1_000_000 ? (n/1_000_000).toString().replace('.', ',') + ' МОм' :
            n >= 1_000 ? (n/1_000).toString().replace('.', ',') + ' кОм' : n + ' Ом';
  }
  return value ? `${value} ${tolMap[m[2].toUpperCase()] || ''}`.trim() : '';
}

function parseCapFromMpn(s) {
  const text = String(s ?? '');
  const m = text.match(/\b(?:CC|CL|CGA|GRM|C_)?\d{4}.*?(\d{3})\b/i);
  if (!m) return '';
  const code = m[1];
  const pf = Number(code[0] + code[1]) * Math.pow(10, Number(code[2]));
  if (!Number.isFinite(pf) || pf <= 0) return '';
  if (pf >= 1_000_000) return (pf/1_000_000).toString().replace('.', ',') + ' мкФ';
  if (pf >= 1_000) return (pf/1_000).toString().replace('.', ',') + ' нФ';
  return pf + ' пФ';
}

function repairMojibake(s) {
  let out = decodeWin1251Mojibake(String(s ?? ''));
  out = out
    .replace(/êÎì/g, 'кОм')
    .replace(/ÊÎì/g, 'кОм')
    .replace(/Îì/g, 'Ом')
    .replace(/ìêÔ/g, 'мкФ')
    .replace(/íÔ/g, 'нФ')
    .replace(/ïÔ/g, 'пФ')
    .replace(/Â/g, 'В')
    .replace(/µF/g, 'мкФ')
    .replace(/uF/g, 'мкФ')
    .replace(/kOhm/gi, 'кОм')
    .replace(/kOm/gi, 'кОм')
    .replace(/Ohm/gi, 'Ом')
    .replace(/\s+/g, ' ')
    .trim();

  // Не вставляем искусственные ???. Если старый JSON уже сохранил вопросительные знаки,
  // восстановить их во Viewer нельзя — нужно переэкспортировать новым Unicode-safe exporter.
  const broken = /�|\?\?/.test(out);
  const r = parseResistorFromMpn(out);
  if (r && (!/[Оо]м|кОм|МОм/.test(out) || broken)) {
    return `${r} (${out})`;
  }
  const c = parseCapFromMpn(out);
  if (c && broken) return `${c} (${out})`;
  return out;
}

function safeParseAssemblyJson(text) {
  try { return JSON.parse(text); }
  catch (e) {
    const fixed = text.replace(/"boardFile"\s*:\s*"([\s\S]*?)",/m, (m, path) => {
      return '"boardFile": "' + path.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '",';
    });
    return JSON.parse(fixed);
  }
}

function componentGroupKey(c) {
  return [repairMojibake(c.value).trim(), repairMojibake(c.footprint).trim()].join('|');
}

function normalizeImportedProject(raw) {
  const src = raw.components || [];
  const margin = 6;

  // v0.5.3: если экспортёр передал реальный board outline/bounds из Altium,
  // используем его как систему координат. Если нет — временно строим рамку по компонентам.
  const hasRealBoard = raw.board && Number.isFinite(Number(raw.board.width)) && Number.isFinite(Number(raw.board.height));
  let boardX, boardY, boardW, boardH;

  if (hasRealBoard) {
    boardX = Number(raw.board.x || 0);
    boardY = Number(raw.board.y || 0);
    boardW = Math.max(1, Number(raw.board.width));
    boardH = Math.max(1, Number(raw.board.height));
  } else {
    const xs = [], ys = [];
    src.forEach(c => {
      const cx = Number(c.x || 0), cy = Number(c.y || 0);
      xs.push(cx); ys.push(cy);
      (c.pads || []).forEach(p => {
        xs.push(cx + Number(p.x || 0));
        ys.push(cy + Number(p.y || 0));
      });
    });
    const minX = Math.min(...xs, 0), minY = Math.min(...ys, 0);
    const maxX = Math.max(...xs, 50), maxY = Math.max(...ys, 30);
    boardX = minX - margin;
    boardY = minY - margin;
    boardW = Math.max(20, maxX - minX + margin*2);
    boardH = Math.max(20, maxY - minY + margin*2);
  }

  const boardTopY = boardY + boardH;
  const normalizePoint = (x, y) => ({ x: Number(x) - boardX, y: boardTopY - Number(y) });

  function normalizeLocalPrimitive(item) {
    const out = { ...item };
    if ('y' in out) out.y = -Number(out.y || 0);
    if ('y1' in out) out.y1 = -Number(out.y1 || 0);
    if ('y2' in out) out.y2 = -Number(out.y2 || 0);
    if ('cy' in out) out.cy = -Number(out.cy || 0);
    if ('rotation' in out) out.rotation = -Number(out.rotation || 0);
    if ('a1' in out) out.a1 = -Number(out.a1 || 0);
    if ('a2' in out) out.a2 = -Number(out.a2 || 0);
    if (Array.isArray(out.points)) out.points = out.points.map(p => ({...p, x:Number(p.x||0), y:-Number(p.y || 0)}));
    return out;
  }

  function normalizeGlobalPrimitive(item) {
    const out = { ...item };
    const type = String(out.type || '').toLowerCase();
    if (type === 'line' || type === 'track') {
      const p1 = normalizePoint(out.x1, out.y1);
      const p2 = normalizePoint(out.x2, out.y2);
      return { ...out, type:'line', x1:p1.x, y1:p1.y, x2:p2.x, y2:p2.y, width:Number(out.width || 0) };
    }
    if (type === 'arc') {
      const c0 = normalizePoint(out.cx, out.cy);
      return { ...out, type:'arc', cx:c0.x, cy:c0.y, r:Number(out.r || out.radius || 0), a1:-Number(out.a1 ?? out.start ?? 0), a2:-Number(out.a2 ?? out.end ?? 0), width:Number(out.width || 0) };
    }
    if (type === 'rect' || type === 'fill') {
      const p1 = normalizePoint(out.x || out.x1 || 0, out.y || out.y1 || 0);
      return { ...out, type:'fill', x:p1.x, y:p1.y, w:Number(out.w || out.width || 1), h:Number(out.h || out.height || 1), rotation:-Number(out.rotation||0) };
    }
    if (type === 'polygon' || type === 'region' || type === 'polyline') {
      const pts = (out.points || []).map(p => normalizePoint(p.x, p.y));
      return { ...out, type: type === 'polyline' ? 'polyline' : 'polygon', points: pts, width:Number(out.width || 0) };
    }
    if (type === 'text' || type === 'string') {
      const p0 = normalizePoint(out.x || out.xLocation || 0, out.y || out.yLocation || 0);
      return { ...out, type:'text', x:p0.x, y:p0.y, text:String(out.text || out.value || ''), rotation:-Number(out.rotation||0), size:Number(out.size || out.height || 1) };
    }
    return out;
  }

  const rawOverlays = raw.overlays || raw.overlay || raw.silk || {};
  const boardOverlays = {
    top: Array.isArray(rawOverlays.top) ? rawOverlays.top.map(normalizeGlobalPrimitive) :
         (Array.isArray(rawOverlays.Top) ? rawOverlays.Top.map(normalizeGlobalPrimitive) : []),
    bottom: Array.isArray(rawOverlays.bottom) ? rawOverlays.bottom.map(normalizeGlobalPrimitive) :
            (Array.isArray(rawOverlays.Bottom) ? rawOverlays.Bottom.map(normalizeGlobalPrimitive) : [])
  };


  const components = src.map(c => {
    const rawX = Number(c.x || 0);
    const rawY = Number(c.y || 0);
    const p0 = normalizePoint(rawX, rawY);
    const rawDesignator = c.designator && typeof c.designator === 'object' ? c.designator : null;
    let designator = undefined;
    if (rawDesignator) {
      const dp = normalizePoint(Number(rawDesignator.x ?? rawX), Number(rawDesignator.y ?? rawY));
      designator = {
        visible: rawDesignator.visible !== false,
        text: String(rawDesignator.text || c.ref || c.designator || ''),
        x: dp.x,
        y: dp.y,
        rotation: -Number(rawDesignator.rotation || 0),
        size: Number(rawDesignator.size || 1),
        strokeWidth: Number(rawDesignator.strokeWidth || 0),
        mirrored: Boolean(rawDesignator.mirrored)
      };
    }
    const rawParameters = c.parameters && typeof c.parameters === 'object' && !Array.isArray(c.parameters)
      ? Object.fromEntries(Object.entries(c.parameters).map(([k,v]) => [String(k), repairMojibake(v)]))
      : {};

    const comp = {
      ref: c.ref || c.designator || '?',
      assemblyDisabled: Boolean(c.assemblyDisabled),
      sourceUniqueId: String(c.sourceUniqueId || ''),
      comment: repairMojibake(c.comment || ''),
      parameters: rawParameters,
      value: repairMojibake(c.value || c.comment || ''),
      footprint: repairMojibake(c.footprint || c.pattern || ''),
      layer: /bottom/i.test(c.layer || '') ? 'Bottom' : 'Top',
      x: p0.x,
      y: p0.y,
      rot: -Number(c.rot ?? c.rotation ?? 0),
      designator,
      pads: Array.isArray(c.pads) ? c.pads.map(p => ({
        x: Number(p.x || 0),
        y: -Number(p.y || 0),
        w: Number(p.w || p.width || 0.6),
        h: Number(p.h || p.height || 0.6),
        rotation: -Number(p.rotation || 0),
        shape: p.shape || 'rect',
        shapeKind: p.shapeKind,
        shapeCode: p.shapeCode,
        crPct: p.crPct,
        hole: Number(p.hole || p.holeSize || 0),
        isThroughHole: Boolean(p.isThroughHole || p.padType === 'th' || Number(p.hole || p.holeSize || 0) > 0.02),
        pin: p.pin || p.name || '',
        net: repairMojibake(p.net || ''),
        padType: String(p.padType || ''),
        layers: Array.isArray(p.layers) ? p.layers.map(x => String(x)) : undefined,
        drillShape: String(p.drillShape || '')
      })) : undefined,
      body: Array.isArray(c.body) ? c.body.map(normalizeLocalPrimitive) : undefined,
      graphics: Array.isArray(c.graphics) ? c.graphics.map(normalizeLocalPrimitive) : undefined,
      silk: Array.isArray(c.silk) ? c.silk.map(normalizeLocalPrimitive) : (Array.isArray(c.silks) ? c.silks.map(normalizeLocalPrimitive) : (Array.isArray(c.overlay) ? c.overlay.map(normalizeLocalPrimitive) : undefined)),
      texts: Array.isArray(c.texts) ? c.texts : undefined
    };
    comp.groupKey = componentGroupKey(comp);
    return comp;
  });

  let outline = undefined;
  if (raw.board && Array.isArray(raw.board.outline) && raw.board.outline.length) {
    if (raw.board.outline[0] && raw.board.outline[0].type) {
      outline = raw.board.outline.map(seg => {
        if (seg.type === 'line') {
          const p1 = normalizePoint(seg.x1, seg.y1);
          const p2 = normalizePoint(seg.x2, seg.y2);
          return { type:'line', x1:p1.x, y1:p1.y, x2:p2.x, y2:p2.y };
        }
        if (seg.type === 'arc') {
          const c0 = normalizePoint(seg.cx, seg.cy);
          const p1 = normalizePoint(seg.x1, seg.y1);
          const p2 = normalizePoint(seg.x2, seg.y2);
          return {
            type:'arc', cx:c0.x, cy:c0.y, r:Number(seg.r || seg.radius || 0),
            a1:-Number(seg.a1 ?? seg.start ?? 0), a2:-Number(seg.a2 ?? seg.end ?? 0),
            x1:p1.x, y1:p1.y, x2:p2.x, y2:p2.y
          };
        }
        return seg;
      });
    } else {
      outline = raw.board.outline.map(pt => normalizePoint(pt.x, pt.y));
    }
  }

  return {
    name: raw.project || raw.name || 'Imported project',
    rev: raw.generatedAt || new Date().toLocaleString('ru-RU'),
    board: {
      width: boardW,
      height: boardH,
      outline,
      cornerRadius: Number(raw.board?.cornerRadius || raw.board?.radius || 3),
      overlays: boardOverlays
    },
    components
  };
}

async function importAssemblyJson(file) {
  const text = await file.text();
  const raw = safeParseAssemblyJson(text);
  const imported = normalizeImportedProject(raw);
  PROJECT.name = imported.name;
  PROJECT.rev = imported.rev;
  PROJECT.board = imported.board;
  PROJECT.components = imported.components;
  progress = {};
  saveProgress();
  document.getElementById('projectName').textContent = PROJECT.name;
  document.getElementById('projectName').title = PROJECT.name;
  document.getElementById('rev').textContent = `Rev: ${PROJECT.rev}`;
  document.getElementById('rev').title = `Rev: ${PROJECT.rev}`;
  currentLayer = 'Top';
  selectedKey = null;
  document.querySelectorAll('[data-layer]').forEach(b => b.classList.toggle('active', b.dataset.layer === 'Top'));
  renderBoard(); renderList(); fitView();
}

function downloadHtmlFile(filename, text) {
  const blob = new Blob([text], {type:'text/html;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

function cleanProductionBodyHtml() {
  return `
  <div class="app">
    <aside class="sidebar">
      <div class="title">PCB Assembly Viewer <span class="version">v1.1.9 Production</span></div>
      <input id="search" class="search" placeholder="Search Ref / Value / Footprint" />
      <div class="stats" id="stats"></div>
      <div class="component-table">
        <div class="table-head">
          <span class="check-col" title="Набран">Наб.</span><span class="check-col" title="Установлен">Уст.</span><span>Refs</span><span>Value</span><span>Footprint</span><span>Qty</span>
        </div>
        <div id="componentList" class="component-list"></div>
      </div>
    </aside>
    <main class="workspace">
      <header class="toolbar">
        <div class="project-block">
          <strong id="projectName">Project</strong>
          <span id="rev">Rev</span>
        </div>
        <div class="buttons">
          <button data-layer="Top" class="active">TOP</button>
          <button data-layer="Bottom">BOT</button>
          <button data-layer="Both">BOTH</button>
          <button id="fitBtn">FIT</button>
          <button id="saveProgressBtn" title="Сохранить прогресс в TXT">SAVE</button>
          <button id="loadProgressBtn" title="Загрузить прогресс из TXT">LOAD</button>
          <button id="settingsBtn" class="settings-btn" type="button" title="Настройки" aria-label="Настройки">⚙</button>
          <input id="progressFile" type="file" accept=".txt,text/plain,application/json" hidden>
        </div>
      </header>
      <section class="canvas-wrap" id="canvasWrap">
        <svg id="boardSvg" xmlns="http://www.w3.org/2000/svg">
          <g id="viewport">
            <g id="boardLayer"></g>
            <g id="componentsLayer"></g>
          </g>
        </svg>
      </section>
    </main>
  </div>

  <div id="settingsModal" class="settings-modal" hidden>
    <div class="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settingsTitle">
      <div class="settings-header">
        <strong id="settingsTitle">Настройки</strong>
        <button id="settingsCloseBtn" class="settings-close" type="button" aria-label="Закрыть">×</button>
      </div>
      <label class="settings-option">
        <input id="showHiddenToggle" type="checkbox" />
        <span>Отображать скрытые</span>
      </label>
      <div class="settings-note">
        На плате скрытые элементы всегда остаются видимыми серым цветом.
        Эта настройка управляет только их отображением в таблице.
      </div>
    </div>
  </div>
  <div id="mobilePcbInfo" class="mobile-pcb-info" aria-live="polite">
    <div class="mobile-pcb-info-value-row">
      <span class="mobile-pcb-info-label">Value</span>
      <strong id="mobilePcbInfoValue" class="mobile-pcb-info-value"></strong>
    </div>
    <div class="mobile-pcb-progress">
      <label class="mobile-pcb-check">
        <input id="mobilePickedCheck" type="checkbox" />
        <span>Набран</span>
      </label>
      <label class="mobile-pcb-check">
        <input id="mobilePlacedCheck" type="checkbox" />
        <span>Установлен</span>
      </label>
    </div>
  </div>
  <nav class="mobile-nav" aria-label="Mobile view">
    <button type="button" data-mobile-view="bom" class="active">BOM</button>
    <button type="button" data-mobile-view="pcb">PCB</button>
  </nav>`;
}

function toBase64Unicode(str) {
  return btoa(unescape(encodeURIComponent(str)));
}

function fromBase64Unicode(b64) {
  return decodeURIComponent(escape(atob(b64)));
}

async function exportSelfContainedHtml() {
  try {
    const sources = window.__AV_SOURCES__ || {};
    const css = sources['style.css'] || collectCssText();
    const footprintsJs = sources['footprints.js'] || '';
    const rendererJs = sources['renderer.js'] || '';
    const productionAppJs = sources['production_app.js'] || '';

    if (!footprintsJs || !rendererJs || !productionAppJs) {
      throw new Error('Не найдены production-исходники. Откройте Viewer из полного архива.');
    }

    // The exported file contains only the already-normalized current project.
    // No demo project, JSON importer, self-exporter or __AV_SOURCES__ is embedded.
    const projectPayload = toBase64Unicode(JSON.stringify(PROJECT));
    const projectBootstrap =
      `const PROJECT=JSON.parse(decodeURIComponent(escape(atob('${projectPayload}'))));`;

    const productionRuntime = [
      projectBootstrap,
      footprintsJs,
      rendererJs,
      productionAppJs
    ].join('\n');

    const safeCss = css.replace(/<\//g, '<\\/');
    const safeRuntime = productionRuntime.replace(/<\//g, '<\\/');

    const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
<title>${escapeHtml(PROJECT.name || 'PCB Assembly Viewer')}</title>
<style>${safeCss}</style>
</head>
<body>
${cleanProductionBodyHtml()}
<script>${safeRuntime}<\/script>
</body>
</html>`;

    const cleanName = String(PROJECT.name || 'assembly')
      .replace(/[^a-z0-9а-яё_-]+/gi, '_')
      .replace(/^_+|_+$/g, '') || 'assembly';

    downloadHtmlFile(`${cleanName}_assembly.html`, html);
  } catch (e) {
    alert('EXPORT error: ' + (e && e.message ? e.message : e));
  }
}

function collectCssText() {
  let out = '';
  for (const sheet of document.styleSheets) {
    try { for (const rule of sheet.cssRules) out += rule.cssText + '\n'; }
    catch (e) {}
  }
  return out;
}


function findComponentByRef(ref) {
  return PROJECT.components.find(c => String(c.ref) === String(ref)) || null;
}

function toggleComponentDisabled(ref) {
  const c = findComponentByRef(ref);
  if (!c) return;
  c.assemblyDisabled = !Boolean(c.assemblyDisabled);

  // A disabled component is intentionally excluded from assembly progress.
  if (c.assemblyDisabled && progress[c.ref]) {
    delete progress[c.ref];
    saveProgress();
  }

  selectedKey = null;
  renderBoard();
  renderList();
}

function selectKeyFromBoard(key) {
  const group = groupVisibleComponents().find(g => g.key === key);
  if (!group || group.components.every(isComponentDisabled)) return;

  // PCB click/tap only highlights. It must not change pan/zoom or center the board.
  if (selectedKey === key) return;
  selectedKey = key;
  renderBoard();
  renderList();
  updateMobilePcbInfo();
}

function handleBoardComponentTap(ref, key) {
  const c = findComponentByRef(ref);
  if (!c) return;

  if (masterMode) {
    toggleComponentDisabled(ref);
    return;
  }

  if (isComponentDisabled(c)) return;
  selectKeyFromBoard(key || getGroupKey(c));
}

function setMasterMode(value) {
  masterMode = Boolean(value);
  document.body.classList.toggle('master-mode', masterMode);
  const btn = document.getElementById('masterBtn');
  if (btn) {
    btn.classList.toggle('active', masterMode);
    btn.setAttribute('aria-pressed', masterMode ? 'true' : 'false');
  }
  selectedKey = null;
  renderBoard();
  renderList();
}

function groupComponentSet(components, keyPrefix = '', hiddenGroup = false) {
  const map = new Map();
  for (const c of components) {
    const baseKey = getGroupKey(c);
    const mapKey = `${keyPrefix}${baseKey}`;
    if (!map.has(mapKey)) {
      map.set(mapKey, {
        key: mapKey,
        refs: [],
        components: [],
        value: c.value,
        footprint: c.footprint,
        layer: c.layer,
        hiddenGroup
      });
    }
    const g = map.get(mapKey);
    g.refs.push(c.ref);
    g.components.push(c);
  }
  const groups = [...map.values()];
  groups.forEach(g => g.refs.sort(naturalCompare));
  return groups;
}

function groupVisibleComponents() {
  const all = visibleComponents();

  // MASTER is intentionally ungrouped: one Ref / one physical component / one row.
  if (masterMode) {
    return all
      .map(c => ({
        key:`__master__|${c.ref}`,
        refs:[c.ref],
        components:[c],
        value:c.value,
        footprint:c.footprint,
        layer:c.layer,
        hiddenGroup:isComponentDisabled(c)
      }))
      .sort((a,b) => naturalCompare(a.refs[0], b.refs[0]));
  }

  const active = all.filter(c => !isComponentDisabled(c));
  let groups = groupComponentSet(active);

  // Outside MASTER hidden components are omitted from BOM by default.
  // The SETTINGS switch can show them again as separate gray groups.
  if (showHiddenInBom) {
    const hidden = all.filter(isComponentDisabled);
    groups = groups.concat(groupComponentSet(hidden, '__hidden__|', true));
  }

  return groups.sort((a,b) => naturalCompare(a.refs[0], b.refs[0]));
}

function naturalCompare(a,b) { return String(a).localeCompare(String(b), undefined, {numeric:true, sensitivity:'base'}); }

function filteredGroups() {
  const q = search.value.trim().toLowerCase();
  let groups = groupVisibleComponents();
  if (q) groups = groups.filter(g => `${g.refs.join(' ')} ${g.value} ${g.footprint} ${g.layer}`.toLowerCase().includes(q));
  return groups;
}

function renderStats() {
  const all = visibleComponents();
  const comps = all.filter(c => !isComponentDisabled(c));
  const picked = comps.filter(c => progress[c.ref]?.picked).length;
  const placed = comps.filter(c => progress[c.ref]?.placed).length;
  stats.innerHTML = `
    <div class="stat">Всего<strong>${comps.length}</strong></div>
    <div class="stat">Набрано<strong>${picked}/${comps.length}</strong></div>
    <div class="stat">Установлено<strong>${placed}/${comps.length}</strong></div>
  `;
}

function groupState(group, key) {
  const active = group.components.filter(c => !isComponentDisabled(c));
  const count = active.filter(c => progress[c.ref]?.[key]).length;
  return { count, checked: active.length > 0 && count === active.length, indeterminate: count > 0 && count < active.length };
}

function setGroupProgress(group, key, value) {
  group.components
    .filter(c => !isComponentDisabled(c))
    .forEach(c => progress[c.ref] = { ...(progress[c.ref]||{}), [key]: value });
  saveProgress();
}

function renderRefsHtml(group) {
  return escapeHtml(group.refs.slice().sort(naturalCompare).join(', '));
}

function renderList() {
  list.innerHTML = '';
  renderStats();

  filteredGroups().forEach(g => {
    const row = document.createElement('div');
    const allDisabled = Boolean(g.hiddenGroup) || (g.components.length > 0 && g.components.every(isComponentDisabled));
    row.className = `row ${allDisabled ? 'assembly-disabled' : ''} ${selectedKey === g.key ? 'selected active' : ''}`;
    row.dataset.key = g.key;
    if (g.components.length === 1) row.dataset.ref = g.components[0].ref;

    const picked = groupState(g, 'picked');
    const placed = groupState(g, 'placed');
    const refsText = g.refs.join(', ');
    const valueText = repairMojibake(g.value);
    const footprintText = repairMojibake(g.footprint);
    const lockInputs = masterMode || allDisabled;

    row.innerHTML = `
      <input type="checkbox" class="picked" ${picked.checked ? 'checked' : ''} ${lockInputs ? 'disabled' : ''} title="Набран">
      <input type="checkbox" class="placed" ${placed.checked ? 'checked' : ''} ${lockInputs ? 'disabled' : ''} title="Установлен">
      <span class="refs" title="${escapeHtml(refsText)}">${renderRefsHtml(g)}</span>
      <span class="value" title="${escapeHtml(valueText)}">${escapeHtml(valueText)}</span>
      <span class="footprint" title="${escapeHtml(footprintText)}">${escapeHtml(footprintText)}</span>
      <span class="qty">${g.components.length}</span>
    `;

    row.querySelector('.picked').indeterminate = picked.indeterminate;
    row.querySelector('.placed').indeterminate = placed.indeterminate;

    row.querySelector('.picked').addEventListener('click', e => {
      e.stopPropagation();
      if (lockInputs) return;
      setGroupProgress(g, 'picked', e.target.checked);
      renderList();
    });
    row.querySelector('.placed').addEventListener('click', e => {
      e.stopPropagation();
      if (lockInputs) return;
      setGroupProgress(g, 'placed', e.target.checked);
      renderList();
    });

    row.addEventListener('mouseenter', () => {
      if (!masterMode && !allDisabled) setHover(g.key, true);
    });
    row.addEventListener('mouseleave', () => {
      if (!masterMode && !allDisabled) setHover(g.key, false);
    });

    row.addEventListener('click', () => {
      const sel = window.getSelection ? window.getSelection() : null;
      if (sel && !sel.isCollapsed && String(sel).trim()) return;

      if (masterMode) {
        if (g.components.length === 1) toggleComponentDisabled(g.components[0].ref);
        return;
      }

      if (allDisabled) return;
      selectKey(g.key);
    });

    row.addEventListener('dblclick', () => {
      if (masterMode || allDisabled) return;
      const sel = window.getSelection ? window.getSelection() : null;
      if (sel && !sel.isCollapsed && String(sel).trim()) return;
      centerOnKey(g.key);
    });

    list.appendChild(row);
  });

  updateMobilePcbInfo();
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>\"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
}

function setHover(key, on) {
  document.querySelectorAll(`.component[data-key="${CSS.escape(key)}"]:not(.assembly-disabled)`).forEach(el => el.classList.toggle('hover', on));
  document.querySelectorAll(`.component-designator[data-key="${CSS.escape(key)}"]:not(.assembly-disabled)`).forEach(el => el.classList.toggle('hover', on));
  const row = document.querySelector(`.row[data-key="${CSS.escape(key)}"]`);
  if (row) row.classList.toggle('selected', on || selectedKey === key);
}

function scrollSelectedRowIntoView() {
  if (!selectedKey) return;
  requestAnimationFrame(() => {
    const row = document.querySelector(`.row[data-key="${CSS.escape(selectedKey)}"]`);
    if (!row) return;
    row.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
  });
}

function selectKey(key) {
  const group = groupVisibleComponents().find(g => g.key === key);
  if (!group || group.components.every(isComponentDisabled)) return;

  // Selection is persistent. Re-clicking the same row/component must not
  // toggle it off: this also allows normal browser text selection without
  // the row being destroyed by renderList().
  if (selectedKey === key) {
    if (isMobileLayout()) setMobileView('pcb', { fit:false, centerSelected:true });
    return;
  }
  selectedKey = key;
  renderBoard(); renderList();

  if (isMobileLayout()) {
    setMobileView('pcb', { fit:false, centerSelected:true });
  } else {
    centerOnKey(selectedKey);
    scrollSelectedRowIntoView();
  }
}

function clearSelection() {
  if (!selectedKey) return;
  selectedKey = null;
  renderBoard(); renderList();
}

function setLayer(layer) {
  currentLayer = layer;
  selectedKey = null;
  document.querySelectorAll('[data-layer]').forEach(b => b.classList.toggle('active', b.dataset.layer === layer));
  renderBoard(); renderList(); fitView();
}

document.getElementById('projectName').textContent = PROJECT.name;
document.getElementById('projectName').title = PROJECT.name;
document.getElementById('rev').textContent = `Rev: ${PROJECT.rev}`;
document.getElementById('rev').title = `Rev: ${PROJECT.rev}`;
document.querySelectorAll('[data-layer]').forEach(btn => btn.addEventListener('click', () => setLayer(btn.dataset.layer)));
document.getElementById('fitBtn').addEventListener('click', fitView);
document.getElementById('masterBtn').addEventListener('click', () => setMasterMode(!masterMode));
document.getElementById('exportHtmlBtn').addEventListener('click', exportSelfContainedHtml);
document.getElementById('importJsonBtn').addEventListener('click', () => document.getElementById('jsonFile').click());
document.getElementById('jsonFile').addEventListener('change', e => { if (e.target.files[0]) importAssemblyJson(e.target.files[0]); });
initMobileProgressCard();
initProgressIo();
initSettingsUi();
search.addEventListener('input', renderList);

window.addEventListener('keydown', e => {
  if (e.target === search) return;
  if (e.key === 'Escape') {
    const modal = document.getElementById('settingsModal');
    if (modal && !modal.hidden) { closeSettings(); return; }
    clearSelection(); return;
  }
  if (e.key.toLowerCase() === 't') setLayer('Top');
  if (e.key.toLowerCase() === 'b') setLayer('Bottom');
  if (e.key.toLowerCase() === 'a') setLayer('Both');
  if (e.key.toLowerCase() === 'f') fitView();
  if (e.key.toLowerCase() === 'm') setMasterMode(!masterMode);
if (e.key === ' ' && selectedKey) {
    e.preventDefault();
    const group = groupVisibleComponents().find(g => g.key === selectedKey);
    if (!group) return;
    const placed = groupState(group, 'placed');
    setGroupProgress(group, 'placed', !placed.checked);
    renderList(); renderBoard();
  }
});


// Если HTML был экспортирован как один файл, загружаем встроенный проект вместо demo-проекта.
(function loadEmbeddedProjectIfPresent(){
  const b64 = document.getElementById('embeddedProjectBase64');
  const jsonEl = document.getElementById('embeddedProjectJson');
  let payload = '';
  if (b64 && b64.textContent.trim()) payload = fromBase64Unicode(b64.textContent.trim());
  else if (jsonEl && jsonEl.textContent.trim()) payload = jsonEl.textContent;
  if (!payload) return;
  try {
    const embedded = JSON.parse(payload);
    PROJECT.name = embedded.name || embedded.project || PROJECT.name;
    PROJECT.rev = embedded.rev || embedded.generatedAt || PROJECT.rev;
    PROJECT.board = embedded.board || PROJECT.board;
    PROJECT.components = embedded.components || PROJECT.components;
    document.getElementById('projectName').textContent = PROJECT.name;
    document.getElementById('projectName').title = PROJECT.name;
    document.getElementById('rev').textContent = `Rev: ${PROJECT.rev}`;
    document.getElementById('rev').title = `Rev: ${PROJECT.rev}`;
  } catch (e) { console.warn('Embedded project JSON error', e); }
})();

// Для демо-данных тоже назначаем groupKey.
PROJECT.components.forEach(c => { c.groupKey = componentGroupKey(c); });
renderBoard(); renderList(); fitView(); initMobileUi();
