import { startOffline } from './start.mjs'
// Optional offline measurement, not a CI pass/fail test. Run after building
// the portable app and installing both model pairs in .studio/Models/Assistant.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { link, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright-core'
import init from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'

const source = readFileSync('docs/research/reference.musicxml', 'utf8')
// Each entry is a bar number and the printed mark at its start. Keep the
// number of visible targets below the application's ten-observation limit.
const studies = [
  {
    name: 'Short',
    bars: 4,
    tempo: 84,
    playback: 84,
    marks: { 1: 'mf', 2: 'Accent', 3: 'Staccato', 4: 'Fermata' },
  },
  {
    name: 'Chords',
    bars: 8,
    tempo: 112,
    marks: { 1: 'p', 2: 'Staccato', 4: 'Accent', 5: 'f', 7: 'Fermata' },
  },
  {
    name: 'Mixed',
    bars: 12,
    tempo: 96,
    playback: 96,
    marks: { 1: 'mp', 3: 'Fermata', 4: 'Staccato', 6: 'Accent', 9: 'ff', 12: 'Fermata' },
  },
  {
    name: 'Conflict',
    bars: 12,
    tempo: 126,
    playback: 90,
    marks: { 1: 'f', 2: 'Accent', 5: 'p', 7: 'Staccato', 10: 'mf', 11: 'Fermata' },
  },
  {
    name: 'Complete',
    bars: 4,
    tempo: 84,
    playback: 84,
    marks: { 1: 'mf', 2: 'Accent', 3: 'Staccato', 4: 'Fermata' },
    complete: true,
  },
  { name: 'Unmarked', bars: 12, marks: {}, complete: true },
]

function score(study, printed) {
  return source.replace(/<measure number="(\d+)">.*?<\/measure>/gs, (measure, number) => {
    const bar = Number(number)
    if (bar > study.bars) return ''
    let before = ''
    const direction = (mark) =>
      '<direction><direction-type>' + mark + '</direction-type></direction>'
    if (bar === 1 && study.playback) before += '<sound tempo="' + study.playback + '"/>'
    if (printed && bar === 1 && study.tempo)
      before += direction(
        '<metronome><beat-unit>quarter</beat-unit><per-minute>' +
          study.tempo +
          '</per-minute></metronome>',
      )
    const mark = printed && study.marks[bar]
    if (mark && /^[pmf]+$/.test(mark)) {
      before += direction('<dynamics><' + mark + '/></dynamics>')
    } else if (mark) {
      const symbol =
        mark === 'Fermata'
          ? '<fermata/>'
          : '<articulations><' + mark.toLowerCase() + '/></articulations>'
      measure = measure.replace('</note>', '<notations>' + symbol + '</notations></note>')
    }
    return measure.replace('<note>', before + '<note>')
  })
}

async function prepare(w) {
  const tk = new VerovioToolkit(await init())
  tk.setOptions({
    pageWidth: 2100,
    pageHeight: 5000,
    scale: 80,
    breaks: 'encoded',
    header: 'none',
    footer: 'none',
    adjustPageHeight: true,
  })
  const cases = []
  for (const study of studies) {
    const printed = score(study, true)
    assert.ok(tk.loadData(printed))
    assert.equal(tk.getPageCount(), 1)
    const { image, x, y } = await w.evaluate(async (svg) => {
      const img = new Image()
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const g = canvas.getContext('2d')
      g.fillStyle = 'white'
      g.fillRect(0, 0, canvas.width, canvas.height)
      g.drawImage(img, 0, 0)
      // Provide the same first-note anchor that a scan would carry, so the
      // application's second pass can inspect the opening tempo.
      const el = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
      el.style.cssText = 'position:fixed;top:0;left:0;visibility:hidden;max-width:none'
      document.body.append(el)
      const rect = el.querySelector('.notehead').getBoundingClientRect()
      const x = Math.round(rect.left + rect.width / 2)
      const y = Math.round(rect.top + rect.height / 2)
      el.remove()
      return { image: canvas.toDataURL('image/png'), x, y }
    }, tk.renderToSVG(1))
    assert.ok(x > 0 && y > 0)
    if (process.argv.includes('--capture'))
      writeFileSync(
        '.studio/eval-' + study.name + '.png',
        Buffer.from(image.split(',')[1], 'base64'),
      )
    const xml = (study.complete ? printed : score(study, false)).replace(
      '<note>',
      '<note><!-- imgpos: ' + x + ',' + y + ' -->',
    )
    const expected = study.complete
      ? []
      : ['1:' + study.tempo, ...Object.entries(study.marks).map(([bar, mark]) => bar + ':' + mark)]
    cases.push({ name: study.name, pages: [{ image, xml }], expected })
  }
  tk.destroy()
  return cases
}

