import './editor.css'

/* ------------------------------------------------------------------ *
 *  Constants & state
 * ------------------------------------------------------------------ */
// injected at build time by vite.config.js (latest git tag)
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'

const MM = 3 // internal editor pixels per millimetre
const CSS_PX_PER_MM = 96 / 25.4 // real CSS pixels per millimetre (used for printing)
const RULER = 44 // ruler thickness in px (keep in sync with --ruler in editor.css)
const SNAP_PX = 6 // snap distance in screen pixels
const MIN_CROP = 0.05
const FULL = { x: 0, y: 0, w: 1, h: 1 }
const FONTS = [
  ['Sans-serif (Arial)', 'Arial, Helvetica, sans-serif'],
  ['Serif (Georgia)', "Georgia, 'Times New Roman', serif"],
  ['Times New Roman', "'Times New Roman', Times, serif"],
  ['Monospace (Courier)', "'Courier New', Courier, monospace"],
  ['Verdana', 'Verdana, Geneva, sans-serif'],
  ['Trebuchet MS', "'Trebuchet MS', Helvetica, sans-serif"],
  ['Impact', "Impact, 'Arial Black', sans-serif"],
  ['Handwriting', "'Brush Script MT', 'Comic Sans MS', cursive"],
]
const BORDER_STYLES = ['solid', 'dashed', 'dotted', 'double']
const FORMATS = { A4: [210, 297], A5: [148.5, 210], Letter: [215.9, 279.4] }

const state = {
  unit: 'mm',
  zoom: 0.78,
  showGrid: true,
  snap: true,
  gridPx: 10 * MM,
  items: [],
  guidesX: [], // vertical guide lines (x positions)
  guidesY: [], // horizontal guide lines (y positions)
  selected: null,
}

const $ = (s) => document.querySelector(s)
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'i' + Date.now() + Math.random().toString(16).slice(2))
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const pct = (n) => Math.round(n * 1000) / 10

/* ------------------------------------------------------------------ *
 *  Markup
 * ------------------------------------------------------------------ */
$('#app').innerHTML = `
<header class="topbar">
  <div class="brand"><span class="brand-mark">P</span><strong>PrintLab</strong><span class="version" title="Version">${APP_VERSION}</span></div>
  <div class="top-actions">
    <button id="printBtn" class="ghost">Print</button>
    <button id="exportBtn" class="primary">Export ▾</button>
    <div class="export-menu" id="exportMenu"><button data-export="pdf">PDF</button><button data-export="png">PNG</button></div>
  </div>
</header>
<main class="workspace">
  <aside class="sidebar">
    <section>
      <h3>Page</h3>
      <label>Format
        <select id="pagePreset"><option value="A4">A4</option><option value="A5">A5</option><option value="Letter">Letter</option></select>
      </label>
      <label>Layout
        <select id="layoutPreset"><option value="none">None</option><option value="a5">A4 → 2 × A5</option><option value="a6">A4 → 4 × A6</option></select>
      </label>
      <label>Orientation
        <select id="orientation"><option value="portrait">Portrait</option><option value="landscape">Landscape</option></select>
      </label>
    </section>
    <section>
      <h3>Insert</h3>
      <div class="insert-grid">
        <button id="importBtn">↥<span>PDF / Image</span></button>
        <button id="textBtn">T<span>Text</span></button>
        <button id="topBtn">↑<span>TOP</span></button>
        <button id="fragileBtn">◇<span>Fragile</span></button>
      </div>
      <input id="fileInput" type="file" accept="image/*,.pdf,application/pdf" multiple hidden>
    </section>
    <section>
      <h3>Grid &amp; guides</h3>
      <label class="check"><input id="showGrid" type="checkbox" checked> Show grid</label>
      <label class="check"><input id="snapGrid" type="checkbox" checked> Snap to grid &amp; guides</label>
      <label>Grid size<div class="field-unit"><input id="gridSize" type="number" min="1" value="10"><b id="gridUnit">mm</b></div></label>
      <div class="guide-actions"><button id="addGuideX">＋ Vertical</button><button id="addGuideY">＋ Horizontal</button></div>
      <div id="guideList"></div>
    </section>
    <section>
      <h3>Properties</h3>
      <div id="properties"></div>
    </section>
  </aside>
  <section class="canvas-area" id="canvasArea">
    <div class="canvas-toolbar">
      <div class="units"><button data-unit="mm" class="active">mm</button><button data-unit="px">px</button></div>
      <div class="zoom">
        <button class="icon" id="zoomOut" title="Zoom out">−</button>
        <input id="zoomRange" type="range" min="25" max="300" value="78">
        <span id="zoomLabel">78%</span>
        <button class="icon" id="zoomIn" title="Zoom in">＋</button>
        <button id="zoomFit" title="Fit page to window">Fit</button>
      </div>
    </div>
    <div class="ruler-stage" id="stage">
      <div class="corner"></div>
      <div class="ruler top-ruler" id="topRuler" title="Drag down to create a horizontal guide"></div>
      <div class="ruler left-ruler" id="leftRuler" title="Drag right to create a vertical guide"></div>
      <div class="page-shell" id="pageShell"><div class="page" id="page"></div></div>
    </div>
  </section>
  <aside class="layers">
    <h3>Layers</h3>
    <div id="layerList"></div>
  </aside>
</main>`

const page = $('#page')
const shell = $('#pageShell')
const stage = $('#stage')
const area = $('#canvasArea')
const printStyle = document.createElement('style')
document.head.append(printStyle)

/* ------------------------------------------------------------------ *
 *  Units & page geometry
 * ------------------------------------------------------------------ */
const val = (n) => (state.unit === 'mm' ? +(n / MM).toFixed(2) : Math.round(n))
const fromUnit = (n) => (state.unit === 'mm' ? n * MM : n)

function pageSize() {
  const [fw, fh] = FORMATS[$('#pagePreset').value]
  const landscape = $('#orientation').value === 'landscape'
  const wmm = landscape ? fh : fw
  const hmm = landscape ? fw : fh
  return { wmm, hmm, w: wmm * MM, h: hmm * MM }
}

function applySize() {
  const s = pageSize()
  for (const el of [page, shell]) {
    el.style.width = s.w + 'px'
    el.style.height = s.h + 'px'
  }
  // print: the page must be exactly wmm × hmm on paper
  shell.style.setProperty('--pw', s.wmm + 'mm')
  shell.style.setProperty('--ph', s.hmm + 'mm')
  shell.style.setProperty('--ps', (s.wmm * CSS_PX_PER_MM) / s.w)
  printStyle.textContent = `@page{size:${s.wmm}mm ${s.hmm}mm;margin:0}`

  const isA4 = $('#pagePreset').value === 'A4'
  $('#layoutPreset').disabled = !isA4
  if (!isA4) $('#layoutPreset').value = 'none'

  state.guidesX = state.guidesX.map((p) => clamp(p, 0, s.w))
  state.guidesY = state.guidesY.map((p) => clamp(p, 0, s.h))
  layoutStage()
  renderRulers()
  renderGuides()
  renderLayout()
  renderGrid()
  renderSelection()
}

/** Sizes the scrollable stage so the scaled page always fits and can be scrolled to. */
function layoutStage() {
  const s = pageSize()
  stage.style.width = RULER + s.w * state.zoom + 60 + 'px'
  stage.style.height = RULER + s.h * state.zoom + 80 + 'px'
}

