import { field, escapeHTML as esc } from './dom.js'
import { parseMeasurement } from '../utils/measurementParser.js'
import { formatToField as fmt } from '../utils/formatter.js'
import { openingOverlapWarnings, validateOpening } from '../openings/openingValidation.js'
/* OPENING OBJECT EDITOR */
export function openingEditor(opening, apply) {
  const o = opening || { name: 'Walk door', start: 0, width: 36, bottom: 0, height: 84 }
  return {
    title: opening ? 'Edit opening' : 'Add opening',
    fields: `<div class="field-grid">${field('openingName', 'Name / type', o.name, { full: true })}${field('openingStart', 'Start from outside corner', opening ? fmt(o.start) : '', { measure: true, placeholder: 'e.g. 6″' })}${field('openingWidth', 'Width', opening ? fmt(o.width) : '', { measure: true, placeholder: 'e.g. 36″' })}${field('openingBottom', 'Sill / bottom', opening ? fmt(o.bottom) : '', { measure: true, placeholder: 'Blank = 0″' })}${field('openingHeight', 'Height', opening ? fmt(o.height) : '', { measure: true, placeholder: 'e.g. 7′' })}</div><p class="muted">Jamb clearance is checked at 6″ from rib centers. Overlapping openings are allowed and flagged.</p>`,
    save(data) {
      const next = { name: String(data.get('openingName')).trim() || 'Opening' }
      for (const [k, field] of [
        ['start', 'openingStart'],
        ['width', 'openingWidth'],
        ['bottom', 'openingBottom'],
        ['height', 'openingHeight'],
      ]) {
        const entered = data.get(field)
        // The field shows tape-measure precision; a name-only edit must not
        // replace a more precise imported/calculated value with its label.
        next[k] =
          opening && entered === fmt(o[k])
            ? o[k]
            : !opening && k === 'bottom' && !String(entered).trim()
              ? 0
              : parseMeasurement(entered)
      }
      apply(next)
    },
  }
}
/* OPENING CARDS — stay editable even when imported geometry is invalid. */
export function openingCards(wall, config, model) {
  if (!wall.openings.length)
    return '<div class="empty-state">No openings yet. Add a door or window when your panel layout is ready.</div>'
  return wall.openings
    .map((o, i) => {
      const warnings = [
        ...validateOpening(o, config),
        ...(model?.openingAnalysis[i]?.warnings || []),
        ...(model?.openingAnalysis[i]?.overlapWarnings ?? openingOverlapWarnings(wall.openings, i)),
      ]
      return `<article class="opening-card"><button class="opening-main" data-edit-opening="${esc(o.id)}"><p class="eyebrow">OPENING ${String(i + 1).padStart(2, '0')}</p><h3>${esc(o.name || 'Opening')}</h3><p class="size">${fmt(o.width)} × ${fmt(o.height)}</p><p class="muted">@ ${fmt(o.start)} from start · sill ${fmt(o.bottom)}</p></button><div class="opening-status ${warnings.length ? 'warning' : 'good'}">${warnings.length ? warnings.map(esc).join('<br>') : model ? '✓ Jamb clearance meets 6″' : 'Set valid wall geometry to check clearance.'}</div><div class="action-bar"><button data-edit-opening="${esc(o.id)}">Edit</button><button data-delete-opening="${esc(o.id)}" class="danger" aria-label="Delete opening ${i + 1}">Delete</button></div></article>`
    })
    .join('')
}
