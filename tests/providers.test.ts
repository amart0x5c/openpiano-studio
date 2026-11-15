import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ProviderKeyFiles } from '../src/main/providerKeys'
import { test, expect, vi, afterEach } from 'vitest'
import { Providers } from '../src/main/providers'
import { endpoint, initialRoute, type Route } from '../src/shared/providers'
import type { Request } from '../src/shared/ai'

const signal = new AbortController().signal
const chat: Request = { mode: 'chat', id: 'a', locale: 'en', question: 'How?', context: '{}' }
const lm: Route = { ...initialRoute('lmstudio'), model: 'piano' }
const remote: Route = { ...initialRoute('openai'), model: 'test' }
const available = (loaded: boolean, vision = true) =>
  Response.json({
    models: [
      { type: 'embedding', key: 'ignore' },
      {
        type: 'llm',
        key: 'piano',
        capabilities: { vision },
        loaded_instances: loaded ? [{ id: 'piano' }] : [],
      },
    ],
  })
afterEach(() => {
  vi.unstubAllGlobals()
})
test('LM Studio stays on loopback, custom remote addresses require HTTPS and have no embedded secrets', () => {
  for (const address of [
    'https://example.com',
    'http://127.0.0.1.example.com',
    'http://127.0.0.1:1234/other',
    'file:///file',
    'http://localhost:1234?key=secret',
  ])
    expect(endpoint({ ...lm, address })).toBe('')
  expect(endpoint({ ...lm, address: 'http://localhost:1234/v1/' })).toBe('http://localhost:1234')
  for (const address of [
    'https://user:secret@example.com/v1',
    'http://example.com/v1',
    'https://example.com/v1#secret',
  ])
    expect(endpoint({ provider: 'custom', model: '', address })).toBe('')
})
test('LM Studio distinguishes unavailable, missing, unloaded and text-only models without automatic loading', async () => {
  const api = new Providers()
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ models: [] }))
    .mockResolvedValueOnce(available(false))
    .mockResolvedValueOnce(available(true, false))
  vi.stubGlobal('fetch', fetch)
  expect((await api.manage('list', lm)).problem).toBe('unreachable')
  await expect(api.complete(chat, lm, [], signal)).rejects.toMatchObject({ problem: 'noModels' })
  await expect(api.complete(chat, lm, [], signal)).rejects.toMatchObject({ problem: 'notLoaded' })
  await expect(api.complete({ ...chat, image: 'crop' }, lm, [], signal)).rejects.toMatchObject({
    problem: 'noVision',
  })
  expect(fetch.mock.calls.every(([url]) => url.endsWith('/api/v1/models'))).toBe(true)
})
test('an explicit LM Studio load refreshes the ready state and excludes embeddings', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ instance_id: 'piano' }))
    .mockResolvedValueOnce(available(true))
  vi.stubGlobal('fetch', fetch)
  const api = new Providers()
  expect((await api.manage('load', lm)).models).toEqual([
    { id: 'piano', loaded: true, vision: true },
  ])
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ model: 'piano' })
})
test.each([
  ['openai', 'https://api.openai.com/v1'],
  ['gemini', 'https://generativelanguage.googleapis.com/v1beta/openai'],
  ['openrouter', 'https://openrouter.ai/api/v1'],
] as const)(
  '%s requires confirmation and a provider key, with no cross-provider fallback',
  async (provider, url) => {
    const route = { ...remote, provider }
    const api = new Providers()
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: 'Good' } }] }))
    vi.stubGlobal('fetch', fetch)
    await expect(api.complete(chat, route, [], signal)).rejects.toMatchObject({
      problem: 'consentNeeded',
    })
    const approved = { ...chat, confirmed: true }
    await expect(api.complete(approved, route, [], signal)).rejects.toMatchObject({
      problem: 'needsKey',
    })
    expect(fetch).not.toHaveBeenCalled()
    expect(await api.manage('saveKey', route, 'fake', false)).toEqual({ hasKey: true })
    expect(await api.complete(approved, route, [], signal)).toBe('Good')
    expect(fetch.mock.calls[0][0]).toBe(url + '/chat/completions')
    expect(fetch.mock.calls[0][1].headers.authorization).toBe('Bearer fake')
    expect(fetch.mock.calls[0][1].redirect).toBe('error')
    expect(await api.manage('status', { ...lm, provider: 'custom', address: url })).toEqual({
      hasKey: false,
    })
    expect(await api.manage('forget', route)).toEqual({ hasKey: false })
    expect(fetch).toHaveBeenCalledOnce()
  },
)
test.each([
  [401, 'authError'],
  [403, 'noAccess'],
  [404, 'endpointMissing'],
  [402, 'quota'],
  [413, 'tooLarge'],
  [429, 'throttled'],
  [500, 'busyServer'],
  [504, 'networkTimeout'],
])('HTTP %i returns a localized error identifier only', async (status, problem) => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(new Response('private response', { status: Number(status) })),
  )
  expect(await new Providers().manage('list', lm)).toEqual({ problem })
})
test('invalid server response and incomplete visual review remain errors', async () => {
  const api = new Providers()
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response('not json'))
      .mockResolvedValueOnce(available(true))
      .mockResolvedValueOnce(Response.json({ choices: [{ message: { content: '{}' } }] })),
  )
  expect((await api.manage('list', lm)).problem).toBe('badResponse')
  await expect(api.complete({ ...chat, mode: 'review' }, lm, [], signal)).rejects.toMatchObject({
    problem: 'badResponse',
  })
})

