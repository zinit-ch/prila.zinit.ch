/* Pointer, touch, wheel and keyboard interaction on the work area. */
import { $, FULL, MIN_CROP, MM, byId, clamp, fromUnit, guidesOf, pageSize, selected, snapGuide, snapPos, snapTargets, state } from './core.js'
import { duplicateItem, removeItem, select } from './actions.js'
import { flush, redo, undo } from './history.js'
import { syncProps } from './panels.js'
import { area, moveGuide, moveItem, page, renderGuides, setZoom } from './render.js'
import { showPanel } from './ui.js'

let drag = null // { kind, pointerId, ox, oy, moved, … }
let pinch = null // { dist, zoom, x, y }
const touches = new Map() // active touch points on the work area

export const isDragging = () => !!(drag || pinch)

/* ---------- Start ---------- */
const DRAG_THRESHOLD = { mouse: 2, pen: 4, touch: 7 } // px before a press becomes a drag

function begin(e, kind, props = {}) {
  drag = { kind, pointerId: e.pointerId, ox: e.clientX, oy: e.clientY, moved: false, threshold: DRAG_THRESHOLD[e.pointerType] ?? 2, ...props }
}

/** Stops the current drag and puts everything back the way it was before. */
function cancelDrag() {
  if (!drag) return
  const d = drag
  drag = null
  if (d.kind === 'guide') {
    if (d.isNew) {
      guidesOf(d.axis).splice(d.index, 1)
      renderGuides()
    } else moveGuide(d.axis, d.index, d.start)
  } else if (d.item && d.moved) {
    Object.assign(d.item, d.before)
    moveItem(d.item)
    syncProps(d.item)
  }
}

const guidePos = (axis, e) => {
  const rect = page.getBoundingClientRect()
  return (axis === 'x' ? e.clientX - rect.left : e.clientY - rect.top) / state.zoom
}

function startPinch() {
  cancelDrag()
  const [a, b] = [...touches.values()]
  pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: state.zoom, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

area.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') {
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (touches.size === 2) startPinch()
    if (touches.size > 1) return
  }
  if (e.target === area) return // scrollbar
  document.activeElement?.blur?.() // finish typing, so that shortcuts apply to the page again
  if (e.button === 1) {
    e.preventDefault()
    return begin(e, 'pan', { left: area.scrollLeft, top: area.scrollTop })
  }
  if (e.button !== 0) return
  e.preventDefault()

  // pull a new guide out of a ruler: top ruler → horizontal line, left ruler → vertical line
  const ruler = e.target.closest('.ruler')
  if (ruler) {
    const axis = ruler.id === 'topRuler' ? 'y' : 'x'
    const raw = guidePos(axis, e)
    const list = guidesOf(axis)
    list.push(snapGuide(raw, axis))
    begin(e, 'guide', { axis, index: list.length - 1, raw, isNew: true, threshold: 0 })
    return renderGuides()
  }
  const guideEl = e.target.closest('.guide')
  if (guideEl) {
    const { axis } = guideEl.dataset
    const index = +guideEl.dataset.index
    return begin(e, 'guide', { axis, index, start: guidesOf(axis)[index], raw: 0 })
  }

  const item = byId(e.target.closest('.canvas-item, .sel-overlay')?.dataset.id)
  if (!item) {
    // touch: drag on empty space scrolls, a tap deselects (on release)
    if (e.pointerType === 'touch') begin(e, 'pan', { left: area.scrollLeft, top: area.scrollTop, tap: true })
    else select(null)
    return
  }
  select(item.id)
  startItemDrag(e, item)
})

/** On objects that are small on screen the handles' hit areas cover the whole object. A press nearer to the
 *  centre than to the handle then means the object itself. */
function pressTarget(e, item) {
  if (!e.target.matches('.handle, .rotate-handle, .crop-handle')) return e.target
  const el = page.querySelector(`.canvas-item[data-id="${item.id}"]`)
  const body = el.querySelector('.crop-selection') || el
  const distance = (node) => {
    const r = node.getBoundingClientRect()
    return Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
  }
  return distance(body) < distance(e.target) ? body : e.target
}