function renderGrid() {
  page.classList.toggle('grid-visible', state.showGrid)
  page.style.setProperty('--grid-size', state.gridPx + 'px')
}

/* ------------------------------------------------------------------ *
 *  Rulers
 * ------------------------------------------------------------------ */
function buildTicks(container, length, axis) {
  container.innerHTML = ''
  const major = state.unit === 'mm' ? 10 * MM : 50
  const minor = major / 2
  const frag = document.createDocumentFragment()
  for (let p = 0, n = 0; p <= length + 0.01; p += minor, n++) {
    const t = document.createElement('span')
    const isMajor = n % 2 === 0
    t.className = 'tick ' + (isMajor ? 'major' : 'minor')
    if (isMajor) t.dataset.pos = val(p)
    t.style[axis === 'x' ? 'left' : 'top'] = p * state.zoom + 'px'
    frag.append(t)
  }
  container.append(frag)
  container.insertAdjacentHTML('beforeend', `<span class="cursor-mark cursor-${axis}"></span>`)
}

function renderRulers() {
  const s = pageSize()
  $('#topRuler').style.width = s.w * state.zoom + 'px'
  $('#leftRuler').style.height = s.h * state.zoom + 'px'
  buildTicks($('#topRuler'), s.w, 'x')
  buildTicks($('#leftRuler'), s.h, 'y')
}

/* ------------------------------------------------------------------ *
 *  Layout presets (A4 → 2×A5 / 4×A6)
 * ------------------------------------------------------------------ */
/** Dividing lines in page px. A4 portrait is cut across its long side → two A5 landscape blocks. */
function layoutTargets() {
  const s = pageSize()
  const preset = $('#layoutPreset').value
  const landscape = $('#orientation').value === 'landscape'
  const t = { x: [], y: [] }
  if (preset === 'a5') (landscape ? t.x : t.y).push((landscape ? s.w : s.h) / 2)
  if (preset === 'a6') t.x.push(s.w / 2), t.y.push(s.h / 2)
  return t
}

function renderLayout() {
  page.querySelectorAll('.layout-line,.layout-label').forEach((e) => e.remove())
  const preset = $('#layoutPreset').value
  if (preset === 'none') return
  const t = layoutTargets()
  const add = (cls, style = {}, text = '') => {
    const d = document.createElement('div')
    d.className = cls
    Object.assign(d.style, style)
    d.textContent = text
    page.append(d)
  }
  if (t.x.length) add('layout-line layout-vertical')
  if (t.y.length) add('layout-line layout-horizontal')
  const cols = t.x.length ? [25, 75] : [50]
  const rows = t.y.length ? [25, 75] : [50]
  const label = preset === 'a5' ? 'A5' : 'A6'
  for (const c of cols) for (const r of rows) add('layout-label', { left: c + '%', top: r + '%' }, label)
}

/* ------------------------------------------------------------------ *
 *  Snapping
 * ------------------------------------------------------------------ */
function snapTargets() {
  const s = pageSize()
  const lt = layoutTargets()
  return {
    x: [0, s.w / 2, s.w, ...state.guidesX, ...lt.x],
    y: [0, s.h / 2, s.h, ...state.guidesY, ...lt.y],
  }
}

/** Snaps an interval [pos, pos+size] (left/center/right edge) to targets, otherwise to the grid. */
function snapPos(pos, size, targets, useGrid = true) {
  const max = SNAP_PX / state.zoom
  let best = null
  let bestD = max
  for (const off of [0, size / 2, size]) {
    for (const t of targets) {
      const d = Math.abs(pos + off - t)
      if (d < bestD) {
        bestD = d
        best = t - off
      }
    }
  }
  if (best !== null) return best
  if (useGrid && state.snap) return Math.round(pos / state.gridPx) * state.gridPx
  return pos
}

function snapGuide(n, axis) {
  const s = pageSize()
  const length = axis === 'x' ? s.w : s.h
  const lt = layoutTargets()[axis]
  const targets = [0, length / 4, length / 2, (length * 3) / 4, length, ...lt]
  if (state.snap) for (let p = 0; p <= length; p += state.gridPx) targets.push(p)
  const max = SNAP_PX / state.zoom
  let best = n
  let bestD = Infinity
  for (const p of targets) {
    const d = Math.abs(p - n)
    if (d < bestD && d <= max) {
      bestD = d
      best = p
    }
  }
  return clamp(best, 0, length)
}

/* ------------------------------------------------------------------ *
 *  Guides
 * ------------------------------------------------------------------ */
const guidesOf = (axis) => (axis === 'x' ? state.guidesX : state.guidesY)

function renderGuides() {
  page.querySelectorAll('.guide').forEach((e) => e.remove())
  for (const axis of ['x', 'y']) {
    guidesOf(axis).forEach((p, i) => {
      const g = document.createElement('div')
      g.className = 'guide ' + (axis === 'x' ? 'guide-v' : 'guide-h')
      g.style[axis === 'x' ? 'left' : 'top'] = p + 'px'
      g.dataset.axis = axis
      g.dataset.index = i
      page.append(g)
    })
  }
  renderGuideList()
}

function renderGuideList() {
  const list = $('#guideList')
  const rows = [
    ...state.guidesX.map((p, i) => ({ axis: 'x', i, p, label: 'Vertical' })),
    ...state.guidesY.map((p, i) => ({ axis: 'y', i, p, label: 'Horizontal' })),
  ]
  list.innerHTML = rows
    .map(
      (r) => `<div class="guide-row" data-axis="${r.axis}" data-index="${r.i}"><span>${r.label}</span>
        <div class="field-unit"><input type="number" step="any" value="${val(r.p)}"><b>${state.unit}</b></div>
        <button class="guide-delete" title="Remove guide">×</button></div>`,
    )
    .join('')
  list.querySelectorAll('.guide-row').forEach((row) => {
    const axis = row.dataset.axis
    const index = +row.dataset.index
    row.querySelector('input').oninput = (e) => {
      if (e.target.value === '') return
      const length = axis === 'x' ? pageSize().w : pageSize().h
      const p = clamp(fromUnit(+e.target.value), 0, length)
      guidesOf(axis)[index] = p
      // only move the line – re-rendering the list here would steal focus while typing
      const line = page.querySelector(`.guide[data-axis="${axis}"][data-index="${index}"]`)
      if (line) line.style[axis === 'x' ? 'left' : 'top'] = p + 'px'
    }
    row.querySelector('button').onclick = () => {
      guidesOf(axis).splice(index, 1)
      renderGuides()
    }
  })
}

/* ------------------------------------------------------------------ *
 *  Items
 * ------------------------------------------------------------------ */
const byId = (id) => state.items.find((i) => i.id === id)
const selected = () => byId(state.selected)

const TOP_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><polygon points="32,3 58,31 43,31 43,61 21,61 21,31 6,31" fill="#111"/></svg>`
const FRAGILE_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="#111" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M15 5H49C49 22 43 32 32 32C21 32 15 22 15 5Z"/><path d="M32 5L27 14L36 20L30 28"/>
  <path d="M32 32V43L28 47"/><path d="M35 48V58"/><path d="M21 59H45"/><path d="M52 40L58 36M54 48L61 49"/></svg>`

