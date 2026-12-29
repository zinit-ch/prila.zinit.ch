/* Constants, state and pure geometry. Nothing in here touches the page. */

export const MM = 3 // internal editor pixels per millimetre
export const CSS_PX_PER_MM = 96 / 25.4 // real CSS pixels per millimetre
export const PT = (25.4 / 72) * MM // editor pixels per typographic point
export const SNAP_PX = 6 // snap distance in screen pixels
export const MIN_CROP = 0.05
export const FULL = { x: 0, y: 0, w: 1, h: 1 }
export const FORMATS = { A4: [210, 297], A5: [148.5, 210], Letter: [215.9, 279.4] }
export const FONTS = [
  ['Serifenlos (Arial)', 'Arial, Helvetica, sans-serif'],
  ['Serif (Georgia)', "Georgia, 'Times New Roman', serif"],
  ['Times New Roman', "'Times New Roman', Times, serif"],
  ['Monospace (Courier)', "'Courier New', Courier, monospace"],
  ['Verdana', 'Verdana, Geneva, sans-serif'],
  ['Trebuchet MS', "'Trebuchet MS', Helvetica, sans-serif"],
  ['Impact', "Impact, 'Arial Black', sans-serif"],
  ['Handschrift', "'Brush Script MT', 'Comic Sans MS', cursive"],
]
export const BORDER_STYLES = [['solid', 'Linie'], ['dashed', 'Gestrichelt'], ['dotted', 'Gepunktet'], ['double', 'Doppelt']]

export const GRID_FRONT = 1e6

export const state = {
  format: 'A4',
  orientation: 'portrait',
  layout: 'none',
  unit: 'mm',
  zoom: 0.78,
  snap: true,
  // level = number of objects below the grid; GRID_FRONT keeps it above objects added later
  grid: { show: true, print: false, px: 10 * MM, color: '#c9cfe0', opacity: 0.7, level: 0 },
  items: [], // back to front
  guidesX: [], // vertical guide lines (x positions)
  guidesY: [], // horizontal guide lines (y positions)
  selected: null,
}

export const $ = (s) => document.querySelector(s)
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'i' + Date.now() + Math.random().toString(16).slice(2))
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export const round = (n, digits = 2) => +n.toFixed(digits)

export const byId = (id) => state.items.find((i) => i.id === id)
export const selected = () => byId(state.selected)
/** Stacking order from back to front: all objects, with the string 'grid' where the grid lies. */
export function getStack() {
  const stack = [...state.items]
  stack.splice(state.grid.level, 0, 'grid')
  return stack
}

export function setStack(stack) {
  const index = stack.indexOf('grid')
  state.items = stack.filter((e) => e !== 'grid')
  const isFront = state.items.length ? index === state.items.length : state.grid.level >= GRID_FRONT
  state.grid.level = isFront ? GRID_FRONT : index
}

export const guidesOf = (axis) => (axis === 'x' ? state.guidesX : state.guidesY)

/* ---------- Units & page ---------- */
/** Editor px per displayed unit; "px" means CSS pixels at 96 dpi. */
export const unitPx = () => (state.unit === 'mm' ? MM : MM / CSS_PX_PER_MM)
export const toUnit = (n) => round(n / unitPx(), state.unit === 'mm' ? 2 : 1)
export const fromUnit = (n) => n * unitPx()

export function pageSize() {
  const [fw, fh] = FORMATS[state.format]
  const [wmm, hmm] = state.orientation === 'landscape' ? [fh, fw] : [fw, fh]
  return { wmm, hmm, w: wmm * MM, h: hmm * MM }
}

/** Dividing lines in page px. A4 portrait is cut across its long side → two A5 landscape blocks. */
export function layoutTargets() {
  const s = pageSize()
  const landscape = state.orientation === 'landscape'
  const t = { x: [], y: [] }
  if (state.layout === 'a6' || (state.layout === 'a5' && landscape)) t.x.push(s.w / 2)
  if (state.layout === 'a6' || (state.layout === 'a5' && !landscape)) t.y.push(s.h / 2)
  return t
}

/* ---------- Snapping ---------- */
export function snapTargets() {
  const s = pageSize()
  const lt = layoutTargets()
  return {
    x: [0, s.w / 2, s.w, ...state.guidesX, ...lt.x],
    y: [0, s.h / 2, s.h, ...state.guidesY, ...lt.y],
  }
}

/** Snaps an interval [pos, pos+size] (left/center/right edge) to targets, otherwise to the grid. */
export function snapPos(pos, size, targets) {
  if (!state.snap) return pos
  let best = null
  let bestD = SNAP_PX / state.zoom
  for (const off of [0, size / 2, size]) {
    for (const t of targets) {
      const d = Math.abs(pos + off - t)
      if (d < bestD) {
        bestD = d
        best = t - off
      }
    }
  }
  return best ?? Math.round(pos / state.grid.px) * state.grid.px
}

export function snapGuide(n, axis) {
  const s = pageSize()
  const length = axis === 'x' ? s.w : s.h
  let best = n
  if (state.snap) {
    const targets = [0, length / 4, length / 2, (length * 3) / 4, length, Math.round(n / state.grid.px) * state.grid.px]
    let bestD = SNAP_PX / state.zoom
    for (const p of targets) {
      const d = Math.abs(p - n)
      if (d < bestD) {
        bestD = d
        best = p
      }
    }
  }
  return clamp(best, 0, length)
}

/* ---------- Cropping & scaling ---------- */
/** The uncropped image frame in the item's own (unrotated) coordinates. */
function fullFrame(i) {
  const c = i.crop || FULL
  const w = i.w / c.w
  const h = i.h / c.h
  return { x: i.x - c.x * w, y: i.y - c.y * h, w, h }
}

const croppedFrame = (f, c) => ({ x: f.x + c.x * f.w, y: f.y + c.y * f.h, w: f.w * c.w, h: f.h * c.h })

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

export function startCrop(i) {
  i.crop = i.crop || { ...FULL }
  reframe(i, fullFrame(i))
  i.cropping = true
}

export function endCrop(i) {
  reframe(i, croppedFrame(i, i.crop))
  i.cropping = false
}

/** Sets a new crop region; outside crop mode the visible frame follows the crop. */
export function setCrop(i, c) {
  if (i.cropping) {
    i.crop = c
    return
  }
  const f = fullFrame(i)
  reframe(i, croppedFrame(f, c))
  i.crop = c
}

function resizeAroundCentre(i, w, h) {
  i.x += (i.w - w) / 2
  i.y += (i.h - h) / 2
  i.w = w
  i.h = h
}

/** Width of the uncropped image relative to its original size, in %. */
export function scalePct(i) {
  const fullW = i.cropping ? i.w : i.w / (i.crop || FULL).w
  return (fullW / i.origW) * 100
}

export function setScale(i, percent) {
  const k = percent / scalePct(i)
  resizeAroundCentre(i, i.w * k, i.h * k)
}

/** Restores the original physical size (and aspect ratio) around the image centre. */
export function setOriginalSize(i) {
  const c = i.cropping ? FULL : i.crop || FULL
  resizeAroundCentre(i, i.origW * c.w, i.origH * c.h)
}