function startItemDrag(e, item) {
  const { x, y, w, h, r = 0 } = item
  const crop = item.crop ? { ...item.crop } : undefined
  const base = { item, before: { x, y, w, h, r, ...(crop && { crop }) } }
  const target = pressTarget(e, item)
  const corner = target.dataset.corner
  const a = (r * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)

  if (target.closest('.rotate-handle')) {
    const rect = page.getBoundingClientRect()
    const cx = rect.left + (x + w / 2) * state.zoom
    const cy = rect.top + (y + h / 2) * state.zoom
    begin(e, 'rotate', { ...base, cx, cy, startAngle: Math.atan2(e.clientY - cy, e.clientX - cx) })
  } else if (target.closest('.handle')) {
    const sx = corner[1] === 'l' ? -1 : 1
    const sy = corner[0] === 't' ? -1 : 1
    const toWorld = (lx, ly) => ({ x: x + w / 2 + cos * lx - sin * ly, y: y + h / 2 + sin * lx + cos * ly })
    begin(e, 'resize', { ...base, sx, sy, cos, sin, anchor: toWorld((-sx * w) / 2, (-sy * h) / 2), handle: toWorld((sx * w) / 2, (sy * h) / 2) })
  } else if (target.closest('.crop-handle')) {
    begin(e, 'crop', { ...base, corner, cos, sin })
  } else if (target.closest('.crop-selection')) {
    begin(e, 'cropMove', { ...base, cos, sin })
  } else {
    begin(e, 'move', base)
  }
}

/* ---------- Move ---------- */
window.addEventListener('pointermove', (e) => {
  if (touches.has(e.pointerId)) touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pinch) return movePinch()
  if (!drag || e.pointerId !== drag.pointerId) return
  const sdx = e.clientX - drag.ox
  const sdy = e.clientY - drag.oy
  if (!drag.moved && Math.hypot(sdx, sdy) < drag.threshold) return
  drag.moved = true

  if (drag.kind === 'pan') {
    area.scrollLeft = drag.left - sdx
    area.scrollTop = drag.top - sdy
  } else if (drag.kind === 'guide') {
    drag.raw = guidePos(drag.axis, e)
    moveGuide(drag.axis, drag.index, snapGuide(drag.raw, drag.axis))
  } else {
    DRAG[drag.kind](drag, sdx / state.zoom, sdy / state.zoom, e)
    moveItem(drag.item)
    syncProps(drag.item)
  }
})