function placeEl(el, item) {
  el.style.left = item.x + 'px'
  el.style.top = item.y + 'px'
  el.style.width = item.w + 'px'
  el.style.height = item.h + 'px'
  el.style.transform = `rotate(${item.r || 0}deg)`
  el.style.display = item.hidden ? 'none' : ''
  const label = el.querySelector('.preset strong')
  if (label) label.style.fontSize = Math.max(8, Math.min(item.w * 0.2, item.h * 0.15)) + 'px'
  if (item.cropping) applyCropUI(el, item)
}

function applyCropUI(el, item) {
  const c = item.crop || FULL
  const sel = el.querySelector('.crop-selection')
  const bright = el.querySelector('.crop-bright')
  if (sel) Object.assign(sel.style, { left: c.x * 100 + '%', top: c.y * 100 + '%', width: c.w * 100 + '%', height: c.h * 100 + '%' })
  if (bright) bright.style.clipPath = `inset(${c.y * 100}% ${(1 - c.x - c.w) * 100}% ${(1 - c.y - c.h) * 100}% ${c.x * 100}%)`
}

function buildItem(item) {
  const el = document.createElement('div')
  el.className = 'canvas-item' + (item.id === state.selected ? ' selected' : '') + (item.cropping ? ' cropping' : '')
  el.dataset.id = item.id

  if (item.type === 'text') {
    const css = [
      `font-size:${item.font}px`,
      `color:${esc(item.color)}`,
      `font-weight:${item.bold ? 700 : 400}`,
      `font-family:${esc(item.family || FONTS[0][1])}`,
      `padding:${item.pad ?? 4}px`,
      `border-radius:${item.radius || 0}px`,
      item.borderW > 0 ? `border:${item.borderW}px ${item.borderStyle || 'solid'} ${esc(item.borderColor || '#111827')}` : '',
    ].join(';')
    el.innerHTML = `<div class="text-content" style="${css}"><div style="width:100%;text-align:${item.align || 'left'}">${esc(item.text)}</div></div>`
  } else if (item.type === 'top') {
    el.innerHTML = `<div class="preset">${TOP_SVG}<strong>TOP</strong></div>`
  } else if (item.type === 'fragile') {
    el.innerHTML = `<div class="preset">${FRAGILE_SVG}<strong>FRAGILE</strong></div>`
  } else if (item.type === 'image') {
    const c = item.crop || FULL
    if (item.cropping) {
      el.innerHTML = `<div class="image-window crop-editor"><img class="crop-source" src="${item.src}" draggable="false"><img class="crop-bright" src="${item.src}" draggable="false"><div class="crop-selection"></div></div>`
    } else {
      el.innerHTML = `<div class="image-window"><img src="${item.src}" draggable="false" style="width:${100 / c.w}%;height:${100 / c.h}%;left:${(-c.x / c.w) * 100}%;top:${(-c.y / c.h) * 100}%"></div>`
    }
  }

  placeEl(el, item)
  return el
}

/* ---------- Selection handles ----------
 * Handles live in an overlay on top of the page (not inside the items), at the item's world
 * positions but clamped into the page. So they stay reachable when an object is larger than the page,
 * they keep a constant on-screen size at any zoom, and their cursors follow the object's rotation. */
const RESIZE_CORNERS = { tl: [-1, -1], tr: [1, -1], bl: [-1, 1], br: [1, 1] }
const CROP_HANDLES = { tl: [0, 0], t: [0.5, 0], tr: [1, 0], l: [0, 0.5], r: [1, 0.5], bl: [0, 1], b: [0.5, 1], br: [1, 1] }
const DIR_ANGLE = { tl: 225, tr: 315, bl: 135, br: 45, t: 270, b: 90, l: 180, r: 0 } // direction each handle points to (0° = east, clockwise)

function resizeCursor(key, rotation) {
  const a = (((DIR_ANGLE[key] + rotation) % 360) + 360) % 360
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][Math.round(a / 45) % 4]
}

function renderSelection() {
  const item = selected()
  const key = item && !item.hidden ? item.id + (item.cropping ? ':crop' : '') : ''
  let ov = page.querySelector('.sel-overlay')
  if (!key) {
    if (ov) ov.remove()
    return
  }
  if (!ov || ov.dataset.key !== key) {
    if (ov) ov.remove()
    ov = document.createElement('div')
    ov.className = 'sel-overlay'
    ov.dataset.id = item.id
    ov.dataset.key = key
    ov.innerHTML = item.cropping
      ? Object.keys(CROP_HANDLES).map((k) => `<span class="crop-handle" data-corner="${k}"></span>`).join('')
      : Object.keys(RESIZE_CORNERS).map((k) => `<span class="handle" data-corner="${k}"></span>`).join('') + '<span class="rotate-handle"></span>'
    page.append(ov)
  }
  positionSelection(ov, item)
}

