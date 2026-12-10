import { startOffline } from './start.mjs'
// --models exercises the original pair of packs. --catalog also tests newer packs.
// Existing files from .studio/Models/Assistant are linked into an isolated profile.
import { _electron as electron } from 'playwright-core'
import { resolve, join } from 'node:path'
import { readFileSync, readdirSync } from 'node:fs'
import { link, rm } from 'node:fs/promises'
import assert from 'node:assert/strict'
const all = process.argv.includes('--catalog')
const real = all || process.argv.includes('--models')
const stage = process.argv.includes('--stage')
const portable = stage || process.argv.includes('--portable')
const base = stage
  ? '.studio/stage/OpenPianoStudio'
  : portable
    ? 'release/OpenPianoStudio'
    : '.studio'
const app = await electron.launch({
  executablePath: resolve(
    portable ? base + '/OpenPianoStudio.exe' : 'node_modules/electron/dist/electron.exe',
  ),
  args: [...(portable ? [] : ['.']), '--studio-smoke'],
})
let profile
try {
  const w = await app.firstWindow()
  w.setDefaultTimeout(10000)
  const errors = []
  w.on('pageerror', (e) => errors.push(e.message))
  const find = (s) => w.locator(s)
  const click = (s) => find(s).first().click()
  const capture = async (name) => {
    if (process.argv.includes('--capture')) await w.screenshot({ path: '.studio/' + name + '.png' })
  }
  await find('.welcome > .setting select').selectOption('uk')
  const catalog = JSON.parse(readFileSync('licenses/assistant.json', 'utf8'))
  if (await w.evaluate(async () => (await window.studio.aiStatus()).runtime)) {
    await find('#welcome-enabled').check()
    await capture('ai-welcome')
    await find('.first-fit summary').click()
    assert.equal(await find('.first-ai select option').count(), catalog.models.length)
    assert.equal(await find('.first-fit [data-fit]').count(), 3)
    await capture('ai-first')
  }
  profile = await w.evaluate(() => window.studio.info())
  await startOffline(w, true)
  await find('.hit').first().waitFor()
  await click('[data-code=treble]')
  const treble = await find('.guide strong').textContent()
  await click('[data-code=bass]')
  assert.notEqual(await find('.guide strong').textContent(), treble)
  await click('.ask-sign')
  assert.equal(await find('.assistant-head strong').innerText(), 'AI асистент')
  assert.equal(await find('textarea').getAttribute('placeholder'), 'Постав запитання…')
  await find('.assistant textarea').fill('What is this?')
  await click('.messages button')
  await click('.open-models')
  await find('.models .ai-pack').first().waitFor()
  assert.equal(await find('.ai-pack').count(), catalog.models.length)
  assert.equal(await find('.ai-pack .requirements [data-fit]').count(), 3 * catalog.models.length)
  await find('.models select').selectOption('cpu')
  await w.waitForFunction(
    (n) => document.querySelectorAll('.ai-pack [data-fit]').length === 2 * n,
    catalog.models.length,
  )
  await find('.models select').selectOption('auto')
  await w.waitForFunction(
    (n) => document.querySelectorAll('.ai-pack [data-fit]').length === 3 * n,
    catalog.models.length,
  )
  await capture('ai-manager')
  const state = await w.evaluate(() => window.studio.aiStatus())
  if (real) {
    assert.ok(state.runtime)
    const folder = resolve('.studio/Models/Assistant')
    for (const name of readdirSync(folder))
      if (name.endsWith('.gguf') && Object.hasOwn(state.files, name))
        await link(join(folder, name), join(state.folder, name))
    await w.evaluate(() => window.studio.manage('use', 'gemma'))
    assert.equal((await w.evaluate(() => window.studio.aiStatus())).active, 'gemma')
  }
  await w.keyboard.press('Escape')
  await click('[data-nav=session]')
  assert.equal(await find('.assistant textarea').inputValue(), 'What is this?')
  await click('.assistant-head button:last-child')
  const xml = readFileSync('docs/research/reference.musicxml', 'utf8')
  const marked = xml
    .replace(
      '<note>',
      '<direction><direction-type><dynamics><mf/></dynamics></direction-type></direction><note>',
    )
    .replace(
      '</note>',
      '<notations><articulations><accent/><staccato/></articulations></notations></note>',
    )
    .replace(
      /(<\/notations><\/note>[\s\S]*?)<\/note>/,
      '$1<notations><fermata/></notations></note>',
    )
  assert.notEqual(xml, marked)
  await click('header .primary')
  await find('input[type=file]').setInputFiles({
    name: 'Signs.musicxml',
    mimeType: 'application/xml',
    buffer: Buffer.from(marked),
  })
  await click('dialog footer .primary')
  await find('dialog').waitFor({ state: 'hidden' })
  await find('[data-kind=fermata]').first().waitFor()
  for (const code of ['mf', 'fermata', 'accent', 'staccato']) {
    await click('[data-code=' + code + ']')
    assert.equal(await find('.symbol.related').first().getAttribute('data-code'), code)
    assert.ok(await find('.hit.related').count(), code)
    if (code === 'mf') assert.match(await find('.guide').textContent(), /mezzo forte/i)
  }
  await capture('ai-guide')
  await click('.ask-sign')
  await find('textarea').fill('How should I play these two marks?')
  await capture('ai-card')
  if (real) {
    await click('.assistant form button')
    await find('.messages [role=status]').waitFor()
    assert.equal(
      await find('.messages [role=status]').textContent(),
      'AI асистент готує відповідь…',
    )
    await find('.messages .reply, .messages [role=alert]').first().waitFor({ timeout: 250000 })
    const answer = await find('.messages .reply').first().textContent()
    console.log('Sign answer', answer.slice(0, 410))
    assert.ok(answer.length > 15)
    assert.match(answer, /accent|staccato/i)
    const status = await w.evaluate(() => window.studio.aiStatus())
    assert.ok(['Vulkan', 'CPU'].includes(status.device))
    assert.equal(
      await find('.device-badge').innerText(),
      status.device === 'Vulkan' ? 'GPU' : 'CPU',
    )
    console.log('Inference device', status.device, status.gpuName)
    await capture('ai-answer')
    await find('textarea').fill('What if I play it slowly?')
    await click('.assistant form button')
    await find('.messages .reply').nth(1).waitFor({ timeout: 250000 })
    await click('.scope button:first-child')
    await find('textarea').fill('How many bars does this piece have?')
    await click('.assistant form button')
    await find('.messages .reply').first().waitFor({ timeout: 250000 })
    assert.match(await find('.messages .reply').first().innerText(), /12|twelve/i)
    await find('textarea').fill('Що означає бекар? Покажи на прикладі фа-дієза та фа з бекаром.')
    await click('.assistant form button')
    const natural = find('.messages .reply').nth(1)
    await natural.waitFor({ timeout: 250000 })
    console.log('Natural', (await natural.innerText()).slice(0, 370))
    assert.doesNotMatch(await natural.innerText(), /\$|\\(natural|flat|sharp|text|mathrm)\b/)
    assert.doesNotMatch(await natural.innerText(), /дієз\s+або\s+бекар/i)
    await capture('ai-natural')
    await click('.assistant-head button:last-child')
    const image =
      'data:image/png;base64,' + readFileSync('docs/research/piano.png').toString('base64')
    await w.evaluate((page) => window.studio.save({ title: 'Scan review', pages: [page] }), {
      image,
      xml,
    })
    await click('[data-nav=library]')
    await click('.library button:has-text("Scan review")')
    await click('.assistant-toggle')
    await click('.scope button:last-child')
    await find('.report .check-scan,.report [role=alert]').first().waitFor({ timeout: 250000 })
    console.log('Review', (await find('.report').innerText()).slice(0, 350))
    assert.equal(await find('.report [role=alert]').count(), 0)
    const override = await w.evaluate(
      (image) =>
        window.studio.ask({
          mode: 'tempo',
          route: { provider: 'builtin', address: '', model: 'ministral' },
          id: 'review-override',
          locale: 'English',
          context: 'Opening',
          question: 'Read the tempo.',
          image,
        }),
      image,
    )
    assert.ok(override.text)
    const switched = await w.evaluate(() => window.studio.aiStatus())
    assert.equal(switched.active, 'gemma')
    assert.equal(switched.loaded, 'ministral')
    await w.evaluate(() => window.studio.manage('use', 'ministral'))
    assert.equal((await w.evaluate(() => window.studio.aiStatus())).active, 'ministral')
    assert.equal((await w.evaluate(() => window.studio.aiStatus())).device, undefined)
    const second = await w.evaluate(
      (image) =>
        window.studio.ask({
          mode: 'chat',
          id: 'check',
          locale: 'English',
          question: 'Name the clefs on the first two staves in one sentence.',
          image,
          context: 'Printed piano score',
        }),
      image,
    )
    console.log('Second model', second.error || second.text.slice(0, 300))
    assert.ok(second.text.length > 5)
    if (all) {
      for (const model of catalog.models.filter((m) => !['gemma', 'ministral'].includes(m.id))) {
        await w.evaluate((id) => window.studio.manage('use', id), model.id)
        assert.equal((await w.evaluate(() => window.studio.aiStatus())).active, model.id)
        const reply = await w.evaluate(
          (image) =>
            window.studio.ask({
              id: 'image',
              mode: 'chat',
              locale: 'Ukrainian',
              image,
              question: 'Які два ключі в першій системі? Назви їх коротко.',
              context: 'Printed piano score',
            }),
          image,
        )
        assert.ok(!reply.error && reply.text.length > 2, model.name)
        console.log(
          model.name,
          (await w.evaluate(() => window.studio.aiStatus())).device,
          reply.text.slice(0, 220),
        )
      }
      await w.evaluate(() => window.studio.manage('use', 'ministral'))
    }
    await w.evaluate(() => window.studio.aiPreference('enabled', false))
    const off = await w.evaluate(() => window.studio.aiStatus())
    assert.equal(off.device, undefined)
    assert.equal(off.loaded, undefined)
    assert.equal(off.active, 'ministral')
    await w.evaluate(() => window.studio.aiPreference('enabled', true))
    await w.evaluate(() => window.studio.manage('cpu'))
    assert.equal((await w.evaluate(() => window.studio.aiStatus())).device, undefined)
    const cpu = await w.evaluate(() =>
      window.studio.ask({
        id: 'cpu',
        mode: 'chat',
        question: 'What is p? In two words.',
        context: 'Dynamics',
        locale: 'English',
      }),
    )
    assert.ok(cpu.text)
    assert.equal((await w.evaluate(() => window.studio.aiStatus())).device, 'CPU')
    await w.evaluate(() => window.studio.manage('unload'))
    assert.equal((await w.evaluate(() => window.studio.aiStatus())).active, 'ministral')
    await w.evaluate(() => window.studio.manage('disable'))
    assert.equal((await w.evaluate(() => window.studio.aiStatus())).device, undefined)
  } else {
    await click('.assistant-head button:last-child')
    const image =
      'data:image/png;base64,' + readFileSync('docs/research/piano.png').toString('base64')
    await w.evaluate(
      async (page) => {
        const entry = await window.studio.save({ title: 'Completed review', pages: [page] })
        await window.studio.reviewLog(entry.id, JSON.stringify({ complete: true, items: [] }))
      },
      { image, xml },
    )
    await click('[data-nav=library]')
    await click('.library button:has-text("Completed review")')
    await click('.assistant-toggle')
    await click('.scope button:last-child')
    await find('.report .review-scope').waitFor()
    assert.equal(
      await find('.report > p').innerText(),
      'AI асистент не знайшов пропущених позначень.',
    )
    assert.equal(await find('.review-scope p').first().isVisible(), false)
    await click('.review-scope summary')
    assert.match(await find('.review-scope').innerText(), /Висоту й тривалість/)
    await find('.hit').first().waitFor()
    await capture('ai-review')
    await click('.assistant-head button:last-child')
    const tiedXml = xml.replace(
      /<note>.*?<\/note><note>.*?<\/note>/,
      '<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><tie type="start"/><voice>1</voice><type>quarter</type><staff>1</staff><notations><tied type="start"/></notations></note>' +
        '<note><pitch><step>E</step><octave>4</octave></pitch><duration>2</duration><tie type="stop"/><voice>1</voice><type>quarter</type><staff>1</staff><notations><tied type="stop"/></notations></note>',
    )
    await w.evaluate((xml) => window.studio.save({ title: 'Held note', pages: [{ xml }] }), tiedXml)
    await click('[data-nav=library]')
    await click('.library button:has-text("Held note")')
    await click('[data-kind=tie]')
    await click('.ask-sign')
    assert.match(await find('.tie-guide').innerText(), /один раз.*2 чверті/s)
    await capture('ai-tie')
    await app.evaluate(({ ipcMain, BrowserWindow }, status) => {
      ipcMain.removeHandler('ai:ask')
      ipcMain.handle('ai:ask', (_, request) => ({ text: request.question }))
      BrowserWindow.getAllWindows()[0].webContents.send('ai:status', { ...status, active: 'gemma' })
    }, state)
    const suggestion = find('.assistant .explain')
    assert.equal(await suggestion.innerText(), 'Поясни цей знак')
    await suggestion.click()
    assert.equal(await find('.reply').innerText(), 'Поясни цей знак')
    assert.match(await find('.tie-guide').innerText(), /один раз.*2 чверті/s)
  }
  assert.deepEqual(errors, [])
  console.log('Assistant test passed')
} catch (e) {
  const w = await app.firstWindow()
  console.error((await w.locator('body').innerText()).slice(-600))
  await w.screenshot({ path: '.studio/assistant-error.png' })
  throw e
} finally {
  const pid = await app.evaluate(() => process.pid)
  await app.close()
  const expected = resolve(base, 'Temp', 'Smoke-' + pid)
  if (profile?.root === expected)
    await rm(expected, { recursive: true, force: true, maxRetries: 5 })
}
