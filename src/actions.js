/* Operations on objects that involve both the page and the panels. */
import { GRID_FRONT, endCrop, getStack, selected, setStack, startCrop, state, uid } from './core.js'
import { renderLayers, renderProperties } from './panels.js'
import { markSelected, renderItem, renderItems } from './render.js'

export function select(id) {
  if (state.selected === id) return
  const prev = selected()
  state.selected = id
  if (prev?.cropping) {
    endCrop(prev)
    renderItem(prev)
  }
  markSelected()
  renderLayers()
  renderProperties()
}

export function addItem(item) {
  state.items.push(item)
  renderItems()
  select(item.id)
}

export function removeItem(item) {
  setStack(getStack().filter((i) => i !== item))
  if (state.selected === item.id) state.selected = null
  renderItems()
  renderProperties()
}

export function duplicateItem(item) {
  if (item.cropping) toggleCrop(item)
  addItem({ ...structuredClone(item), id: uid(), x: item.x + 20, y: item.y + 20 })
}

/** Moves an object, or the grid ('grid'), to a position in the stacking order (0 = back). */
export function reorder(entry, index) {
  const stack = getStack().filter((e) => e !== entry)
  stack.splice(index, 0, entry)
  setStack(stack)
  renderItems()
}

/** Brings an object in front of or behind all others; a grid at that edge keeps its place there. */
export function moveToEdge(item, front) {
  const { level } = state.grid
  const gridAtEdge = front ? level >= GRID_FRONT : level === 0
  reorder(item, front ? state.items.length - (gridAtEdge ? 1 : 0) : gridAtEdge ? 1 : 0)
}

export function toggleCrop(item) {
  if (item.cropping) endCrop(item)
  else startCrop(item)
  renderItem(item)
  renderProperties()
}

export function finishCrops() {
  state.items.filter((i) => i.cropping).forEach(toggleCrop)
}
