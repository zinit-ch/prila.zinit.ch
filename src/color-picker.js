/* In-page colour picker (saturation/hue, swatches, hex input). */
import { clamp, esc } from './core.js'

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
  <div class="cp-row"><span class="cp-preview"></span><input class="cp-hex" type="text" maxlength="7" spellcheck="false" aria-label="Farbcode (Hex)"></div>
  <div class="cp-swatches">${SWATCHES.map((c) => `<button type="button" data-c="${c}" style="background:${c}" title="${c}"></button>`).join('')}</div>`
document.body.append(pop)
let pickerCtx = null // { root, onChange, hsv }

export function setFieldColor(root, hex) {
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

export function closePicker() {
  pickerCtx = null
  pop.hidden = true
}

function openPicker(root, onChange) {
  if (pickerCtx && pickerCtx.root === root) return closePicker()
  pickerCtx = { root, onChange, hsv: hexToHsv(root.dataset.color) }
  pop.hidden = false
  paintPicker()
  placePicker()
}

function placePicker() {
  const r = pickerCtx.root.getBoundingClientRect()
  const pw = pop.offsetWidth
  const ph = pop.offsetHeight
  const left = clamp(r.left, 8, window.innerWidth - pw - 8)
  const below = r.bottom + 6
  const top = below + ph <= window.innerHeight - 8 ? below : Math.max(8, Math.min(r.top - ph - 6, window.innerHeight - ph - 8))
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
      el.removeEventListener('pointercancel', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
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
  if (e.key !== 'Escape' && e.key !== 'Enter') return
  e.stopPropagation()
  closePicker()
})
document.addEventListener(
  'pointerdown',
  (e) => {
    if (pickerCtx && !pop.contains(e.target) && !pickerCtx.root.contains(e.target)) closePicker()
  },
  true,
)
window.addEventListener('resize', () => {
  // the on-screen keyboard also resizes the window; keep the picker open while typing in it
  if (!pickerCtx) return
  if (pop.contains(document.activeElement)) placePicker()
  else closePicker()
})
document.querySelectorAll('.side').forEach((s) => s.addEventListener('scroll', closePicker))

export function colorField(id, label, value) {
  const v = esc(value)
  return `<div class="field"><span>${label}</span><div class="color-field" id="${id}" data-color="${v}"><button type="button" class="color-swatch" style="background:${v}" title="Farbe wählen" aria-label="Farbe wählen"></button><input class="color-hex" type="text" value="${v}" maxlength="7" spellcheck="false" aria-label="Farbcode (Hex)"></div></div>`
}

/** Wires a colorField(): swatch opens the picker, the hex input accepts typed codes. */
export function initColorField(root, onChange) {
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


export const pickerOpen = () => !!pickerCtx