function positionSelection(ov, item) {
  const s = pageSize()
  const m = 10 / state.zoom // keep handles fully inside the page
  const rot = item.r || 0
  const a = (rot * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const cx = item.x + item.w / 2
  const cy = item.y + item.h / 2
  const place = (el, lx, ly) => {
    el.style.left = clamp(cx + cos * lx - sin * ly, m, Math.max(m, s.w - m)) + 'px'
    el.style.top = clamp(cy + sin * lx + cos * ly, m, Math.max(m, s.h - m)) + 'px'
  }
  const c = item.crop || FULL
  ov.querySelectorAll('.handle').forEach((el) => {
    const [fx, fy] = RESIZE_CORNERS[el.dataset.corner]
    place(el, (fx * item.w) / 2, (fy * item.h) / 2)
    el.style.cursor = resizeCursor(el.dataset.corner, rot)
  })
  ov.querySelectorAll('.crop-handle').forEach((el) => {
    const [fx, fy] = CROP_HANDLES[el.dataset.corner]
    place(el, (c.x + fx * c.w - 0.5) * item.w, (c.y + fy * c.h - 0.5) * item.h)
    el.style.cursor = resizeCursor(el.dataset.corner, rot)
  })
  const rh = ov.querySelector('.rotate-handle')
  if (rh) place(rh, 0, -item.h / 2 - 30 / state.zoom)
}

function renderItems() {
  page.querySelectorAll('.canvas-item').forEach((e) => e.remove())
  for (const item of state.items) page.append(buildItem(item))
  renderSelection()
  renderLayers()
}

/* ------------------------------------------------------------------ *
 *  Layers panel
 * ------------------------------------------------------------------ */
const LAYER_ICONS = { text: 'T', top: '↑', fragile: '◇', image: '▣' }
let layerDragId = null

function layerName(item) {
  if (item.type === 'text') return (item.text || '').split('\n')[0].slice(0, 28) || 'Text'
  if (item.type === 'image') return item.name || 'Image'
  return item.type === 'top' ? 'TOP label' : 'FRAGILE label'
}

function renderLayers() {
  const list = $('#layerList')
  if (!state.items.length) {
    list.innerHTML = '<p class="empty">No objects yet</p>'
    return
  }
  list.innerHTML = ''
  for (const item of [...state.items].reverse()) {
    const row = document.createElement('div')
    row.className = 'layer-row' + (item.id === state.selected ? ' selected' : '') + (item.hidden ? ' hidden' : '')
    row.draggable = true
    const thumb = item.type === 'image' ? `<img class="layer-thumb" src="${item.src}" alt="" draggable="false">` : `<span class="layer-thumb">${LAYER_ICONS[item.type]}</span>`
    row.innerHTML = `<button class="layer-eye" title="Show / hide">${item.hidden ? '○' : '●'}</button>${thumb}<span class="layer-name">${esc(layerName(item))}</span><button class="layer-del" title="Delete">×</button>`
    row.onclick = () => select(item.id)
    row.querySelector('.layer-eye').onclick = (e) => {
      e.stopPropagation()
      item.hidden = !item.hidden
      renderItems()
    }
    row.querySelector('.layer-del').onclick = (e) => {
      e.stopPropagation()
      removeItem(item)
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
      e.preventDefault()
      const from = state.items.findIndex((i) => i.id === layerDragId)
      const to = state.items.indexOf(item)
      layerDragId = null
      if (from < 0 || from === to) return renderLayers()
      const [moved] = state.items.splice(from, 1)
      state.items.splice(to, 0, moved)
      renderItems()
    }
    row.ondragend = () => {
      layerDragId = null
      renderLayers()
    }
    list.append(row)
  }
}

function updateDraggedElement(item) {
  const el = page.querySelector(`.canvas-item[data-id="${item.id}"]`)
  if (el) placeEl(el, item)
  renderSelection()
  syncProps(item)
}

function select(id) {
  if (state.selected === id) return
  const prev = selected()
  if (prev && prev.cropping) endCrop(prev)
  state.selected = id
  renderItems()
  renderProperties()
}

function addItem(item) {
  state.items.push(item)
  state.selected = null
  select(item.id)
}

function removeItem(item) {
  state.items = state.items.filter((i) => i !== item)
  state.selected = null
  renderItems()
  renderProperties()
}

function duplicateItem(item) {
  if (item.cropping) endCrop(item)
  const copy = { ...structuredClone(item), id: uid(), x: item.x + 20, y: item.y + 20 }
  addItem(copy)
}

/* ---------- Cropping ---------- */
/** The uncropped image frame in the item's own (unrotated) coordinates. */
function fullFrame(i) {
  const c = i.crop || FULL
  const w = i.w / c.w
  const h = i.h / c.h
  return { x: i.x - c.x * w, y: i.y - c.y * h, w, h }
}

/** Moves/resizes an item to the frame `nf` (given as if unrotated) while keeping the content fixed on the page. */
function reframe(i, nf) {
  const a = ((i.r || 0) * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  const dx = nf.x + nf.w / 2 - (i.x + i.w / 2)
  const dy = nf.y + nf.h / 2 - (i.y + i.h / 2)
  const cx = i.x + i.w / 2 + cos * dx - sin * dy
  const cy = i.y + i.h / 2 + sin * dx + cos * dy
  Object.assign(i, { w: nf.w, h: nf.h, x: cx - nf.w / 2, y: cy - nf.h / 2 })
}

function croppedFrame(f, c) {
  return { x: f.x + c.x * f.w, y: f.y + c.y * f.h, w: f.w * c.w, h: f.h * c.h }
}

function startCrop(i) {
  i.crop = i.crop || { ...FULL }
  reframe(i, fullFrame(i))
  i.cropping = true
}

function endCrop(i) {
  reframe(i, croppedFrame({ x: i.x, y: i.y, w: i.w, h: i.h }, i.crop))
  i.cropping = false
}

/** Sets a new crop region; outside crop mode the visible frame follows the crop. */
function setCrop(i, c) {
  if (i.cropping) {
    i.crop = c
    return
  }
  const f = fullFrame(i)
  i.crop = c
  reframe(i, croppedFrame(f, c))
}

/** Width of the uncropped image relative to its original size, in %. */
function scalePct(i) {
  const c = i.crop || FULL
  const fullW = i.cropping ? i.w : i.w / c.w
  return Math.round((fullW / i.origW) * 1000) / 10
}

/** Scales the image uniformly around its centre so that the uncropped width equals `percent` of the original. */
function setScale(i, percent) {
  const k = percent / scalePct(i)
  const cx = i.x + i.w / 2
  const cy = i.y + i.h / 2
  i.w *= k
  i.h *= k
  i.x = cx - i.w / 2
  i.y = cy - i.h / 2
}

/** Restores the original physical size (and aspect ratio) around the image centre. */
function setOriginalSize(i) {
  const c = i.cropping ? FULL : i.crop || FULL
  const cx = i.x + i.w / 2
  const cy = i.y + i.h / 2
  i.w = i.origW * c.w
  i.h = i.origH * c.h
  i.x = cx - i.w / 2
  i.y = cy - i.h / 2
}

/* ------------------------------------------------------------------ *
 *  Colour picker (in-page, replaces the OS colour dialog)
 * ------------------------------------------------------------------ */
const SWATCHES = ['#111827', '#4b5563', '#9ca3af', '#ffffff', '#dc2626', '#ea580c', '#facc15', '#16a34a', '#0891b2', '#2563eb', '#7c3aed', '#db2777']
const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

/** "#abc" / "abc" / "#aabbcc" → "#aabbcc", or null if invalid. */
function normHex(v) {
  const m = HEX_RE.exec(String(v).trim())
  if (!m) return null
  let h = m[1].toLowerCase()
  if (h.length === 3) h = [...h].map((c) => c + c).join('')
  return '#' + h
}

function hexToHsv(hex) {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  let h = 0
  if (d) {
    if (max === r) h = ((g - b) / d) % 6
    else if (max === g) h = (b - r) / d + 2
    else h = (r - g) / d + 4
    h *= 60
    if (h < 0) h += 360
  }
  return { h, s: max ? d / max : 0, v: max }
}

function hsvToHex({ h, s, v }) {
  const f = (n) => {
    const k = (n + h / 60) % 6
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1))
  }
  const to = (x) => Math.round(x * 255).toString(16).padStart(2, '0')
  return '#' + to(f(5)) + to(f(3)) + to(f(1))
}

