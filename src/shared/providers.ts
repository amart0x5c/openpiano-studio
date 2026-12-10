export const providers = [
  'builtin',
  'lmstudio',
  'openai',
  'gemini',
  'openrouter',
  'custom',
] as const
export type Provider = (typeof providers)[number]
export type Route = { provider: Provider; address: string; model: string; vision?: boolean }
export type Role = 'chat' | 'review'
export type ProviderModel = { id: string; vision?: boolean; loaded?: boolean; instance?: string }
export type ProviderAction = 'list' | 'load' | 'forget' | 'status' | 'saveKey'
export type Problem =
  | 'addressError'
  | 'needsKey'
  | 'keyUnreadable'
  | 'keySaveFailed'
  | 'keyRemoveFailed'
  | 'authError'
  | 'noAccess'
  | 'quota'
  | 'throttled'
  | 'unreachable'
  | 'busyServer'
  | 'modelMissing'
  | 'notLoaded'
  | 'noModels'
  | 'noVision'
  | 'badResponse'
  | 'badRequest'
  | 'endpointMissing'
  | 'tooLarge'
  | 'consentNeeded'
  | 'networkTimeout'
  | 'unknownFailure'
  | 'loadFailed'
  | 'filtered'
export type ProviderResult = {
  problem?: Problem
  models?: ProviderModel[]
  hasKey?: boolean
  remembered?: boolean
}

export function initialRoute(provider: Provider = 'builtin'): Route {
  return { provider, model: '', address: provider === 'lmstudio' ? 'http://127.0.0.1:1234' : '' }
}
export function external(route: Route) {
  // Treat even a custom localhost gateway as external. It could proxy to a paid service.
  return route.provider !== 'builtin' && route.provider !== 'lmstudio'
}
export function keyRequired(p: Provider) {
  return p === 'openai' || p === 'gemini' || p === 'openrouter'
}
export function endpoint(route: Route) {
  switch (route.provider) {
    case 'openai':
      return 'https://api.openai.com/v1'
    case 'gemini':
      return 'https://generativelanguage.googleapis.com/v1beta/openai'
    case 'openrouter':
      return 'https://openrouter.ai/api/v1'
    case 'lmstudio':
    case 'custom': {
      try {
        const url = new URL(route.address.trim())
        const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
        if (
          url.username ||
          url.password ||
          url.search ||
          url.hash ||
          !['http:', 'https:'].includes(url.protocol)
        )
          return ''
        if (route.provider === 'lmstudio') {
          if (!local || !/^\/(v1\/?)?$/.test(url.pathname)) return ''
          return url.origin
        }
        if (!local && url.protocol !== 'https:') return ''
        return url.href.replace(/\/+$/, '')
      } catch {
        return ''
      }
    }
    default:
      return ''
  }
}
