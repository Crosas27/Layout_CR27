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
const click = (id) => $(id).click()
const save = () =>
  $('editorForm').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
test('migrate → open wall → edit opening → delete → undo → reload; multi-wall data survives', async () => {
  const db = new IDBFactory(),
    dom = setup(db)
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  assert.equal(document.querySelectorAll('[data-project]').length, 1)
  document.querySelector('[data-project]').click()
  assert.equal(document.querySelectorAll('[data-wall]').length, 4)
  document.querySelector('[data-wall]').click()
  assert.equal(document.querySelectorAll('.svg-hit[data-panel]').length, 20)
  click('addOpeningBtn')
  $('openingStart').value = '6"'
  $('openingWidth').value = '36"'
  $('openingHeight').value = '84"'
  save()
  assert.equal(app.getWorkspace().projects[0].walls[0].openings.length, 1)
  document.querySelector('.cut-row[data-panel="1"]').click()
  assert.ok($('inspectorDialog').hasAttribute('open'))
  assert.equal($('inspectorBody').querySelectorAll('.cut-diagram').length, 1)
  assert.match($('inspectorBody').querySelector('desc').textContent, /cut width 30"/)
  click('closeInspectorBtn')
  document.querySelector('[data-edit-opening]').click()
  assert.equal($('openingStart').value, '6"')
  save()
  assert.equal(app.getWorkspace().projects[0].walls[0].openings[0].width, 36)
  document.querySelector('[data-delete-opening]').click()
  assert.equal(app.getWorkspace().projects[0].walls[0].openings.length, 0)
  click('undoBtn')
  assert.equal(app.getWorkspace().projects[0].walls[0].openings.length, 1)
  await app.whenSaved()
  assert.equal(location.hash, '')
  app.storage.close()
  dom.window.close()
  const refreshed = setup(db),
    reloaded = await initApp()
  assert.equal(reloaded.getWorkspace().projects[0].walls.length, 4)
  assert.equal(reloaded.getWorkspace().projects[0].walls[0].openings.length, 1)
  reloaded.storage.close()
  refreshed.window.close()
})
test('invalid measurements block save, drafts cancel cleanly, keypad dispatches once', async () => {
  const dom = setup()
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  click('addOpeningBtn')
  $('openingStart').value = 'potato'
  save()
  assert.equal(app.getWorkspace().projects[0].walls[0].openings.length, 0)
  assert.match($('editorError').textContent, /valid/)
  $('openingStart').value = '0'
  $('openingStart').focus()
  let inputs = 0
  $('openingStart').addEventListener('input', () => inputs++)
  document.querySelector('#measurementKeyboard [data-key="1"]').click()
  assert.equal(inputs, 1)
  click('cancelEditorBtn')
  assert.equal(app.getWorkspace().projects[0].walls[0].openings.length, 0)
  assert.equal(document.querySelectorAll('#profileName').length, 0)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})
test('keypad stays in the modal, tracks viewport height, and resets on Done or close', async () => {
  const dom = setup()
  const viewport = new dom.window.EventTarget()
  viewport.height = 700
  Object.defineProperty(window, 'visualViewport', { value: viewport })
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  click('addOpeningBtn')
  const dialog = $('editorDialog'),
    keypad = $('measurementKeyboard')
  $('openingStart').focus()
  assert.equal(keypad.parentElement, dialog)
  assert.ok(dialog.classList.contains('keypad-open'))
  assert.equal(dialog.style.getPropertyValue('--editor-viewport-height'), '700px')
  viewport.height = 420
  viewport.dispatchEvent(new Event('resize'))
  assert.equal(dialog.style.getPropertyValue('--editor-viewport-height'), '420px')
  keypad.querySelector('[data-action="confirm"]').click()
  assert.ok(!dialog.classList.contains('keypad-open'))
  assert.ok(keypad.classList.contains('hidden'))
  $('openingWidth').focus()
  assert.ok(dialog.classList.contains('keypad-open'))
  document.querySelector('#editorFields input:not(.measure-input)').focus()
  assert.ok(!dialog.classList.contains('keypad-open'))
  $('openingStart').focus()
  click('cancelEditorBtn')
  assert.equal(keypad.parentElement, document.body)
  assert.ok(!dialog.classList.contains('keypad-open'))
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})
test('quick layout updates live, inspects panels, and never changes saved projects', async () => {
  const db = new IDBFactory(),
    dom = setup(db)
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  const before = app.getWorkspace()
  const savedBefore = await app.storage.load()
  click('quickLayoutBtn')
  assert.ok(!$('quickView').classList.contains('hidden'))
  assert.ok($('projectsView').classList.contains('hidden'))
  assert.ok(!$('editorDialog').open)
  assert.equal($('quickCoverage').value, '36"')
  assert.ok($('quickResults').classList.contains('hidden'))
  const enter = (id, value) => {
    $(id).value = value
    $(id).dispatchEvent(new Event('input', { bubbles: true }))
  }
  enter('quickLength', "50'")
  assert.equal($('quickTotal').textContent, '17')
  assert.equal($('quickBreakdown').textContent, '16 full-width · 1 rip')
  assert.equal($('quickLastWidth').textContent, '24"')
  $('quickBalance').click()
  assert.equal($('quickFirstWidth').textContent, '30"')
  assert.equal($('quickLastWidth').textContent, '30"')
  assert.ok($('quickOffset').disabled)
  $('quickBalance').click()
  assert.equal($('quickLastWidth').textContent, '24"')
  assert.ok(!$('quickOffset').disabled)
  document.querySelector('[data-quick-panel="17"]').click()
  assert.match($('quickPanelTitle').textContent, /Panel 17/)
  assert.equal($('quickPanelStart').textContent, "48'")
  assert.equal($('quickPanelEnd').textContent, "50'")
  enter('quickCoverage', '24"')
  assert.equal($('quickTotal').textContent, '25')
  assert.equal($('quickBreakdown').textContent, '25 full-width · 0 rips')
  enter('quickOffset', '6"')
  assert.equal($('quickTotal').textContent, '26')
  assert.equal($('quickFirstWidth').textContent, '18"')
  assert.equal($('quickLastWidth').textContent, '6"')
  enter('quickLength', 'bad input')
  assert.ok($('quickResults').classList.contains('hidden'))
  assert.ok($('quickSummary').classList.contains('hidden'))
  assert.equal($('quickPanelStrip').childElementCount, 0)
  assert.match($('quickMessage').textContent, /wall length/)
  enter('quickLength', '12"')
  assert.equal($('quickTotal').textContent, '1')
  assert.equal($('quickCountLabel').textContent, 'panel')
  assert.equal($('quickBreakdown').textContent, '0 full-width · 1 rip')
  assert.equal($('quickFirstLabel').textContent, 'Only panel')
  assert.ok($('quickLastStat').classList.contains('hidden'))
  assert.match($('quickPanelTitle').textContent, /Panel 1/)
  $('quickLength').focus()
  assert.equal($('measurementKeyboard').parentElement, document.body)
  assert.ok(document.documentElement.classList.contains('page-keypad-open'))
  document.querySelector('#measurementKeyboard [data-action="confirm"]').click()
  assert.ok(!document.documentElement.classList.contains('page-keypad-open'))
  $('quickLength').focus()
  assert.ok(!$('measurementKeyboard').classList.contains('hidden'))
  click('backQuickBtn')
  assert.ok($('measurementKeyboard').classList.contains('hidden'))
  assert.ok(!$('projectsView').classList.contains('hidden'))
  click('quickLayoutBtn')
  assert.equal($('quickLength').value, '12"')
  assert.equal($('quickTotal').textContent, '1')
  assert.deepEqual(app.getWorkspace(), before)
  await app.whenSaved()
  assert.deepEqual(await app.storage.load(), savedBefore)
  app.storage.close()
  dom.window.close()
})
test('wall edits that strand an existing opening clear all stale fabrication output', async () => {
  const dom = setup(),
    data = structuredClone(saved)
  data.walls[0].openings = [{ start: 6, width: 36, bottom: 0, height: 84 }]
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(data))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  assert.ok($('cutList').innerHTML)
  click('editWallBtn')
  $('wallHeight').value = "6'"
  save()
  assert.equal($('cutList').innerHTML, '')
  assert.equal($('wallSvg').innerHTML, '')
  assert.match($('drawingEmpty').textContent, /roofline/)
  assert.ok(document.querySelector('[data-edit-opening]'))
  assert.ok($('printBtn').disabled)
  click('undoBtn')
  assert.ok($('cutList').innerHTML)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})