const pop = document.createElement('div')
pop.className = 'color-pop'
pop.hidden = true
pop.innerHTML = `
  <div class="cp-sv"><div class="cp-handle cp-sv-handle"></div></div>
  <div class="cp-hue"><div class="cp-handle cp-hue-handle"></div></div>
  <div class="cp-row"><span class="cp-preview"></span><input class="cp-hex" type="text" maxlength="7" spellcheck="false" aria-label="Hex colour code"></div>
  <div class="cp-swatches">${SWATCHES.map((c) => `<button type="button" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div>`
document.body.append(pop)
let pickerCtx = null // { root, onChange, hsv }

function setFieldColor(root, hex) {
  root.dataset.color = hex
  root.querySelector('.color-swatch').style.background = hex
  const input = root.querySelector('.color-hex')
  if (input !== document.activeElement) input.value = hex
}

function paintPicker() {
  const { h, s, v } = pickerCtx.hsv
  const hex = hsvToHex(pickerCtx.hsv)
  pop.querySelector('.cp-sv').style.backgroundColor = `hsl(${h}, 100%, 50%)`
  Object.assign(pop.querySelector('.cp-sv-handle').style, { left: s * 100 + '%', top: (1 - v) * 100 + '%' })
  pop.querySelector('.cp-hue-handle').style.left = (h / 360) * 100 + '%'
  pop.querySelector('.cp-preview').style.background = hex
  const input = pop.querySelector('.cp-hex')
  if (input !== document.activeElement) input.value = hex
}

function emitPicker() {
  const hex = hsvToHex(pickerCtx.hsv)
  setFieldColor(pickerCtx.root, hex)
  pickerCtx.onChange(hex)
  paintPicker()
}

function closePicker() {
  pickerCtx = null
  pop.hidden = true
}

function openPicker(root, onChange) {
  if (pickerCtx && pickerCtx.root === root) return closePicker()
  pickerCtx = { root, onChange, hsv: hexToHsv(root.dataset.color) }
  pop.hidden = false
  paintPicker()
  const r = root.getBoundingClientRect()
  const pw = pop.offsetWidth
  const ph = pop.offsetHeight
  const left = clamp(r.left, 8, window.innerWidth - pw - 8)
  const top = r.bottom + 6 + ph > window.innerHeight ? Math.max(8, r.top - ph - 6) : r.bottom + 6
  Object.assign(pop.style, { left: left + 'px', top: top + 'px' })
}

function dragOn(el, fn) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur()
    if (el.setPointerCapture) el.setPointerCapture(e.pointerId)
    fn(e)
    const move = (ev) => fn(ev)
    const up = () => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  })
}

dragOn(pop.querySelector('.cp-sv'), (e) => {
  if (!pickerCtx) return
  const r = pop.querySelector('.cp-sv').getBoundingClientRect()
  pickerCtx.hsv.s = clamp((e.clientX - r.left) / r.width, 0, 1)
  pickerCtx.hsv.v = 1 - clamp((e.clientY - r.top) / r.height, 0, 1)
  emitPicker()
})
dragOn(pop.querySelector('.cp-hue'), (e) => {
  if (!pickerCtx) return
  const r = pop.querySelector('.cp-hue').getBoundingClientRect()
  pickerCtx.hsv.h = clamp((e.clientX - r.left) / r.width, 0, 1) * 360
  emitPicker()
})
pop.querySelector('.cp-hex').addEventListener('input', (e) => {
  const hex = normHex(e.target.value)
  if (!hex || !pickerCtx) return
  pickerCtx.hsv = hexToHsv(hex)
  emitPicker()
})
pop.querySelector('.cp-hex').addEventListener('blur', () => pickerCtx && paintPicker())
pop.querySelector('.cp-swatches').addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b || !pickerCtx) return
  pickerCtx.hsv = hexToHsv(b.dataset.c)
  emitPicker()
})
pop.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === 'Enter') closePicker()
})
document.addEventListener(
  'pointerdown',
  (e) => {
    if (pickerCtx && !pop.contains(e.target) && !pickerCtx.root.contains(e.target)) closePicker()
  },
  true,
)
window.addEventListener('resize', closePicker)
$('.sidebar').addEventListener('scroll', closePicker)

function colorField(id, label, value) {
  const v = esc(value)
  return `<div class="color-label">${label}<div class="color-field" id="${id}" data-color="${v}"><button type="button" class="color-swatch" style="background:${v}" title="Pick colour"></button><input class="color-hex" type="text" value="${v}" maxlength="7" spellcheck="false" aria-label="Hex colour code"></div></div>`
}

/** Wires a colorField(): swatch opens the picker, the hex input accepts typed codes. */
function initColorField(root, onChange) {
  const input = root.querySelector('.color-hex')
  root.querySelector('.color-swatch').onclick = () => openPicker(root, onChange)
  input.oninput = () => {
    const hex = normHex(input.value)
    if (!hex) return
    setFieldColor(root, hex)
    if (pickerCtx && pickerCtx.root === root) {
      pickerCtx.hsv = hexToHsv(hex)
      paintPicker()
    }
    onChange(hex)
  }
  input.onblur = () => (input.value = root.dataset.color)
}

/* ------------------------------------------------------------------ *
 *  Properties panel
 * ------------------------------------------------------------------ */
function numField(id, label, value, unit) {
  return `<label>${label}<div class="field-unit"><input id="${id}" type="number" step="any" value="${value}"><b>${unit}</b></div></label>`
}

function renderProperties() {
  closePicker()
  const item = selected()
  const box = $('#properties')
  if (!item) {
    box.innerHTML = '<p class="empty">Select an object</p>'
    return
  }
  const c = item.crop || FULL
  const u = state.unit
  box.innerHTML = `
    <div class="props-grid">${numField('px', 'X', val(item.x), u)}${numField('py', 'Y', val(item.y), u)}${numField('pw', 'W', val(item.w), u)}${numField('ph', 'H', val(item.h), u)}</div>
    ${
      item.type === 'text'
        ? `<label>Text<textarea id="ptext"></textarea></label>
           <label>Font<select id="pfamily">${FONTS.map(([n, f]) => `<option value="${esc(f)}" ${f === (item.family || FONTS[0][1]) ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
           <div class="props-grid">${numField('pfont', 'Size', item.font, 'px')}${colorField('pcolor', 'Color', item.color)}</div>
           <div class="seg" id="palign">${['left', 'center', 'right'].map((a) => `<button data-align="${a}" class="${(item.align || 'left') === a ? 'active' : ''}">${a[0].toUpperCase() + a.slice(1)}</button>`).join('')}</div>
           <label class="check"><input id="pbold" type="checkbox" ${item.bold ? 'checked' : ''}> Bold</label>
           <h4 class="sub">Border</h4>
           <div class="props-grid">${numField('pbw', 'Width', item.borderW || 0, 'px')}${numField('pbr', 'Radius', item.radius || 0, 'px')}</div>
           <div class="props-grid"><label>Style<select id="pbs">${BORDER_STYLES.map((b) => `<option ${b === (item.borderStyle || 'solid') ? 'selected' : ''}>${b}</option>`).join('')}</select></label>
             ${colorField('pbc', 'Color', item.borderColor || '#111827')}</div>
           ${numField('ppad', 'Padding', item.pad ?? 4, 'px')}`
        : ''
    }
    ${
      item.type === 'image'
        ? `<h4 class="sub">Size</h4>
           <label>Scale (100% = original size)<div class="scale-row"><input id="pscaleRange" type="range" min="1" max="100"><div class="field-unit"><input id="pscale" type="number" min="1" max="1000" step="any"><b>%</b></div></div></label>
           <button class="wide-button" id="origBtn">Show at original size</button>
           <h4 class="sub">Crop</h4>
           <button class="wide-button" id="cropBtn">${item.cropping ? 'Finish crop' : 'Crop image'}</button>
           <div class="crop-controls">
             ${numField('cropLeft', 'Left', pct(c.x), '%')}${numField('cropTop', 'Top', pct(c.y), '%')}
             ${numField('cropRight', 'Right', pct(1 - c.x - c.w), '%')}${numField('cropBottom', 'Bottom', pct(1 - c.y - c.h), '%')}
           </div>
           <button class="wide-button" id="cropReset">Reset crop</button>`
        : ''
    }
    <label>Rotation<div class="field-unit"><input id="prot" type="number" step="any" value="${Math.round((item.r || 0) * 10) / 10}"><b>°</b></div></label>
    <div class="object-actions">
      <button id="dupBtn">Copy</button><button id="frontBtn" title="Bring to front">Front</button>
      <button id="backBtn" title="Send to back">Back</button><button id="deleteBtn" class="danger">Delete</button>
    </div>`

  for (const [id, key] of [['px', 'x'], ['py', 'y'], ['pw', 'w'], ['ph', 'h']]) {
    $('#' + id).oninput = (e) => {
      const v = fromUnit(+e.target.value || 0)
      if ((key === 'w' || key === 'h') && v <= 0) return
      item[key] = v
      renderItems()
    }
  }
  $('#prot').oninput = (e) => {
    item.r = +e.target.value || 0
    renderItems()
  }

  if (item.type === 'text') {
    $('#ptext').value = item.text
    $('#ptext').oninput = (e) => ((item.text = e.target.value), renderItems())
    $('#pfont').oninput = (e) => ((item.font = Math.max(1, +e.target.value || 1)), renderItems())
    initColorField($('#pcolor'), (v) => ((item.color = v), renderItems()))
    $('#pbold').onchange = (e) => ((item.bold = e.target.checked), renderItems())
    $('#pfamily').onchange = (e) => ((item.family = e.target.value), renderItems())
    $('#pbw').oninput = (e) => ((item.borderW = Math.max(0, +e.target.value || 0)), renderItems())
    $('#pbr').oninput = (e) => ((item.radius = Math.max(0, +e.target.value || 0)), renderItems())
    $('#pbs').onchange = (e) => ((item.borderStyle = e.target.value), renderItems())
    initColorField($('#pbc'), (v) => ((item.borderColor = v), renderItems()))
    $('#ppad').oninput = (e) => ((item.pad = Math.max(0, +e.target.value || 0)), renderItems())
    $('#palign').onclick = (e) => {
      const b = e.target.closest('button')
      if (!b) return
      item.align = b.dataset.align
      $('#palign').querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b))
      renderItems()
    }
  }

  if (item.type === 'image') {
    const applyScale = (v) => {
      if (!(v > 0)) return
      setScale(item, v)
      renderItems()
      syncProps(item)
    }
    $('#pscaleRange').oninput = (e) => applyScale(+e.target.value)
    $('#pscale').oninput = (e) => applyScale(+e.target.value)
    $('#origBtn').onclick = () => {
      setOriginalSize(item)
      renderItems()
      renderProperties()
    }
    syncProps(item)
    $('#cropBtn').onclick = () => {
      item.cropping ? endCrop(item) : startCrop(item)
      renderItems()
      renderProperties()
    }
    $('#cropReset').onclick = () => {
      setCrop(item, { ...FULL })
      renderItems()
      renderProperties()
    }
    for (const id of ['cropLeft', 'cropTop', 'cropRight', 'cropBottom']) {
      $('#' + id).oninput = () => {
        const n = (k) => clamp((+$('#' + k).value || 0) / 100, 0, 1 - MIN_CROP)
        const l = n('cropLeft')
        const t = n('cropTop')
        const r = Math.max(l + MIN_CROP, 1 - n('cropRight'))
        const b = Math.max(t + MIN_CROP, 1 - n('cropBottom'))
        setCrop(item, { x: l, y: t, w: Math.min(1, r) - l, h: Math.min(1, b) - t })
        renderItems()
      }
    }
  }

  $('#dupBtn').onclick = () => duplicateItem(item)
  $('#frontBtn').onclick = () => {
    state.items = [...state.items.filter((i) => i !== item), item]
    renderItems()
  }
  $('#backBtn').onclick = () => {
    state.items = [item, ...state.items.filter((i) => i !== item)]
    renderItems()
  }
  $('#deleteBtn').onclick = () => removeItem(item)
}

