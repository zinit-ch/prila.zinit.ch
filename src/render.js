/* Draws the work area: page, rulers, zoom, guides, objects and the selection overlay. */
import { $, CSS_PX_PER_MM, FONTS, FULL, MM, PT, clamp, esc, fromUnit, guidesOf, layoutTargets, pageSize, round, selected, state, toUnit } from './core.js'
import { queueCommit } from './history.js'
import { renderGuideList, renderLayers, syncGridPanel, syncGuideRow } from './panels.js'

export const page = $('#page')
export const area = $('#canvasArea')
const shell = $('#pageShell')
const stage = $('#stage')
const printStyle = document.createElement('style')
document.head.append(printStyle)

export const RULER = 32 // ruler thickness in px (keep in sync with --ruler in style.css)
const GRID_LINE = 0.2 * MM // width of printed grid lines
const MIN_ZOOM = 0.1
const MAX_ZOOM = 3
let autoFit = true // refit when the window changes, until the user zooms manually

/* ---------- Page & stage ---------- */
/** Applies format, orientation and layout from the state. */
export function applyPage() {
  const s = pageSize()
  if (state.format !== 'A4') state.layout = 'none'
  $('#pagePreset').value = state.format
  $('#orientation').value = state.orientation
  $('#layoutPreset').value = state.layout
  $('#layoutPreset').disabled = state.format !== 'A4'

  for (const el of [page, shell]) {
    el.style.width = s.w + 'px'
    el.style.height = s.h + 'px'
  }
  // print: the page must be exactly wmm × hmm on paper
  shell.style.setProperty('--pw', s.wmm + 'mm')
  shell.style.setProperty('--ph', s.hmm + 'mm')
  shell.style.setProperty('--ps', (s.wmm * CSS_PX_PER_MM) / s.w)
  printStyle.textContent = `@page{size:${s.wmm}mm ${s.hmm}mm;margin:0}`

  state.guidesX = state.guidesX.map((p) => clamp(p, 0, s.w))
  state.guidesY = state.guidesY.map((p) => clamp(p, 0, s.h))
  renderGuides()
  renderLayout()
  renderGrid()
  zoomToFit()
  queueCommit()
}

const stageMargin = () => (area.clientWidth < 600 ? 12 : 28)

/** Sizes the scrollable stage, centres the page in it and redraws the rulers to match. */
function layoutStage() {
  const s = pageSize()
  const m = stageMargin()
  const w = s.w * state.zoom
  const h = s.h * state.zoom
  // height first: a vertical scrollbar reduces the width that is left
  stage.style.width = '0px'
  stage.style.height = RULER + 2 * m + h + 'px'
  const sw = Math.max(area.clientWidth, Math.ceil(RULER + 2 * m + w))
  stage.style.width = sw + 'px'
  const sh = Math.max(area.clientHeight, Math.ceil(RULER + 2 * m + h))
  stage.style.height = sh + 'px'
  const ox = Math.round((sw - RULER - w) / 2)
  const oy = Math.round((sh - RULER - h) / 2)
  shell.style.left = ox + 'px'
  shell.style.top = oy + 'px'
  buildTicks($('#topRuler'), s.w, 'x', ox)
  buildTicks($('#leftRuler'), s.h, 'y', oy)
}

/** Ruler step in displayed units, chosen so that labels never overlap. */
function rulerStep() {
  const steps = state.unit === 'mm' ? [5, 10, 20, 50, 100] : [20, 50, 100, 200, 500]
  return steps.find((s) => fromUnit(s) * state.zoom >= 30) || steps.at(-1)
}

function buildTicks(ruler, length, axis, offset) {
  const minor = fromUnit(rulerStep()) / 2
  const frag = document.createDocumentFragment()
  for (let n = 0; n * minor <= length + 0.01; n++) {
    const t = document.createElement('span')
    const major = n % 2 === 0
    t.className = 'tick ' + (major ? 'major' : 'minor')
    if (major) t.dataset.pos = Math.round(toUnit(n * minor))
    t.style[axis === 'x' ? 'left' : 'top'] = offset + n * minor * state.zoom + 'px'
    frag.append(t)
  }
  const mark = document.createElement('span')
  mark.className = `cursor-mark cursor-${axis}`
  frag.append(mark)
  ruler.replaceChildren(frag)
}

export const renderRulers = layoutStage