function movePinch() {
  if (touches.size < 2) return
  const [a, b] = [...touches.values()]
  const x = (a.x + b.x) / 2
  const y = (a.y + b.y) / 2
  area.scrollLeft -= x - pinch.x
  area.scrollTop -= y - pinch.y
  pinch.x = x
  pinch.y = y
  setZoom((pinch.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.dist, { x, y })
}

/** Pointer delta in the item's local (rotated) axes, relative to the full image frame. */
const localDelta = (d, dx, dy) => [(dx * d.cos + dy * d.sin) / d.item.w, (-dx * d.sin + dy * d.cos) / d.item.h]

const DRAG = {
  move(d, dx, dy, e) {
    let x = d.before.x + dx
    let y = d.before.y + dy
    if (!d.before.r && !e.altKey) {
      const targets = snapTargets()
      x = snapPos(x, d.item.w, targets.x)
      y = snapPos(y, d.item.h, targets.y)
    }
    Object.assign(d.item, { x, y })
  },

  rotate(d, dx, dy, e) {
    const angle = Math.atan2(e.clientY - d.cy, e.clientX - d.cx) - d.startAngle
    let r = d.before.r + (angle * 180) / Math.PI
    const right = Math.round(r / 90) * 90
    if (e.shiftKey) r = Math.round(r / 15) * 15
    else if (!e.altKey && Math.abs(r - right) < 2) r = right // settle on right angles
    r = ((((r + 180) % 360) + 360) % 360) - 180
    d.item.r = Math.round(r * 10) / 10
  },

  resize(d, dx, dy, e) {
    const { sx, sy, cos, sin, anchor, before } = d
    let hx = d.handle.x + dx
    let hy = d.handle.y + dy
    if (!before.r && !e.altKey) {
      const targets = snapTargets()
      hx = snapPos(hx, 0, targets.x)
      hy = snapPos(hy, 0, targets.y)
    }
    const vx = hx - anchor.x
    const vy = hy - anchor.y
    let w = Math.max(MM, sx * (cos * vx + sin * vy))
    let h = Math.max(MM, sy * (-sin * vx + cos * vy))
    if (!!d.item.keepRatio !== e.shiftKey) {
      const k = Math.max(w / before.w, h / before.h)
      w = before.w * k
      h = before.h * k
    }
    const lx = (sx * w) / 2
    const ly = (sy * h) / 2
    Object.assign(d.item, { w, h, x: anchor.x + cos * lx - sin * ly - w / 2, y: anchor.y + sin * lx + cos * ly - h / 2 })
  },

  crop(d, dx, dy) {
    const [ldx, ldy] = localDelta(d, dx, dy)
    const s = d.before.crop || FULL
    let l = s.x
    let t = s.y
    let r = s.x + s.w
    let b = s.y + s.h
    if (d.corner.includes('l')) l = clamp(l + ldx, 0, r - MIN_CROP)
    if (d.corner.includes('r')) r = clamp(r + ldx, l + MIN_CROP, 1)
    if (d.corner.includes('t')) t = clamp(t + ldy, 0, b - MIN_CROP)
    if (d.corner.includes('b')) b = clamp(b + ldy, t + MIN_CROP, 1)
    d.item.crop = { x: l, y: t, w: r - l, h: b - t }
  },

  cropMove(d, dx, dy) {
    const [ldx, ldy] = localDelta(d, dx, dy)
    const s = d.before.crop
    d.item.crop = { ...s, x: clamp(s.x + ldx, 0, 1 - s.w), y: clamp(s.y + ldy, 0, 1 - s.h) }
  },
}

/* ---------- End ---------- */
function release(e) {
  touches.delete(e.pointerId)
  if (pinch) {
    if (!touches.size) pinch = null // wait for all fingers, so the last one doesn't start moving things
    return
  }
  if (!drag || e.pointerId !== drag.pointerId) return
  if (e.type === 'pointercancel') return cancelDrag()
  const d = drag
  drag = null
  if (d.kind === 'guide') {
    const s = pageSize()
    const length = d.axis === 'x' ? s.w : s.h
    // dropping a guide outside the page (e.g. back onto the ruler) removes it
    if ((d.moved || d.isNew) && (d.raw < -10 || d.raw > length + 10)) {
      guidesOf(d.axis).splice(d.index, 1)
      renderGuides()
    }
  } else if (d.tap && !d.moved) {
    select(null)
  }
  flush()
}
window.addEventListener('pointerup', release)
window.addEventListener('pointercancel', release)

// double-click on text jumps to its text field
area.addEventListener('dblclick', (e) => {
  const item = byId(e.target.closest('.canvas-item, .sel-overlay')?.dataset.id)
  if (item?.type !== 'text') return
  showPanel('props')
  $('#ptext').focus()
  $('#ptext').select()
})

// cursor position marks on both rulers
area.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return
  const top = $('#topRuler').getBoundingClientRect()
  const left = $('#leftRuler').getBoundingClientRect()
  $('.cursor-x').style.cssText = `display:block;left:${e.clientX - top.left}px`
  $('.cursor-y').style.cssText = `display:block;top:${e.clientY - left.top}px`
})
area.addEventListener('pointerleave', () => document.querySelectorAll('.cursor-mark').forEach((m) => (m.style.display = 'none')))

area.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    // a mouse wheel notch is ±100, trackpad pinches send many small deltas
    setZoom(state.zoom * Math.exp(-clamp(e.deltaY, -25, 25) * 0.006), { x: e.clientX, y: e.clientY })
  },
  { passive: false },
)

/* ---------- Keyboard ---------- */
const isTyping = (el) => ['TEXTAREA', 'SELECT'].includes(el.tagName) || (el.tagName === 'INPUT' && el.type !== 'checkbox')

window.addEventListener('keydown', (e) => {
  if (isTyping(e.target) || $('dialog[open]')) return
  const mod = e.ctrlKey || e.metaKey
  const key = e.key.toLowerCase()
  if (mod && (key === 'z' || key === 'y')) {
    e.preventDefault()
    if (key === 'y' || e.shiftKey) redo()
    else undo()
    return
  }
  if (e.key === 'Escape') return isDragging() ? cancelDrag() : select(null)
  const item = selected()
  if (!item || isDragging()) return
  const step = fromUnit(e.shiftKey ? 10 : 1)
  const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
  if (e.key === 'Delete' || e.key === 'Backspace') {
    removeItem(item)
  } else if (moves[e.key] && !mod) {
    item.x += moves[e.key][0]
    item.y += moves[e.key][1]
    moveItem(item)
    syncProps(item)
  } else if (mod && key === 'd') {
    duplicateItem(item)
  } else return
  e.preventDefault()
})