/** Keeps the property inputs in sync while dragging (without touching the focused input). */
function syncProps(item) {
  if (item.id !== state.selected) return
  const set = (id, v) => {
    const el = $('#' + id)
    if (el && el !== document.activeElement) el.value = v
  }
  set('px', val(item.x))
  set('py', val(item.y))
  set('pw', val(item.w))
  set('ph', val(item.h))
  set('prot', Math.round((item.r || 0) * 10) / 10)
  if (item.type === 'image') {
    const c = item.crop || FULL
    set('cropLeft', pct(c.x))
    set('cropTop', pct(c.y))
    set('cropRight', pct(1 - c.x - c.w))
    set('cropBottom', pct(1 - c.y - c.h))
    const sc = scalePct(item)
    set('pscale', sc)
    set('pscaleRange', clamp(sc, 1, 100))
  }
}

/* ------------------------------------------------------------------ *
 *  Pointer interaction (move / resize / rotate / crop / guides)
 * ------------------------------------------------------------------ */
let drag = null

function startGuideDrag(axis, index) {
  drag = { kind: 'guide', axis, index, raw: 0 }
}

page.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return
  const guideEl = e.target.closest('.guide')
  if (guideEl) {
    startGuideDrag(guideEl.dataset.axis, +guideEl.dataset.index)
    e.preventDefault()
    return
  }
  const el = e.target.closest('.canvas-item')
  const ov = e.target.closest('.sel-overlay')
  const id = el ? el.dataset.id : ov ? ov.dataset.id : null
  const item = id && byId(id)
  if (!item) {
    select(null)
    return
  }

  // read everything we need from the event target *before* a selection change re-renders the DOM
  const handle = e.target.closest('.handle')
  const cropHandle = e.target.closest('.crop-handle')
  const cropMove = !cropHandle && e.target.closest('.crop-selection')
  const rotate = e.target.closest('.rotate-handle')
  const pr = page.getBoundingClientRect()
  const center = { x: pr.left + (item.x + item.w / 2) * state.zoom, y: pr.top + (item.y + item.h / 2) * state.zoom }
  select(item.id)

  const base = {
    item,
    ox: e.clientX,
    oy: e.clientY,
    startX: item.x,
    startY: item.y,
    startW: item.w,
    startH: item.h,
    startR: item.r || 0,
    startCrop: { ...(item.crop || FULL) },
  }

  if (rotate) {
    drag = { ...base, kind: 'rotate', center, startAngle: Math.atan2(e.clientY - center.y, e.clientX - center.x) * (180 / Math.PI) }
  } else if (handle) {
    const corner = handle.dataset.corner
    const a = (base.startR * Math.PI) / 180
    const cos = Math.cos(a)
    const sin = Math.sin(a)
    const sx = corner[1] === 'l' ? -1 : 1
    const sy = corner[0] === 't' ? -1 : 1
    const c = { x: item.x + item.w / 2, y: item.y + item.h / 2 }
    const toWorld = (lx, ly) => ({ x: c.x + cos * lx - sin * ly, y: c.y + sin * lx + cos * ly })
    drag = { ...base, kind: 'resize', sx, sy, cos, sin, anchor: toWorld((-sx * item.w) / 2, (-sy * item.h) / 2), handle: toWorld((sx * item.w) / 2, (sy * item.h) / 2) }
  } else if (cropHandle) {
    drag = { ...base, kind: 'crop', corner: cropHandle.dataset.corner }
  } else if (cropMove) {
    drag = { ...base, kind: 'cropMove' }
  } else {
    drag = { ...base, kind: 'move' }
  }
  e.preventDefault()
})

