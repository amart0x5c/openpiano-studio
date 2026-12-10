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
  await startOffline(w, true)
  await find('.hit').first().waitFor()
  const xml = `<score-partwise version="4.0">
  <part-list><score-part id="P1"><part-name>Study</part-name></score-part></part-list>
  <part id="P1">
    <measure number="1">
      <attributes><divisions>2</divisions><time><beats>2</beats><beat-type>4</beat-type></time><clef><sign>G</sign><line>2</line></clef></attributes>
      <note><pitch><step>D</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><notations><technical><fingering placement="above">1</fingering></technical></notations></note>
      <note><chord/><pitch><step>G</step><octave>4</octave></pitch><duration>1</duration><type>eighth</type><notations><technical><fingering placement="above">3</fingering></technical></notations></note>
      <note><rest/><duration>1</duration><type>eighth</type></note>
      <note><rest/><duration>2</duration><type>quarter</type></note>
    </measure>
    <measure number="2">
      <note><rest measure="yes"/><duration>4</duration></note>
    </measure>
    <measure number="3">
      <direction><direction-type><dynamics><mf/></dynamics></direction-type></direction>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/><type>quarter</type><notations><tied type="start"/><articulations><accent/></articulations></notations></note>
      <note><pitch><step>A</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/><type>quarter</type><notations><tied type="stop"/><fermata/></notations></note>
    </measure>
  </part>
</score-partwise>`
  await w.evaluate((xml) => window.studio.save({ title: 'Selection study', pages: [{ xml }] }), xml)
  await find('[data-nav=library]').click()
  await find('.library button:has-text("Selection study")').first().click()
  await find('[data-kind=rest]').nth(1).waitFor()
  const state = await w.evaluate(() => window.studio.aiStatus())
  await app.evaluate(
    ({ ipcMain, BrowserWindow }, status) => {
      ipcMain.removeHandler('ai:ask')
      ipcMain.handle('ai:ask', (_, q) => {
        globalThis.last = { ...JSON.parse(q.context), image: !!q.image, history: q.history.length }
        return { text: 'OK' }
      })
      ipcMain.removeHandler('ai:status')
      ipcMain.handle('ai:status', () => status)
      BrowserWindow.getAllWindows()[0].webContents.send('ai:status', status)
    },
    { ...state, active: 'gemma', autoReview: false },
  )
  const upper = find('[data-kind=fingering][data-code=finger3]')
  await upper.waitFor()
  await w.evaluate(() => document.fonts.ready.then(() => true))
  assert.ok(
    await upper.evaluate((el) => {
      const digit = el.getBoundingClientRect()
      return Array.from(document.querySelectorAll('.note-label')).every((label) => {
        const r = label.getBoundingClientRect()
        return (
          r.right <= digit.left ||
          r.left >= digit.right ||
          r.top >= digit.bottom ||
          r.bottom <= digit.top
        )
      })
    }),
  )
  await upper.click()
  await find('.guide').waitFor()
  assert.equal(await find('.hit.related').count(), 1)
  assert.equal(await find('.hit.related').getAttribute('data-id'), 'op-0-2')
  assert.equal(await find('.key.related').getAttribute('data-midi'), '67')
  assert.equal(await find('.key.active').count(), 0)
  assert.match(await find('.guide').innerText(), /MusicXML/)
  if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/written-finger.png' })
  await find('.ask-sign').click()
  await find('.assistant textarea').waitFor()
  await w.evaluate(() => document.fonts.ready.then(() => true))
  async function frame(selector, fromCentre = false) {
    const area = await find(selector).evaluateAll((els) => {
      const r = els.map((el) => el.getBoundingClientRect())
      const x = r.map((b) => b.x + b.width / 2),
        y = r.map((b) => b.y + b.height / 2)
      return { x: Math.min(...x), y: Math.min(...y), right: Math.max(...x), bottom: Math.max(...y) }
    })
    // Start inside small marks but leave the centre clear of pixel rounding.
    const pad = fromCentre ? 1.5 : 8
    await w.mouse.move(area.x - pad, area.y - pad)
    await w.mouse.down()
    await w.mouse.move(area.right + 8, area.bottom + 8, { steps: 7 })
    await w.mouse.up()
    await find(selector)
      .first()
      .evaluate((el) => {
        if (!el.classList.contains('selected')) throw Error('Rectangle missed ' + el.dataset.mark)
      })
  }
  async function ask() {
    await find('.assistant textarea').fill('Explain this selection.')
    await find('.assistant form button').click()
    await find('.reply').first().waitFor()
    const q = await app.evaluate(() => globalThis.last)
    assert.equal(q.image, false)
    assert.equal(q.history, 0)
    return q
  }
  const single = await ask()
  assert.deepEqual(single.sign.fingering, { number: 3, source: 'musicxml' })
  assert.equal(single.detail.length, 1)
  assert.equal(single.detail[0].pitch, 'Соль4')
  await frame('[data-kind=fingering]')
  const fingering = await ask()
  assert.deepEqual(fingering.selectedCounts, { notes: 0, rests: 0, marks: 2 })
  assert.deepEqual(
    fingering.selectedMarks.map((m) => [m.fingering.number, m.relatedNotes[0].pitch]).sort(),
    [
      [1, 'Ре4'],
      [3, 'Соль4'],
    ],
  )
  assert.equal(await find('.key.related').count(), 0)
  assert.equal(await find('.symbol.selected').count(), 2)
  await frame('[data-kind=fingering],.hit[data-id="op-0-2"]')
  const linked = await ask()
  assert.equal(
    linked.selectedMarks.find((m) => m.fingering?.number === 3).relatedNotes[0].selected,
    true,
  )
  await find('.fingering-toggle').click()
  await upper.waitFor({ state: 'detached' })
  assert.equal(await find('.symbol.selected').count(), 0)
  assert.ok((await find('.hit.selected').count()) > 0)
  const chord = '.hit[data-id="op-0-1"],.hit[data-id="op-0-2"]'
  const rests = '[data-kind=rest]'
  await frame(chord + ',' + rests)
  assert.equal(await find('.hit.selected').count(), 2)
  assert.equal(await find('.symbol.selected').count(), 2)
  assert.equal(await find('.selection b').textContent(), '2 ноти · 2 паузи')
  assert.ok(
    (await find('.selection-summary').innerText()).includes(
      await find('.selection b').textContent(),
    ),
  )
  const mixed = await ask()
  assert.deepEqual(mixed.selectedCounts, { notes: 2, rests: 2, marks: 0 })
  assert.equal(mixed.selectedTimeline[0].simultaneous.length, 2)
  assert.deepEqual(
    mixed.selectedTimeline.slice(1).map((e) => [!!e.rest, e.durationBeats]),
    [
      [true, 0.5],
      [true, 1],
    ],
  )
  assert.equal(mixed.pulse.selectedSpanBeats, 2)
  assert.equal(mixed.playing.simultaneousPressGroups[0].keys.length, 2)
  assert.equal(mixed.relatedRests, undefined)
  if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/selected-mixed.png' })
  await find('.play').click()
  await w.waitForFunction(
    () =>
      document.querySelector('.track input').value > 1.25 &&
      document.querySelector('.symbol.sounding'),
  )
  assert.equal(await find('.key.active').count(), 0)
  await w.waitForFunction(() => Number(document.querySelector('.track input').value) === 1)
  await frame(rests)
  const silent = await ask()
  assert.equal(silent.scope, 'selected passage')
  assert.equal(silent.selectedTimeline.length, 2)
  assert.ok(silent.selectedTimeline.every((e) => e.rest && !e.pitch))
  assert.equal(silent.pulse.selectedSpanBeats, 1.5)
  assert.equal(silent.pulse.selectedSpanBars, 0.75)
  assert.equal(silent.summary, undefined)
  await find('.play').click()
  await w.waitForFunction(() => document.querySelector('.track input').value > 1.25)
  assert.equal(await find('.key.active').count(), 0)
  await find('.play').click()
  await frame('[data-kind=mRest]', true)
  const bar = await ask()
  assert.equal(bar.selectedTimeline[0].durationBeats, 2)
  assert.equal(bar.selectedTimeline[0].bar, 2)
  await frame('[data-code=accent]', true)
  const accent = await ask()
  assert.equal(accent.selectedMarks[0].code, 'accent')
  assert.equal(accent.selectedMarks[0].relatedNotes[0].selected, false)
  assert.equal(accent.detail.length, 0)
  await frame(
    '.hit[data-id="op-0-3"],.hit[data-id="op-0-4"],[data-code=accent],[data-kind=fermata],[data-code=mf],[data-kind=tie]',
  )
  const ending = await ask()
  for (const code of ['accent', 'fermata', 'tie', 'mf'])
    assert.ok(
      ending.selectedMarks.some((m) => m.code === code),
      code,
    )
  assert.equal(ending.playing.keyPresses, 1)
  await find('.selection button:last-child').click()
  assert.equal(await find('.symbol.selected,.hit.selected').count(), 0)
  await find(rests).first().click()
  assert.equal((await ask()).sign.kind, 'rest')
  console.log(
    'Mixed, silent and marks-only selections, rest timing, chat scope, drag and click passed',
  )
} catch (error) {
  const w = await app.firstWindow()
  await w.screenshot({ path: '.studio/selection-error.png' })
  console.log(await app.evaluate(() => globalThis.last))
  throw error
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
}
