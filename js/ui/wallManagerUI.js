import { $, field, textArea, escapeHTML as esc, show } from './dom.js'
import { calculateQuickLayout } from '../layout/quickLayout.js'
import { EPS } from '../layout/layoutMath.js'
import { formatInches } from '../utils/formatter.js'
import { parseMeasurement } from '../utils/measurementParser.js'
/* WALL GEOMETRY EDITOR — simple walls, symmetric gables or custom slopes. */
export function wallEditor(wall, profile, apply) {
  const m = (key, label, placeholder = '') =>
    field(key, label, wall[key], { measure: true, placeholder })
  return {
    title: 'Edit wall',
    fields: `<div class="field-grid">${field('wallName', 'Wall name', wall.name, { full: true })}<div class="field-group"><label for="wallType">Wall type</label><select id="wallType" name="wallType"><option value="sidewall" ${wall.wallType === 'sidewall' ? 'selected' : ''}>Sidewall</option><option value="gable" ${wall.wallType === 'gable' ? 'selected' : ''}>Gable endwall</option><option value="singleSlope" ${wall.wallType === 'singleSlope' ? 'selected' : ''}>Single-slope endwall</option></select></div>${m('wallLength', 'Wall width', "e.g. 60'")}</div><div id="sidewallFields" class="field-grid">${m('wallHeight', 'Wall height', "e.g. 16'")}</div><div id="slopedFields" class="field-grid">${m('leftEaveHeight', 'Left height')}${m('rightEaveHeight', 'Right height')}</div><div id="gableFields"><div class="field-grid">${m('ridgeHeight', 'Ridge height')}${m('ridgePosition', 'Ridge from left', 'Blank = centered')}</div><button id="symmetricGableBtn" type="button">Center ridge &amp; match eaves</button></div><fieldset class="wall-layout-options"><legend>Panel layout</legend><p class="muted">Coverage: ${formatInches(parseMeasurement(profile.panelCoverage))}. Match ends keeps the minimum sheet count. Openings stay in place.</p><div class="layout-presets"><button id="startFullBtn" type="button">Start full</button><button id="matchEndsBtn" type="button">Match ends</button></div><div class="field-grid">${m('startOffset', 'Start offset', 'Blank = 0″')}</div><div id="wallLayoutPreview" class="wall-layout-preview" aria-live="polite"></div><p class="muted layout-explanation">Offset is the trim from the first sheet’s left edge. Rib clearance and cuts update when you save.</p></fieldset><details><summary>Panel stops</summary><div class="field-grid">${m('panelStopHeight', 'Sidewall panel stop', 'Blank = wall height')}${m('leftPanelStopHeight', 'Left stop height', 'Blank = left height')}${m('ridgePanelStopHeight', 'Ridge stop height', 'Blank = ridge')}${m('rightPanelStopHeight', 'Right stop height', 'Blank = right height')}</div></details><div class="field-grid">${textArea('wallNoteField', 'Wall notes', wall.notes)}</div>`,
    ready() {
      const mode = () => {
        show($('gableFields'), $('wallType').value === 'gable')
        show($('sidewallFields'), $('wallType').value === 'sidewall')
        show($('slopedFields'), $('wallType').value !== 'sidewall')
        for (const id of [
          'ridgePanelStopHeight',
          'panelStopHeight',
          'leftPanelStopHeight',
          'rightPanelStopHeight',
        ]) {
          const type = $('wallType').value
          show(
            $(id).closest('.field-group'),
            id === 'ridgePanelStopHeight'
              ? type === 'gable'
              : id === 'panelStopHeight'
                ? type === 'sidewall'
                : type !== 'sidewall',
          )
        }
      }
      $('wallType').onchange = mode
      mode()
      // Use the exact same width-only panel calculation as Quick Layout.
      // These controls edit the draft offset only; Save applies the layout.
      const layout = (balance = false) =>
        calculateQuickLayout(
          $('wallLength').value,
          profile.panelCoverage,
          $('startOffset').value,
          balance,
        )
      const preview = () => {
        const output = $('wallLayoutPreview')
        let balanced
        try {
          balanced = layout(true)
        } catch {}
        $('matchEndsBtn').disabled = !balanced
        output.classList.remove('error')
        if (!$('wallLength').value.trim()) {
          output.textContent = 'Enter a wall width to preview the end sheets.'
          return
        }
        try {
          const model = layout()
          const first = model.panels[0].width,
            last = model.panels.at(-1).width
          const count = model.totalPanels
          const matched = count > 1 && Math.abs(first - last) < EPS
          output.textContent =
            count === 1
              ? `1 sheet · Only panel ${formatInches(first)}`
              : `${count} sheets · Start ${formatInches(first)} · End ${formatInches(last)}${matched ? ' · Matched' : ''}`
        } catch (err) {
          output.classList.add('error')
          output.textContent = err.message
        }
      }
      const setOffset = (offset) => {
        const label = formatInches(offset)
        // Use tape-measure notation when exact. Match Quick Layout’s exact
        // offset for less common fractional inputs rather than re-rounding it.
        $('startOffset').value =
          Math.abs(parseMeasurement(label) - offset) < 1e-10 ? label : `${offset}"`
        $('startOffset').nextElementSibling.textContent = label
        $('startOffset').dispatchEvent(new Event('input', { bubbles: true }))
      }
      $('wallLength').addEventListener('input', preview)
      $('startOffset').addEventListener('input', preview)
      $('startFullBtn').onclick = () => setOffset(0)
      $('matchEndsBtn').onclick = () => {
        try {
          setOffset(layout(true).startOffset)
        } catch {
          preview()
        }
      }
      preview()
      $('symmetricGableBtn').onclick = () => {
        $('ridgePosition').value = ''
        $('rightEaveHeight').value = $('leftEaveHeight').value
      }
    },
    save(data) {
      const next = {
        ...wall,
        name: String(data.get('wallName')).trim() || 'Unnamed wall',
        notes: data.get('wallNoteField'),
        wallType: data.get('wallType'),
      }
      for (const k of [
        'wallLength',
        'wallHeight',
        'panelStopHeight',
        'startOffset',
        'leftEaveHeight',
        'rightEaveHeight',
        'ridgeHeight',
        'ridgePosition',
        'leftPanelStopHeight',
        'ridgePanelStopHeight',
        'rightPanelStopHeight',
      ])
        next[k] = data.get(k)
      apply(next)
    },
  }
}
export function wallChoiceEditor(add) {
  return {
    title: 'Add a wall',
    fields:
      '<div class="field-grid"><div class="field-group full"><label for="newWallType">Wall template</label><select id="newWallType" name="newWallType"><option value="sidewall">Sidewall · straight top</option><option value="gable">Gable · centered ridge by default</option><option value="singleSlope">Single slope · left height → right height</option></select></div></div>',
    save(data) {
      add(data.get('newWallType'))
    },
  }
}
