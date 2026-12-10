import { startOffline } from './start.mjs'
// Run on the same display and scale for before/after comparisons. Timing is diagnostic only.
import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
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
  await startOffline(w, true)
  await find('.hit').first().waitFor()
  const xml = readFileSync('docs/research/reference.musicxml', 'utf8')
  const pages = Array.from({ length: 10 }, () => ({ xml }))
  await w.evaluate((pages) => window.studio.save({ title: 'Score view test', pages }), pages)
  await find('[data-nav=library]').click()
  await find('.library button:has-text("Score view test")').first().click()
  await w.waitForFunction(() => document.querySelectorAll('.hit').length === 960)
  await w.evaluate(() => document.fonts.ready.then(() => true))
  const timing = await w.evaluate(async () => {
    const panel = document.querySelector('.paper-scroll')
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
    const timings = []
    for (let run = 0; run < 3; run++) {
      const times = []
      const end = panel.scrollHeight - panel.clientHeight
      let prev = await frame()
      for (let i = 1; i <= 120; i++) {
        panel.scrollTop = end * (1 - Math.abs(i - 60) / 60)
        const next = await frame()
        times.push(next - prev)
        prev = next
      }
      times.sort((a, b) => a - b)
      timings.push({
        p50: Math.round(times[59]),
        p95: Math.round(times[113]),
        slow: times.filter((t) => t > 25).length,
      })
    }
    return { timings, width: innerWidth, height: innerHeight, scroll: panel.scrollHeight }
  })
  console.log('Scroll', timing)
  const a = await find('.hit').first().boundingBox()
  await w.mouse.move(a.x + a.width / 2 - 3, a.y + a.height / 2 - 3)
  await w.mouse.down()
  await w.mouse.move(a.x + a.width / 2 + 97, a.y + a.height / 2 + 51, { steps: 12 })
  await w.evaluate(() => {
    window.reads = 0
    const read = Element.prototype.getBoundingClientRect
    Element.prototype.getBoundingClientRect = function () {
      if (this.classList.contains('hit')) window.reads++
      return read.call(this)
    }
  })
  await w.mouse.up()
  await find('.hit.selected').first().waitFor()
  const reads = await w.evaluate(() => window.reads)
  console.log('Selected', await find('.hit.selected').count(), 'note rectangle reads', reads)
  if (!process.argv.includes('--baseline')) assert.ok(reads < 10)
  await find('.page:last-child .hit').last().click()
  assert.equal(await find('.page:last-child .hit.selected').count(), 1)
  if (!process.argv.includes('--baseline')) {
    const custom = 'Explain the rhythm first.'
    await find('[data-nav=settings]').click()
    await find('[data-section=assistant]').click()
    await find('.instruction-options summary').click()
    const editor = find('#chat-instruction')
    const defaults = await editor.inputValue()
    assert.match(defaults, /OpenPiano Studio/)
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/instruction.png' })
    await editor.fill(custom)
    await find('.instruction-editor .primary').click()
    await find('[data-nav=session]').click()
    // Capture the final IPC payload without running a model or sending anything externally.
    const state = await w.evaluate(() => window.studio.aiStatus())
    await app.evaluate(
      ({ ipcMain, BrowserWindow }, status) => {
        ipcMain.removeHandler('ai:ask')
        ipcMain.handle('ai:ask', (_, payload) => {
          globalThis.testRequest = payload
          return {
            text: payload.history.length
              ? '**Getting started**\n\n1. Press **A** together with *C♯*.\n   - Keep the pulse steady.\n   - Release both keys together.\n\n### Next measure\n\n| Beat | First half | Second half |\n| --- | --- | --- |\n| 1 | **A** | Hold |\n| 2 | *C♯* | Rest |\n\nIf you need to, try a slower tempo.\n\n| 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 |\n|---|---|---|---|---|---|---|---|\n| A | B | C | D | E | F | G | A |' +
                '\n\nAnother short paragraph for testing the position of a long reply in a narrow chat panel.'.repeat(
                  8,
                )
              : '**Hold**\n1. Press\n2. Release',
          }
        })
        ipcMain.removeHandler('ai:status')
        ipcMain.handle('ai:status', () => status)
        BrowserWindow.getAllWindows()[0].webContents.send('ai:status', status)
      },
      { ...state, active: 'gemma', autoReview: false },
    )
    const image =
      'data:image/png;base64,' + readFileSync('docs/research/piano.png').toString('base64')
    const points = JSON.parse(readFileSync('src/renderer/src/music/demo-points.json', 'utf8'))
    let point = 0
    const mapped = xml.replace(
      /<note>(?=(?:<chord\/>)?<pitch>)/g,
      () => '<note><!-- imgpos: ' + points[point++].join(',') + ' -->',
    )
    assert.equal(point, points.length)
    await w.evaluate(
      (pages) => window.studio.save({ title: 'Crop test', pages }),
      [{ image, xml: mapped }],
    )
    await find('[data-nav=library]').click()
    await find('.library button:has-text("Crop test")').first().click()
    await find('.segmented button:nth-child(2)').click()
    await find('.assistant-toggle').click()
    const paper = find('.paper img')
    await paper.waitFor()
    const box = await paper.boundingBox()
    const size = await paper.evaluate((i) => [i.naturalWidth, i.naturalHeight])
    // Surround only the first four melody notes. The two bass notes sit below.
    const x = Math.ceil(box.x + (400 * box.width) / size[0]),
      y = Math.ceil(box.y + (110 * box.height) / size[1])
    const width = Math.round((400 * box.width) / size[0])
    const height = Math.round((184 * box.height) / size[1])
    await w.mouse.move(x, y)
    await w.mouse.down()
    await w.mouse.move(x + width, y + height, { steps: 5 })
    await w.mouse.up()
    const preview = find('.crop img')
    await preview.waitFor()
    await w.waitForFunction(() => document.querySelector('.crop img')?.naturalWidth > 0)
    const exact = await preview.evaluate((i) => [i.naturalWidth, i.naturalHeight])
    assert.deepEqual(exact, [
      Math.round((width / box.width) * size[0]),
      Math.round((height / box.height) * size[1]),
    ])
    const src = await preview.getAttribute('src')
    await find('.assistant textarea').fill('What is this?')
    await find('.assistant form button').click()
    await find('.reply strong').waitFor()
    assert.equal(await find('.reply ol li').count(), 2)
    const q = await app.evaluate(() => globalThis.testRequest)
    assert.equal(q.instruction, custom)
    assert.equal(q.image, src)
    assert.deepEqual(
      JSON.parse(q.context).detail.map((n) => n.staff),
      [1, 1, 1, 1],
    )
    assert.equal(JSON.parse(q.context).otherNotesByBarStaffPitch, undefined)
    assert.equal(JSON.parse(q.context).selectionSize, await find('.hit.selected').count())
    await find('[data-nav=settings]').click()
    await find('[data-section=assistant]').click()
    await find('.instruction-options summary').click()
    assert.equal(await editor.inputValue(), custom)
    await find('.instruction-editor .chip').click()
    assert.equal(await editor.inputValue(), defaults)
    await find('[data-nav=session]').click()
    await find('.assistant textarea').fill('Why should I release the key?')
    await find('.assistant form button').click()
    await find('.reply').nth(1).waitFor()
    const followup = await app.evaluate(() => globalThis.testRequest)
    assert.equal(followup.instruction, undefined)
    assert.equal(followup.question, 'Why should I release the key?')
    assert.equal(followup.image, src)
    assert.deepEqual(followup.history, [
      { role: 'user', content: 'What is this?' },
      { role: 'assistant', content: '**Hold**\n1. Press\n2. Release' },
    ])
    const reply = find('.reply').nth(1)
    assert.equal(await reply.locator('h5').innerText(), 'Next measure')
    assert.equal(await reply.locator('ol ul li').count(), 2)
    assert.equal(await reply.locator('table em').innerText(), 'C♯')
    await find('.assistant').evaluate((el) => {
      el.style.width = '310px'
    })
    await w.waitForFunction(() =>
      document.querySelector('.reply:last-child')?.querySelector('table'),
    )
    const layout = await reply.evaluate((el) => {
      const panel = el.parentElement
      const [compact, wide] = el.querySelectorAll('.reply-table')
      return {
        panel: panel.scrollWidth <= panel.clientWidth,
        compact: compact.scrollWidth <= compact.clientWidth,
        wide: wide.scrollWidth > wide.clientWidth,
        firstLine: el.getBoundingClientRect().top - panel.getBoundingClientRect().top,
      }
    })
    assert.ok(layout.panel && layout.compact && layout.wide, JSON.stringify(layout))
    assert.ok(layout.firstLine >= 0 && layout.firstLine < 60, JSON.stringify(layout))
    console.log('Markdown at 310 px', layout)
    await find('.crop input').check()
    await w.waitForFunction(
      (width) => document.querySelector('.crop img')?.naturalWidth > width,
      exact[0],
    )
    await find('.crop input').uncheck()
    await w.waitForFunction((url) => document.querySelector('.crop img')?.src === url, src)
    console.log('Exact crop and opt-in margins passed', exact)

    // Synthetic page with 47 filled noteheads and one hollow head. Most detections are 3 px left.
    // Keep a correct point and a hollow one intact, even under the same bias.
    const shifted = await w.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 720
      canvas.height = 480
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = 'white'
      ctx.fillRect(0, 0, 720, 480)
      ctx.fillStyle = 'black'
      const events = Array.from({ length: 48 }, (_, i) => {
        const x = 40 + (i % 12) * 55,
          y = 60 + Math.floor(i / 12) * 90
        ctx.beginPath()
        ctx.ellipse(x + 0.5, y + 0.5, 3, 2.9, 0, 0, Math.PI * 2)
        if (i === 1) ctx.stroke()
        else ctx.fill()
        const point = i === 0 ? x : x - 3
        return (
          '<note><!-- imgpos: ' +
          point +
          ', ' +
          y +
          ' --><pitch><step>C</step><octave>4</octave></pitch><duration>1</duration><type>' +
          (i === 1 ? 'half' : 'quarter') +
          '</type></note>'
        )
      })
      return {
        image: canvas.toDataURL(),
        xml:
          '<score-partwise><part><measure>' +
          events.join('') +
          '</measure></part></score-partwise>',
      }
    })
    await w.evaluate(
      (page) => window.studio.save({ title: 'Offset check', pages: [page] }),
      shifted,
    )
    await find('[data-nav=library]').click()
    await find('.library button:has-text("Offset check")').click()
    await find('[data-view=source]').click()
    await find('.paper img').waitFor()
    await find('.paper .hit').nth(47).waitFor()
    const centers = await find('.paper .hit').evaluateAll((items) =>
      items.map((el) => Math.round(parseFloat(el.style.left) * 7.2)),
    )
    assert.deepEqual(
      centers,
      Array.from({ length: 48 }, (_, i) => (i === 1 ? 92 : 40 + (i % 12) * 55)),
    )
    console.log('Original page alignment, correct and hollow head safeguards passed')
  }
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
}
