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
  args: [...(packaged ? [] : ['.']), '--studio-smoke', '--use-fake-device-for-media-stream'],
})
let profile
try {
  const w = await app.firstWindow()
  const find = (s) => w.locator(s)
  profile = await w.evaluate(() => window.studio.info())
  console.log('Version', profile.version)
  w.setDefaultTimeout(8000)
  const errors = []
  w.on('pageerror', (e) => errors.push(e.message))
  w.on('console', (m) => {
    if (m.type() === 'error') console.log(m.text())
  })
  await find('.welcome > .setting select').selectOption('uk')
  await startOffline(w)
  await find('.hit').first().waitFor()
  const click = async (s) => find(s).first().click()
  const shot = async (name) => {
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/' + name + '.png' })
  }

  await click('[data-nav=settings]')
  await click('[data-section=midi]')
  await click('[data-input=mic]')
  const advice = find('.midi-settings p').filter({ hasText: 'Для найточнішої перевірки гри' })
  await advice.waitFor()
  assert.equal(await find('.mic-test').count(), 0)
  // Chromium fake devices exercise the real main-process permission handlers.
  assert.ok(
    await app.evaluate(({ app }) => app.commandLine.hasSwitch('use-fake-device-for-media-stream')),
  )
  await click('#mic-enable')
  await find('.mic-test, .midi-settings [role=alert]').first().waitFor()
  assert.equal(
    await find('.midi-settings [role=alert]').count(),
    0,
    await find('.midi-settings').innerText(),
  )
  assert.equal(
    await w.evaluate(async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true })
        stream.getTracks().forEach((t) => t.stop())
        return false
      } catch (e) {
        return e.name === 'NotAllowedError'
      }
    }),
    true,
  )
  await click('#mic-enable')
  await find('.mic-test').waitFor({ state: 'detached' })
  console.log('Audio permission, worklet startup and camera denial passed')

  // Use a real audio stream with original decaying harmonic tones. The worklet,
  // weights, note tracker, keyboard and scoring all run unmodified.
  await w.evaluate(async () => {
    const ctx = new AudioContext({ sampleRate: 48000 })
    await ctx.resume()
    const output = ctx.createMediaStreamDestination()
    window.pianoTest = {
      noise() {
        const buffer = ctx.createBuffer(1, 32000, ctx.sampleRate)
        const data = buffer.getChannelData(0)
        let value = 7
        for (let i = 0; i < data.length; i++) {
          value = (value * 16807) % 2147483647
          data[i] = (value / 2147483647 - 0.5) * 0.014
        }
        const source = ctx.createBufferSource()
        source.buffer = buffer
        source.connect(output)
        source.start()
      },
      play(keys, volume = 1, partials = [1, 0.54, 0.31, 0.18, 0.08, 0.06, 0.03, 0.018]) {
        const start = ctx.currentTime + 0.02
        for (const key of keys) {
          const f = 440 * 2 ** ((key - 69) / 12)
          for (const [i, strength] of partials.entries()) {
            const osc = ctx.createOscillator()
            osc.frequency.value = f * (i + 1)
            const gain = ctx.createGain()
            gain.gain.setValueAtTime(0, start)
            gain.gain.linearRampToValueAtTime(0.105 * strength * volume, start + 0.004)
            gain.gain.exponentialRampToValueAtTime(0.018 * strength * volume, start + 0.6)
            gain.gain.linearRampToValueAtTime(0, start + 0.68)
            osc.connect(gain).connect(output)
            osc.start(start)
            osc.stop(start + 0.7)
          }
        }
      },
    }
    navigator.mediaDevices.enumerateDevices = async () => [
      { kind: 'audioinput', deviceId: 'second', label: 'Second input' },
    ]
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const test = window.pianoTest
      if (test.error) throw new DOMException('Test', test.error)
      const stream = output.stream.clone()
      test.previous = test.track
      test.device = constraints.audio.deviceId?.exact
      test.track = stream.getAudioTracks()[0]
      if (test.wait) await new Promise((resolve) => (test.release = resolve))
      return stream
    }
  })
  const play = (keys) => w.evaluate((keys) => window.pianoTest.play(keys), keys)
  await click('#mic-enable')
  await find('.mic-test').waitFor()
  await find('#mic-input').selectOption('second')
  await w.waitForFunction(
    () => window.pianoTest.device === 'second' && window.pianoTest.previous.readyState === 'ended',
  )
  await find('.mic-test').waitFor()
  // Watch the entire tone, including brief extra notes that a snapshot would miss.
  const heard = (volume, partials) =>
    w.evaluate(
      async ([volume, partials]) => {
        const label = document.querySelector('.mic-test strong')
        const seen = new Set()
        const observer = new MutationObserver(() => {
          if (label.textContent !== '—') seen.add(label.textContent)
        })
        observer.observe(label, { subtree: true, childList: true, characterData: true })
        if (volume) window.pianoTest.play([60], volume, partials)
        else window.pianoTest.noise()
        await new Promise((resolve) => setTimeout(resolve, 950))
        observer.disconnect()
        return [...seen]
      },
      [volume, partials],
    )
  assert.deepEqual(await heard(0, []), [])
  const tone = [1, 0.54, 0.31, 0.18, 0.08, 0.06, 0.03, 0.018]
  assert.deepEqual(await heard(0.04, tone), [])
  assert.deepEqual(await heard(1, [1, 0.98, 0.6, 0.9, 0.7, 0.3, 0.1]), ['До4'])
  const sensitivity = find('#sensitivity')
  await sensitivity.press('End')
  assert.equal(await sensitivity.inputValue(), '100')
  const switchDevice = async (id) => {
    await find('#mic-input').selectOption(id)
    await w.waitForFunction((id) => (window.pianoTest.device || '') === id, id)
    await find('.mic-test').waitFor()
  }
  await switchDevice('')
  assert.equal(await sensitivity.inputValue(), '50')
  await switchDevice('second')
  assert.equal(await sensitivity.inputValue(), '100')
  assert.deepEqual(await heard(0.04, tone), ['До4'])
  await click('.mic-reset')
  assert.equal(await sensitivity.inputValue(), '50')
  await click('#mic-calibrate')
  await find('[data-stage=quiet]').waitFor()
  await click('#mic-calibrate')
  await find('[data-stage=idle]').waitFor()
  await click('#mic-calibrate')
  await find('[data-stage=playNotes]').waitFor()
  await shot('mic-calibration')
  await w.evaluate(async () => {
    for (const key of [60, 64, 67]) {
      window.pianoTest.play([key], 0.04)
      await new Promise((resolve) => setTimeout(resolve, 850))
    }
  })
  await find('[data-stage=idle] .mic-reset').waitFor()
  assert.deepEqual(await heard(0.04, tone), ['До4'])
  await click('#mic-calibrate')
  await find('[data-stage=noSignal]').waitFor({ timeout: 11500 })
  assert.deepEqual(await heard(0.04, tone), ['До4'])
  await click('#mic-enable')
  await find('.mic-test').waitFor({ state: 'detached' })
  await click('#mic-enable')
  await find('.mic-test').waitFor()
  assert.deepEqual(await heard(0.04, tone), ['До4'])
  await click('.mic-reset')
  assert.deepEqual(await heard(0.04, tone), [])
  console.log(
    'Level gate, strong partials, sensitivity, calibration, cancel, silence, persistence and reset passed',
  )
  await play([60, 64, 67])
  await w.waitForFunction(
    () => document.querySelector('.mic-test strong')?.textContent === 'До4 · Мі4 · Соль4',
  )
  await advice.waitFor()
  await shot('mic-settings')
  assert.equal(
    await sensitivity.evaluate((el) => getComputedStyle(el).getPropertyValue('--fill')),
    '50%',
  )
  await w.waitForFunction(() => document.querySelector('.mic-test strong')?.textContent === '—')
  await click('[data-nav=session]')
  await click('[data-mode=train]')
  await click('[data-view=falling]')
  await click('.play')
  const correct = (n) =>
    w.waitForFunction(
      (n) => Number(document.querySelector('[data-stat=correct]').textContent) === n,
      n,
    )
  await play([48, 60])
  await correct(2)
  await shot('mic-training')
  await w.waitForFunction(() => !document.querySelector('.midi-held'))
  await play([62])
  await correct(3)
  assert.equal(await find('[data-stat=wrong]').innerText(), '0')
  await w.waitForFunction(() => !document.querySelector('.midi-held'))
  await play([62])
  await w.waitForFunction(() => document.querySelector('[data-stat=wrong]').textContent === '1')
  await correct(3)
  await click('.mic-toggle')
  await find('.play .lucide-play').waitFor()
  assert.equal(await w.evaluate(() => window.pianoTest.track.readyState), 'ended')
  await find('.key.midi-held').waitFor({ state: 'detached' })
  console.log('Piano recognition, chord labels, wait mode, falling notes and stopping passed')
  await click('.restart')
  await click('[data-view=score]')
  await find('#practice-mode').selectOption('timed')
  await click('.training-options button')
  await find('[data-option=countIn]').uncheck()
  await click('.training-options button')
  await click('.mic-toggle')
  await find('.mic-toggle[aria-pressed=true]').waitFor()
  await find('.mic-toggle[data-ready=true]').waitFor()
  await w.evaluate(() => {
    document.querySelector('.play').click()
    window.pianoTest.play([48, 60])
  })
  await correct(2)
  assert.equal(await find('[data-stat=missed]').innerText(), '0')
  await w.evaluate(() => window.pianoTest.track.dispatchEvent(new Event('ended')))
  await find('.mic-toggle[aria-pressed=false]').waitFor()
  await find('.play .lucide-play').waitFor()
  assert.equal(await find('.midi-held').count(), 0)
  await click('.mic-toggle')
  await find('.mic-toggle[data-ready=true]').waitFor()
  await click('[data-nav=library]')
  const stopped = () => w.waitForFunction(() => window.pianoTest.track.readyState === 'ended')
  await stopped()
  await click('[data-nav=settings]')
  await click('[data-section=midi]')
  for (const [error, word] of [
    ['NotAllowedError', 'заблоковано'],
    ['NotFoundError', 'не знайдено'],
    ['NotReadableError', 'інші програми'],
  ]) {
    await w.evaluate((name) => (window.pianoTest.error = name), error)
    await click('#mic-enable')
    await w.waitForFunction(
      (word) => document.querySelector('.midi-settings [role=alert]')?.textContent.includes(word),
      word,
    )
  }
  await w.evaluate(() => {
    window.pianoTest.error = null
    window.pianoTest.wait = true
  })
  await click('#mic-enable')
  await w.waitForFunction(() => window.pianoTest.release !== undefined)
  await click('#mic-enable')
  await w.evaluate(() => window.pianoTest.release())
  await stopped()
  await w.evaluate(() => (window.pianoTest.wait = false))
  await click('#mic-enable')
  await find('.mic-test').waitFor()
  await click('[data-input=midi]')
  await stopped()
  await find('#midi-input').waitFor()
  await click('[data-input=mic]')
  await click('#mic-enable')
  await find('.mic-test').waitFor()
  await w.reload()
  await find('.mic-toggle[aria-pressed=false]').waitFor()
  assert.equal(await find('.midi-held').count(), 0)
  console.log(
    'Timed practice, unplug, retry, permission errors, late stream cleanup, switching and restart passed',
  )
  assert.deepEqual(errors, [])
} catch (error) {
  const w = await app.firstWindow()
  console.log(await w.locator('.midi-settings, .practice-status').allInnerTexts())
  await w.screenshot({ path: '.studio/mic-error.png' })
  throw error
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 4 })
}
