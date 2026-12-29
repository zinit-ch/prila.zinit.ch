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

/* ---------- Arrow buttons in number fields ---------- */
export const SPIN =
  '<span class="spin"><button type="button" tabindex="-1" data-spin="1" aria-label="Erhöhen"></button><button type="button" tabindex="-1" data-spin="-1" aria-label="Verringern"></button></span>'

function spin(input, amount) {
  const step = parseFloat(input.step) || 1 // "any" → 1
  const min = input.min === '' ? -Infinity : +input.min
  const max = input.max === '' ? Infinity : +input.max
  const value = (parseFloat(input.value) || 0) + amount * step
  input.value = +Math.max(min, Math.min(max, value)).toFixed(2)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

/** One press changes the value by one step (Shift: ten); holding the button repeats. */
export function initSpinners() {
  let timer = 0
  const stop = () => clearTimeout(timer)
  document.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('[data-spin]')
    if (!btn || e.button !== 0) return
    e.preventDefault()
    document.activeElement?.blur?.() // the focused field is never overwritten, so let go of it first
    const input = btn.closest('.field-unit').querySelector('input')
    const amount = btn.dataset.spin * (e.shiftKey ? 10 : 1)
    const repeat = (delay) => {
      spin(input, amount)
      timer = setTimeout(repeat, delay, 70)
    }
    stop()
    repeat(320) // shorter than the undo debounce, so a hold is one undo step
  })
  for (const type of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(type, stop)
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
  $('.card.open')?.scrollIntoView({ block: 'nearest' }) // desktop: all cards are visible at once
  document.querySelectorAll('[data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === name)
    b.setAttribute('aria-expanded', b.dataset.tab === name)
  })
}

export function initTabs() {
  document.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => showPanel(openPanel === b.dataset.tab ? null : b.dataset.tab)))
  showPanel(null)
}
