/* Importing images/PDFs and exporting the page. */
import { $, CSS_PX_PER_MM, FULL, MM, PT, byId, pageSize, state, uid } from './core.js'
import { addItem, finishCrops } from './actions.js'
import { markSaved } from './history.js'
import { choosePdfPage } from './page-dialog.js'
import { renderProperties } from './panels.js'
import { page, renderItems } from './render.js'
import { toast } from './ui.js'

const MAX_PIXELS = 16e6 // iOS Safari refuses larger canvases
const PRINT_DPI = 300

/* ---------- Insert ---------- */
function centered(w, h) {
  const s = pageSize()
  const n = (state.items.length % 6) * 14
  return { x: (s.w - w) / 2 + n, y: (s.h - h) / 2 + n, w, h, r: 0 }
}

export const addText = () =>
  addItem({ id: uid(), type: 'text', ...centered(240, 50), text: 'Text eingeben', font: 18, color: '#111827', bold: false, family: 'Arial, Helvetica, sans-serif', align: 'left', pad: MM, borderW: 0, borderStyle: 'solid', borderColor: '#111827', radius: 0 })
export const addLabel = (type) => addItem({ id: uid(), type, ...centered(type === 'top' ? 150 : 180, 180) })

/** `w`/`h` is the original physical size of the image in editor px. */
function addImage(src, name, w, h, extra = {}) {
  const s = pageSize()
  const k = Math.min((s.w * 0.6) / w, (s.h * 0.6) / h)
  addItem({ id: uid(), type: 'image', name, src, ...centered(w * k, h * k), keepRatio: true, crop: { ...FULL }, origW: w, origH: h, ...extra })
}

/* ---------- Import ---------- */
function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image could not be loaded'))
    img.src = url
  })
}

const canvasBlob = (canvas) =>
  new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Canvas could not be encoded'))), 'image/png'))

/** Opens a PDF, runs `fn` with it and frees its memory afterwards. */
async function withPdf(file, fn) {
  // the legacy build also runs in somewhat older browsers (e.g. phones that no longer get updates)
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.min.mjs')
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString()
  const assets = new URL('pdfjs/', document.baseURI).href // provided by vite.config.js
  const task = pdfjs.getDocument({
    data: await file.arrayBuffer(),
    cMapUrl: assets + 'cmaps/',
    standardFontDataUrl: assets + 'standard_fonts/',
    wasmUrl: assets + 'wasm/',
    iccUrl: assets + 'iccs/',
  })
  try {
    return await fn(await task.promise)
  } finally {
    task.destroy()
  }
}

