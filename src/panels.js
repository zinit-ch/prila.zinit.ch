/* Side panels: guide list, layers and object properties. */
import { $, BORDER_STYLES, FONTS, FULL, MIN_CROP, clamp, esc, fromUnit, guidesOf, pageSize, round, scalePct, selected, setCrop, setOriginalSize, setScale, state, toUnit } from './core.js'
import { duplicateItem, removeItem, reorderItem, select, toggleCrop } from './actions.js'
import { closePicker, colorField, initColorField } from './color-picker.js'
import { changePdfPage } from './files.js'
import { moveGuide, moveItem, renderGuides, renderItem, renderItems } from './render.js'
import { SPIN } from './ui.js'

const pct = (n) => round(n * 100, 1)

/* ---------- Guides ---------- */
export function renderGuideList() {
  const rows = ['x', 'y'].flatMap((axis) => guidesOf(axis).map((p, i) => ({ axis, i, p })))
  $('#guideList').innerHTML = rows
    .map(({ axis, i, p }) => {
      const name = axis === 'x' ? 'Vertikal' : 'Horizontal'
      return `<div class="guide-row" data-axis="${axis}" data-index="${i}"><span>${name}</span>
        <span class="field-unit"><input type="number" inputmode="decimal" step="any" value="${toUnit(p)}" aria-label="Position ${name}"><b>${state.unit}</b>${SPIN}</span>
        <button type="button" class="x-btn" title="Hilfslinie entfernen" aria-label="Hilfslinie entfernen">×</button></div>`
    })
    .join('')
  document.querySelectorAll('.guide-row').forEach((row) => {
    const { axis } = row.dataset
    const index = +row.dataset.index
    row.querySelector('input').oninput = (e) => {
      if (e.target.value === '') return
      const s = pageSize()
      moveGuide(axis, index, clamp(fromUnit(+e.target.value), 0, axis === 'x' ? s.w : s.h))
    }
    row.querySelector('.x-btn').onclick = () => {
      guidesOf(axis).splice(index, 1)
      renderGuides()
    }
  })
}

export function syncGuideRow(axis, index) {
  const input = $(`.guide-row[data-axis="${axis}"][data-index="${index}"] input`)
  if (input && input !== document.activeElement) input.value = toUnit(guidesOf(axis)[index])
}

/* ---------- Layers ---------- */
const LAYER_ICONS = { text: 'T', top: '↑', fragile: '◇' }
const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>'
const EYE_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12ZM4 20 20 4"/></svg>'
let layerDragId = null

function layerName(item) {
  if (item.type === 'text') return item.text.trim().split('\n')[0].slice(0, 40) || 'Text'
  if (item.type === 'image') return item.name || 'Bild'
  return item.type === 'top' ? 'TOP' : 'FRAGILE'
}

export function renderLayers() {
  const list = $('#layerList')
  if (!state.items.length) {
    list.innerHTML = '<p class="empty">Noch keine Objekte</p>'
    return
  }
  list.replaceChildren(...[...state.items].reverse().map(layerRow))
}

function layerRow(item) {
  const row = document.createElement('div')
  const index = state.items.indexOf(item)
  const isSelected = item.id === state.selected
  row.className = 'layer-row' + (isSelected ? ' selected' : '') + (item.hidden ? ' is-hidden' : '')
  row.dataset.id = item.id
  row.draggable = true
  const thumb = item.type === 'image' ? `<img class="layer-thumb" src="${item.src}" alt="" draggable="false">` : `<span class="layer-thumb">${LAYER_ICONS[item.type]}</span>`
  const btn = (act, label, html, disabled) => `<button type="button" class="x-btn" data-act="${act}" title="${label}" aria-label="${label}" ${disabled ? 'disabled' : ''}>${html}</button>`
  row.innerHTML =
    btn('eye', item.hidden ? 'Einblenden' : 'Ausblenden', item.hidden ? EYE_OFF : EYE) +
    `${thumb}<button type="button" class="layer-name">${esc(layerName(item))}</button>` +
    (isSelected ? btn('up', 'Nach vorne', '↑', index === state.items.length - 1) + btn('down', 'Nach hinten', '↓', index === 0) : '') +
    btn('del', 'Löschen', '×')

  const actions = {
    eye: () => ((item.hidden = !item.hidden), renderItems()),
    up: () => reorderItem(item.id, index + 1),
    down: () => reorderItem(item.id, index - 1),
    del: () => removeItem(item),
  }
  row.onclick = (e) => {
    const b = e.target.closest('[data-act]')
    if (b) actions[b.dataset.act]()
    else select(item.id)
  }
  row.ondragstart = (e) => {
    layerDragId = item.id
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', item.id)
  }
  row.ondragover = (e) => {
    if (!layerDragId) return
    e.preventDefault()
    row.classList.add('drop-target')
  }
  row.ondragleave = () => row.classList.remove('drop-target')
  row.ondrop = (e) => {
    if (!layerDragId) return
    e.preventDefault()
    row.classList.remove('drop-target')
    if (layerDragId !== item.id) reorderItem(layerDragId, index)
    layerDragId = null
  }
  row.ondragend = () => {
    layerDragId = null
    row.classList.remove('drop-target')
  }
  return row
}

