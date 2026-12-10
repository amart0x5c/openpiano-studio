import { startOffline } from './start.mjs'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'
import init from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'
import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'
import { rm } from 'node:fs/promises'
import assert from 'node:assert/strict'

const stage = process.argv.includes('--stage')
const packaged = stage || process.argv.includes('--portable')
const base = stage
  ? '.studio/stage/OpenPianoStudio'
  : packaged
    ? 'release/OpenPianoStudio'
    : '.studio'
const app = await electron.launch({
  executablePath: resolve(
    packaged ? base + '/OpenPianoStudio.exe' : 'node_modules/electron/dist/electron.exe',
  ),
  args: [...(packaged ? [] : ['.']), '--studio-smoke'],
})
let profile
try {
  const w = await app.firstWindow()
  const find = (s) => w.locator(s)
  profile = await w.evaluate(() => window.studio.info())
  console.log('Version', profile.version)
  w.setDefaultTimeout(12000)
  await find('.welcome > .setting select').selectOption('uk')
  await startOffline(w)
  await find('.hit').first().waitFor()
  const click = async (s) => find(s).first().click()

  const option = find('[data-printed]')
  const first = find('.note-label.above .note-finger').first()
  const active = find('.finger-badge.hand1.contact:visible').first()
  const errors = []
  w.on('pageerror', (e) => errors.push(e.message))
  await click('.hand-options')
  assert.ok(await option.isDisabled())
  await w.keyboard.press('Escape')

  // Engrave our own music. The first two imports receive only the resulting pixels.
  // An unusual starting finger makes the two plans visibly different.
  const xml = readFileSync('docs/research/reference.musicxml', 'utf8')
  const doc = new JSDOM(xml, { contentType: 'text/xml' }).window.document
  const melody = Array.from(doc.querySelectorAll('note')).filter(
    (n) => n.querySelector('staff')?.textContent === '1',
  )
  for (const [i, number] of Array.from('23451234').entries()) {
    const a = melody[i].appendChild(doc.createElement('notations'))
    const f = a
      .appendChild(doc.createElement('technical'))
      .appendChild(doc.createElement('fingering'))
    f.setAttribute('placement', 'above')
    f.textContent = number
  }
  const tk = new VerovioToolkit(await init())
  tk.setOptions({
    pageWidth: 2180,
    pageHeight: 6000,
    scale: 50,
    header: 'none',
    footer: 'none',
    svgViewBox: true,
    adjustPageHeight: true,
    spacingSystem: 16,
    spacingStaff: 10,
  })
  assert.ok(tk.loadData(doc.documentElement.outerHTML))
  const png = await w.evaluate(async (svg) => {
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    const { width, height } = root.viewBox.baseVal
    const canvas = document.createElement('canvas')
    canvas.width = 1800
    canvas.height = Math.round((1800 * height) / width)
    root.setAttribute('width', String(canvas.width))
    root.setAttribute('height', String(canvas.height))
    const img = new Image()
    img.src = URL.createObjectURL(new Blob([root.outerHTML], { type: 'image/svg+xml' }))
    await img.decode()
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0)
    URL.revokeObjectURL(img.src)
    return canvas.toDataURL().split(',')[1]
  }, tk.renderToSVG(1))
  const original = find('.note-finger.from-original')
  const toggle = find('.fingering-toggle')
  const capture = async (name) => {
    if (process.argv.includes('--capture'))
      await w.screenshot({ path: '.studio/' + name + '.png', scale: 'css' })
  }
  const importImage = async (skip) => {
    await click('header .primary')
    await find('input[type=file]').setInputFiles({
      name: skip ? 'Deferred.png' : 'Printed.png',
      mimeType: 'image/png',
      buffer: Buffer.from(png, 'base64'),
    })
    await find('.thumb').waitFor()
    const checkbox = find('.scan-fingering input')
    assert.ok(await checkbox.isChecked())
    if (skip) await checkbox.uncheck()
    else await capture('printed-import')
    await click('dialog footer .primary')
    await find('dialog[open]').waitFor({ state: 'hidden', timeout: 120000 })
    await find('.hit').first().waitFor()
  }
  async function showNumbers(on) {
    await toggle.click()
    await find('.fingering-toggle[aria-pressed="' + on + '"]:enabled').waitFor()
  }
  const current = async (finger) =>
    w.waitForFunction(
      (number) =>
        document.querySelector('.finger-badge.hand1.contact:not([hidden])')?.innerText === number,
      finger,
    )
  const color = (locator) => locator.first().evaluate((el) => getComputedStyle(el).color)
  await importImage(false)
  await original.first().waitFor({ timeout: 25000 })
  assert.equal(await first.innerText(), '2')
  assert.equal(await color(original), 'rgb(0, 0, 0)')
  assert.equal(await active.count(), 0)
  await first.click()
  await find('.guide').waitFor()
  assert.match(await find('.guide strong').innerText(), /2/)
  assert.equal(
    await find('.hit.related').getAttribute('data-id'),
    await first.getAttribute('data-note'),
  )
  assert.equal(await find('.key.related').getAttribute('data-midi'), '60')
  await capture('scan-finger')
  await click('.guide button:first-child')
  assert.equal(await find('.key.related').count(), 0)
  await click('.controls .name-toggle')
  assert.equal(await first.innerText(), '2')
  await first.press('Enter')
  await find('.guide').waitFor()
  await showNumbers(false)
  assert.equal(await find('.guide').count(), 0)
  assert.equal(await find('.note-finger').count(), 0)
  await showNumbers(true)
  await click('.controls .name-toggle')
  await click('.hand-options')
  assert.equal(await option.isChecked(), false)
  await find('.hand-menu input[type=checkbox]').nth(1).check()
  await w.keyboard.press('Escape')
  await click('.hand-toggle')
  await active.waitFor()
  const automatic = await active.innerText()
  assert.notEqual(automatic, '2')
  assert.equal(await first.innerText(), '2')
  assert.equal(await first.locator('..').locator('.note-finger').count(), 1)
  assert.equal(await color(find('.above .note-finger:not(.from-original)')), 'rgb(95, 80, 199)')
  assert.equal(await color(find('.below .note-finger:not(.from-original)')), 'rgb(7, 133, 120)')
  await showNumbers(false)
  assert.equal(await original.count(), 0)
  assert.equal(await first.innerText(), automatic)
  await first.click()
  assert.match(await find('.guide').innerText(), /OpenPiano Studio/)
  assert.equal(await find('.key.related').getAttribute('data-midi'), '60')
  await capture('automatic-finger')
  await w.keyboard.press('Escape')
  assert.equal(await find('.guide').count(), 0)
  const box = await first.boundingBox()
  await w.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await w.mouse.down()
  await w.mouse.move(box.x + box.width + 3, box.y + box.height + 3, { steps: 4 })
  await w.mouse.up()
  assert.equal(await find('.note-finger.selected').count(), 1)
  assert.equal(await find('.hit.selected,.guide').count(), 0)
  await showNumbers(true)
  assert.equal(await find('.selection').count(), 0)
  await click('.hand-options')
  await option.click()
  await find('[data-printed]:checked:enabled').waitFor()
  await current('2')
  await w.keyboard.press('Escape')
  await capture('printed')
  const resize = (width) =>
    app.evaluate(({ BrowserWindow }, x) => BrowserWindow.getAllWindows()[0].setSize(x, 820), width)
  await resize(900)
  await w.waitForFunction(() => window.innerWidth <= 900)
  assert.ok(await find('.tools').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await capture('printed-narrow')
  await resize(1360)
  await showNumbers(false)
  assert.equal(await original.count(), 0)
  await current('2')
  await w.reload()
  await find('.hit').first().waitFor()
  await find('.fingering-toggle[aria-pressed=false]').waitFor()
  await current('2')
  assert.equal(await original.count(), 0)
  await click('.hand-options')
  assert.ok(await option.isChecked())
  await w.keyboard.press('Escape')
  const [entry] = await w.evaluate(() => window.studio.list())
  const source = await w.evaluate((id) => window.studio.load(id), entry.id)
  assert.ok(!source.pages[0].xml.includes('<fingering'))

  await importImage(true)
  await w.reload()
  await find('.hit').first().waitFor()
  await click('.hand-options')
  await find('.printed-option button').waitFor()
  assert.equal(await toggle.count(), 0)
  assert.ok(await option.isDisabled())
  await capture('printed-skipped')
  await click('.printed-option button')
  await w.waitForSelector('[data-printed]:enabled', { timeout: 25000 })
  assert.ok(!(await option.isChecked()))
  await current(automatic)
  await w.keyboard.press('Escape')
  assert.equal(await first.innerText(), '2')
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
  await click('[data-view=source]')
  assert.equal(await toggle.count(), 0)
  await click('[data-view=both]')
  await original.first().waitFor()
  assert.equal(await find('.paper-scroll:first-child .note-finger').count(), 0)
  await click('[data-view=score]')

  const copy = await w.evaluate(
    (p) => window.studio.save({ ...p, title: 'Earlier import' }),
    source,
  )
  await click('[data-nav=library]')
  await find('.library .open-piece').filter({ hasText: 'Earlier import' }).click()
  await original.first().waitFor({ timeout: 25000 })
  assert.equal(await first.innerText(), '2')
  await current(automatic)
  await w.evaluate((id) => window.studio.removePiece(id), copy.id)

  // The same notation embedded in MusicXML is already engraved by Verovio.
  await click('header .primary')
  await find('input[type=file]').setInputFiles({
    name: 'Written.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(doc.documentElement.outerHTML),
  })
  await find('.thumb').waitFor()
  assert.equal(await find('.scan-fingering').count(), 0)
  await click('dialog footer .primary')
  await find('dialog[open]').waitFor({ state: 'hidden' })
  await find('.engraving .fing').first().waitFor()
  await current('2')
  assert.equal(await find('.engraving .fing:visible').count(), 8)
  assert.equal(await find('.above').first().locator('.note-finger').count(), 0)
  await showNumbers(false)
  assert.equal(await find('.engraving .fing:visible').count(), 0)
  await current('2')
  await showNumbers(true)
  assert.equal(await find('.engraving .fing:visible').count(), 8)
  assert.deepEqual(errors, [])
  console.log(
    'Import, deferred scan, printed and automatic colors, hands, visibility, persistence and MusicXML passed',
  )
} catch (error) {
  const w = await app.firstWindow()
  await w.screenshot({ path: '.studio/printed-error.png', scale: 'css' })
  throw error
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
}