export function renderGrid() {
  page.querySelector('.grid-layer')?.remove()
  const { show, print, px, color, opacity, level } = state.grid
  const s = pageSize()
  if (show) {
    let d = ''
    for (let x = px; x < s.w - 0.01; x += px) d += `M${round(x, 3)} 0V${s.h}`
    for (let y = px; y < s.h - 0.01; y += px) d += `M0 ${round(y, 3)}H${s.w}`
    // one path, so crossings are not darker; the width attribute applies on paper, style.css overrides it on screen
    const html = `<svg xmlns="http://www.w3.org/2000/svg" class="grid-layer ${print ? 'printable' : ''}" width="${s.w}" height="${s.h}" viewBox="0 0 ${s.w} ${s.h}" aria-hidden="true"><path d="${d}" fill="none" stroke="${esc(color)}" stroke-opacity="${opacity}" stroke-width="${GRID_LINE}"/></svg>`
    const above = page.querySelectorAll('.canvas-item')[level]
    if (above) above.insertAdjacentHTML('beforebegin', html)
    else page.insertAdjacentHTML('beforeend', html)
  }
  syncGridPanel()
  queueCommit()
}

/* ---------- Zoom ---------- */
/** Zooms while keeping the page point under `anchor` (client coordinates, default: view centre) in place. */
export function setZoom(z, anchor) {
  autoFit = false
  const view = area.getBoundingClientRect()
  const a = anchor || { x: view.left + (view.width + RULER) / 2, y: view.top + (view.height + RULER) / 2 }
  const r0 = page.getBoundingClientRect()
  const px = (a.x - r0.left) / state.zoom
  const py = (a.y - r0.top) / state.zoom
  applyZoom(z)
  const r1 = page.getBoundingClientRect()
  area.scrollLeft += r1.left + px * state.zoom - a.x
  area.scrollTop += r1.top + py * state.zoom - a.y
}

function applyZoom(z) {
  state.zoom = clamp(z, MIN_ZOOM, MAX_ZOOM)
  shell.style.transform = `scale(${state.zoom})`
  shell.style.setProperty('--hz', 1 / state.zoom) // lines and handles keep a constant on-screen size
  $('#zoomLabel').textContent = Math.round(state.zoom * 100) + '%'
  $('#zoomRange').value = Math.round(state.zoom * 100)
  layoutStage()
  renderSelection()
}

export function zoomToFit() {
  const s = pageSize()
  const m = stageMargin()
  const z = Math.min((area.offsetWidth - RULER - 2 * m) / s.w, (area.offsetHeight - RULER - 2 * m) / s.h)
  applyZoom(Math.floor(z * 200) / 200)
  autoFit = true
}

let lastSize = ''
new ResizeObserver(() => {
  const size = area.offsetWidth + 'x' + area.offsetHeight
  if (size === lastSize || !area.offsetWidth) return
  lastSize = size
  if (autoFit) zoomToFit()
  else layoutStage()
}).observe(area)

/* ---------- Layout presets ---------- */
export function renderLayout() {
  page.querySelectorAll('.layout-line,.layout-label').forEach((e) => e.remove())
  if (state.layout === 'none') return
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
  for (const c of cols) for (const r of rows) add('layout-label', { left: c + '%', top: r + '%' }, state.layout.toUpperCase())
}

/* ---------- Guides ---------- */
export function renderGuides() {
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
  queueCommit()
}

/** Moves one guide without rebuilding elements (keeps touch drags and input focus alive). */
export function moveGuide(axis, index, pos) {
  guidesOf(axis)[index] = pos
  const line = page.querySelector(`.guide[data-axis="${axis}"][data-index="${index}"]`)
  if (line) line.style[axis === 'x' ? 'left' : 'top'] = pos + 'px'
  syncGuideRow(axis, index)
  queueCommit()
}

/* ---------- Objects ---------- */
const TOP_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true"><polygon points="32,3 58,31 43,31 43,61 21,61 21,31 6,31" fill="#111"/></svg>`
const FRAGILE_SVG = `<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="#111" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round">
  <path d="M15 5H49C49 22 43 32 32 32C21 32 15 22 15 5Z"/><path d="M32 5L27 14L36 20L30 28"/>
  <path d="M32 32V43L28 47"/><path d="M35 48V58"/><path d="M21 59H45"/><path d="M52 40L58 36M54 48L61 49"/></svg>`

