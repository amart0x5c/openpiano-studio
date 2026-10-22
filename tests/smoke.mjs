import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'

const packaged = process.argv.includes('--portable')
let server
if (process.argv.includes('--dev')) {
  const { resolveConfig } = await import('electron-vite')
  const { createServer } = await import('vite')
  const { config } = await resolveConfig({}, 'serve')
  server = await createServer({ ...config.renderer, configFile: false })
  await server.listen()
  process.env.ELECTRON_RENDERER_URL = server.resolvedUrls.local[0]
}
const app = await electron.launch({
  executablePath: resolve(
    packaged ? 'release/OpenPianoStudio/OpenPianoStudio.exe' : 'node_modules/electron/dist/electron.exe',
  ),
  args: [...(packaged ? [] : ['.']), '--studio-smoke'],
  timeout: 20000,
})
const external = []
const errors = []
let profile
try {
  const w = await app.firstWindow()
  w.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  w.on('console', (e) => {
    if (e.type() === 'error') console.log(e.text().slice(0, 350))
  })
  w.on('request', (r) => {
    if (/^https?:/i.test(r.url()) && !r.url().startsWith('http://127.0.0.1:')) external.push(r.url())
  })
  w.setDefaultTimeout(7500)
  const find = (s) => w.locator(s)
  const click = (s) => find(s).first().click()
  const capture = async (name) => {
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/' + name + '.png' })
  }
  await find('.welcome select').selectOption('uk')
  profile = await w.evaluate(() => window.studio.info())
  console.log('Offline engine', profile.engine, profile.version)
  await capture('first')
  await click('.welcome .primary')
  await find('.hit').first().waitFor()
  assert.equal(await find('.hit').count(), 96)
  assert.notEqual(
    await find('g.staff > path')
      .first()
      .evaluate((el) => getComputedStyle(el).stroke),
    'none',
  )
  await capture('practice')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(910, 680))
  await w.waitForFunction(() => innerWidth < 940)
  await capture('small')
  assert.ok(await find('.transport').evaluate((el) => el.scrollWidth <= el.clientWidth))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1360, 920))
  await w.waitForFunction(() => innerWidth > 1000)
  await click('.symbol[data-kind=clef]')
  await find('.guide').waitFor()
  await click('.guide button')
  await click('.hit')
  assert.equal(await find('.hit.selected').count(), 1)
  await find('.key.active').first().waitFor()
  await click('.segmented button:last-child')
  await w.waitForFunction(() => document.querySelectorAll('.hit').length === 192)
  await capture('compare')
  await click('.segmented button:first-child')
  await click('.selection button:last-child')
  const a = await find('.hit').first().boundingBox()
  await w.mouse.move(a.x - 8, a.y - 9)
  await w.mouse.down()
  await w.mouse.move(a.x + 145, a.y + 72, { steps: 8 })
  await w.mouse.up()
  assert.ok((await find('.hit.selected').count()) > 1)
  await click('.transport button:nth-child(3)')
  await click('.play')
  await w.waitForFunction(
    () => document.querySelector('.track input').value > 0 && !!document.querySelector('.hit.sounding'),
  )
  await capture('play')
  await click('.play')
  await click('.actions button:last-child')
  await capture('settings')
  await find('dialog select').last().selectOption('en')
  await click('dialog footer .primary')
  assert.match(await find('.hit').first().getAttribute('title'), /^[A-G]/)
  await click('header .primary')
  const scoreXml = readFileSync('docs/research/reference.musicxml', 'utf8')
  const repeatXml = scoreXml.replace(
    '</measure>',
    '<barline location="right"><repeat direction="backward"/></barline></measure>',
  )
  await find('input[type=file]').setInputFiles({
    name: 'Repeat.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(repeatXml),
  })
  await click('dialog footer .primary')
  await find('dialog').waitFor({ state: 'hidden' })
  await w.waitForFunction(() => document.querySelectorAll('.hit').length === 96)
  await click('.symbol[data-kind=barLine]')
  await find('.guide').waitFor()
  await click('.guide button')
  await click('nav button:last-child')
  await find('.library button:nth-of-type(2)').waitFor()
  await click('.library button:nth-of-type(2)')
  if (process.argv.includes('--scan')) {
    assert.ok(profile.engine)
    await click('header .primary')
    const pdf = '.studio/scan.pdf'
    const png = 'docs/research/piano.png'
    await find('input[type=file]').setInputFiles([png, existsSync(pdf) ? pdf : png])
    await find('.thumb:nth-of-type(2)').waitFor()
    await click('.thumb button:nth-child(2)')
    await capture('import')
    await click('dialog footer .primary')
    await w.waitForFunction(
      () => document.querySelector('.warn') || !document.querySelector('dialog[open]'),
      null,
      { timeout: 155000 },
    )
    assert.equal(await find('.warn').count(), 0)
    await w.waitForFunction(() => document.querySelectorAll('.hit').length > 100)
    await click('.segmented button:last-child')
    await w.waitForFunction(
      () => document.querySelectorAll('.paper-scroll:first-child .hit').length > 100,
    )
    console.log(
      'Recognized notes and original links',
      await find('.paper-scroll:last-child .hit').count(),
      await find('.paper-scroll:first-child .hit').count(),
    )
    await capture('recognized')
  }
  assert.deepEqual(external, [])
  assert.deepEqual(errors, [])
  console.log('Smoke passed')
} catch (e) {
  const w = await app.firstWindow()
  console.error((await w.locator('body').innerText()).slice(0, 350))
  await w.screenshot({ path: '.studio/failed.png' })
  throw e
} finally {
  const pid = await app.evaluate(() => process.pid)
  const expected = resolve(packaged ? 'release/OpenPianoStudio' : '.studio', 'Temp', 'Smoke-' + pid)
  await app.close()
  await server?.close()
  if (profile?.root === expected) await rm(expected, { recursive: true, force: true, maxRetries: 4 })
  else console.log('Isolated smoke profile retained')
}
