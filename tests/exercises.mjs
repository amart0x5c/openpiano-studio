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

  const metronome = '.metronome > button:first-child'
  const arrow = '.metronome > button:nth-child(2)'
  const slider = '.metronome-menu input[type=range]'
  const continuous = '.continuous-click input'
  const journal = () => w.evaluate(async () => (await window.studio.journal()).exercises)
  const set = (selector, value) => find(selector).selectOption(String(value))
  const list = '[data-nav=exercises]'
  const save = '.save-passage'
  const rows = '.open-exercise'
  await resize(1360, 920)
  await click(list)
  await click('.empty-action')
  await find('.training').waitFor()
  await set('#bar-from', 3)
  await set('#bar-to', 5)
  await set('#staff-choice', 2)
  await set('.speed', 0.5)
  await click('.tempo button:first-child')
  await set('#practice-mode', 'timed')
  await click(save)
  await find(save + ':disabled').waitFor()
  const bars = { pieceId: 'demo', first: 3, last: 5, staff: 2, tempo: 85, speed: 0.5, timed: true }
  assert.deepEqual(await journal(), [bars])
  await click('.reset-bars')
  await set('#staff-choice', 1)
  await set('#practice-mode', 'wait')
  await set('.speed', 1)
  await click('.tempo button:nth-child(2)')
  await click('.hit[data-id="op-0-1"]')
  assert.equal(await find('.hit.selected').count(), 1)
  await click(save)
  await find(save + ':disabled').waitFor()
  const fragment = { pieceId: 'demo', first: 1, last: 1, staff: 1, tempo: 90, ids: ['op-0-1'] }
  assert.deepEqual(await journal(), [fragment, bars])
  await click(list)
  await find(rows).nth(1).waitFor()
  await shot('exercise-list')
  await find(rows).nth(1).click()
  await find('.training').waitFor()
  assert.equal(await find('#bar-from').inputValue(), '3')
  assert.equal(await find('#bar-to').inputValue(), '5')
  assert.equal(await find('#staff-choice').inputValue(), '2')
  assert.equal(await find('#practice-mode').inputValue(), 'timed')
  assert.equal(await find('.speed').inputValue(), '0.5')
  assert.equal(parseInt(await find('.tempo button:nth-child(2)').innerText()), 85)
  assert.equal(await find(save).isDisabled(), true)
  await click(arrow)
  assert.equal(await find(slider).inputValue(), '40')
  assert.equal(await find(continuous).isChecked(), false)
  assert.equal(await find(metronome).getAttribute('aria-pressed'), 'false')
  await find('.hit').first().waitFor()
  await shot('exercise-controls')
  await resize(910, 680)
  await w.waitForFunction(() => innerWidth < 940)
  await shot('exercise-compact')
  for (const selector of ['.training', '.transport']) {
    assert.ok(await find(selector).evaluate((el) => el.scrollWidth <= el.clientWidth), selector)
  }
  await resize(1360, 920)
  await find(slider).fill('62')
  await find(continuous).check()
  await w.keyboard.press('Escape')
  assert.equal(await find(slider).count(), 0)
  await w.reload()
  await find('.hit').first().waitFor()
  await click(list)
  await find(rows).nth(1).waitFor()
  await click(rows)
  await find('.hit.selected').first().waitFor()
  assert.equal(await find('.hit.selected').count(), 1)
  assert.equal(await find('.hit.selected').first().getAttribute('data-id'), 'op-0-1')
  assert.equal(await find('#practice-mode').inputValue(), 'wait')
  assert.equal(await find('#staff-choice').inputValue(), '1')
  await click('.play')
  await w.keyboard.press('a')
  await find('[data-done=true]').waitFor()
  await click(list)
  await click('.remove-exercise')
  await click('.activity-row .chip:not(.confirm-exercise)')
  assert.deepEqual(await journal(), [fragment, bars])
  await click('.remove-exercise')
  await click('.confirm-exercise')
  await w.waitForFunction(() => document.querySelectorAll('.open-exercise').length === 1)
  assert.deepEqual(await journal(), [bars])
  await click('[data-nav=session]')
  await find(save + ':enabled').waitFor()
  console.log('Whole bars, exact selection, saved settings, reload, practice and removal passed')

  // Observe the actual Web Audio schedule without capturing any input or output.
  await w.evaluate(() => {
    window.clicks = []
    const start = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (at) {
      if ([1400, 980].includes(this.frequency.value))
        window.clicks.push({ at, frequency: this.frequency.value })
      return start.call(this, at)
    }
  })
  const ticks = () => w.evaluate(() => window.clicks)
  const clear = () =>
    w.evaluate(() => {
      window.clicks = []
    })
  const waitTicks = (n) => w.waitForFunction((n) => window.clicks.length >= n, n)
  const quiet = async () => {
    await clear()
    await w.waitForTimeout(500)
    assert.equal((await ticks()).length, 0)
  }
  await click('.reset-bars')
  await set('.speed', 2)
  await click(arrow)
  assert.equal(await find(slider).inputValue(), '62')
  assert.equal(await find(continuous).isChecked(), true)
  await find(continuous).uncheck()
  await click(metronome)
  await quiet()
  await find(continuous).check()
  await waitTicks(3)
  const idle = await ticks()
  assert.ok(Math.abs(idle[2].at - idle[1].at - 1 / 3) < 0.01)
  await click('.play')
  await clear()
  await waitTicks(3)
  assert.equal(await find('.track input').inputValue(), '0')
  await click('.play')
  await set('#practice-mode', 'timed')
  await click('.play')
  await clear()
  await waitTicks(5)
  const counted = await ticks()
  for (let i = 1; i < 5; i++)
    assert.ok(Math.abs(counted[i].at - counted[i - 1].at - 1 / 3) < 0.11, JSON.stringify(counted))
  await click('.play')
  await clear()
  await waitTicks(2)
  await click(list)
  await quiet()
  await click('[data-nav=session]')
  await waitTicks(2)
  await click(metronome)
  await quiet()
  await click('[data-mode=study]')
  await click('.restart')
  await click(arrow)
  await find(continuous).uncheck()
  await click(metronome)
  await click('.play')
  await waitTicks(2)
  await click(arrow)
  await find(slider).fill('85')
  await waitTicks(4)
  await click('.play')
  await quiet()
  // A workspace can still contain bookmarks from before Practice was enabled.
  const legacy = { pieceId: 'demo', first: 5, last: 7, tempo: 75, staff: 1 }
  await w.evaluate((item) => window.studio.exercise(item, false), legacy)
  await click(list)
  await find(rows).nth(1).waitFor()
  await click(rows)
  await find('.training').waitFor()
  assert.equal(await find('#bar-from').inputValue(), '5')
  assert.equal(await find('#bar-to').inputValue(), '7')
  assert.equal(await find('#staff-choice').inputValue(), '1')
  assert.equal(await find('#practice-mode').inputValue(), 'wait')
  assert.equal(await find('.speed').inputValue(), '1')
  assert.equal(parseInt(await find('.tempo button:nth-child(2)').innerText()), 75)
  assert.equal(await find('.hit.selected').count(), 0)
  await find(save + ':disabled').waitFor()
  console.log('Legacy exercise opened with original bars, hand and tempo')

  // The old 80% position had a peak gain of 0.44, now halfway up the slider.
  await w.evaluate(() => {
    localStorage.removeItem('metronomeVolume')
    localStorage.clickVolume = '0.8'
  })
  await w.reload()
  await click(arrow)
  assert.equal(await find(slider).inputValue(), '50')
  await find(slider).fill('0')
  await w.reload()
  await click(arrow)
  assert.equal(await find(slider).inputValue(), '0')
  console.log('Legacy metronome gain and saved mute passed')
  assert.deepEqual(errors, [])
  console.log(
    'Metronome volume, continuous pulse, wait mode, count-in, Study, pause and navigation passed',
  )
} catch (error) {
  const w = await app.firstWindow()
  await w.screenshot({ path: '.studio/exercises-error.png' })
  throw error
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
}