/** Renders one page as an image at print resolution; `w`/`h` is its physical size in editor px. */
async function renderPdfPage(pdf, number) {
  const p = await pdf.getPage(number)
  const size = p.getViewport({ scale: 1 }) // PDF points
  const scale = Math.min(PRINT_DPI / 72, Math.sqrt(MAX_PIXELS / (size.width * size.height)))
  const viewport = p.getViewport({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = Math.floor(viewport.width)
  canvas.height = Math.floor(viewport.height)
  await p.render({ canvas, viewport }).promise
  return { src: URL.createObjectURL(await canvasBlob(canvas)), w: size.width * PT, h: size.height * PT }
}

const pdfFiles = new Map() // imported multi-page PDFs by id, so that another page can be chosen later

async function importPdf(file) {
  await withPdf(file, async (pdf) => {
    const number = pdf.numPages > 1 ? await choosePdfPage(pdf, file.name) : 1
    if (!number) return
    const { src, w, h } = await renderPdfPage(pdf, number)
    if (pdf.numPages === 1) return addImage(src, file.name, w, h)
    const pdfId = uid()
    pdfFiles.set(pdfId, file)
    addImage(src, file.name, w, h, { pdfId, pdfPage: number, pdfPages: pdf.numPages })
  })
}

/** Replaces the shown page of an imported PDF; scale, crop, rotation and centre stay. */
export async function changePdfPage(id) {
  const { pdfId, pdfPage, name } = byId(id)
  try {
    await withPdf(pdfFiles.get(pdfId), async (pdf) => {
      const number = await choosePdfPage(pdf, name, pdfPage)
      if (!number || number === pdfPage) return
      const { src, w, h } = await renderPdfPage(pdf, number)
      const item = byId(id) // look it up again: undo may have replaced it in the meantime
      if (!item) return
      const nw = (item.w * w) / item.origW
      const nh = (item.h * h) / item.origH
      Object.assign(item, { src, pdfPage: number, origW: w, origH: h, x: item.x + (item.w - nw) / 2, y: item.y + (item.h - nh) / 2, w: nw, h: nh })
      renderItems()
      renderProperties()
    })
  } catch (err) {
    console.error(err)
    toast('Die Seite konnte nicht geladen werden.', true)
  }
}

async function importImage(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = await loadImage(url)
    // images carry no reliable DPI information, so 1 image px = 1 CSS px (96 dpi)
    const px = MM / CSS_PX_PER_MM
    addImage(url, file.name, (img.naturalWidth || 300) * px, (img.naturalHeight || 300) * px)
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}

export async function importFiles(files) {
  for (const file of files) {
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
    if (!isPdf && !file.type.startsWith('image/')) {
      toast(`«${file.name}» ist weder ein Bild noch ein PDF.`, true)
      continue
    }
    try {
      await (isPdf ? importPdf(file) : importImage(file))
    } catch (err) {
      console.error(err)
      const locked = err?.name === 'PasswordException'
      toast(locked ? `«${file.name}» ist passwortgeschützt.` : `«${file.name}» konnte nicht importiert werden.`, true)
    }
  }
}

/* ---------- Export ---------- */
/** "2026-12-05_14-32" (local time, hours and minutes) */
function timestamp() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}`
}

function download(blob, name) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

/** Renders a clean copy of the page (no grid, guides, handles, zoom) to a canvas. */
async function renderCanvas() {
  const { default: html2canvas } = await import('html2canvas')
  const holder = document.createElement('div')
  holder.style.cssText = 'position:fixed;left:-100000px;top:0;'
  const clone = page.cloneNode(true)
  clone.removeAttribute('id')
  clone.querySelectorAll('.guide,.layout-line,.layout-label,.sel-overlay,.grid-layer:not(.printable)').forEach((e) => e.remove())
  clone.querySelectorAll('.selected').forEach((e) => e.classList.remove('selected'))
  // printed line width instead of the screen hairline from style.css
  clone.querySelectorAll('.grid-layer path').forEach((e) => (e.style.strokeWidth = e.getAttribute('stroke-width')))
  holder.append(clone)
  document.body.append(holder)
  try {
    return await html2canvas(clone, { scale: PRINT_DPI / 25.4 / MM, backgroundColor: '#ffffff', logging: false })
  } finally {
    holder.remove()
  }
}

export async function exportPage(format) {
  const btn = $('#exportBtn')
  btn.disabled = true
  $('#exportLabel').textContent = 'Exportiert …'
  try {
    finishCrops()
    const canvas = await renderCanvas()
    const name = `print-layout_${timestamp()}.${format}`
    if (format === 'png') {
      download(await canvasBlob(canvas), name)
    } else {
      const { jsPDF } = await import('jspdf')
      const s = pageSize()
      const pdf = new jsPDF({ orientation: s.w > s.h ? 'l' : 'p', unit: 'mm', format: [s.wmm, s.hmm], compress: true })
      pdf.addImage(canvas, 'PNG', 0, 0, s.wmm, s.hmm, undefined, 'FAST')
      download(pdf.output('blob'), name)
    }
    markSaved()
    toast(`${name} gespeichert`)
  } catch (err) {
    console.error(err)
    toast('Der Export ist fehlgeschlagen.', true)
  } finally {
    btn.disabled = false
    $('#exportLabel').textContent = 'Export'
  }
}