test('unavailable encryption never saves a plaintext key or silently downgrades to session storage', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'studio-keys-'))
  try {
    const api = new Providers(new ProviderKeyFiles(dir))
    expect(await api.manage('saveKey', remote, 'test-only')).toEqual({ problem: 'keySaveFailed' })
    expect(await api.manage('status', remote)).toEqual({ hasKey: false })
    expect(await api.manage('saveKey', remote, 'test-only', false)).toEqual({ hasKey: true })
    expect(await api.manage('status', remote)).toEqual({ hasKey: true, remembered: false })
    expect(await readdir(dir)).toEqual([])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a failed key replacement or deletion preserves the saved key and reports the failure', async () => {
  const files = new ProviderKeyFiles('unused')
  vi.spyOn(files, 'read').mockResolvedValue('test-old')
  vi.spyOn(files, 'save').mockRejectedValue(Error('test-write'))
  vi.spyOn(files, 'remove').mockRejectedValue(Error('test-delete'))
  const api = new Providers(files)
  expect(await api.manage('saveKey', remote, 'test-new')).toEqual({ problem: 'keySaveFailed' })
  expect(await api.manage('saveKey', remote, undefined, false)).toEqual({
    problem: 'keyRemoveFailed',
  })
  expect(await api.manage('forget', remote)).toEqual({ problem: 'keyRemoveFailed' })
  expect(await api.manage('status', remote)).toEqual({ hasKey: true, remembered: true })
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: [{ id: 'piano' }] }))
  vi.stubGlobal('fetch', fetch)
  await api.manage('list', remote)
  expect(fetch.mock.calls[0][1].headers.authorization).toBe('Bearer test-old')
})

test('an unreadable key can be cleared without decrypting it or sending a request', async () => {
  const files = new ProviderKeyFiles('unused')
  vi.spyOn(files, 'read').mockRejectedValue(Error('private data'))
  vi.spyOn(files, 'remove').mockResolvedValue(undefined)
  const api = new Providers(files)
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  expect(await api.manage('status', remote)).toEqual({ problem: 'keyUnreadable' })
  expect(await api.manage('list', remote)).toEqual({ problem: 'keyUnreadable' })
  expect(await api.manage('forget', remote)).toEqual({ hasKey: false })
  expect(fetch).not.toHaveBeenCalled()
})
