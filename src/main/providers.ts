import {
  endpoint,
  external,
  keyRequired,
  type Route,
  type Problem,
  type ProviderAction,
  type ProviderModel,
  type ProviderResult,
} from '../shared/providers'
import type { Request } from '../shared/ai'
import type { ProviderKeyFiles } from './providerKeys'

export class ProviderError extends Error {
  constructor(readonly problem: Problem) {
    super(problem)
  }
}
function problem(code: Problem): never {
  throw new ProviderError(code)
}

type Operation = 'list' | 'load' | 'answer'
function httpError(status: number, detail: string, op: Operation): Problem {
  if (status === 401) return 'authError'
  if (status === 403) return 'noAccess'
  if (status === 402 || /insufficient_quota|credit balance|out of credits/i.test(detail))
    return 'quota'
  if (status === 429) return 'throttled'
  if (status === 408 || status === 504) return 'networkTimeout'
  if (status === 413 || /context_length_exceeded|context length|too many tokens/i.test(detail))
    return 'tooLarge'
  if (status === 404) return op === 'answer' ? 'modelMissing' : 'endpointMissing'
  if (/does not support (image|vision)|image input is not supported|text.only model/i.test(detail))
    return 'noVision'
  if (/model_not_found|model not found/i.test(detail)) return 'modelMissing'
  if (op === 'load') return 'loadFailed'
  return status >= 500 ? 'busyServer' : 'badRequest'
}