window.addEventListener('pointermove', (e) => {
  if (!drag) return
  const z = state.zoom

  if (drag.kind === 'guide') {
    const rect = page.getBoundingClientRect()
    const raw = drag.axis === 'x' ? (e.clientX - rect.left) / z : (e.clientY - rect.top) / z
    drag.raw = raw
    guidesOf(drag.axis)[drag.index] = snapGuide(raw, drag.axis)
    renderGuides()
    return
  }

  const item = drag.item
  const dx = (e.clientX - drag.ox) / z
  const dy = (e.clientY - drag.oy) / z
  const rotated = !!drag.startR
  const targets = snapTargets()

  if (drag.kind === 'rotate') {
    const angle = Math.atan2(e.clientY - drag.center.y, e.clientX - drag.center.x) * (180 / Math.PI)
    let r = drag.startR + angle - drag.startAngle
    if (e.shiftKey) r = Math.round(r / 15) * 15
    r = ((((r + 180) % 360) + 360) % 360) - 180
    item.r = Math.round(r * 10) / 10
  } else if (drag.kind === 'crop' || drag.kind === 'cropMove') {
    // pointer delta in the item's local (rotated) axes, relative to the full image frame
    const a = (drag.startR * Math.PI) / 180
    const ldx = (dx * Math.cos(a) + dy * Math.sin(a)) / item.w
    const ldy = (-dx * Math.sin(a) + dy * Math.cos(a)) / item.h
    const s = drag.startCrop
    if (drag.kind === 'cropMove') {
      item.crop = { ...s, x: clamp(s.x + ldx, 0, 1 - s.w), y: clamp(s.y + ldy, 0, 1 - s.h) }
    } else {
      let l = s.x
      let t = s.y
      let r = s.x + s.w
      let b = s.y + s.h
      const k = drag.corner
      if (k.includes('l')) l = clamp(l + ldx, 0, r - MIN_CROP)
      if (k.includes('r')) r = clamp(r + ldx, l + MIN_CROP, 1)
      if (k.includes('t')) t = clamp(t + ldy, 0, b - MIN_CROP)
      if (k.includes('b')) b = clamp(b + ldy, t + MIN_CROP, 1)
      item.crop = { x: l, y: t, w: r - l, h: b - t }
    }
  } else if (drag.kind === 'resize') {
    const { sx, sy, cos, sin, anchor } = drag
    let hx = drag.handle.x + dx
    let hy = drag.handle.y + dy
    if (!rotated && !e.altKey) {
      hx = snapPos(hx, 0, targets.x)
      hy = snapPos(hy, 0, targets.y)
    }
    const vx = hx - anchor.x
    const vy = hy - anchor.y
    let w = Math.max(10, sx * (cos * vx + sin * vy))
    let h = Math.max(10, sy * (-sin * vx + cos * vy))
    // images keep their aspect ratio by default; Shift flips that behaviour
    if ((item.type === 'image') !== e.shiftKey) {
      const k = Math.max(w / drag.startW, h / drag.startH)
      w = drag.startW * k
      h = drag.startH * k
    }
    const lx = (sx * w) / 2
    const ly = (sy * h) / 2
    item.w = w
    item.h = h
    item.x = anchor.x + cos * lx - sin * ly - w / 2
    item.y = anchor.y + sin * lx + cos * ly - h / 2
  } else {
    let x = drag.startX + dx
    let y = drag.startY + dy
    if (!rotated && !e.altKey) {
      x = snapPos(x, item.w, targets.x)
      y = snapPos(y, item.h, targets.y)
    }
    item.x = x
    item.y = y
  }
  updateDraggedElement(item)
})

window.addEventListener('pointerup', () => {
  if (!drag) return
  if (drag.kind === 'guide') {
    const length = drag.axis === 'x' ? pageSize().w : pageSize().h
    // dropping a guide back onto the ruler (outside the page) removes it
    if (drag.raw < -10 || drag.raw > length + 10) {
      guidesOf(drag.axis).splice(drag.index, 1)
      renderGuides()
    }
  }
  drag = null
})
window.addEventListener('pointercancel', () => (drag = null))

// Pull guides out of the rulers: top ruler → horizontal line, left ruler → vertical line
for (const [ruler, axis] of [[$('#topRuler'), 'y'], [$('#leftRuler'), 'x']]) {
  ruler.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const rect = page.getBoundingClientRect()
    const raw = axis === 'x' ? (e.clientX - rect.left) / state.zoom : (e.clientY - rect.top) / state.zoom
    const list = guidesOf(axis)
    list.push(snapGuide(raw, axis))
    startGuideDrag(axis, list.length - 1)
    drag.raw = raw
    renderGuides()
    e.preventDefault()
  })
}

// Cursor position marks on both rulers
area.addEventListener('pointermove', (e) => {
  const rect = page.getBoundingClientRect()
  const mx = $('.cursor-x')
  const my = $('.cursor-y')
  if (mx) {
    mx.style.display = 'block'
    mx.style.left = clamp(e.clientX - rect.left, 0, rect.width) + 'px'
  }
  if (my) {
    my.style.display = 'block'
    my.style.top = clamp(e.clientY - rect.top, 0, rect.height) + 'px'
  }
})
area.addEventListener('pointerleave', () => document.querySelectorAll('.cursor-mark').forEach((m) => (m.style.display = 'none')))

/* ------------------------------------------------------------------ *
 *  Keyboard
 * ------------------------------------------------------------------ */
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return
  if (e.key === 'Escape') {
    if (pickerCtx) return closePicker()
    $('#exportMenu').classList.remove('open')
    select(null)
    return
  }
  const item = selected()
  if (!item) return
  const step = (e.shiftKey ? 10 : 1) * (state.unit === 'mm' ? MM : 1)
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    removeItem(item)
    e.preventDefault()
  } else if (moves[e.key]) {
    item.x += moves[e.key][0]
    item.y += moves[e.key][1]
    updateDraggedElement(item)
    e.preventDefault()
  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
    duplicateItem(item)
    e.preventDefault()
  }
})

/* ------------------------------------------------------------------ *
 *  Sidebar & toolbar controls
 * ------------------------------------------------------------------ */
$('#addGuideX').onclick = () => (state.guidesX.push(pageSize().w / 2), renderGuides())
$('#addGuideY').onclick = () => (state.guidesY.push(pageSize().h / 2), renderGuides())
$('#showGrid').onchange = (e) => ((state.showGrid = e.target.checked), renderGrid())
$('#snapGrid').onchange = (e) => (state.snap = e.target.checked)
$('#gridSize').oninput = (e) => {
  const v = +e.target.value
  if (v > 0) {
    state.gridPx = Math.max(2, fromUnit(v))
    renderGrid()
  }
}
$('#pagePreset').onchange = () => (applySize(), zoomToFit())
$('#orientation').onchange = () => (applySize(), zoomToFit())
$('#layoutPreset').onchange = renderLayout

document.querySelectorAll('[data-unit]').forEach(
  (b) =>
    (b.onclick = () => {
      state.unit = b.dataset.unit
      document.querySelectorAll('[data-unit]').forEach((x) => x.classList.toggle('active', x === b))
      $('#gridUnit').textContent = state.unit
      $('#gridSize').value = val(state.gridPx)
      renderRulers()
      renderGuideList()
      renderProperties()
    }),
)