function placeEl(el, item) {
  Object.assign(el.style, {
    left: item.x + 'px',
    top: item.y + 'px',
    width: item.w + 'px',
    height: item.h + 'px',
    transform: `rotate(${item.r || 0}deg)`,
    display: item.hidden ? 'none' : '',
  })
  const label = el.querySelector('.label-art strong')
  if (label) label.style.fontSize = Math.max(8, Math.min(item.w * 0.2, item.h * 0.15)) + 'px'
  if (!item.cropping) return
  const c = item.crop
  Object.assign(el.querySelector('.crop-selection').style, { left: c.x * 100 + '%', top: c.y * 100 + '%', width: c.w * 100 + '%', height: c.h * 100 + '%' })
  el.querySelector('.crop-bright').style.clipPath = `inset(${c.y * 100}% ${(1 - c.x - c.w) * 100}% ${(1 - c.y - c.h) * 100}% ${c.x * 100}%)`
}

function itemHtml(item) {
  if (item.type === 'text') {
    const css = [
      `font-size:${item.font * PT}px`,
      `color:${item.color}`,
      `font-weight:${item.bold ? 700 : 400}`,
      `font-family:${item.family || FONTS[0][1]}`,
      `padding:${item.pad}px`,
      `border-radius:${item.radius}px`,
      item.borderW > 0 ? `border:${item.borderW * PT}px ${item.borderStyle} ${item.borderColor}` : '',
    ].join(';')
    return `<div class="text-content" style="${esc(css)}"><div style="width:100%;text-align:${item.align}">${esc(item.text)}</div></div>`
  }
  if (item.type === 'top') return `<div class="label-art">${TOP_SVG}<strong>TOP</strong></div>`
  if (item.type === 'fragile') return `<div class="label-art">${FRAGILE_SVG}<strong>FRAGILE</strong></div>`
  if (item.cropping) {
    return `<div class="image-window crop-editor"><img class="crop-source" src="${item.src}" alt="" draggable="false"><img class="crop-bright" src="${item.src}" alt="" draggable="false"><div class="crop-selection"></div></div>`
  }
  const c = item.crop || FULL
  return `<div class="image-window"><img src="${item.src}" alt="" draggable="false" style="width:${100 / c.w}%;height:${100 / c.h}%;left:${(-c.x / c.w) * 100}%;top:${(-c.y / c.h) * 100}%"></div>`
}

function buildItem(item) {
  const el = document.createElement('div')
  el.className = 'canvas-item' + (item.id === state.selected ? ' selected' : '') + (item.cropping ? ' cropping' : '')
  el.dataset.id = item.id
  el.innerHTML = itemHtml(item)
  placeEl(el, item)
  return el
}

const itemEl = (id) => page.querySelector(`.canvas-item[data-id="${id}"]`)

/** Rebuilds all objects and the layer list (after adding, removing or reordering). */
export function renderItems() {
  page.querySelectorAll('.canvas-item').forEach((e) => e.remove())
  page.append(...state.items.map(buildItem))
  renderGrid()
  renderSelection()
  renderLayers()
  queueCommit()
}

/** Rebuilds a single object after its content or style changed. */
export function renderItem(item) {
  itemEl(item.id)?.replaceWith(buildItem(item))
  renderSelection()
  queueCommit()
}

/** Only moves/resizes an existing object; cheap enough to run on every pointer move. */
export function moveItem(item) {
  const el = itemEl(item.id)
  if (el) placeEl(el, item)
  renderSelection()
  queueCommit()
}

export function markSelected() {
  page.querySelectorAll('.canvas-item').forEach((el) => el.classList.toggle('selected', el.dataset.id === state.selected))
  renderSelection()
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

export function renderSelection() {
  const item = selected()
  const key = item && !item.hidden ? item.id + (item.cropping ? ':crop' : '') : ''
  let ov = page.querySelector('.sel-overlay')
  if (ov && ov.dataset.key !== key) {
    ov.remove()
    ov = null
  }
  if (!key) return
  if (!ov) {
    ov = document.createElement('div')
    ov.className = 'sel-overlay'
    ov.dataset.id = item.id
    ov.dataset.key = key
    const handles = (keys, cls) => Object.keys(keys).map((k) => `<span class="${cls}" data-corner="${k}"></span>`).join('')
    ov.innerHTML = item.cropping ? handles(CROP_HANDLES, 'crop-handle') : handles(RESIZE_CORNERS, 'handle') + '<span class="rotate-handle"></span>'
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
