/* Small page-level helpers: toast, theme and the panel tabs used on small screens. */
import { $ } from './core.js'

let toastTimer = 0
export function toast(text, isError = false) {
  const el = $('#toast')
  el.textContent = text
  el.classList.toggle('error', isError)
  el.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.classList.remove('show'), isError ? 5000 : 3000)
}

export function initTheme() {
  const root = document.documentElement
  const btn = $('#themeBtn')
  const sync = () => {
    const dark = root.dataset.theme === 'dark'
    btn.title = dark ? 'Hellen Modus aktivieren' : 'Dunklen Modus aktivieren'
    btn.setAttribute('aria-label', btn.title)
    $('meta[name=theme-color]').content = dark ? '#0b1020' : '#1e1b4b'
  }
  btn.onclick = () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark'
    root.dataset.theme = next
    try {
      localStorage.setItem('prila.theme', next)
    } catch {
      /* private mode: the choice just isn't remembered */
    }
    sync()
  }
  sync()
}

/* On small screens the side panels become one sheet that shows a single card (see style.css).
 * On desktop these classes have no effect. */
let openPanel = null
export function showPanel(name) {
  openPanel = name
  document.querySelectorAll('.card').forEach((c) => c.classList.toggle('open', c.dataset.panel === name))
  document.querySelectorAll('.side').forEach((s) => {
    s.classList.toggle('open', !!s.querySelector('.card.open'))
    if (s.classList.contains('open')) s.scrollTop = 0
  })
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === name)
    b.setAttribute('aria-expanded', b.dataset.tab === name)
  })
}

export function initTabs() {
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => showPanel(openPanel === b.dataset.tab ? null : b.dataset.tab)))
  showPanel(null)
}
