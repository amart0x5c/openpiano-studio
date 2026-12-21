import { startOffline } from './start.mjs'
import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'

const stage = process.argv.includes('--stage')
const packaged = stage || process.argv.includes('--portable')
const base = stage ? '.studio/stage/OpenPianoStudio' : 'release/OpenPianoStudio'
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
    packaged ? base + '/OpenPianoStudio.exe' : 'node_modules/electron/dist/electron.exe',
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
    if (/^https?:/i.test(r.url()) && !r.url().startsWith('http://127.0.0.1:'))
      external.push(r.url())
  })
  w.setDefaultTimeout(7500)
  const find = (s) => w.locator(s)
  const click = (s) => find(s).first().click()
  const capture = async (name) => {
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/' + name + '.png' })
  }
  await find('.welcome > .setting select').selectOption('uk')
  profile = await w.evaluate(() => window.studio.info())
  console.log('Offline engine', profile.engine, profile.version)
  await capture('first')
  await startOffline(w)
  await find('.hit').first().waitFor()
  assert.equal(await find('.hit').count(), 96)
  assert.notEqual(
    await find('g.staff > path')
      .first()
      .evaluate((el) => getComputedStyle(el).stroke),
    'none',
  )
  const modes = await find('header .modes').boundingBox()
  const views = await find('.tools .segmented').boundingBox()
  const controls = await find('.tools .controls').boundingBox()
  const titleBox = await find('.piece-title').boundingBox()
  const center = (box) => box.x + box.width / 2
  assert.ok(titleBox.x + titleBox.width <= views.x && views.x + views.width <= controls.x)
  if (center(modes) + views.width / 2 + 12 <= controls.x) {
    assert.ok(Math.abs(center(modes) - center(views)) < 1)
  }
  await capture('practice')
  const nav = (id) => click('[data-nav=' + id + ']')
  // Exercise the renderer without downloading a release. The updater tests
  // cover persistence and the next version independently.
  const offer = (phase) =>
    app.evaluate(({ BrowserWindow }, phase) => {
      BrowserWindow.getAllWindows()[0].webContents.send('update:status', {
        phase,
        version: '1.2.0',
        automatic: true,
        bytes: 1024,
      })
    }, phase)
  const settingsButton = find('nav [data-nav=settings]')
  const notice = find('nav .update-notice')
  const details = notice.locator('.update-details')
  const dismiss = notice.locator('.update-dismiss')
  const position = await settingsButton.boundingBox()
  const scoreArea = await find('.paper-scroll').boundingBox()
  await offer('available')
  await notice.waitFor()
  assert.ok(await find('.update-notice + [data-nav=settings]').isVisible())
  assert.deepEqual(await settingsButton.boundingBox(), position)
  assert.deepEqual(await find('.paper-scroll').boundingBox(), scoreArea)
  assert.match(await details.innerText(), /Оновлення/)
  assert.equal(await notice.locator('.update-version').innerText(), '1.2.0')
  await capture('sidebar-update')
  await details.click()
  await find('.app-updates .primary').waitFor()
  assert.equal(await notice.count(), 0)
  assert.match(await find('.app-updates strong').innerText(), /1\.2\.0/)
  await nav('session')
  await click('nav .collapse')
  await capture('sidebar-update-compact')
  assert.ok(await notice.locator('.update-version').isHidden())
  await details.focus()
  await w.keyboard.press('Tab')
  assert.ok(await dismiss.evaluate((el) => el === document.activeElement))
  assert.equal(await dismiss.evaluate((el) => getComputedStyle(el).opacity), '1')
  await dismiss.click()
  await notice.waitFor({ state: 'hidden' })
  await click('nav .collapse')
  assert.deepEqual(await settingsButton.boundingBox(), position)
  console.log('Sidebar update, stable score area, About and dismissal passed')
  // Each zoom step should leave the same point in the music under the mouse.
  async function checkPaper(panel) {
    const bounds = await panel.boundingBox()
    const x = Math.floor(bounds.x + bounds.width * 0.45),
      y = Math.floor(bounds.y + bounds.height * 0.4)
    const atPointer = () =>
      panel
        .locator('.paper')
        .first()
        .evaluate(
          (el, [x, y]) => {
            const r = el.getBoundingClientRect()
            return [(x - r.left) / r.width, (y - r.top) / r.height]
          },
          [x, y],
        )
    const before = await atPointer()
    const startZoom = parseInt(await find('.zoom').innerText())
    await w.mouse.move(x, y)
    await w.keyboard.down('Control')
    await w.mouse.wheel(0, -100)
    await w.keyboard.up('Control')
    await w.waitForFunction(
      (target) => parseInt(document.querySelector('.zoom').innerText) === target,
      startZoom + 10,
    )
    const after = await atPointer()
    assert.ok(
      before.every((n, i) => Math.abs(n - after[i]) < 0.005),
      JSON.stringify({ before, after }),
    )
    const scroll = () => panel.evaluate((el) => [el.scrollLeft, el.scrollTop])
    const origin = await scroll()
    await w.mouse.down({ button: 'right' })
    assert.equal(await panel.evaluate((el) => getComputedStyle(el).cursor), 'grabbing')
    await w.mouse.move(x - 22, y - 32, { steps: 4 })
    await w.mouse.up({ button: 'right' })
    const moved = await scroll()
    assert.ok(
      moved[0] > origin[0] + 15 && moved[1] > origin[1] + 20,
      JSON.stringify({ origin, moved }),
    )
    assert.equal(await find('.panning,.marquee:not([hidden])').count(), 0)
  }
  await checkPaper(find('.paper-scroll'))
  await click('.segmented button:nth-child(2)')
  await find('.paper img').waitFor()
  await checkPaper(find('.paper-scroll'))
  await click('.segmented button[data-view=both]')
  await find('.paper-scroll').last().locator('.hit').first().waitFor()
  await checkPaper(find('.paper-scroll').first())
  await checkPaper(find('.paper-scroll').last())
  assert.equal(await find('.hit.selected,.crop').count(), 0)
  await click('.segmented button:first-child')
  await click('.zoom')
  console.log('Zoom and pan passed')
  // Simulate a workspace with a saved exercise from 0.2.0.
  const previousExercise = {
    pieceId: 'demo',
    first: 5,
    last: 7,
    tempo: 75,
    staff: 1,
  }
  await w.evaluate((item) => window.studio.exercise(item, false), previousExercise)
  assert.ok(await find('[data-mode=train]').isEnabled())
  assert.ok(await find('[data-mode=perform]').isEnabled())
  assert.equal(await find('.assistant-toggle').count(), 0)
  assert.equal(await find('[data-nav=exercises]').isEnabled(), true)
  assert.equal(await find('[data-nav=session]').getAttribute('aria-pressed'), 'true')
  assert.equal(await find('[data-mode=study]').getAttribute('aria-pressed'), 'true')
  await find('[data-mode=study]').focus()
  await w.keyboard.press('Tab')
  assert.ok(await find('[data-mode=train]').evaluate((el) => el === document.activeElement))
  await w.keyboard.press('Tab')
  assert.ok(await find('[data-mode=perform]').evaluate((el) => el === document.activeElement))
  await w.keyboard.press('Tab')
  assert.ok(await find('header .primary').evaluate((el) => el === document.activeElement))
  const at = async () => Number(await find('.track input').inputValue())
  const activeKeys = () =>
    find('.key.active').evaluateAll((keys) => keys.map((el) => Number(el.dataset.midi)))
  const rate = find('.speed')
  await rate.selectOption('0.5')
  assert.equal(await find('.scrubber span').last().innerText(), '1:04')
  assert.equal(await find('.tempo button').nth(1).innerText().then(parseFloat), 90)
  await click('.play')
  await w.waitForFunction(() => +document.querySelector('.track input').value >= 0.15)
  const slowStart = await at()
  await w.waitForTimeout(550)
  const slowDelta = (await at()) - slowStart
  assert.ok(slowDelta > 0.27 && slowDelta < 0.62, '0.5x beat change ' + slowDelta)
  await rate.selectOption('2')
  assert.equal(await find('.scrubber span').last().innerText(), '0:16')
  const fastStart = await at()
  assert.ok(fastStart >= slowStart)
  await w.waitForTimeout(550)
  const fastDelta = (await at()) - fastStart
  assert.ok(fastDelta > 1.15 && fastDelta < 2.3, '2x beat change ' + fastDelta)
  console.log('Live speed in beats per 550 ms', { slowDelta, fastDelta })
  await click('.restart')
  await rate.selectOption('1')
  await click('.play')
  await w.waitForFunction(() => +document.querySelector('.track input').value >= 1.08)
  await click('.play')
  assert.equal(await at(), 1)
  assert.deepEqual(await activeKeys(), [48, 62])
  assert.equal(await find('.hit.sounding').count(), 2)
  await w.keyboard.press('ArrowRight')
  assert.equal(await at(), 2)
  await click('.previous-event')
  assert.equal(await at(), 1)
  const track = await find('.track input').boundingBox()
  await w.mouse.click(track.x + track.width * 0.336, track.y + track.height / 2)
  assert.equal(await at(), 16)
  assert.equal((await activeKeys()).length, 4)
  await capture('paused-chord')
  await click('.segmented button[data-view=both]')
  await w.waitForFunction(() => document.querySelectorAll('.hit.sounding').length === 8)
  await click('.segmented button:first-child')
  await find('.track input').press('End')
  assert.ok((await at()) < 48 && (await at()) >= 44)
  assert.ok((await activeKeys()).length)
  await click('.segmented button[data-view=both]')
  await w.waitForFunction(() =>
    [...document.querySelectorAll('.paper-scroll')].every((panel) => {
      const hit = panel.querySelector('.hit.sounding')?.getBoundingClientRect()
      const box = panel.getBoundingClientRect()
      return hit && hit.top >= box.top && hit.bottom <= box.bottom
    }),
  )
  await click('.segmented button:first-child')
  await click('.restart')
  assert.equal(await at(), 0)
  assert.deepEqual(await activeKeys(), [48, 60])
  await click('nav .collapse')
  assert.ok(await find('.app.compact').count())
  assert.equal(await find('[data-nav=exercises]').isEnabled(), true)
  await click('nav .collapse')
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
  await click('.segmented button[data-view=both]')
  await w.waitForFunction(() => document.querySelectorAll('.hit').length === 192)
  await click('.hear-together')
  await w.waitForFunction(() => document.querySelectorAll('.key.active').length === 2)
  assert.equal(await find('.hit.sounding').count(), 4)
  assert.equal(await find('.hit.selected').count(), 2)
  assert.equal(await find('.hear-together').getAttribute('title'), null)
  await click('.hear-together')
  await w.waitForFunction(() => !document.querySelector('.hit.sounding'))
  assert.equal(await find('.key.active').count(), 1)
  assert.equal(await find('.hit.selected').count(), 2)
  await capture('compare')
  await click('.segmented button:first-child')
  await click('.selection button:last-child')
  // The bass continues below this note, but was struck earlier.
  await click('.hit[data-id="op-0-2"]')
  await click('.hear-together')
  await w.waitForFunction(() => document.querySelectorAll('.hit.sounding').length === 1)
  assert.deepEqual(await activeKeys(), [62])
  await click('.selection button:last-child')
  assert.equal(await find('.hit.sounding').count(), 0)
  const a = await find('.hit').first().boundingBox()
  await w.mouse.move(a.x - 8, a.y - 9)
  await w.mouse.down()
  await w.mouse.move(a.x + 145, a.y + 72, { steps: 8 })
  await w.mouse.up()
  assert.ok((await find('.hit.selected').count()) > 1)
  const beforePreview = await find('.hit.selected').count()
  await click('.hear-together')
  await w.waitForFunction(() => document.querySelectorAll('.hit.sounding').length === 2)
  assert.equal(await find('.hit.selected').count(), beforePreview)
  await click('.loop')
  await click('.play')
  await w.waitForFunction(
    () =>
      document.querySelector('.track input').value > 0 && !!document.querySelector('.hit.sounding'),
  )
  await capture('play')
  await click('.play')
  assert.ok(await find('.key.active').count())
  const pausedAt = await at()
  const selectedCount = await find('.hit.selected').count()
  assert.ok(await find('.practice-selection').isEnabled())
  assert.equal(await find('.training').count(), 0)
  assert.equal(await find('[data-mode=study]').getAttribute('aria-pressed'), 'true')
  assert.equal(await find('.loop').getAttribute('aria-pressed'), 'true')
  assert.equal(await find('.hit.selected').count(), selectedCount)
  await capture('selected-passage')
  await nav('progress')
  await find('.activity-row').first().waitFor()
  await capture('progress')
  assert.equal(await find('[data-nav=exercises]').isEnabled(), true)
  assert.equal(await find('[data-nav=progress]').getAttribute('aria-pressed'), 'true')
  await click('.activity-row button')
  assert.equal(await find('[data-mode=study]').getAttribute('aria-pressed'), 'true')
  assert.deepEqual(await w.evaluate(async () => (await window.studio.journal()).exercises), [
    previousExercise,
  ])
  await nav('settings')
  await capture('settings')
  await find('section .setting select').first().selectOption('en')
  await click('[data-section=about]')
  assert.match(await find('.about-title').innerText(), /OpenPiano Studio/)
  assert.match(await find('.about-title').innerText(), /AGPL-3\.0-only/)
  assert.ok(
    (await find('.about-title').innerText()).includes(
      await w.evaluate(async () => (await window.studio.info()).version),
    ),
  )
  await assert.rejects(
    w.evaluate(() => window.studio.openProjectLink('https://example.org')),
    /Unknown project link/,
  )
  await capture('about-en')
  await nav('session')
  assert.equal(await find('[data-mode=perform]').getAttribute('title'), 'Perform')
  await offer('ready')
  await details.waitFor()
  assert.match(await details.getAttribute('aria-label'), /Ready to install/)
  await dismiss.click()
  await notice.waitFor({ state: 'hidden' })
  assert.equal(await find('[data-nav=exercises]').getAttribute('title'), 'Exercises')
  await nav('settings')
  await find('section .setting select').first().selectOption('uk')
  await find('#notation').selectOption('en')
  for (const id of ['sound', 'components', 'folders', 'about', 'credits']) {
    await click('[data-section=' + id + ']')
    await capture('settings-' + id)
  }
  await nav('session')
  assert.equal(await at(), pausedAt)
  assert.match(await find('.hit').first().getAttribute('title'), /^[A-G]/)
  await click('header .primary')
  const scoreXml = readFileSync('assets/demo/reference.musicxml', 'utf8')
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
  await nav('library')
  await find('.library .remove-piece').first().waitFor()
  assert.equal(await find('.library .remove-piece').count(), 1)
  const search = find('.library-search input')
  const firstPiece = find('.library-entry').first()
  const starred = find('.library-entry:has(.favorite-piece[aria-pressed=true])')
  await find('.library-entry:has(.remove-piece) .favorite-piece').click()
  await starred.waitFor()
  assert.ok(await firstPiece.locator('.remove-piece').count())
  await capture('library-entries')
  await search.fill('  rEpEaT  ')
  assert.equal(await find('.library-entry').count(), 1)
  await search.fill('missing title')
  await find('.library [role=status]').waitFor()
  assert.equal(await find('.library-entry').count(), 0)
  await click('.library-search button')
  assert.equal(await find('.library-entry').count(), 2)
  await capture('library-favorite')
  assert.equal(await find('.library .edit-piece').count(), 1)
  await starred.locator('.open-piece').click({ button: 'right' })
  await click('.library-menu button')
  await capture('rename')
  const title = find('.rename-piece input')
  await title.fill('   ')
  assert.ok(await find('.rename-piece .primary').isDisabled())
  await title.fill('Repeat study')
  await title.press('Enter')
  await find('dialog').waitFor({ state: 'hidden' })
  assert.equal(await find('.piece-title h1').textContent(), 'Repeat study')
  await click('.library .remove-piece')
  await find('dialog.delete-piece').waitFor()
  await capture('library-delete')
  await w.keyboard.press('Escape')
  await find('dialog').waitFor({ state: 'hidden' })
  assert.equal((await w.evaluate(() => window.studio.list())).length, 1)
  assert.ok((await starred.innerText()).includes('Repeat study'))
  await starred.locator('.open-piece').click()
  await click('.controls .zoom + button')
  await click('.next-event')
  const resumeBeat = await at()
  const panel = find('.paper-scroll')
  await panel.evaluate((el) => el.scrollTo(42, 127))
  await w.waitForFunction(() => document.querySelector('.paper-scroll').scrollTop === 127)
  await w.reload()
  await find('.hit').first().waitFor()
  assert.equal(await find('.piece-title h1').innerText(), 'Repeat study')
  assert.equal(await find('.zoom').innerText(), '110%')
  assert.equal(await at(), resumeBeat)
  assert.equal(await find('.play .lucide-play').count(), 1)
  assert.deepEqual(await panel.evaluate((el) => [el.scrollLeft, el.scrollTop]), [42, 127])
  await nav('settings')
  await find('input[role=switch]').first().uncheck()
  await w.reload()
  await find('.hit').first().waitFor()
  assert.notEqual(await find('.piece-title h1').innerText(), 'Repeat study')
  assert.equal(await find('.zoom').innerText(), '100%')
  assert.equal(await w.evaluate(() => localStorage.getItem('lastSession')), null)
  await nav('settings')
  await find('input[role=switch]').first().check()
  await nav('library')
  await starred.waitFor()
  assert.ok((await firstPiece.innerText()).includes('Repeat study'))
  await starred.locator('.favorite-piece').click()
  await starred.waitFor({ state: 'hidden' })
  await find('.library .open-piece').nth(1).click()
  console.log('Search, favorites, rename, session restore and opt-out passed')
  if (process.argv.includes('--scan')) {
    assert.ok(profile.engine)
    await click('header .primary')
    const pdf = '.studio/scan.pdf'
    const png = 'assets/demo/piano.png'
    await find('input[type=file]').setInputFiles([png, existsSync(pdf) ? pdf : png])
    await find('.thumb:nth-of-type(2)').waitFor()
    assert.ok(await find('.scan-fingering input').isChecked())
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
    await click('.segmented button[data-view=both]')
    await w.waitForFunction(
      () => document.querySelectorAll('.paper-scroll:first-child .hit').length > 100,
    )
    console.log(
      'Recognized notes and original links',
      await find('.paper-scroll:last-child .hit').count(),
      await find('.paper-scroll:first-child .hit').count(),
    )
    await capture('recognized')
    await click('.hand-options')
    await find('#printed-hint[aria-busy="false"]').waitFor({ timeout: 25000 })
    assert.equal(await find('.printed-option button').count(), 0)
    assert.ok(await find('[data-printed]').isDisabled())
    assert.equal(await find('.fingering-toggle').count(), 0)
    await w.keyboard.press('Escape')
    await click('.controls .zoom + button')
    const panels = find('.paper-scroll')
    await panels.evaluateAll((els) => els.forEach((el, i) => el.scrollTo(15 + i * 10, 90 + i * 60)))
    const offsets = () =>
      panels.evaluateAll((els) => els.map((el) => [el.scrollLeft, el.scrollTop]))
    await w.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
        ),
    )
    const savedOffsets = await offsets()
    assert.deepEqual(savedOffsets, [
      [15, 90],
      [25, 150],
    ])
    await w.reload()
    await w.waitForFunction(
      () => document.querySelectorAll('.paper-scroll:last-child .hit').length > 100,
    )
    assert.deepEqual(await offsets(), savedOffsets)
    console.log('Both panels restored')
    await find('.track input').press('End')
    await w.waitForFunction(() =>
      [...document.querySelectorAll('.paper-scroll')].every(
        (panel) => !!panel.querySelector('.page:last-child .hit.sounding'),
      ),
    )
    assert.ok((await activeKeys()).length)
    await click('header .primary')
    await find('input[type=file]').setInputFiles(png)
    await click('dialog footer .primary')
    await find('.busy').waitFor()
    await click('dialog .close')
    await find('dialog').waitFor({ state: 'hidden' })
    assert.equal((await w.evaluate(() => window.studio.list())).length, 2)
  }
  await nav('library')
  const active = find('.library-entry:has(.tag) .remove-piece')
  await active.waitFor()
  const before = await w.evaluate(() => window.studio.list())
  await active.click()
  await click('.confirm-delete')
  await find('dialog').waitFor({ state: 'hidden' })
  assert.equal((await w.evaluate(() => window.studio.list())).length, before.length - 1)
  assert.equal(await find('.library-entry').first().locator('.tag').count(), 1)
  await nav('session')
  await w.waitForFunction(() => document.querySelectorAll('.hit').length === 96)
  // Simulate an entry removed while the app was closed.
  const offline = await w.evaluate(
    (xml) => window.studio.save({ title: 'Unavailable', pages: [{ xml }] }),
    scoreXml,
  )
  await nav('library')
  await find('.library .open-piece').filter({ hasText: 'Unavailable' }).click()
  await click('.controls .zoom + button')
  await w.evaluate((id) => window.studio.removePiece(id), offline.id)
  await w.reload()
  await find('.hit').first().waitFor()
  assert.equal(await find('.zoom').innerText(), '100%')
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
  const expected = resolve(packaged ? base : '.studio', 'Temp', 'Smoke-' + pid)
  await app.close()
  await server?.close()
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
  else console.log('Isolated smoke profile retained')
}
