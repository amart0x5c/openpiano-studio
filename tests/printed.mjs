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
  await find('.welcome .setting select').selectOption('uk')
  await find('.welcome .primary').click()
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

  // Engrave our own music. Only the resulting pixels enter the importer.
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
  await click('header .primary')
  await find('input[type=file]').setInputFiles({
    name: 'Printed.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  await find('.thumb').waitFor()
  await click('dialog footer .primary')
  await find('dialog[open]').waitFor({ state: 'hidden', timeout: 120000 })
  await click('.hand-options')
  await w.waitForSelector('[data-printed]:enabled', { timeout: 20000 })
  assert.equal(await option.isChecked(), false)
  await find('.hand-menu input[type=checkbox]').nth(1).check()
  const original = await first.innerText()
  await w.keyboard.press('Escape')
  await click('.hand-toggle')
  await active.waitFor()
  await click('.hand-options')
  assert.notEqual(original, '2')
  const current = async (f) => {
    await w.waitForFunction(
      (f) =>
        document.querySelector('.note-label.above .note-finger')?.innerText === f &&
        document.querySelector('.finger-badge.hand1.contact:not([hidden])')?.innerText === f,
      f,
    )
  }
  await option.click()
  await current('2')
  if (process.argv.includes('--capture'))
    await w.screenshot({ path: '.studio/printed.png', scale: 'css' })
  await option.click()
  await current(original)
  await option.click()
  await current('2')
  await w.reload()
  await find('.hit').first().waitFor()
  await click('.hand-options')
  await current('2')
  assert.ok(await option.isChecked())
  const [entry] = await w.evaluate(() => window.studio.list())
  const source = await w.evaluate((id) => window.studio.load(id), entry.id)
  assert.ok(!source.pages[0].xml.includes('<fingering'))
  const copy = await w.evaluate(
    (p) => window.studio.save({ ...p, title: 'Earlier import' }),
    source,
  )
  await click('[data-nav=library]')
  await find('.library .open-piece').filter({ hasText: 'Earlier import' }).click()
  await click('.hand-options')
  await w.waitForSelector('[data-printed]:enabled', { timeout: 20000 })
  assert.ok(!(await option.isChecked()))
  await current(original)
  await w.evaluate((id) => window.studio.removePiece(id), copy.id)
  assert.deepEqual(errors, [])
  console.log(
    'Printed digits, original and automatic hands, persistence and earlier imports passed',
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