function setZoom(z) {
  state.zoom = clamp(z, 0.25, 3)
  shell.style.transform = `scale(${state.zoom})`
  shell.style.setProperty('--hz', 1 / state.zoom) // handles keep a constant on-screen size
  $('#zoomLabel').textContent = Math.round(state.zoom * 100) + '%'
  $('#zoomRange').value = Math.round(state.zoom * 100)
  layoutStage()
  renderRulers()
  renderSelection()
}

function zoomToFit() {
  const s = pageSize()
  const availW = area.clientWidth - RULER - 60
  const availH = area.clientHeight - 52 - RULER - 40
  setZoom(Math.floor(Math.min(availW / s.w, availH / s.h) * 100) / 100 || 0.78)
}

$('#zoomOut').onclick = () => setZoom(state.zoom - 0.1)
$('#zoomIn').onclick = () => setZoom(state.zoom + 0.1)
$('#zoomRange').oninput = (e) => setZoom(+e.target.value / 100)
$('#zoomFit').onclick = zoomToFit
area.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    setZoom(state.zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1))
  },
  { passive: false },
)

/* ------------------------------------------------------------------ *
 *  Insert
 * ------------------------------------------------------------------ */
function centered(w, h) {
  const s = pageSize()
  const n = (state.items.length % 6) * 14
  return { x: (s.w - w) / 2 + n, y: (s.h - h) / 2 + n, w, h }
}

$('#textBtn').onclick = () => addItem({ id: uid(), type: 'text', ...centered(240, 50), text: 'Enter text', font: 18, color: '#111827', bold: false, family: FONTS[0][1], align: 'left', pad: 4, borderW: 0, borderStyle: 'solid', borderColor: '#111827', radius: 0, r: 0 })
$('#topBtn').onclick = () => addItem({ id: uid(), type: 'top', ...centered(150, 180), r: 0 })
$('#fragileBtn').onclick = () => addItem({ id: uid(), type: 'fragile', ...centered(180, 180), r: 0 })
$('#importBtn').onclick = () => $('#fileInput').click()

/** `orig` is the original physical size of the image in editor px (mm × 3). */
function addImage(src, nw, nh, name, orig) {
  const s = pageSize()
  let w = s.w * 0.6
  let h = (w * nh) / nw
  if (h > s.h * 0.6) {
    h = s.h * 0.6
    w = (h * nw) / nh
  }
  addItem({ id: uid(), type: 'image', name, src, ...centered(w, h), r: 0, crop: { ...FULL }, origW: orig.w, origH: orig.h })
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image could not be loaded'))
    img.src = url
  })
}

async function pdfToImage(file) {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString()
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const p = await pdf.getPage(1)
  const page1 = p.getViewport({ scale: 1 }) // PDF points (1/72 inch) → original physical size
  const viewport = p.getViewport({ scale: 2 })
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  await p.render({ canvas, viewport }).promise
  const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'))
  const ptToPx = (25.4 / 72) * MM
  return { url: URL.createObjectURL(blob), w: canvas.width, h: canvas.height, orig: { w: page1.width * ptToPx, h: page1.height * ptToPx } }
}

async function importFile(file) {
  try {
    if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
      const { url, w, h, orig } = await pdfToImage(file)
      addImage(url, w, h, file.name, orig)
    } else if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file)
      const img = await loadImage(url)
      const nw = img.naturalWidth || 1
      const nh = img.naturalHeight || 1
      // images carry no reliable DPI information, so 1 image px = 1 CSS px (96 dpi)
      const pxToPx = (25.4 / 96) * MM
      addImage(url, nw, nh, file.name, { w: nw * pxToPx, h: nh * pxToPx })
    } else {
      alert(`"${file.name}" is not an image or PDF.`)
    }
  } catch (err) {
    console.error(err)
    alert(`Could not import "${file.name}".`)
  }
}

async function importFiles(files) {
  for (const f of files) await importFile(f)
}

$('#fileInput').onchange = async (e) => {
  const files = [...e.target.files]
  e.target.value = ''
  await importFiles(files)
}
area.addEventListener('dragover', (e) => {
  if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault()
})
area.addEventListener('drop', (e) => {
  if (!e.dataTransfer || !e.dataTransfer.files.length) return
  e.preventDefault()
  importFiles([...e.dataTransfer.files])
})

/* ------------------------------------------------------------------ *
 *  Print & export
 * ------------------------------------------------------------------ */
function finishCrops() {
  let changed = false
  for (const i of state.items) {
    if (i.cropping) (endCrop(i), (changed = true))
  }
  if (changed) {
    renderItems()
    renderProperties()
  }
}

window.addEventListener('beforeprint', finishCrops)
$('#printBtn').onclick = () => window.print()

const menu = $('#exportMenu')
$('#exportBtn').onclick = (e) => {
  e.stopPropagation()
  menu.classList.toggle('open')
}
document.addEventListener('click', () => menu.classList.remove('open'))

/** "2026-12-05_14-32" (local time, hours and minutes) */
function timestamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`
}

function download(href, name) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
}

/** Renders a clean copy of the page (no grid, guides, handles, zoom) to a canvas. */
async function renderCanvas() {
  const { default: html2canvas } = await import('html2canvas')
  const holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;left:-100000px;top:0;'
  const clone = page.cloneNode(true)
  clone.removeAttribute('id')
  clone.classList.remove('grid-visible')
  clone.querySelectorAll('.guide,.layout-line,.layout-label,.sel-overlay').forEach((e) => e.remove())
  clone.querySelectorAll('.selected').forEach((e) => e.classList.remove('selected'))
  holder.append(clone)
  document.body.append(holder)
  try {
    return await html2canvas(clone, { scale: 4, backgroundColor: '#ffffff', useCORS: true, logging: false })
  } finally {
    holder.remove()
  }
}

document.querySelectorAll('[data-export]').forEach((b) => {
  b.onclick = async () => {
    const btn = $('#exportBtn')
    btn.disabled = true
    btn.textContent = 'Exporting…'
    try {
      finishCrops()
      const canvas = await renderCanvas()
      if (b.dataset.export === 'png') {
        const blob = await new Promise((res) => canvas.toBlob(res, 'image/png'))
        const url = URL.createObjectURL(blob)
        download(url, `print-layout_${timestamp()}.png`)
        setTimeout(() => URL.revokeObjectURL(url), 5000)
      } else {
        const { jsPDF } = await import('jspdf')
        const s = pageSize()
        const pdf = new jsPDF({ orientation: s.w > s.h ? 'l' : 'p', unit: 'mm', format: [s.wmm, s.hmm], compress: true })
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, s.wmm, s.hmm, undefined, 'FAST')
        pdf.save(`print-layout_${timestamp()}.pdf`)
      }
    } catch (err) {
      console.error(err)
      alert('Export failed. See the browser console for details.')
    } finally {
      btn.disabled = false
      btn.textContent = 'Export ▾'
    }
  }
})

/* ------------------------------------------------------------------ *
 *  Init
 * ------------------------------------------------------------------ */
applySize()
renderProperties()
zoomToFit()
window.addEventListener('resize', () => layoutStage())
