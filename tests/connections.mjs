// Run --lmstudio only with a local vision model already loaded on the standard port.
import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import assert from 'node:assert/strict'

const packaged = process.argv.includes('--portable')
const base = packaged ? 'release/OpenPianoStudio' : '.studio'
const live = process.argv.includes('--lmstudio')
const app = await electron.launch({
  executablePath: resolve(
    packaged ? base + '/OpenPianoStudio.exe' : 'node_modules/electron/dist/electron.exe',
  ),
  args: [...(packaged ? [] : ['.']), '--studio-smoke'],
})
let profile
try {
  const w = await app.firstWindow()
  w.setDefaultTimeout(9000)
  const errors = []
  w.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e.message)
  })
  const find = (s) => w.locator(s),
    click = (s) => find(s).first().click()
  const shot = async (name) => {
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/' + name + '.png' })
  }
  const settings = () => click('[data-nav=settings]')
  const session = () => click('[data-nav=session]')
  const providers = () => click('[data-section=assistant]')
  async function waitReviewed(id, timeout = 15000) {
    const end = Date.now() + timeout
    while (Date.now() < end) {
      if (await find('.report [role=alert]').count()) throw Error(await find('.report').innerText())
      const data = await w.evaluate((id) => window.studio.reviewLog(id), id)
      if (data && JSON.parse(data).complete === true) return
      await w.waitForTimeout(120)
    }
    throw Error('Review never finished')
  }
  profile = await w.evaluate(() => window.studio.info())
  await find('.welcome .setting select').selectOption('uk')
  await click('.welcome .primary')
  await find('.hit').first().waitFor()
  await settings()
  await providers()
  await find('.setup-ai').waitFor()
  assert.equal(await find('#provider').count(), 0)
  await shot('ai-empty-chat')
  await click('.setup-ai')
  const instruction = find('#chat-instruction')
  await instruction.fill('Unsaved chat instruction')
  const modelStatus = find('.local-model-status')
  await modelStatus.waitFor()
  const initial = await modelStatus.innerText()
  const state = await w.evaluate(() => window.studio.aiStatus())
  const [sample] = JSON.parse(readFileSync('licenses/assistant.json', 'utf8')).models
  const sendStatus = (next) =>
    app.evaluate(
      ({ BrowserWindow }, next) =>
        BrowserWindow.getAllWindows()[0].webContents.send('ai:status', next),
      next,
    )
  const installed = { ...state, runtime: true, files: { ...state.files } }
  for (const file of sample.files)
    installed.files[file.filename] = { size: file.bytes, valid: true, partial: 0 }
  await sendStatus(installed)
  await w.waitForFunction(
    (previous) => document.querySelector('.local-model-status')?.innerText !== previous,
    initial,
  )
  await sendStatus({ ...installed, active: sample.id })
  await modelStatus.filter({ hasText: sample.name }).waitFor()
  await shot('provider-local')
  if (process.argv.includes('--capture')) {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(910, 680))
    await w.waitForFunction(() => innerWidth < 940)
    await shot('provider-narrow')
    assert.ok(await find('.providers').evaluate((el) => el.scrollWidth <= el.clientWidth))
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1360, 920))
    await w.waitForFunction(() => innerWidth > 1000)
  }
  await click('[data-route=review]')
  assert.equal(await instruction.count(), 0)
  await find('.auto-review input').waitFor()
  await find('.provider-state[data-state=ready]').waitFor()
  await shot('provider-review')
  await sendStatus(state)
  await find('.setup-ai').waitFor()
  assert.equal(await find('.auto-review').count(), 0)
  assert.equal(await find('#provider').count(), 0)
  await shot('ai-empty-review')
  await click('.setup-ai')
  await modelStatus.filter({ hasText: initial }).waitFor()
  assert.equal(await find('.auto-review').count(), 0)
  await click('.open-models')
  await find('.models').waitFor()
  assert.equal(await find('.models [role=switch]').count(), 0)
  await sendStatus(installed)
  await find('.pack-downloaded').first().waitFor()
  await shot('ai-disk')
  await sendStatus(state)
  await providers()
  assert.equal(await instruction.count(), 0)
  await click('[data-route=chat]')
  await click('.setup-ai')
  assert.equal(await instruction.inputValue(), 'Unsaved chat instruction')
  assert.equal(await w.evaluate(() => localStorage.getItem('instruction')), null)
  console.log('Chat-only instruction, draft, model status and settings shortcut passed')
  await click('[data-section=midi]')
  await find('.midi-settings [role=status]').waitFor()
  const actual = await w.evaluate(async () => {
    const access = await navigator.requestMIDIAccess({ sysex: false })
    return { inputs: access.inputs.size }
  })
  console.log('Actual MIDI ports', actual)
  console.log('Web MIDI', await find('.midi-settings [role=status]').textContent())
  await shot('midi-settings')
  await w.addInitScript(() => {
    const input = (id) => ({
      id,
      name: 'Test ' + id,
      state: 'connected',
      open: async () => {},
      close: async () => {},
    })
    const access = {
      inputs: new Map([
        ['one', input('one')],
        ['two', input('two')],
      ]),
    }
    Object.defineProperty(navigator, 'requestMIDIAccess', { value: async () => access })
    window.midiTest = access
  })
  await w.reload()
  await settings()
  await click('[data-section=midi]')
  await find('#midi-input').selectOption('two')
  await find('.midi-test').waitFor()
  const send = (...messages) =>
    w.evaluate((messages) => {
      for (const data of messages)
        window.midiTest.inputs.get('two').onmidimessage({ data: new Uint8Array(data) })
    }, messages)
  const reset = find('button[aria-describedby="midi-reset-help"]')
  const sound = find('#midi-sound')
  assert.equal(await sound.getAttribute('aria-describedby'), 'midi-sound-help')
  for (const id of ['midi-sound-help', 'midi-reset-help']) {
    const help = find('#' + id)
    assert.ok(await help.isVisible())
    assert.ok((await help.innerText()).trim())
  }
  if (process.argv.includes('--capture')) {
    await shot('midi-controls')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(910, 680))
    await reset.scrollIntoViewIfNeeded()
    await shot('midi-controls-narrow')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1360, 920))
  }
  const initialMidi = await find('.midi-test').innerText()
  await sound.check()
  await send([0x90, 60, 100], [0xb0, 64, 127], [0x80, 60, 0], [0x90, 64, 95])
  await w.waitForFunction(() => document.querySelector('.midi-test').innerText.includes('95'))
  await reset.click()
  assert.equal(await find('.midi-test').innerText(), initialMidi)
  assert.ok(await sound.isChecked())
  assert.equal(await find('#midi-input').inputValue(), 'two')
  await session()
  await w.waitForFunction(() => document.querySelectorAll('.key').length === 88)
  assert.equal(await find('.midi-held,.midi-sustained').count(), 0)
  await send([0x91, 21, 50], [0x91, 61, 87], [0x91, 108, 114])
  await w.waitForFunction(() => document.querySelectorAll('.midi-held').length === 3)
  await send([0xb1, 64, 127], [0x81, 61, 64])
  await find('.key.midi-sustained').waitFor()
  await shot('midi-chord')
  await w.evaluate(() => {
    window.midiTest.inputs.get('two').state = 'disconnected'
    window.midiTest.onstatechange()
  })
  await w.waitForFunction(() => !document.querySelector('.midi-held,.midi-sustained'))
  await w.evaluate(() => {
    window.midiTest.inputs.get('two').state = 'connected'
    window.midiTest.onstatechange()
  })
  await send([144, 63, 95])
  await find('.midi-held').waitFor()
  await send([144, 63, 0])
  await w.waitForFunction(() => !document.querySelector('.midi-held'))
  await click('[data-mode=train]')
  await click('.restart')
  await click('.play')
  // Both attacks arrive in a single render. Releasing pitches under the pedal
  // must not count as another attack or prevent an on-screen correction.
  await send([0x90, 48, 80], [0x90, 60, 90], [0xb0, 64, 127], [0x80, 48, 0], [0x80, 60, 0])
  const correct = () => find('[data-stat=correct]').innerText()
  assert.equal(await correct(), '2')
  await send([0xb0, 64, 0], [0x90, 61, 100], [0x80, 61, 0])
  assert.equal(await find('[data-stat=wrong]').innerText(), '1')
  await w.evaluate(() => {
    window.midiTest.inputs.get('two').state = 'disconnected'
    window.midiTest.onstatechange()
  })
  await click('.key[data-midi="62"]')
  assert.equal(await correct(), '3')
  await click('[data-mode=study]')
  await click('.restart')
  console.log('MIDI practice, chords, pedal, disconnect, on-screen fallback and reconnect passed')
  const xml = readFileSync('docs/research/reference.musicxml', 'utf8')
  const image =
    'data:image/png;base64,' + readFileSync('docs/research/piano.png').toString('base64')
  const entry = await w.evaluate((piece) => window.studio.save(piece), {
    title: 'Connection study',
    pages: [{ xml, image }],
  })
  if (live) {
    await settings()
    await providers()
    await click('.setup-ai')
    await find('#provider').selectOption('lmstudio')
    await find('#model-list').waitFor()
    await shot('lmstudio')
    assert.ok(await find('#model-list').inputValue())
    await click('.save-provider')
    await w.waitForFunction(
      () => JSON.parse(localStorage.getItem('route.chat'))?.provider === 'lmstudio',
    )
    await click('[data-route=review]')
    await click('.setup-ai')
    await find('#provider').selectOption('lmstudio')
    await find('#model-list').waitFor()
    await click('.save-provider')
    await w.waitForFunction(
      () => JSON.parse(localStorage.getItem('route.review'))?.provider === 'lmstudio',
    )
    await session()
    await click('.assistant-toggle')
    await find('.assistant textarea').fill(
      'What is the role of the treble clef? One short sentence.',
    )
    await click('.assistant form button')
    await find('.reply,.messages [role=alert]').first().waitFor({ timeout: 245000 })
    assert.equal(
      await find('.messages [role=alert]').count(),
      0,
      await find('.messages').innerText(),
    )
    console.log('LM Studio chat', (await find('.reply').first().innerText()).slice(0, 150))
    await click('[data-nav=library]')
    await click('.library button:has-text("Connection study")')
    await click('.assistant-toggle')
    await click('.scope button:last-child')
    await waitReviewed(entry.id, 260000)
    assert.equal(await find('.report [role=alert]').count(), 0, await find('.report').innerText())
    console.log('LM Studio image review completed')
  }
  // Intercept cloud traffic in the main process. Do not use personal keys or a paid API.
  await app.evaluate(({ ipcMain }) => {
    globalThis.calls = []
    globalThis.fetch = async (url, init) => {
      globalThis.calls.push({ url, body: init.body })
      if (url.includes('/api/v1/models')) {
        if (globalThis.lmOffline) throw Error('Test server offline')
        return Response.json({
          models: [
            {
              key: 'test-local',
              type: 'llm',
              capabilities: { vision: true },
              loaded_instances: globalThis.lmIdle ? [] : [{ id: 'local' }],
            },
          ],
        })
      }
      if (url.endsWith('/models')) return Response.json({ data: [{ id: 'test-model' }] })
      if (url.includes('generativelanguage.googleapis.com')) {
        const request = JSON.parse(init.body)
        const text = request.messages.at(-1).content.find((part) => part.type === 'text').text
        const page = text.includes('"page":2') ? 2 : 1
        if (page === 2 && !globalThis.failedPage) {
          globalThis.failedPage = true
          return Response.json({ error: { message: 'busy' } }, { status: 503 })
        }
        return Response.json({
          choices: [{ message: { content: JSON.stringify({ findings: [], bpm: 0 }) } }],
        })
      }
      if (!globalThis.retried) {
        globalThis.retried = true
        return Response.json({ error: { message: 'Internal error' } }, { status: 429 })
      }
      return Response.json({ choices: [{ message: { content: 'Try playing more slowly.' } }] })
    }
  })
  await settings()
  await providers()
  if (!live) {
    await click('.setup-ai')
    await app.evaluate(() => {
      globalThis.lmOffline = true
    })
    await find('#provider').selectOption('lmstudio')
    await find('.provider-state[data-state=unavailable]').waitFor()
    await find('.providers [role=alert]').waitFor()
    await shot('ai-lm-offline')
    await app.evaluate(() => {
      globalThis.lmOffline = false
      globalThis.lmIdle = true
    })
    await click('.probe')
    await find('.load-instance').waitFor()
    await app.evaluate(() => {
      globalThis.lmIdle = false
    })
    await click('.probe')
    await click('.save-provider')
    await find('.provider-state[data-state=ready]').waitFor()
  }
  await find('#provider').selectOption('openai')
  await find('#provider-key').fill('test-session-value')
  await click('.probe')
  await find('#model-list').waitFor()
  await click('.save-provider')
  await w.waitForFunction(
    () => JSON.parse(localStorage.getItem('route.chat'))?.provider === 'openai',
  )
  assert.ok(!(await w.evaluate(() => JSON.stringify(localStorage).includes('test-session-value'))))
  await session()
  if (!(await find('.assistant').count())) await click('.assistant-toggle')
  await click('.scope button:first-child')
  await find('.assistant textarea').fill('How do I play this?')
  await click('.assistant form button')
  await find('.send-confirmation').waitFor()
  await shot('consent')
  await click('.send-confirmation .chip')
  assert.equal(await app.evaluate(() => globalThis.calls.filter((c) => c.body).length), 0)
  await click('.assistant form button')
  await click('.send-confirmation .primary')
  await find('.messages [role=alert]').waitFor()
  assert.equal(await find('.assistant textarea').inputValue(), 'How do I play this?')
  await click('.assistant form button')
  await click('.send-confirmation .primary')
  await find('.reply').first().waitFor()
  const calls = await app.evaluate(() =>
    globalThis.calls.filter((c) => c.url.startsWith('https://api.openai.com/')),
  )
  assert.equal(calls.length, 3)
  assert.ok(!calls[2].body.includes('Connection study'))
  await settings()
  await providers()
  await click('[data-route=review]')
  if (!live) await click('.setup-ai')
  await find('#provider').selectOption('gemini')
  assert.equal(await find('.auto-review').count(), 0)
  await find('#provider-key').fill('another-test-value')
  await click('.probe')
  await find('#model-list').waitFor()
  await click('.save-provider')
  await w.waitForFunction(
    () => JSON.parse(localStorage.getItem('route.review'))?.provider === 'gemini',
  )
  const scan = await w.evaluate((piece) => window.studio.save(piece), {
    title: 'Cloud review test',
    pages: [
      { xml, image },
      { xml, image },
    ],
  })
  await click('[data-nav=library]')
  await click('.library button:has-text("Cloud review test")')
  await click('.assistant-toggle')
  await click('.scope button:last-child')
  await find('.check-scan').waitFor()
  const reviews = () =>
    app.evaluate(() =>
      globalThis.calls
        .filter((c) => c.body && c.url.includes('generativelanguage.googleapis.com'))
        .map(
          (c) =>
            JSON.parse(c.body)
              .messages.at(-1)
              .content.find((part) => part.type === 'text').text,
        ),
    )
  assert.deepEqual(await reviews(), [])
  await click('.check-scan')
  await click('.send-confirmation .chip')
  assert.deepEqual(await reviews(), [])
  await click('.check-scan')
  await click('.send-confirmation .primary')
  await find('.report [role=alert]').waitFor()
  assert.equal(await w.evaluate((id) => window.studio.reviewLog(id), scan.id), '')
  await click('.check-scan')
  await click('.send-confirmation .primary')
  await waitReviewed(scan.id)
  const checked = await reviews()
  assert.equal(checked.filter((c) => c.includes('"page":1')).length, 1)
  assert.equal(checked.filter((c) => c.includes('"page":2')).length, 2)
  assert.equal(
    await w.evaluate(() => JSON.parse(localStorage.getItem('route.chat')).provider),
    'openai',
  )
  console.log('External review opt-in and retry from the failed page passed')
  const current = await w.evaluate(() => JSON.parse(localStorage.getItem('route.chat')))
  await w.evaluate((current) => window.studio.provider('forget', current), current)
  await click('.scope button:first-child')
  await find('.assistant textarea').fill('Keep my question.')
  await click('.assistant form button')
  await find('.send-confirmation [role=alert]').waitFor()
  await click('.send-confirmation .primary')
  await find('#provider-key').waitFor()
  await find('.provider-state[data-state=unconfigured]').waitFor()
  await session()
  assert.equal(await find('.assistant textarea').inputValue(), 'Keep my question.')
  assert.deepEqual(errors, [])
  console.log('Explicit consent, cancellation, simulated rate limit and retry passed')
} catch (e) {
  const w = await app.firstWindow()
  console.error((await w.locator('body').innerText()).slice(-650))
  await w.screenshot({ path: '.studio/connection-error.png' })
  throw e
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 5 })
}
