import { formatToField as fmt, formatInches } from '../utils/formatter.js'
import { panelCutDiagram } from './panelCutDiagram.js'
import { escapeHTML as esc } from '../ui/dom.js'
import { EPS } from '../layout/layoutMath.js'
export function panelNote(panel) {
  if (panel.ridgePanel)
    return `RIDGE · ${fmt(panel.segments[0].width)} from finished left edge · peak ${fmt(panel.segments[0].rightStopHeight)}`
  return Math.abs(panel.leftStopHeight - panel.rightStopHeight) < 0.001
    ? 'STRAIGHT CUT'
    : panel.rightStopHeight > panel.leftStopHeight
      ? 'RISING LEFT → RIGHT'
      : 'FALLING LEFT → RIGHT'
}
export function renderCutList(model) {
  const panels = model.gableCuts || model.panelCuts
  document.getElementById('cutList').innerHTML =
    `<div class="cut-sheet">${panels.map((p) => cutRow(p, model)).join('')}</div>`
}

function cutRow(p, model) {
  const ripped = Math.abs(p.width - model.panelCoverage) > EPS
  const flatSidewall =
    model.wallType === 'sidewall' &&
    !p.ridgePanel &&
    Math.abs(p.leftStopHeight - p.rightStopHeight) < EPS
  const stop = (label, height) =>
    `<span class="cut-height"><small>${label}</small>${fmt(height)}<small>${formatInches(height)}</small></span>`
  const overlap = p.openingCuts.some((c) => c.overlapWarnings?.length)
  return `<button type="button" class="cut-row${p.ridgePanel ? ' ridge' : ''}${ripped ? ' is-rip' : ''}" data-panel="${p.panel}">
    <span class="cut-index">P${String(p.panel).padStart(2, '0')}</span>
    <span class="cut-width"><small>FINISHED WIDTH</small>${formatInches(p.width)}</span>
    <span class="cut-kind">${ripped ? 'RIP' : 'FULL'}</span>
    <span class="cut-stops${flatSidewall ? ' single-stop' : ''}">${flatSidewall ? stop('STOP HEIGHT · BOTH EDGES', p.leftStopHeight) : stop('LEFT STOP', p.leftStopHeight) + stop('RIGHT STOP', p.rightStopHeight)}</span>
    <span class="cut-note${p.ridgePanel ? ' ridge-note' : ''}">${panelNote(p)}${p.openingCuts.length ? ` · ${p.openingCuts.length} opening cut(s)` : ''}</span>
    ${overlap ? '<span class="cut-overlap">⚠ overlap warning</span>' : ''}
  </button>`
}
export function panelDetails(p) {
  return `<div class="inspector-grid"><p>Finished width<strong>${fmt(p.width)}</strong></p><p>From outside corner<strong>${fmt(p.start)}</strong></p><p>Left stop height<strong>${fmt(p.leftStopHeight)}</strong></p><p>Right stop height<strong>${fmt(p.rightStopHeight)}</strong></p></div><p class="panel-cut-note">${panelNote(p)}</p>${p.openingCuts.map((c) => `<div class="cut-instruction"><h3>Opening ${c.openingId}</h3>${c.overlapWarnings?.length ? `<div class="warning">${c.overlapWarnings.map(esc).join('<br>')}</div>` : ''}${panelCutDiagram(p, c)}<p>From finished left edge: <strong>${fmt(c.cutFromLeft)}</strong></p><p>Cut width: <strong>${fmt(c.cutWidth)}</strong> · remaining right: ${fmt(c.cutToRight)}</p><p>Sill: ${fmt(c.bottom)} · cut height: ${fmt(c.height)} · top: ${fmt(c.top)}</p></div>`).join('')}${p.segments.map((s) => `<div class="cut-instruction"><p><strong>${s.side.toUpperCase()} SEGMENT · ${fmt(s.width)}</strong></p><p>${fmt(s.leftStopHeight)} → ${fmt(s.rightStopHeight)} · ${s.stopCutAngleDeg.toFixed(2)}° off square</p></div>`).join('')}`
}
