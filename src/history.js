/* Undo/redo. Every change queues a debounced snapshot; identical snapshots are dropped, so callers never
 * have to describe what they changed. Image data stays in blob URLs, which keeps snapshots tiny. */
import { $, endCrop, state } from './core.js'

const LIMIT = 100
const KEYS = ['format', 'orientation', 'layout', 'grid', 'items', 'guidesX', 'guidesY']
let stack = []
let index = -1
let savedKey = ''
let timer = 0
let busy = () => false
let onRestore = () => {}

function snapshot() {
  const data = structuredClone(Object.fromEntries(KEYS.map((k) => [k, state[k]])))
  data.items.forEach((i) => i.cropping && endCrop(i)) // crop mode itself is not a document change
  data.items.forEach((i) => delete i.cropping)
  // rounding hides float noise from entering and leaving crop mode
  return { data, key: JSON.stringify(data, (_, v) => (typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v)) }
}

function updateButtons() {
  $('#undoBtn').disabled = index <= 0
  $('#redoBtn').disabled = index >= stack.length - 1
}

export function commit() {
  clearTimeout(timer)
  timer = 0
  const s = snapshot()
  if (stack[index]?.key === s.key) return
  stack = [...stack.slice(0, index + 1), s].slice(-LIMIT)
  index = stack.length - 1
  updateButtons()
}

export function queueCommit() {
  clearTimeout(timer)
  timer = setTimeout(() => (busy() ? queueCommit() : commit()), 350)
}

/** Closes a pending step, so that whatever comes next can be undone separately. */
export const flush = () => timer && !busy() && commit()

function go(step) {
  if (busy()) return
  flush()
  if (!stack[index + step]) return
  index += step
  const before = { format: state.format, orientation: state.orientation }
  Object.assign(state, structuredClone(stack[index].data))
  onRestore(before.format !== state.format || before.orientation !== state.orientation)
  clearTimeout(timer) // the re-render queued a commit of what we just restored
  timer = 0
  updateButtons()
}

export const undo = () => go(-1)
export const redo = () => go(1)

export function initHistory(options) {
  busy = options.busy
  onRestore = options.onRestore
  commit()
  markSaved()
  window.addEventListener('pointerdown', flush, true)
}

/** Remembers the current document as exported, so leaving the page no longer warns. */
export const markSaved = () => (savedKey = snapshot().key)
export const hasUnsavedWork = () => state.items.length > 0 && snapshot().key !== savedKey
