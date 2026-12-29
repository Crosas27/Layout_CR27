import { $, show } from './dom.js'
import { parseMeasurement } from '../utils/measurementParser.js'
import { formatToField, formatInches } from '../utils/formatter.js'

/* MEASUREMENT KEYPAD — exactly one input event per change. */
export function setupMeasurementKeyboard() {
  const keyboard = $('measurementKeyboard')
  let active = null,
    press = null,
    suppressedClick = null
  const viewport = window.visualViewport
  const resize = () => {
    const height = `${viewport?.height ?? window.innerHeight}px`
    document.documentElement.style.setProperty('--measurement-viewport-height', height)
    $('editorDialog').style.setProperty('--editor-viewport-height', height)
    if (active && !active.closest('dialog'))
      document.documentElement.style.setProperty(
        '--measurement-keyboard-space',
        `${keyboard.getBoundingClientRect().height + 24}px`,
      )
  }
  // ResizeObserver may fire after every keypad layout change. Do not scroll
  // the focused input during such callbacks, especially during a touch gesture.
  viewport?.addEventListener('resize', resize)
  window.addEventListener('resize', resize)
  resize()
  if (window.ResizeObserver) new window.ResizeObserver(resize).observe(keyboard)
  const update = () => {
    if (!active) return
    const n = parseMeasurement(active.value)
    $('measurementDisplay').textContent = !active.value.trim()
      ? ''
      : Number.isFinite(n)
        ? formatToField(n)
        : 'Incomplete measurement'
    const helper = active.nextElementSibling
    if (helper?.classList.contains('measure-helper'))
      helper.textContent = !active.value.trim()
        ? ''
        : Number.isFinite(n)
          ? formatInches(n)
          : 'Enter feet, inches or a fraction'
  }
  const hide = () => {
    show(keyboard, false)
    active?.closest('dialog')?.classList.remove('keypad-open')
    document.documentElement.classList.remove('page-keypad-open')
    // Done must let a second tap on the same input reopen the keypad.
    const previous = active
    active = null
    press = null
    if (document.activeElement === previous) previous?.blur()
  }
  document.addEventListener('focusin', (e) => {
    if (!e.target.matches('.measure-input')) {
      // iOS can transiently move focus to the dialog/body on a touch.
      // Only a real focus change or outside pointer should dismiss the keypad.
      if (
        !press &&
        !keyboard.contains(e.target) &&
        e.target !== document.body &&
        !e.target.matches('dialog')
      )
        hide()
      return
    }
    if (active === e.target && !keyboard.classList.contains('hidden')) return
    active = e.target
    const dialog = active.closest('dialog')
    // Moving an already-mounted keyboard can interrupt a mobile tap and reset
    // its scroll position. Reparent only when changing between page and modal.
    const host = dialog || document.body
    if (keyboard.parentElement !== host) host.append(keyboard)
    if (dialog) dialog.classList.add('keypad-open')
    document.documentElement.classList.toggle('page-keypad-open', !dialog)
    $('measurementLabel').textContent =
      document.querySelector(`label[for="${active.id}"]`)?.textContent || 'Measurement'
    show(keyboard, true)
    resize()
    update()
    active.scrollIntoView?.({ block: 'nearest' })
  })
  document.addEventListener('input', (e) => {
    if (e.target === active) update()
  })
  const applyKey = (button) => {
    if (!active?.isConnected) {
      hide()
      return
    }
    if (button.dataset.action === 'confirm') {
      hide()
      return
    }
    const input = active
    if (button.dataset.action === 'clear') {
      if (input.value.length) {
        input.setRangeText('', 0, input.value.length, 'end')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      }
      update()
      return
    }
    let start = input.selectionStart ?? input.value.length,
      end = input.selectionEnd ?? start
    if (button.dataset.action === 'backspace' && start === end) start = Math.max(0, start - 1)
    const key = button.dataset.key || ''
    input.setRangeText(key, start, end, 'end')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    // Keep our active-field reference even if Safari briefly blurs the input;
    // refocusing during a touch can move the modal and lose the next tap.
    update()
  }
  const moved = (e, p) => Math.hypot(e.clientX - p.x, e.clientY - p.y) > 14
  keyboard.addEventListener('pointerdown', (e) => {
    const button = e.target.closest('button')
    if (!active || !button || e.button !== 0 || e.isPrimary === false) return
    e.preventDefault()
    e.stopPropagation()
    press = { button, id: e.pointerId, x: e.clientX, y: e.clientY, cancelled: false }
    // Capture the release on the same key even if Safari changes focus.
    try {
      button.setPointerCapture?.(e.pointerId)
    } catch {}
  })
  keyboard.addEventListener('pointermove', (e) => {
    if (press && press.id === e.pointerId && moved(e, press)) press.cancelled = true
  })
  keyboard.addEventListener('pointercancel', (e) => {
    if (press && press.id === e.pointerId) {
      suppressedClick = { button: press.button, at: Date.now() }
      press = null
    }
  })
  keyboard.addEventListener('pointerup', (e) => {
    if (!press || press.id !== e.pointerId) return
    const p = press
    press = null
    e.preventDefault()
    e.stopPropagation()
    // Safari can omit its compatibility click, so use a completed pointer tap.
    // Ignore a subsequent synthesized click to preserve exactly one input event.
    suppressedClick = { button: p.button, at: Date.now() }
    if (!p.cancelled && !moved(e, p)) applyKey(p.button)
  })
  keyboard.addEventListener('click', (e) => {
    const button = e.target.closest('button')
    if (!button) return
    if (
      suppressedClick?.button === button &&
      Date.now() - suppressedClick.at < 750 &&
      (e.detail > 0 || e.pointerType)
    ) {
      suppressedClick = null
      e.preventDefault()
      e.stopPropagation()
      return
    }
    // Keyboard activation, assistive technology, and pointer-less click fallback.
    press = null
    applyKey(button)
  })
  document.addEventListener('pointerdown', (e) => {
    if (active && !e.target.closest('.measure-input') && !e.composedPath().includes(keyboard))
      hide()
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && active && !active.closest('dialog')) hide()
  })
  $('editorDialog').addEventListener('close', () => {
    hide()
    document.body.append(keyboard)
  })
  return { hide }
}
