/* Dialog for choosing a page of a multi-page PDF, by thumbnail or page number. */
import { $, clamp } from './core.js'

const THUMB = { w: 110, h: 132 } // px, see .page-thumb in style.css

async function drawThumb(pdf, number, box) {
  const p = await pdf.getPage(number)
  const size = p.getViewport({ scale: 1 })
  const fit = Math.min(THUMB.w / size.width, THUMB.h / size.height)
  const viewport = p.getViewport({ scale: fit * Math.min(2, window.devicePixelRatio || 1) })
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(viewport.width))
  canvas.height = Math.max(1, Math.round(viewport.height))
  canvas.style.width = size.width * fit + 'px'
  await p.render({ canvas, viewport }).promise
  box.replaceChildren(canvas)
}

/** Resolves to the chosen page number, or null when cancelled. */
export function choosePdfPage(pdf, name, current = 1) {
  const dialog = $('#pageDialog')
  const input = $('#pageNumber')
  const list = $('#pageThumbs')
  const total = pdf.numPages
  $('#pageDialogFile').textContent = name
  $('#pageCount').textContent = `von ${total}`
  input.max = total
  input.value = current

  const buttons = Array.from({ length: total }, (_, i) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.dataset.page = i + 1
    b.innerHTML = `<span class="page-thumb"></span>Seite ${i + 1}`
    return b
  })
  list.replaceChildren(...buttons)

  const mark = (scroll) => {
    const n = clamp(Math.round(+input.value) || 1, 1, total)
    buttons.forEach((b, i) => b.classList.toggle('active', i + 1 === n))
    if (scroll) buttons[n - 1].scrollIntoView({ block: 'nearest' })
  }
  input.oninput = () => mark(true)
  list.onclick = (e) => {
    const b = e.target.closest('button')
    if (!b) return
    input.value = b.dataset.page
    mark(false)
  }
  list.ondblclick = (e) => e.target.closest('button') && dialog.close('ok')

  // long documents: only draw the thumbnails that scroll into view, one after the other
  let queue = Promise.resolve()
  let open = true
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue
        observer.unobserve(target)
        queue = queue.then(() => open && drawThumb(pdf, +target.dataset.page, target.firstChild)).catch(console.error)
      }
    },
    { root: list, rootMargin: '150px' },
  )

  return new Promise((resolve) => {
    dialog.returnValue = ''
    dialog.onclose = () => {
      open = false
      observer.disconnect()
      const ok = dialog.returnValue === 'ok'
      const n = clamp(Math.round(+input.value) || 1, 1, total)
      // let a thumbnail that is still being drawn finish before the PDF is used or closed
      queue.then(() => {
        list.replaceChildren()
        resolve(ok ? n : null)
      })
    }
    dialog.showModal()
    buttons.forEach((b) => observer.observe(b))
    mark(true)
    if (matchMedia('(pointer: coarse)').matches) return // would open the on-screen keyboard over the thumbnails
    input.focus()
    input.select()
  })
}