/* ---------- Properties ---------- */
/** The iOS decimal keypad has no minus key, so fields that accept negatives keep the full keyboard. */
const SIGNED = ['px', 'py', 'prot']
const LIMITS = { pw: 'min="1"', ph: 'min="1"', pfont: 'min="1"', pbw: 'min="0"', pbr: 'min="0"', ppad: 'min="0"' }
const CROP_LIMITS = `min="0" max="${(1 - MIN_CROP) * 100}"`
function numField(id, label, value, unit, step = 'any') {
  return `<label class="field"><span>${label}</span><span class="field-unit"><input id="${id}" type="number" ${SIGNED.includes(id) ? '' : 'inputmode="decimal"'} ${id.startsWith('crop') ? CROP_LIMITS : LIMITS[id] || ''} step="${step}" value="${value}"><b>${unit}</b>${SPIN}</span></label>`
}

const options = (list, current) => list.map(([v, name]) => `<option value="${esc(v)}" ${v === current ? 'selected' : ''}>${name}</option>`).join('')

function textFields(item) {
  const u = state.unit
  const aligns = [['left', 'Links'], ['center', 'Mitte'], ['right', 'Rechts']]
  return `
    <label class="field"><span>Text</span><textarea id="ptext"></textarea></label>
    <label class="field"><span>Schrift</span><select id="pfamily">${options(FONTS.map(([n, f]) => [f, n]), item.family)}</select></label>
    <div class="grid2">${numField('pfont', 'Schriftgrösse', item.font, 'pt', 1)}${colorField('pcolor', 'Farbe', item.color)}</div>
    <div class="seg" id="palign">${aligns.map(([a, n]) => `<button type="button" data-align="${a}" class="${item.align === a ? 'active' : ''}">${n}</button>`).join('')}</div>
    <label class="check"><input id="pbold" type="checkbox" ${item.bold ? 'checked' : ''}> Fett</label>
    <div class="label">Rahmen</div>
    <div class="grid2">
      ${numField('pbw', 'Dicke', item.borderW, 'pt', 0.5)}
      <label class="field"><span>Stil</span><select id="pbs">${options(BORDER_STYLES, item.borderStyle)}</select></label>
      ${numField('pbr', 'Eckenradius', toUnit(item.radius), u)}${numField('ppad', 'Innenabstand', toUnit(item.pad), u)}
    </div>
    ${colorField('pbc', 'Rahmenfarbe', item.borderColor)}`
}

function imageFields(item) {
  const pdfPage = `
    <div class="label">PDF-Seite</div>
    <button type="button" class="btn small wide" id="pdfPageBtn">Seite ${item.pdfPage} von ${item.pdfPages}: ändern</button>`
  return `${item.pdfPages > 1 ? pdfPage : ''}
    <div class="label">Skalierung</div>
    <div class="scale-row"><input id="pscaleRange" type="range" min="1" max="100" aria-label="Skalierung"><span class="field-unit"><input id="pscale" type="number" inputmode="decimal" min="1" step="any" aria-label="Skalierung in Prozent"><b>%</b>${SPIN}</span></div>
    <button type="button" class="btn small wide" id="origBtn">In Originalgrösse anzeigen</button>
    <div class="label">Zuschneiden</div>
    <button type="button" class="btn small wide ${item.cropping ? 'primary' : ''}" id="cropBtn">${item.cropping ? 'Zuschneiden beenden' : 'Bild zuschneiden'}</button>
    <div class="grid2">${numField('cropLeft', 'Links', 0, '%')}${numField('cropRight', 'Rechts', 0, '%')}${numField('cropTop', 'Oben', 0, '%')}${numField('cropBottom', 'Unten', 0, '%')}</div>
    <button type="button" class="btn small wide" id="cropReset">Zuschnitt zurücksetzen</button>`
}

