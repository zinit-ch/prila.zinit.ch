/* Entry point: connects the controls to the editor. */
import { $, byId, fromUnit, pageSize, state, toUnit } from './core.js'
import { finishCrops } from './actions.js'
import { addLabel, addText, exportPage, importFiles } from './files.js'
import { hasUnsavedWork, initHistory, redo, undo } from './history.js'
import { isDragging } from './interaction.js'
import { renderGuideList, renderProperties } from './panels.js'
import { applyPage, renderGrid, renderGuides, renderItems, renderLayout, renderRulers, setZoom, zoomToFit } from './render.js'
import { initSpinners, initTabs, initTheme, showPanel } from './ui.js'

/* ---------- Page, grid & guides ---------- */
$('#pagePreset').onchange = (e) => ((state.format = e.target.value), applyPage())
$('#orientation').onchange = (e) => ((state.orientation = e.target.value), applyPage())
$('#layoutPreset').onchange = (e) => ((state.layout = e.target.value), applyPage())
$('#showGrid').onchange = (e) => ((state.showGrid = e.target.checked), renderGrid())
$('#snapGrid').onchange = (e) => (state.snap = e.target.checked)
$('#gridSize').oninput = (e) => {
  const v = +e.target.value
  if (!(v > 0)) return
  state.gridPx = Math.max(2, fromUnit(v))
  renderGrid()
}
$('#addGuideX').onclick = () => (state.guidesX.push(pageSize().w / 2), renderGuides())
$('#addGuideY').onclick = () => (state.guidesY.push(pageSize().h / 2), renderGuides())

/* ---------- Toolbar ---------- */
const unitButtons = document.querySelectorAll('[data-unit]')
unitButtons.forEach((b) => {
  b.onclick = () => {
    state.unit = b.dataset.unit
    unitButtons.forEach((x) => x.classList.toggle('active', x === b))
    $('#gridUnit').textContent = state.unit
    $('#gridSize').value = toUnit(state.gridPx)
    renderRulers()
    renderGuideList()
    renderProperties()
  }
})
$('#zoomOut').onclick = () => setZoom(state.zoom / 1.15)
$('#zoomIn').onclick = () => setZoom(state.zoom * 1.15)
$('#zoomRange').oninput = (e) => setZoom(+e.target.value / 100)
$('#zoomFit').onclick = zoomToFit

/* ---------- Insert ---------- */
/** On small screens the open sheet switches to the new object's properties. */
const insert = (fn) => () => {
  fn()
  showPanel('props')
}
$('#textBtn').onclick = insert(addText)
$('#topBtn').onclick = insert(() => addLabel('top'))
$('#fragileBtn').onclick = insert(() => addLabel('fragile'))
$('#importBtn').onclick = () => $('#fileInput').click()
$('#fileInput').onchange = async (e) => {
  const files = [...e.target.files]
  e.target.value = ''
  await importFiles(files)
  showPanel(null)
}
// accept drops anywhere: next to the page the browser would otherwise open the file and discard the layout
const hasFiles = (e) => e.dataTransfer?.types.includes('Files')
window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault())
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return
  e.preventDefault()
  importFiles([...e.dataTransfer.files])
})

/* ---------- Header ---------- */
const menu = $('#exportMenu')
const toggleMenu = (open) => {
  menu.hidden = !open
  $('#exportBtn').setAttribute('aria-expanded', open)
}
$('#exportBtn').onclick = (e) => {
  e.stopPropagation()
  toggleMenu(menu.hidden)
}
document.addEventListener('click', () => toggleMenu(false))
document.addEventListener('keydown', (e) => e.key === 'Escape' && toggleMenu(false))
document.querySelectorAll('[data-export]').forEach((b) => (b.onclick = () => exportPage(b.dataset.export)))
$('#printBtn').onclick = $('#printMenuBtn').onclick = () => window.print()
window.addEventListener('beforeprint', finishCrops)
$('#undoBtn').onclick = undo
$('#redoBtn').onclick = redo
window.addEventListener('beforeunload', (e) => hasUnsavedWork() && e.preventDefault())

/* ---------- Init ---------- */
$('#version').textContent = __APP_VERSION__ // injected at build time by vite.config.js (latest git tag)
initTheme()
initTabs()
initSpinners()
applyPage()
renderItems()
renderProperties()
initHistory({
  busy: isDragging,
  onRestore(pageChanged) {
    if (!byId(state.selected)) state.selected = null
    if (pageChanged) applyPage()
    else {
      $('#layoutPreset').value = state.layout
      renderLayout()
      renderGuides()
    }
    renderItems()
    renderProperties()
  },
})
