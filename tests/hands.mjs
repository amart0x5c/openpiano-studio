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
  w.setDefaultTimeout(12000)
  await find('.welcome > .setting select').selectOption('uk')
  await startOffline(w)
  await find('.hit').first().waitFor()
  const click = async (s) => find(s).first().click()
  const shot = async (name) => {
    if (process.argv.includes('--capture'))
      await w.screenshot({ path: '.studio/' + name + '.png', scale: 'css' })
  }
  const resize = (width, height) =>
    app.evaluate(
      ({ BrowserWindow }, [x, y]) => BrowserWindow.getAllWindows()[0].setSize(x, y),
      [width, height],
    )
  const errors = []
  w.on('pageerror', (e) => errors.push(e.message))

  w.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text().slice(0, 240))
  })
  await click('[data-nav=settings]')
  await click('[data-section=midi]')
  await find('#midi-input').selectOption('off')
  await click('[data-nav=session]')
  await resize(1360, 920)
  assert.deepEqual(
    await w.evaluate(() =>
      window.studio.fingering([
        [60, 1, 0, 500, 0],
        [71, 1, 0, 500, 0],
        [36, 2, 0, 500, 0],
        [48, 2, 0, 500, 0],
      ]),
    ),
    [1, 5, 5, 1],
  )
  // Keep a printed assignment, reserve the held key, and skip an impossible chord.
  const extra = await w.evaluate(() =>
    window.studio.fingering([
      [60, 1, 0, 1000, 2],
      [64, 1, 500, 500, 0],
      ...[48, 50, 52, 53, 55, 57].map((p) => [p, 2, 0, 500, 0]),
    ]),
  )
  assert.equal(extra[0], 2)
  assert.ok(extra[1] > 2)
  assert.deepEqual(extra.slice(2), Array(6).fill(0))
  await click('.hand-options')
  assert.equal(await find('.hand-stage').count(), 0)
  await find('.hand-menu input[type=checkbox]').first().uncheck()
  await w.keyboard.press('Escape')
  await click('.hand-toggle')
  await find('.hand-stage').waitFor()
  assert.equal(await find('.finger-badge:visible').count(), 0)
  await find('.hand-options').click()
  const options = find('.hand-menu input[type=checkbox]')
  await options.nth(0).check()
  await options.nth(1).check()
  await find('.finger-badge.contact').first().waitFor()
  await find('.note-finger').first().waitFor()
  await shot('hand-view')
  const contacts = () =>
    find('.finger-badge.contact:visible').evaluateAll((els) =>
      els
        .map((el) => {
          const r = el.getBoundingClientRect()
          const key = document
            .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
            ?.closest('.key')
          return Number(key?.getAttribute('data-midi'))
        })
        .sort(),
    )
  assert.deepEqual(await contacts(), [48, 60])
  assert.equal(await find('.key.active').count(), 2)
  await find('.hand-sides button').nth(2).click()
  await w.waitForFunction(
    () => document.querySelectorAll('.finger-badge:not([hidden])').length === 5,
  )
  assert.equal(await find('.hand1.finger-badge:visible').count(), 0)
  await find('.hand-menu input[type=range]').fill('45')
  await w.keyboard.press('Escape')
  assert.equal(await find('.hand-stage').evaluate((c) => c.style.opacity), '0.55')
  await click('.hand-toggle')
  assert.equal(await find('.hand-stage').count(), 0)
  assert.ok(await find('.note-finger').count())
  await click('.name-toggle')
  assert.ok(await find('.note-finger').count())
  await click('.hand-toggle')
  await find('.hand2.finger-badge.contact').first().waitFor()
  await click('.hand-options')
  await find('.hand-sides button').first().click()
  await find('.hand-menu input[type=range]').fill('10')
  await w.keyboard.press('Escape')
  await click('.next-event')
  assert.deepEqual(await contacts(), [48, 62])
  await click('.play')
  await w.waitForFunction(() => Number(document.querySelector('.track input').value) > 2)
  await click('.play')
  await shot('hand-moving')
  await click('[data-view=falling]')
  await find('.finger-badge.contact').first().waitFor()
  await resize(910, 680)
  await click('.hand-options')
  await shot('hand-small')
  assert.ok(await find('.transport').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await w.keyboard.press('Escape')
  await click('.restart')
  await click('[data-mode=train]')
  await click('.play')
  await find('.key[data-midi="48"]').click()
  await find('.key[data-midi="60"]').click()
  await w.waitForFunction(() => Number(document.querySelector('.track input').value) === 1)
  await click('.play')
  await click('.training-options button')
  await find('[data-option=hints]').uncheck()
  assert.equal(await find('.hand-stage').count(), 0)
  await click('.training-options button')
  await click('[data-mode=study]')
  await click('[data-view=score]')
  await w.reload()
  await find('.hand-stage').waitFor()
  await find('.note-finger').first().waitFor()
  assert.equal(await find('.hand-stage').evaluate((c) => c.style.opacity), '0.9')
  assert.deepEqual(errors, [])
  console.log(
    'Hand controls, score, falling notes, practice, playback position and persistence passed',
  )
} catch (error) {
  const w = await app.firstWindow()
  await w.screenshot({ path: '.studio/hands-error.png', scale: 'css' })
  throw error
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
}
