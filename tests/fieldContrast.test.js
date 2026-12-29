import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8')
const contrastSection = css.slice(css.indexOf('/* FIELD CONTRAST'))
const variables = (block) =>
  Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[\da-f]{6})\b/gi)].map(([, name, color]) => [name, color]),
  )
function luminance(hex) {
  const rgb = hex
    .slice(1)
    .match(/../g)
    .map((part) => parseInt(part, 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}
const ratio = (a, b) => {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y)
  return (hi + 0.05) / (lo + 0.05)
}

test('both screen themes have distinct control boundaries and highly legible supporting text', () => {
  assert.match(contrastSection, /@media screen\s*\{/)
  for (const selector of [':root', ":root[data-theme='dark']"]) {
    const tokenBlock = (source) => source.split(selector + ' {')[1].split('}')[0]
    const colors = { ...variables(tokenBlock(css)), ...variables(tokenBlock(contrastSection)) }
    for (const surface of ['surface', 'bg', 'blue-soft', 'warn-bg']) {
      assert.ok(
        ratio(colors['control-line'], colors[surface]) >= 3,
        `${selector} border against ${surface}`,
      )
    }
    assert.ok(ratio(colors.muted, colors.surface) >= 7, `${selector} supporting text`)
    assert.ok(ratio(colors.warn, colors['warn-bg']) >= 7, `${selector} warning text`)
  }
})
