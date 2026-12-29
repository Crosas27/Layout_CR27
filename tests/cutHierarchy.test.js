import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { JSDOM } from 'jsdom'
import { IDBFactory } from 'fake-indexeddb'
import { initApp } from '../js/app/appController.js'
import { OLD_PROJECT_KEY } from '../js/project/projectStorage.js'
const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
const saved = {
  details: { jobName: 'Four wall shop', location: 'Chino Valley' },
  profile: { name: 'PBR', panelCoverage: '36"', ribSpacing: '12"' },
  activeWallId: 1,
  walls: ['Front', 'Back', 'Left', 'Right'].map((name, i) => ({
    id: i + 1,
    name,
    wallType: 'sidewall',
    wallLength: "60'",
    wallHeight: "16'",
    startOffset: '0',
    openings: [],
  })),
}
function setup(indexedDB = new IDBFactory(), hash = '') {
  const dom = new JSDOM(html, { url: 'https://example.com/cr27/' + hash, pretendToBeVisual: true })
  for (const key of [
    'window',
    'document',
    'localStorage',
    'location',
    'FormData',
    'HTMLElement',
    'Element',
    'Event',
    'MouseEvent',
  ])
    Object.defineProperty(globalThis, key, {
      value: dom.window[key],
      configurable: true,
      writable: true,
    })
  Object.defineProperty(globalThis, 'navigator', {
    value: dom.window.navigator,
    configurable: true,
  })
  Object.defineProperty(dom.window, 'indexedDB', { value: indexedDB })
  dom.window.scrollTo = () => {}
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
    this.dispatchEvent(new dom.window.Event('close'))
  }
  return dom
}
const $ = (id) => document.getElementById(id)

test('wall cut sheet prioritizes finished width and consolidates straight sidewall stop heights', async () => {
  const dom = setup()
  const config = structuredClone(saved)
  config.walls[0].wallLength = "50'"
  config.walls[0].openings = [
    { id: 'a', name: 'First', start: 6, width: 36, bottom: 0, height: 84 },
    { id: 'b', name: 'Second', start: 30, width: 36, bottom: 0, height: 84 },
  ]
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(config))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  const rip = document.querySelector('.cut-row[data-panel="17"]')
  const full = document.querySelector('.cut-row[data-panel="1"]')
  assert.match(rip.querySelector('.cut-width').textContent, /FINISHED WIDTH24"/)
  assert.equal(rip.querySelector('.cut-kind').textContent, 'RIP')
  assert.ok(rip.classList.contains('is-rip'))
  assert.match(full.querySelector('.cut-width').textContent, /36"/)
  assert.equal(full.querySelector('.cut-kind').textContent, 'FULL')
  assert.equal(rip.querySelectorAll('.cut-height').length, 1)
  assert.match(rip.querySelector('.cut-stops').textContent, /BOTH EDGES/)
  assert.match(full.querySelector('.cut-overlap').textContent, /overlap warning/)
  rip.click()
  assert.ok($('inspectorDialog').hasAttribute('open'))
  assert.match($('inspectorBody').textContent, /Finished width2'/)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

import { generateLayout } from '../js/layout/layoutEngine.js'
import { renderCutList } from '../js/render/cutListRenderer.js'

test('gable ridge and single-slope fabrication rows retain separate stops and ridge location', () => {
  const dom = setup()
  const gable = generateLayout({
    wallType: 'gable',
    wallLength: 120,
    leftEaveHeight: 96,
    ridgeHeight: 132,
    rightEaveHeight: 96,
    ridgePosition: 60,
  })
  renderCutList(gable)
  const ridge = document.querySelector('.cut-row.ridge')
  assert.equal(ridge.querySelectorAll('.cut-height').length, 2)
  assert.match(ridge.querySelector('.cut-stops').textContent, /LEFT STOP.*RIGHT STOP/s)
  assert.match(ridge.querySelector('.cut-note').textContent, /RIDGE.*from finished left edge.*peak/)
  renderCutList(
    generateLayout({
      wallType: 'singleSlope',
      wallLength: 120,
      leftEaveHeight: 96,
      rightEaveHeight: 120,
    }),
  )
  const slope = document.querySelector('.cut-row')
  assert.equal(slope.querySelectorAll('.cut-height').length, 2)
  assert.match(slope.querySelector('.cut-stops').textContent, /LEFT STOP.*RIGHT STOP/s)
  dom.window.close()
})
