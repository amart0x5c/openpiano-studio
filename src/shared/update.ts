export type UpdateAction =
  'status' | 'check' | 'enable' | 'disable' | 'dismiss' | 'download' | 'cancel' | 'install'
export type UpdateProblem = 'network' | 'invalid' | 'space' | 'files' | 'rollback' | 'unavailable'
export interface UpdateStatus {
  phase:
    'idle' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'
  automatic: boolean
  checked?: number
  version?: string
  dismissed?: string
  notes?: string
  bytes?: number
  received?: number
  problem?: UpdateProblem
}
export function canNotify(s: UpdateStatus) {
  return (
    !!s.version && s.version !== s.dismissed && (s.phase === 'available' || s.phase === 'ready')
  )
}