export function renderProperties() {
  closePicker()
  const item = selected()
  const box = $('#properties')
  if (!item) {
    box.innerHTML = '<p class="empty">Objekt auf der Seite auswählen</p>'
    return
  }
  const u = state.unit
  box.innerHTML = `
    ${item.type === 'text' ? textFields(item) + '<div class="label">Position &amp; Grösse</div>' : ''}
    <div class="grid2">${numField('px', 'X', 0, u)}${numField('py', 'Y', 0, u)}${numField('pw', 'Breite', 0, u)}${numField('ph', 'Höhe', 0, u)}</div>
    <label class="check"><input id="pkeep" type="checkbox" ${item.keepRatio ? 'checked' : ''}> Proportional</label>
    <div class="rotate-row">${numField('prot', 'Drehung', 0, '°')}<button type="button" class="btn small" id="rot90">+90°</button></div>
    ${item.type === 'image' ? imageFields(item) : ''}
    <div class="object-actions">
      <button type="button" class="btn small" id="frontBtn">Zuvorderst</button><button type="button" class="btn small" id="backBtn">Zuhinterst</button>
      <button type="button" class="btn small" id="dupBtn">Duplizieren</button><button type="button" class="btn small danger" id="deleteBtn">Löschen</button>
    </div>`
  syncProps(item)

  /** Number input → callback; an empty or half-typed field is ignored instead of being read as 0. */
  const onNum = (id, fn, render = moveItem) => {
    $('#' + id).oninput = (e) => {
      const v = parseFloat(e.target.value)
      if (!Number.isFinite(v)) return
      fn(v)
      render(item)
      syncProps(item)
    }
  }
  onNum('px', (v) => (item.x = fromUnit(v)))
  onNum('py', (v) => (item.y = fromUnit(v)))
  const setSide = (side, other) => (v) => {
    if (v <= 0) return
    const k = fromUnit(v) / item[side]
    item[side] *= k
    if (item.keepRatio) item[other] *= k
  }
  onNum('pw', setSide('w', 'h'))
  onNum('ph', setSide('h', 'w'))
  onNum('prot', (v) => (item.r = v))
  $('#pkeep').onchange = (e) => {
    item.keepRatio = e.target.checked
    moveItem(item)
  }
  $('#rot90').onclick = () => {
    const r = (item.r || 0) + 90
    item.r = r > 180 ? r - 360 : r
    moveItem(item)
    syncProps(item)
  }
  if (item.type === 'text') bindText(item, onNum)
  if (item.type === 'image') bindImage(item, onNum)

  $('#dupBtn').onclick = () => duplicateItem(item)
  $('#frontBtn').onclick = () => reorderItem(item.id, state.items.length - 1)
  $('#backBtn').onclick = () => reorderItem(item.id, 0)
  $('#deleteBtn').onclick = () => removeItem(item)
}

function bindText(item, onNum) {
  const set = (key, value) => {
    item[key] = value
    renderItem(item)
  }
  $('#ptext').value = item.text
  $('#ptext').oninput = (e) => {
    set('text', e.target.value)
    $(`.layer-row[data-id="${item.id}"] .layer-name`).textContent = layerName(item)
  }
  $('#pfamily').onchange = (e) => set('family', e.target.value)
  $('#pbold').onchange = (e) => set('bold', e.target.checked)
  $('#pbs').onchange = (e) => set('borderStyle', e.target.value)
  onNum('pfont', (v) => (item.font = Math.max(1, v)), renderItem)
  onNum('pbw', (v) => (item.borderW = Math.max(0, v)), renderItem)
  onNum('pbr', (v) => (item.radius = Math.max(0, fromUnit(v))), renderItem)
  onNum('ppad', (v) => (item.pad = Math.max(0, fromUnit(v))), renderItem)
  initColorField($('#pcolor'), (v) => set('color', v))
  initColorField($('#pbc'), (v) => set('borderColor', v))
  $('#palign').onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    $('#palign').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b))
    set('align', b.dataset.align)
  }
}

function bindImage(item, onNum) {
  const applyScale = (v) => v > 0 && setScale(item, v)
  onNum('pscaleRange', applyScale)
  onNum('pscale', applyScale)
  if ($('#pdfPageBtn')) $('#pdfPageBtn').onclick = () => changePdfPage(item.id)
  $('#origBtn').onclick = () => {
    setOriginalSize(item)
    moveItem(item)
    syncProps(item)
  }
  $('#cropBtn').onclick = () => toggleCrop(item)
  $('#cropReset').onclick = () => {
    setCrop(item, { ...FULL })
    renderItem(item)
    syncProps(item)
  }
  const side = (id) => clamp((+$('#' + id).value || 0) / 100, 0, 1 - MIN_CROP)
  for (const id of ['cropLeft', 'cropTop', 'cropRight', 'cropBottom']) {
    onNum(
      id,
      () => {
        const l = side('cropLeft')
        const t = side('cropTop')
        const r = Math.max(l + MIN_CROP, 1 - side('cropRight'))
        const b = Math.max(t + MIN_CROP, 1 - side('cropBottom'))
        setCrop(item, { x: l, y: t, w: r - l, h: b - t })
      },
      renderItem,
    )
  }
}

/** Shows the current geometry in the inputs (without touching the focused one). */
export function syncProps(item) {
  if (item.id !== state.selected) return
  const set = (id, v) => {
    const el = $('#' + id)
    if (el && el !== document.activeElement) el.value = v
  }
  set('px', toUnit(item.x))
  set('py', toUnit(item.y))
  set('pw', toUnit(item.w))
  set('ph', toUnit(item.h))
  set('prot', round(item.r || 0, 1))
  if (item.type !== 'image') return
  const c = item.crop
  set('cropLeft', pct(c.x))
  set('cropTop', pct(c.y))
  set('cropRight', pct(1 - c.x - c.w))
  set('cropBottom', pct(1 - c.y - c.h))
  const sc = round(scalePct(item), 1)
  set('pscale', sc)
  set('pscaleRange', clamp(sc, 1, 100))
}