async function request(
  url: string,
  key: string,
  signal: AbortSignal,
  op: Operation,
  body?: object,
) {
  let res: Response
  try {
    res = await fetch(url, {
      method: body ? 'POST' : 'GET',
      signal,
      redirect: 'error',
      headers: {
        ...(key ? { authorization: 'Bearer ' + key } : {}),
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    problem(signal.aborted ? 'networkTimeout' : 'unreachable')
  }
  // Never show provider response bodies or request headers in user-facing errors.
  const raw = await res.text().catch(() => problem('unreachable'))
  if (!res.ok) problem(httpError(res.status, raw.slice(0, 1500), op))
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object') problem('badResponse')
    if (data.error) problem(httpError(Number(data.error.code) || 400, raw.slice(0, 1500), op))
    return data
  } catch (e) {
    if (e instanceof ProviderError) throw e
    problem('badResponse')
  }
}

function checkedAddress(route: Route) {
  const address = endpoint(route)
  if (!address) problem('addressError')
  return address
}

async function list(route: Route, key: string, signal: AbortSignal): Promise<ProviderModel[]> {
  const lm = route.provider === 'lmstudio'
  const response = await request(
    checkedAddress(route) + (lm ? '/api/v1/models' : '/models'),
    key,
    signal,
    'list',
  )
  const rows = lm ? response.models : response.data
  if (!Array.isArray(rows)) problem('badResponse')
  const models: ProviderModel[] = []
  for (const row of rows) {
    if (!row || (lm && row.type !== 'llm')) continue
    const id = lm ? row.key : row.id
    if (typeof id !== 'string' || !id.trim()) continue
    if (
      route.provider === 'openai' &&
      /^(text-|tts-|whisper-|dall-e|gpt-image|omni-moderation)|-realtime|-transcribe|-audio|-tts/.test(
        id,
      )
    )
      continue
    const inputs = row.architecture?.input_modalities
    const vision = lm
      ? row.capabilities?.vision
      : Array.isArray(inputs)
        ? inputs.includes('image')
        : undefined
    const instance = lm ? row.loaded_instances?.[0]?.id : undefined
    models.push({
      id,
      vision,
      loaded: lm ? !!row.loaded_instances?.length : undefined,
      ...(typeof instance === 'string' && instance !== id ? { instance } : {}),
    })
  }
  return models.sort((a, b) => Number(!!b.loaded) - Number(!!a.loaded) || a.id.localeCompare(b.id))
}

export class Providers {
  private probes = new AbortController()
  cancelProbes() {
    this.probes.abort()
    this.probes = new AbortController()
  }

  private session = new Map<string, string>()
  constructor(private files?: ProviderKeyFiles) {}

  private keyId(route: Route) {
    return route.provider + ' ' + checkedAddress(route)
  }

  private async read(id: string) {
    const temporary = this.session.get(id)
    if (temporary) return temporary
    try {
      return (await this.files?.read(id)) ?? ''
    } catch {
      problem('keyUnreadable')
    }
  }

  private async key(route: Route) {
    const token = await this.read(this.keyId(route))
    if (!token && keyRequired(route.provider)) problem('needsKey')
    return token
  }

  private async forget(id: string) {
    try {
      await this.files?.remove(id)
      this.session.delete(id)
    } catch {
      problem('keyRemoveFailed')
    }
  }

  async manage(
    action: ProviderAction,
    route: Route,
    token?: string,
    remember = true,
  ): Promise<ProviderResult> {
    const signal = AbortSignal.any([
      this.probes.signal,
      AbortSignal.timeout(action === 'load' ? 180000 : 15000),
    ])
    try {
      const id = this.keyId(route)
      if (action === 'forget') {
        await this.forget(id)
        return { hasKey: false }
      }
      if (action === 'status') {
        if (!(await this.read(id))) return { hasKey: false }
        return { hasKey: true, remembered: !this.session.has(id) }
      }
      if (token && !/^[\x21-\x7e]{1,4096}$/.test(token)) problem('authError')
      const key = token || (await this.key(route))
      if (action === 'saveKey') {
        if (!key) return { hasKey: false }
        if (remember) {
          if (!this.files) problem('keySaveFailed')
          if (!token && !this.session.has(id)) return { hasKey: true, remembered: true }
          try {
            await this.files.save(id, key)
          } catch {
            problem('keySaveFailed')
          }
          this.session.delete(id)
          return { hasKey: true, remembered: true }
        }
        await this.forget(id)
        this.session.set(id, key)
        return { hasKey: true }
      }
      if (action === 'load' && route.provider === 'lmstudio' && route.model) {
        await request(checkedAddress(route) + '/api/v1/models/load', key, signal, 'load', {
          model: route.model,
        })
      } else if (action !== 'list') problem('badRequest')
      const models = await list(route, key, signal)
      if (!models.length) return { problem: 'noModels', models }
      if (action === 'load' && !models.find((m) => m.id === route.model)?.loaded)
        problem('loadFailed')
      return { models }
    } catch (e) {
      return {
        problem: signal.aborted
          ? 'networkTimeout'
          : e instanceof ProviderError
            ? e.problem
            : 'unknownFailure',
      }
    }
  }

  async complete(q: Request, route: Route, messages: unknown[], signal: AbortSignal) {
    if (external(route) && q.confirmed !== true) problem('consentNeeded')
    const key = await this.key(route)
    let model = route.model?.trim()
    if (!model) problem('modelMissing')
    const lm = route.provider === 'lmstudio'
    if (lm) {
      const models = await list(route, key, signal)
      if (!models.length) problem('noModels')
      const item = models.find((m) => m.id === model)
      if (!item) problem('modelMissing')
      if (q.image && item.vision === false) problem('noVision')
      if (!item.loaded) problem('notLoaded')
      model = item.instance || model
    }
    const url = checkedAddress(route) + (lm ? '/v1' : '') + '/chat/completions'
    const limit = q.mode === 'chat' ? 2048 : 1536
    const data = await request(url, key, signal, 'answer', {
      model,
      messages,
      ...(route.provider === 'openai' ? { max_completion_tokens: limit } : { max_tokens: limit }),
    })
    const choice = data.choices?.[0]
    if (choice?.error)
      problem(
        httpError(
          Number(choice.error.code) || 400,
          JSON.stringify(choice.error).slice(0, 1500),
          'answer',
        ),
      )
    if (choice?.finish_reason === 'content_filter' || choice?.message?.refusal) problem('filtered')
    if (choice?.finish_reason === 'length') problem('tooLarge')
    const answer = choice?.message?.content
    if (typeof answer !== 'string' || !answer.trim()) problem('badResponse')
    if (q.mode === 'chat') return answer.trim()
    const json = answer
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
    try {
      const result = JSON.parse(json)
      if (q.mode === 'tempo' ? Number.isInteger(result?.bpm) : Array.isArray(result?.findings))
        return json
    } catch {
      /* An incomplete visual review must not be marked successful. */
    }
    problem('badResponse')
  }
}