async function review(w, sample, model) {
  const input = { title: model + ' ' + sample.name, pages: sample.pages }
  const entry = await w.evaluate((piece) => window.studio.save(piece), input)
  await w.locator('[data-nav=library]').click()
  await w.locator('.library button').filter({ hasText: input.title }).first().click()
  await w.locator('.assistant-toggle').click()
  await w.locator('.scope button:last-child').click()
  await w
    .locator('.report .check-scan:not(:disabled), .report [role=alert]')
    .first()
    .waitFor({ timeout: 270000 })
  if (await w.locator('.report [role=alert]').count())
    throw Error(await w.locator('.report').innerText())
  await w.waitForFunction(async (id) => !!(await window.studio.reviewLog(id)), entry.id, {
    timeout: 8000,
  })
  const log = JSON.parse(await w.evaluate((id) => window.studio.reviewLog(id), entry.id))
  assert.ok(log.complete)
  await w.locator('.assistant-head button:last-child').click()
  return log.items
}

const base = resolve('release/OpenPianoStudio')
const app = await electron.launch({
  executablePath: join(base, 'OpenPianoStudio.exe'),
  args: ['--studio-smoke'],
})
const expectedRoot = join(base, 'Temp', 'Smoke-' + (await app.evaluate(() => process.pid)))
let profile
try {
  const w = await app.firstWindow()
  w.setDefaultTimeout(15000)
  profile = await w.evaluate(() => window.studio.info())
  assert.equal(profile.root, expectedRoot)
  console.log('Preview', profile.version)
  await w.locator('.welcome > .setting select').selectOption('en')
  await startOffline(w, true)
  await w.locator('.hit').first().waitFor()
  const cases = await prepare(w)
  const state = await w.evaluate(() => window.studio.aiStatus())
  const folder = resolve('.studio/Models/Assistant')
  for (const name of readdirSync(folder))
    if (name.endsWith('.gguf') && Object.hasOwn(state.files, name))
      await link(join(folder, name), join(state.folder, name))
  for (const model of ['gemma', 'ministral']) {
    await w.evaluate((id) => window.studio.manage('use', id), model)
    const status = await w.evaluate(() => window.studio.aiStatus())
    assert.equal(status.active, model)
    assert.ok(status.autoReview)
    let hits = 0,
      missing = 0,
      wrong = 0
    for (const sample of cases) {
      const items = await review(w, sample, model)
      const seen = items.map((f) => f.bar + ':' + (f.tempo || f.sign))
      const correct = seen.filter((key) => sample.expected.includes(key))
      const missed = sample.expected.filter((key) => !seen.includes(key))
      const extra = seen.filter((key) => !sample.expected.includes(key))
      const automatic = seen.filter((_, i) => items[i].auto === true)
      console.log(model, sample.name, JSON.stringify({ correct, missed, extra, automatic }))
      hits += correct.length
      missing += missed.length
      wrong += extra.length
    }
    console.log(model, { hits, missing, wrong })
  }
} finally {
  await app.close()
  if (profile?.root === expectedRoot)
    await rm(expectedRoot, { recursive: true, force: true, maxRetries: 5 })
}
