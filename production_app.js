/* PCB Assembly Viewer production runtime v1.1.9.
   Developer import/export code is intentionally not included. */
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


const uiSettingsKey = `pcb-assembly-viewer-ui-v1:production:${String(PROJECT.name || 'project')}`;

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

function componentGroupKey(c) {
  return [repairMojibake(c.value).trim(), repairMojibake(c.footprint).trim()].join('|');
}


function findComponentByRef(ref) {
  return PROJECT.components.find(c => String(c.ref) === String(ref)) || null;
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
  if (!c || isComponentDisabled(c)) return;
  selectKeyFromBoard(key || getGroupKey(c));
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
  const active = all.filter(c => !isComponentDisabled(c));
  let groups = groupComponentSet(active);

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

    const picked = groupState(g, 'picked');
    const placed = groupState(g, 'placed');
    const refsText = g.refs.join(', ');
    const valueText = repairMojibake(g.value);
    const footprintText = repairMojibake(g.footprint);

    row.innerHTML = `
      <input type="checkbox" class="picked" ${picked.checked ? 'checked' : ''} ${allDisabled ? 'disabled' : ''} title="Набран">
      <input type="checkbox" class="placed" ${placed.checked ? 'checked' : ''} ${allDisabled ? 'disabled' : ''} title="Установлен">
      <span class="refs" title="${escapeHtml(refsText)}">${renderRefsHtml(g)}</span>
      <span class="value" title="${escapeHtml(valueText)}">${escapeHtml(valueText)}</span>
      <span class="footprint" title="${escapeHtml(footprintText)}">${escapeHtml(footprintText)}</span>
      <span class="qty">${g.components.length}</span>
    `;

    row.querySelector('.picked').indeterminate = picked.indeterminate;
    row.querySelector('.placed').indeterminate = placed.indeterminate;

    row.querySelector('.picked').addEventListener('click', e => {
      e.stopPropagation();
      if (allDisabled) return;
      setGroupProgress(g, 'picked', e.target.checked);
      renderList();
    });
    row.querySelector('.placed').addEventListener('click', e => {
      e.stopPropagation();
      if (allDisabled) return;
      setGroupProgress(g, 'placed', e.target.checked);
      renderList();
    });

    row.addEventListener('mouseenter', () => {
      if (!allDisabled) setHover(g.key, true);
    });
    row.addEventListener('mouseleave', () => {
      if (!allDisabled) setHover(g.key, false);
    });
    row.addEventListener('click', () => {
      const sel = window.getSelection ? window.getSelection() : null;
      if (sel && !sel.isCollapsed && String(sel).trim()) return;
      if (allDisabled) return;
      selectKey(g.key);
    });
    row.addEventListener('dblclick', () => {
      if (allDisabled) return;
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
if (e.key === ' ' && selectedKey) {
    e.preventDefault();
    const group = groupVisibleComponents().find(g => g.key === selectedKey);
    if (!group) return;
    const placed = groupState(group, 'placed');
    setGroupProgress(group, 'placed', !placed.checked);
    renderList(); renderBoard();
  }
});
// Назначаем groupKey для встроенного production-проекта.
PROJECT.components.forEach(c => { c.groupKey = componentGroupKey(c); });
renderBoard(); renderList(); fitView(); initMobileUi();
