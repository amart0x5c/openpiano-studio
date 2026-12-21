import { startOffline } from './start.mjs'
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
  w.setDefaultTimeout(6000)
  await find('.welcome > .setting select').selectOption('uk')
  await startOffline(w)
  await find('.hit').first().waitFor()
  const click = async (s) => find(s).first().click()
  const shot = async (name) => {
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/' + name + '.png' })
  }
  const resize = (width, height) =>
    app.evaluate(
      ({ BrowserWindow }, [x, y]) => BrowserWindow.getAllWindows()[0].setSize(x, y),
      [width, height],
    )
  const errors = []
  w.on('pageerror', (e) => errors.push(e.message))
  const stat = async (type) => Number(await find('[data-stat=' + type + ']').innerText())
  const key = (midi) => find('.key[data-midi="' + midi + '"]')
  const play = () => click('.play')
  const at = async () => Number(await find('.track input').inputValue())
  const waitFor = async (n) =>
    w.waitForFunction(
      (n) => Number(document.querySelector('[data-stat=correct]').textContent) === n,
      n,
    )
  await click('[data-nav=settings]')
  await click('[data-section=midi]')
  await find('#midi-input').selectOption('off')
  await click('[data-nav=session]')
  await click('[data-view=falling]')
  await find('canvas').first().waitFor()
  await click('[data-mode=train]')
  await find('.training').waitFor()
  await click('.play')
  await shot('practice-wait')
  const rect = await find('.waterfall canvas').boundingBox()
  const middle = await key(60).boundingBox()
  const black = await key(61).boundingBox()
  assert.ok(Math.abs(rect.y + rect.height - middle.y) < 2)
  assert.ok(Math.abs(rect.y + rect.height - black.y) < 2)
  assert.equal(await at(), 0)
  await key(48).click()
  await waitFor(1)
  assert.equal(await key(48).evaluate((el) => el.classList.contains('matched')), true)
  await key(61).click()
  assert.equal(await stat('wrong'), 1)
  assert.equal(await at(), 0)
  await shot('practice-mistake')
  await key(60).click()
  await waitFor(2)
  await w.waitForFunction(() => Number(document.querySelector('.track input').value) === 1)
  await w.keyboard.down('s')
  await w.keyboard.down('s')
  await w.keyboard.up('s')
  await waitFor(3)
  assert.equal(await stat('wrong'), 1)
  await w.keyboard.press('z')
  assert.equal(await key(48).locator('kbd').innerText(), 'A')
  await w.keyboard.press('x')
  assert.equal(await key(60).locator('kbd').innerText(), 'A')
  await play()
  await click('.restart')
  await resize(910, 680)
  await click('.training-options button')
  await shot('practice-narrow')
  await click('.training-options button')
  await click('[data-view=score]')
  await shot('practice-score')
  await click('[data-mode=study]')
  await resize(1360, 920)

  await click('[data-view=falling]')
  await click('.restart')
  const canvas = find('.waterfall canvas')
  const bounds = await canvas.boundingBox()
  const point = await key(60).boundingBox()
  const x = point.x + point.width / 2,
    y = bounds.y + bounds.height
  await w.mouse.click(x, y - 14)
  await find('.practice-selection').waitFor()
  await w.mouse.move(x - 22, y - 7)
  await w.mouse.down()
  await w.mouse.move(x + 60, y - 105, { steps: 6 })
  await w.mouse.up()
  await click('[data-view=score]')
  assert.equal(await find('.hit.selected').count(), 2)
  await click('.practice-selection')
  await play()
  await w.keyboard.press('a')
  await w.keyboard.press('s')
  await find('[data-done=true]').waitFor()
  assert.equal(await stat('correct'), 2)
  assert.equal(await stat('wrong'), 0)
  await click('.reset-bars')
  await find('#staff-choice').selectOption('1')
  await find('#bar-to').selectOption('1')
  await click('.training-options button')
  await find('[data-option=hints]').uncheck()
  await find('[data-option=backing]').uncheck()
  await click('.training-options button')
  await play()
  assert.equal(await find('.key.active').count(), 0)
  await w.keyboard.press('a')
  await waitFor(1)
  await play()
  await click('[data-nav=settings]')
  await find('[data-pref=computerKeys]').uncheck()
  await click('[data-nav=session]')
  assert.equal(await find('.key kbd').count(), 0)
  await play()
  await w.keyboard.press('s')
  assert.equal(await stat('correct'), 1)
  await key(62).click()
  await waitFor(2)
  await click('.restart')
  await find('#practice-mode').selectOption('timed')
  await find('.speed').selectOption('2')
  await play()
  await w.waitForFunction(
    () => Number(document.querySelector('.practice-status').dataset.count) > 0,
  )
  await find('[data-done=true]').waitFor()
  assert.equal(await stat('missed'), 4)
  await shot('practice-done')
  // Three full, error-free repeats of a one-key selection should raise the tempo.
  await find('.hit[data-id="op-0-1"]').first().click()
  await click('.loop')
  await click('.training-options button')
  await find('[data-option=countIn]').uncheck()
  await find('[data-option=accelerate]').check()
  await click('.training-options button')
  await click('.restart')
  await w.evaluate(() => {
    const play = document.querySelector('.play')
    const keys = document.querySelector('.keys')
    const status = document.querySelector('.practice-tally')
    const send = () => keys.querySelector('[data-midi="60"]').click()
    play.click()
    requestAnimationFrame(() => {
      send()
      let round = 1
      const observer = new MutationObserver(() => {
        if (status.querySelector('[data-stat=correct]').textContent !== '0') return
        if (++round > 3) {
          observer.disconnect()
          return
        }
        send()
      })
      observer.observe(status, { childList: true, subtree: true, characterData: true })
    })
  })
  await w.waitForFunction(
    () => parseInt(document.querySelector('.tempo button:nth-child(2)').innerText) === 95,
  )
  await click('.restart')
  console.log('Automatic tempo increase after three accurate loops passed')
  console.log(
    'Mouse chords, note errors, keyboard layout, pause, selection, hands, count-in and timed misses passed',
  )
  await w.reload()
  await find('.hit').first().waitFor()
  await click('[data-nav=settings]')
  assert.equal(await find('[data-pref=computerKeys]').isChecked(), false)
  await find('[data-pref=computerKeys]').check()
  await click('[data-nav=session]')
  await click('[data-mode=train]')
  await click('.restart')
  await play()
  const session = await w.context().newCDPSession(w)
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  const touchPoints = await Promise.all(
    [48, 60].map(async (p, id) => {
      const { x, y, width, height } = await key(p).boundingBox()
      return { x: x + width / 2, y: y + height * 0.8, id }
    }),
  )
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints })
  await waitFor(2)
  assert.equal(await find('.key.pressed').count(), 2)
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await w.waitForFunction(() => !document.querySelector('.key.pressed'))
  await session.detach()
  await click('[data-mode=perform]')
  await resize(1060, 740)
  await click('[data-view=score]')
  assert.equal(await at(), 0)
  assert.ok(await find('.track input').isDisabled())
  assert.equal(await find('.practice-tally, .key.active, .assistant-toggle').count(), 0)
  await find('.speed').selectOption('2')
  await shot('perform-start')
  await play()
  await w.waitForFunction(
    () => Number(document.querySelector('.practice-status').dataset.count) > 0,
  )
  await w.waitForFunction(() => Number(document.querySelector('.track input').value) > 0)
  assert.ok(await find('.speed').isDisabled())
  await key(61).click()
  await w.keyboard.press('a')
  await click('[data-view=falling]')
  await find('.waterfall canvas').waitFor()
  await shot('perform-falling')
  await play()
  const freeze = await at()
  await w.waitForTimeout(220)
  assert.equal(await at(), freeze)
  await play()
  await w.waitForFunction(() => +document.querySelector('.track input').value > 5)
  assert.equal(await find('.key.active,.key.matched,.practice-tally').count(), 0)
  await click('[data-view=score]')
  const report = find('dialog.performance-report[open]')
  await report.waitFor({ timeout: 30000 })
  await shot('perform-report')
  const totals = await report.locator('.performance-totals b').allTextContents()
  assert.ok(+totals[3] >= 1)
  assert.ok(+totals[2] > 0)
  assert.ok(+totals[4] >= 1)
  assert.match(await report.innerText(), /Тримай довше/)
  const save = report.locator('.performance-bar button').first()
  await save.click()
  await w.waitForFunction(() =>
    document.querySelector('.performance-bar button').innerText.includes('збережено'),
  )
  assert.ok(await save.isDisabled())
  await report.locator('button.close').click()
  await click('.context button.chip')
  await report.locator('footer .primary').click()
  await w.waitForFunction(
    () => Number(document.querySelector('.practice-status').dataset.count) > 0,
  )
  await click('.restart')
  assert.equal(await at(), 0)
  assert.ok(await find('.speed').isEnabled())
  assert.equal(await find('.performance-report').count(), 0)
  console.log('Performance, two views, pause, results, exercise and retry passed', totals)
  assert.deepEqual(errors, [])
  console.log('Preference persistence and independent touch pointers passed')
} catch (error) {
  const w = await app.firstWindow()
  await w.screenshot({ path: '.studio/practice-error.png' })
  throw error
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
}
