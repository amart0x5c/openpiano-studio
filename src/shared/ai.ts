import catalog from '../../licenses/assistant.json'
import type { Resources } from './resources'
export const models = catalog.models
export type Model = (typeof models)[number]
export type ModelFile = Model['files'][number]
export function url(model: Model, file: ModelFile) {
  return (
    'https://huggingface.co/' +
    model.repository +
    '/resolve/' +
    model.revision +
    '/' +
    file.filename +
    '?download=true'
  )
}
export type Action =
  | 'download'
  | 'cancel'
  | 'use'
  | 'remove'
  | 'verify'
  | 'folder'
  | 'disable'
  | 'pauseReview'
  | 'resumeReview'
  | 'cpu'
  | 'auto'
export type Status = {
  folder: string
  runtime: boolean
  active: string
  recommended: string
  resources: Resources
  autoReview: boolean
  cpu: boolean
  revisions: Record<string, string>
  files: Record<string, { size: number; valid: boolean; partial: number }>
  progress?: { id: string; phase: 'downloading' | 'checking'; bytes: number; total: number }
  error?: 'downloadFailed' | 'noSpace' | 'invalidFiles' | 'fileError'
  device?: 'CPU' | 'Vulkan'
  gpuName?: string
}
export type Request = {
  id: string
  mode: 'chat' | 'review' | 'tempo'
  locale: string
  context: string
  question: string
  image?: string
  history?: { role: 'user' | 'assistant'; content: string }[]
}
export type Answer = { text: string; error?: 'notReady' | 'cancelled' | 'modelError' | 'timeout' }