test('legacy auto-share hash cannot replace the four-wall saved project', async () => {
  const payload = { details: saved.details, profile: saved.profile, wall: saved.walls[0] },
    hash = '#' + btoa(JSON.stringify(payload)),
    dom = setup(new IDBFactory(), hash)
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  assert.equal(app.getWorkspace().projects.length, 1)
  assert.equal(app.getWorkspace().projects[0].walls.length, 4)
  assert.equal(location.hash, '')
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})
test('new project, duplicate, archive, restore and incoming shares preserve existing jobs', async () => {
  const dom = setup()
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  click('newProjectBtn')
  $('jobName').value = 'Second shop'
  save()
  assert.equal(app.getWorkspace().projects.length, 2)
  click('duplicateProjectBtn')
  assert.equal(app.getWorkspace().projects.length, 3)
  click('archiveProjectBtn')
  assert.equal(document.querySelectorAll('[data-project]').length, 2)
  $('showArchived').checked = true
  $('showArchived').dispatchEvent(new Event('change'))
  assert.equal(document.querySelectorAll('[data-project]').length, 1)
  document.querySelector('[data-project]').click()
  click('archiveProjectBtn')
  assert.equal(app.getWorkspace().projects.filter((p) => p.archived).length, 0)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('corrupt old storage is preserved and temporary edits never overwrite it', async () => {
  const dom = setup()
  localStorage.setItem(OLD_PROJECT_KEY, '{corrupt')
  const app = await initApp()
  assert.equal($('saveStatus').dataset.failed, 'true')
  assert.match($('errorBox').textContent, /left intact/)
  click('newProjectBtn')
  $('jobName').value = 'Temporary job'
  save()
  await app.whenSaved()
  assert.equal(localStorage.getItem(OLD_PROJECT_KEY), '{corrupt')
  assert.equal($('saveStatus').dataset.failed, 'true')
  app.storage.close()
  dom.window.close()
})

test('single slope is available in both wall selectors, renders without a ridge and survives reload', async () => {
  const db = new IDBFactory(),
    dom = setup(db)
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  click('addWallBtn')
  assert.ok(document.querySelector('#newWallType option[value="singleSlope"]'))
  click('cancelEditorBtn')
  document.querySelector('[data-wall]').click()
  click('editWallBtn')
  $('wallType').value = 'singleSlope'
  $('wallType').dispatchEvent(new Event('change'))
  assert.ok($('gableFields').classList.contains('hidden'))
  assert.ok($('sidewallFields').classList.contains('hidden'))
  assert.ok(!$('slopedFields').classList.contains('hidden'))
  assert.ok($('ridgePanelStopHeight').closest('.field-group').classList.contains('hidden'))
  $('wallLength').value = "50'"
  $('leftEaveHeight').value = '21\' 4"'
  $('rightEaveHeight').value = "13'"
  $('ridgeHeight').value = 'potato'
  save()
  assert.equal(app.getWorkspace().projects[0].walls[0].wallType, 'singleSlope')
  assert.match($('wallMeta').textContent, /2:12/)
  assert.equal(document.querySelectorAll('.cut-row').length, 17)
  assert.equal(document.querySelectorAll('.ridge-label').length, 0)
  assert.equal(document.querySelectorAll('.svg-hit[data-panel]').length, 17)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
  const reopened = setup(db),
    reloaded = await initApp()
  document.querySelector('[data-project]').click()
  assert.match($('wallCards').textContent, /SINGLE SLOPE/)
  document.querySelector('[data-wall]').click()
  assert.equal(document.querySelectorAll('.cut-row').length, 17)
  await reloaded.whenSaved()
  reloaded.storage.close()
  reopened.window.close()
})

test('editing an opening preserves every untouched exact dimension, including after reload', async () => {
  const db = new IDBFactory(),
    dom = setup(db)
  const precise = {
    id: 'opening-exact',
    name: 'Door',
    start: 42.0625,
    width: 36.0625,
    bottom: 12.0625,
    height: 84.0625,
  }
  const fixture = structuredClone(saved)
  fixture.walls[0].openings = [precise]
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  const opening = () => app.getWorkspace().projects[0].walls[0].openings[0]
  document.querySelector('[data-edit-opening]').click()
  assert.equal($('openingStart').value, '3\' 6 1/8"')
  $('openingName').value = 'Renamed door'
  save()
  assert.deepEqual(opening(), { ...precise, name: 'Renamed door' })
  document.querySelector('[data-edit-opening]').click()
  $('openingWidth').value = '38"'
  save()
  const expected = { ...precise, name: 'Renamed door', width: 38 }
  assert.deepEqual(opening(), expected)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
  const refreshed = setup(db),
    reloaded = await initApp()
  assert.deepEqual(reloaded.getWorkspace().projects[0].walls[0].openings[0], expected)
  reloaded.storage.close()
  refreshed.window.close()
})

test('legacy invalid offsets stay editable but suppress all cuts until corrected', async () => {
  const dom = setup()
  const fixture = structuredClone(saved)
  fixture.walls[0].startOffset = '40"'
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  const wall = () => app.getWorkspace().projects[0].walls[0]
  assert.equal(wall().startOffset, '40"')
  assert.equal($('activeOffset').textContent, 'Start offset · Review')
  assert.ok($('activeOffset').classList.contains('offset-invalid'))
  assert.match($('drawingEmpty').textContent, /less than the panel coverage/)
  assert.equal($('cutList').textContent, '')
  for (const id of ['copyTextBtn', 'downloadCutsBtn', 'printBtn']) assert.ok($(id).disabled)
  click('editWallBtn')
  $('startOffset').value = '36"'
  save()
  assert.match($('editorError').textContent, /less than the panel coverage/)
  assert.equal(wall().startOffset, '40"')
  $('startOffset').value = '4"'
  save()
  assert.equal(wall().startOffset, '4"')
  assert.equal($('activeOffset').textContent, 'Start offset · 4"')
  assert.ok(!$('activeOffset').classList.contains('offset-invalid'))
  assert.match($('panelSummary').textContent, /Start rip: 2' 8"/)
  assert.match($('panelSummary').textContent, /Offset: 4"/)
  assert.ok(!$('downloadCutsBtn').disabled)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('overlap warnings appear in the wall, opening report, panel inspector and copied text', async () => {
  const dom = setup()
  const fixture = structuredClone(saved)
  fixture.walls[0].openings = [
    { id: 'a', name: 'First', start: 6, width: 36, bottom: 0, height: 84 },
    { id: 'b', name: 'Second', start: 30, width: 36, bottom: 0, height: 84 },
  ]
  let copied = ''
  Object.defineProperty(window.navigator, 'clipboard', {
    value: {
      writeText: async (text) => {
        copied = text
      },
    },
  })
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  assert.match($('wallWarnings').textContent, /Overlapping openings/)
  assert.doesNotMatch($('wallWarnings').textContent, /jamb clearance review/)
  assert.match($('openingsList').textContent, /Overlaps opening 2/)
  assert.match($('openingReport').textContent, /Overlaps opening 2/)
  assert.match($('openingReport').textContent, /Overlaps opening 1/)
  assert.match($('cutList').textContent, /overlap warning/)
  document.querySelector('.cut-row[data-panel="1"]').click()
  assert.match($('inspectorBody').textContent, /Overlaps opening 2/)
  click('closeInspectorBtn')
  click('copyTextBtn')
  await new Promise((resolve) => setTimeout(resolve, 0))
  assert.match(copied, /WARNING: Overlapping openings/)
  assert.match(copied, /WARNING: Overlaps opening 2/)
  assert.equal(app.getWorkspace().projects[0].walls[0].openings.length, 2)
  // Delete the second opening; every warning should disappear rather than linger.
  document.querySelector('[data-delete-opening="b"]').click()
  assert.doesNotMatch($('wallWarnings').textContent, /Overlapping openings/)
  assert.doesNotMatch($('openingReport').textContent, /Overlaps opening/)
  assert.doesNotMatch($('cutList').textContent, /overlap warning/)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('new-job and opening measurement fields start empty; explicit inputs and defaults are retained', async () => {
  const dom = setup()
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  const original = app.getWorkspace().projects[0]
  click('newProjectBtn')
  assert.equal($('jobName').value, '')
  assert.equal($('panelCoverage').value, '')
  assert.equal($('ribSpacing').value, '')
  assert.match($('panelCoverage').placeholder, /36/)
  assert.match($('ribSpacing').placeholder, /12/)
  $('jobName').value = 'Blank fields'
  save()
  const project = () =>
    app.getWorkspace().projects.find((p) => p.details.jobName === 'Blank fields')
  assert.equal(project().profile.panelCoverage, '36"')
  assert.equal(project().profile.ribSpacing, '12"')
  click('projectSettingsBtn')
  assert.equal($('panelCoverage').value, '36"')
  assert.equal($('ribSpacing').value, '12"')
  click('cancelEditorBtn')
  document.querySelector('[data-wall]').click()
  click('editWallBtn')
  assert.equal($('wallLength').value, '')
  assert.equal($('wallHeight').value, '')
  assert.equal($('startOffset').value, '')
  $('wallLength').value = "50'"
  $('wallHeight').value = "16'"
  save()
  assert.equal(document.querySelectorAll('.cut-row').length, 17)
  click('editWallBtn')
  assert.equal($('wallLength').value, "50'")
  assert.equal($('wallHeight').value, "16'")
  click('cancelEditorBtn')
  click('addOpeningBtn')
  for (const id of ['openingStart', 'openingWidth', 'openingBottom', 'openingHeight'])
    assert.equal($(id).value, '')
  save()
  assert.equal(project().walls[0].openings.length, 0)
  $('openingStart').value = '6"'
  $('openingWidth').value = '36"'
  $('openingHeight').value = '84"'
  save()
  assert.equal(project().walls[0].openings[0].bottom, 0)
  document.querySelector('[data-edit-opening]').click()
  assert.equal($('openingStart').value, '6"')
  assert.equal($('openingWidth').value, "3'")
  assert.equal($('openingHeight').value, "7'")
  click('cancelEditorBtn')
  assert.deepEqual(
    app.getWorkspace().projects.find((p) => p.id === original.id),
    original,
  )
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('Detail expands the coordinate space, labels, and hit targets; selector reaches last rip, print restores Fit', async () => {
  const dom = setup()
  const fixture = structuredClone(saved)
  fixture.walls[0].wallLength = "50'"
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  const before = app.getWorkspace()
  const svg = $('wallSvg')
  const fit = svg.getAttribute('viewBox')
  const panelWidth = () => {
    const points = svg
      .querySelector('[data-panel="1"]')
      .getAttribute('points')
      .split(' ')
      .map((p) => Number(p.split(',')[0]))
    return Math.max(...points) - Math.min(...points)
  }
  const fitPanelWidth = panelWidth()
  const fitLabels = svg.querySelectorAll('.panel-width').length
  click('detailDrawingBtn')
  assert.equal(svg.classList.contains('detail-scale'), true)
  assert.ok(Number(svg.getAttribute('viewBox').split(' ')[2]) > 1800)
  assert.ok(panelWidth() >= 111)
  assert.ok(panelWidth() > fitPanelWidth * 2)
  assert.ok(svg.querySelectorAll('.panel-width').length >= fitLabels)
  assert.equal($('panelJump').options.length, 17)
  $('panelJump').value = '17'
  click('inspectPanelBtn')
  assert.equal($('inspectorTitle').textContent, 'Panel 17')
  assert.match($('inspectorBody').textContent, /Finished width2'/)
  click('closeInspectorBtn')
  window.dispatchEvent(new Event('beforeprint'))
  assert.equal(svg.getAttribute('viewBox'), fit)
  window.dispatchEvent(new Event('afterprint'))
  assert.ok(Number(svg.getAttribute('viewBox').split(' ')[2]) > 1800)
  click('fitDrawingBtn')
  assert.equal(svg.getAttribute('viewBox'), fit)
  assert.deepEqual(app.getWorkspace(), before)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('opening review buttons locate the intended overlapping opening without altering geometry', async () => {
  const dom = setup()
  const fixture = structuredClone(saved)
  fixture.walls[0].wallLength = "50'"
  fixture.walls[0].openings = [
    { id: 'a', name: 'Door <A>', start: 2.5, width: 36, bottom: 0, height: 84 },
    { id: 'b', name: 'Roll-up', start: 30, width: 36, bottom: 0, height: 84 },
  ]
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  const before = app.getWorkspace()
  assert.equal($('wallWarnings').querySelectorAll('[data-review-opening]').length, 2)
  assert.match($('wallWarnings').textContent, /Door <A>/)
  assert.match($('wallWarnings').textContent, /Left jamb is 2 1\/2"/)
  assert.match($('wallWarnings').textContent, /Overlaps opening 2/)
  document.querySelector('[data-review-opening="1"]').click()
  assert.ok($('wallSvg').classList.contains('detail-scale'))
  assert.ok(
    $('wallSvg').querySelector('[data-opening-index="1"]').classList.contains('review-highlight'),
  )
  assert.equal($('wallSvg').querySelectorAll('.review-outline').length, 1)
  assert.match($('drawingReviewStatus').textContent, /Opening 02 · Roll-up/)
  assert.ok(!$('openingsTab').classList.contains('hidden'))
  click('editReviewedOpening')
  assert.equal($('openingName').value, 'Roll-up')
  click('cancelEditorBtn')
  assert.deepEqual(app.getWorkspace(), before)
  document.querySelector('[data-review-opening="0"]').click()
  assert.ok(
    $('wallSvg').querySelector('[data-opening-index="0"]').classList.contains('review-highlight'),
  )
  assert.equal($('wallSvg').querySelectorAll('.review-outline').length, 1)
  click('fitDrawingBtn')
  assert.ok($('drawingReview').classList.contains('hidden'))
  assert.equal($('wallSvg').querySelectorAll('.review-outline').length, 0)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('Detail restores readable full-width panel labels on a long wall and preserves sloped targets', async () => {
  const dom = setup()
  const fixture = structuredClone(saved)
  fixture.walls[0].wallLength = "200'"
  fixture.walls[1].wallType = 'gable'
  fixture.walls[1].wallLength = "50'"
  fixture.walls[1].leftEaveHeight = "16'"
  fixture.walls[1].rightEaveHeight = "16'"
  fixture.walls[1].ridgeHeight = "20'"
  fixture.walls[1].openings = [
    { id: 'ridge-door', name: 'Door', start: 42, width: 36, bottom: 0, height: 84 },
  ]
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  const svg = $('wallSvg')
  const countFit = svg.querySelectorAll('.panel-width').length
  assert.equal(countFit, 0)
  click('detailDrawingBtn')
  assert.ok(svg.querySelectorAll('.panel-width').length >= 66)
  assert.equal($('panelJump').options.length, 67)
  click('backProjectBtn')
  document.querySelectorAll('[data-wall]')[1].click()
  assert.ok(svg.classList.contains('detail-scale'))
  assert.equal(svg.querySelectorAll('.svg-hit[data-panel]').length, 17)
  const ridgeTarget = svg.querySelectorAll('.svg-hit[data-panel]')[8]
  assert.equal(ridgeTarget.getAttribute('points').split(' ').length, 5)
  const opening = svg.querySelector('[data-opening-index="0"]')
  assert.ok(Number(opening.getAttribute('width')) >= 112)
  assert.equal(svg.querySelectorAll('.ridge-label').length, 1)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('touch keypad keeps wall height active through a transient modal focus change and registers each digit once', async () => {
  const dom = setup()
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  click('newProjectBtn')
  $('jobName').value = 'Touch height test'
  save()
  document.querySelector('[data-wall]').click()
  click('editWallBtn')
  const keypad = $('measurementKeyboard'),
    height = $('wallHeight'),
    width = $('wallLength')
  const dialog = $('editorDialog')
  assert.equal(height.value, '')
  const pointer = (key, type, id, y = 100) => {
    const e = new dom.window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: 100,
      clientY: y,
    })
    Object.defineProperties(e, {
      pointerType: { value: 'touch' },
      pointerId: { value: id },
      isPrimary: { value: true },
    })
    key.dispatchEvent(e)
  }
  // Enter width, then move directly to height with the same keypad open.
  width.focus()
  let i = 0
  const tap = (key) => {
    const button = [...keypad.querySelectorAll('button')].find(
      (b) => b.dataset.key === key || b.dataset.action === key,
    )
    assert.ok(button)
    const id = ++i
    pointer(button, 'pointerdown', id)
    pointer(button, 'pointerup', id)
    button.dispatchEvent(
      new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
    )
  }
  tap('5')
  tap('0')
  tap("'")
  assert.equal(width.value, "50'")
  height.focus()
  const first = keypad.querySelector('[data-key="1"]')
  let inputEvents = 0
  height.addEventListener('input', () => inputEvents++)
  pointer(first, 'pointerdown', ++i)
  // Safari can transiently transfer focus back to the modal while a key is pressed.
  dialog.dispatchEvent(new dom.window.FocusEvent('focusin', { bubbles: true }))
  pointer(first, 'pointerup', i)
  assert.equal(height.value, '1')
  assert.equal(inputEvents, 1)
  assert.ok(!keypad.classList.contains('hidden'))
  first.dispatchEvent(
    new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
  )
  assert.equal(height.value, '1')
  assert.equal(inputEvents, 1)
  // A scroll beginning over a key must not append a digit.
  const nine = keypad.querySelector('[data-key="9"]')
  pointer(nine, 'pointerdown', ++i)
  pointer(nine, 'pointermove', i, 130)
  pointer(nine, 'pointercancel', i, 130)
  assert.equal(height.value, '1')
  tap('6')
  tap("'")
  assert.equal(height.value, "16'")
  assert.equal(inputEvents, 3)
  tap('confirm')
  assert.ok(keypad.classList.contains('hidden'))
  height.focus()
  assert.ok(!keypad.classList.contains('hidden'))
  tap('confirm')
  save()
  const wall = app.getWorkspace().projects.find((p) => p.details.jobName === 'Touch height test')
    .walls[0]
  assert.equal(wall.wallLength, "50'")
  assert.equal(wall.wallHeight, "16'")
  assert.equal(document.querySelectorAll('.cut-row').length, 17)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('touch-style release enters Quick Layout values without a compatibility click, and outside tap dismisses', async () => {
  const dom = setup()
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  const before = app.getWorkspace()
  click('quickLayoutBtn')
  const input = $('quickLength'),
    keypad = $('measurementKeyboard')
  input.focus()
  let events = 0
  input.addEventListener('input', () => events++)
  for (const [i, key] of ['5', '0', "'"].entries()) {
    const button = [...keypad.querySelectorAll('[data-key]')].find((b) => b.dataset.key === key)
    for (const type of ['pointerdown', 'pointerup']) {
      const e = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true })
      Object.defineProperties(e, {
        pointerType: { value: 'touch' },
        pointerId: { value: i + 1 },
        isPrimary: { value: true },
      })
      button.dispatchEvent(e)
    }
  }
  assert.equal(input.value, "50'")
  assert.equal(events, 3)
  assert.equal($('quickTotal').textContent, '17')
  keypad.querySelector('[data-action="clear"]').click()
  assert.equal(input.value, '')
  assert.equal(events, 4)
  assert.ok($('quickResults').classList.contains('hidden'))
  assert.ok(!keypad.classList.contains('hidden'))
  $('quickTitle').dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }))
  assert.ok(keypad.classList.contains('hidden'))
  assert.deepEqual(app.getWorkspace(), before)
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('saved wall Match ends balances a 12-inch end rip to two 24-inch sheets, without moving openings', async () => {
  const db = new IDBFactory(),
    dom = setup(db)
  const fixture = structuredClone(saved)
  fixture.walls[0].wallLength = "10'"
  fixture.walls[0].openings = [
    { id: 'door', name: 'Door', start: 6, width: 36, bottom: 0, height: 84 },
  ]
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  const wall = () => app.getWorkspace().projects[0].walls[0]
  const prior = wall()
  assert.match($('panelSummary').textContent, /End rip: 1'/)
  click('editWallBtn')
  assert.match($('wallLayoutPreview').textContent, /4 sheets · Start 36" · End 12"/)
  click('matchEndsBtn')
  assert.equal($('startOffset').value, '12"')
  assert.match($('wallLayoutPreview').textContent, /4 sheets · Start 24" · End 24" · Matched/)
  assert.deepEqual(wall(), prior)
  click('cancelEditorBtn')
  assert.deepEqual(wall(), prior)
  click('editWallBtn')
  click('matchEndsBtn')
  save()
  assert.equal(wall().startOffset, '12"')
  assert.deepEqual(wall().openings, prior.openings)
  const widths = [...document.querySelectorAll('.cut-width')].map((e) => e.textContent)
  assert.ok(widths[0].endsWith('24"'))
  assert.ok(widths[3].endsWith('24"'))
  assert.equal(widths.length, 4)
  click('undoBtn')
  assert.deepEqual(wall(), prior)
  click('redoBtn')
  assert.equal(wall().startOffset, '12"')
  click('editWallBtn')
  click('startFullBtn')
  assert.equal($('startOffset').value, '0"')
  assert.match($('wallLayoutPreview').textContent, /Start 36" · End 12"/)
  $('startOffset').value = '4"'
  $('startOffset').dispatchEvent(new Event('input', { bubbles: true }))
  assert.match($('wallLayoutPreview').textContent, /Start 32" · End 16"/)
  click('matchEndsBtn')
  save()
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
  const refreshed = setup(db),
    reloaded = await initApp()
  assert.equal(reloaded.getWorkspace().projects[0].walls[0].startOffset, '12"')
  assert.deepEqual(reloaded.getWorkspace().projects[0].walls[0].openings, prior.openings)
  reloaded.storage.close()
  refreshed.window.close()
})

test('saved-wall matching uses actual profile coverage, handles invalid drafts and exact multiples, and never changes wall geometry', async () => {
  const dom = setup(),
    fixture = structuredClone(saved)
  fixture.profile.panelCoverage = '30"'
  fixture.walls[0].wallType = 'singleSlope'
  fixture.walls[0].wallLength = '112"'
  fixture.walls[0].leftEaveHeight = "16'"
  fixture.walls[0].rightEaveHeight = "13'"
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  click('editWallBtn')
  assert.match($('wallLayoutPreview').textContent, /Start 30" · End 22"/)
  const set = (id, value) => {
    $(id).value = value
    $(id).dispatchEvent(new Event('input', { bubbles: true }))
  }
  set('wallLength', '')
  assert.ok($('matchEndsBtn').disabled)
  set('wallLength', '112"')
  set('startOffset', '40"')
  assert.ok(!$('matchEndsBtn').disabled)
  assert.match($('wallLayoutPreview').textContent, /less than the panel coverage/)
  click('matchEndsBtn')
  assert.equal($('startOffset').value, '4"')
  assert.match($('wallLayoutPreview').textContent, /Start 26" · End 26"/)
  set('wallLength', '120"')
  click('matchEndsBtn')
  assert.equal($('startOffset').value, '0"')
  assert.match($('wallLayoutPreview').textContent, /Start 30" · End 30"/)
  set('wallLength', '18"')
  click('matchEndsBtn')
  assert.match($('wallLayoutPreview').textContent, /1 sheet · Only panel 18"/)
  set('wallLength', '112"')
  click('matchEndsBtn')
  save()
  const wall = app.getWorkspace().projects[0].walls[0]
  assert.equal(wall.startOffset, '4"')
  assert.equal(wall.wallType, 'singleSlope')
  assert.equal(wall.leftEaveHeight, "16'")
  assert.equal(wall.rightEaveHeight, "13'")
  assert.equal(wall.wallLength, '112"')
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('Undo is directly accessible and the active offset follows save, matched ends, undo, redo and wall navigation across tabs', async () => {
  const dom = setup(),
    fixture = structuredClone(saved)
  fixture.walls[0].wallLength = "10'"
  fixture.walls[1].startOffset = '4"'
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(fixture))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  assert.ok($('undoBtn').closest('.wall-toolbar'))
  assert.equal($('undoBtn').closest('details'), null)
  assert.ok($('redoBtn').closest('details'))
  assert.ok($('undoBtn').disabled)
  assert.equal($('activeOffset').textContent, 'Start offset · 0"')
  click('editWallBtn')
  click('matchEndsBtn')
  save()
  assert.equal($('activeOffset').textContent, 'Start offset · 12"')
  assert.ok(!$('undoBtn').disabled)
  click('cutsTabButton')
  assert.equal($('activeOffset').textContent, 'Start offset · 12"')
  assert.ok(!$('cutsTab').classList.contains('hidden'))
  click('undoBtn')
  assert.equal($('activeOffset').textContent, 'Start offset · 0"')
  assert.ok($('undoBtn').disabled)
  assert.ok(!$('redoBtn').disabled)
  click('redoBtn')
  assert.equal($('activeOffset').textContent, 'Start offset · 12"')
  click('openingsTabButton')
  assert.equal($('activeOffset').textContent, 'Start offset · 12"')
  click('backProjectBtn')
  document.querySelectorAll('[data-wall]')[1].click()
  assert.equal($('activeOffset').textContent, 'Start offset · 4"')
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})

test('Clear replaces only the active measurement once and keeps the keypad open', async () => {
  const dom = setup()
  localStorage.setItem(OLD_PROJECT_KEY, JSON.stringify(saved))
  const app = await initApp()
  document.querySelector('[data-project]').click()
  document.querySelector('[data-wall]').click()
  click('editWallBtn')
  const width = $('wallLength'),
    height = $('wallHeight'),
    keypad = $('measurementKeyboard')
  const previousHeight = height.value
  width.focus()
  width.setSelectionRange(0, 1)
  let changes = 0
  width.addEventListener('input', () => changes++)
  const clear = keypad.querySelector('[data-action="clear"]')
  const pointer = (type, id, y = 100) => {
    const e = new dom.window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: 100,
      clientY: y,
    })
    Object.defineProperties(e, {
      pointerType: { value: 'touch' },
      pointerId: { value: id },
      isPrimary: { value: true },
    })
    clear.dispatchEvent(e)
  }
  const compatibilityClick = () =>
    clear.dispatchEvent(
      new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }),
    )
  pointer('pointerdown', 1)
  pointer('pointerup', 1)
  compatibilityClick()
  assert.equal(width.value, '')
  assert.equal(height.value, previousHeight)
  assert.equal(changes, 1)
  assert.equal($('measurementDisplay').textContent, '')
  assert.equal(width.nextElementSibling.textContent, '')
  assert.ok(!keypad.classList.contains('hidden'))
  assert.equal(document.activeElement, width)
  clear.click()
  assert.equal(changes, 1)
  keypad.querySelector('[data-key="5"]').click()
  assert.equal(width.value, '5')
  assert.equal(changes, 2)
  pointer('pointerdown', 2)
  pointer('pointermove', 2, 130)
  pointer('pointercancel', 2, 130)
  compatibilityClick()
  assert.equal(width.value, '5')
  assert.equal(changes, 2)
  clear.click()
  assert.equal(width.value, '')
  assert.equal(changes, 3)
  keypad.querySelector('[data-action="confirm"]').click()
  assert.ok(keypad.classList.contains('hidden'))
  click('cancelEditorBtn')
  await app.whenSaved()
  app.storage.close()
  dom.window.close()
})
