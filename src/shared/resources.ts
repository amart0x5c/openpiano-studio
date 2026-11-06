import type { Model, Status } from './ai'

export const GiB = 1024 ** 3
export type GPU = { name: string; free: number; shared: boolean }
export type Resources = {
  ram: number
  disk?: number
  gpu?: GPU | null
}

// Free memory targets in GiB for the bundled backend, 8192 tokens and image input.
// Rounded up from local tests. These describe a working budget, not a launch limit.
const budget: Record<string, { cpu: number; gpu: number; vram: number; mapped?: number }> = {
  gemma26: { cpu: 30, gpu: 4, vram: 16.5, mapped: 17 },
  ministral8: { cpu: 11.5, gpu: 3, vram: 7.5, mapped: 6.5 },
  gemma12: { cpu: 15, gpu: 4, vram: 8.5, mapped: 9 },
  ministral: { cpu: 6, gpu: 3.5, vram: 4.5 },
  gemma: { cpu: 7.5, gpu: 4, vram: 5 },
}

export function remaining(model: Model, files: Status['files']) {
  return model.files.reduce((sum, f) => {
    const local = files[f.filename]
    if (local?.size === f.bytes) return sum
    const partial = local?.partial ?? 0
    return sum + f.bytes - (partial <= f.bytes ? partial : 0)
  }, 0)
}

export type Fit = 'ok' | 'limited' | 'low' | 'unknown'
export function estimate(model: Model, s: Pick<Status, 'resources' | 'cpu' | 'files'>) {
  const { ram, gpu, disk } = s.resources
  const target = budget[model.id]
  const bytes = remaining(model, s.files)
  const diskFit: Fit = !bytes
    ? 'ok'
    : disk == null
      ? 'unknown'
      : disk < bytes + 10485760
        ? 'low'
        : 'ok'
  // Never add unified GPU memory to system RAM. With partial offload the
  // backend decides which layers fit, so any intermediate cost is approximate.
  const dedicated = !s.cpu && gpu && !gpu.shared ? gpu.free / GiB : 0
  const full = dedicated >= target.vram
  const mixed = !full && dedicated >= 2
  const mode: 'gpu' | 'mixed' | 'shared' | 'cpu' = full
    ? 'gpu'
    : mixed
      ? 'mixed'
      : !s.cpu && gpu?.shared
        ? 'shared'
        : 'cpu'
  const need = full
    ? target.gpu
    : mixed
      ? Math.min(
          target.cpu,
          Math.max(target.mapped ?? 0, Math.ceil((target.gpu + target.vram - dedicated) * 2) / 2),
        )
      : target.cpu
  const ramFit: Fit =
    ram >= need * GiB
      ? 'ok'
      : (!s.cpu && gpu === undefined) ||
          ram >= need * GiB * 0.8 ||
          (mixed && ram >= target.gpu * GiB)
        ? 'limited'
        : 'low'
  const gpuFit: Fit = full ? 'ok' : s.cpu || gpu === undefined ? 'unknown' : 'limited'
  return {
    mode,
    directLoad: full && target.mapped !== undefined,
    ram: need * GiB,
    vram: target.vram * GiB,
    bytes,
    diskFit,
    ramFit,
    gpuFit,
  }
}

export function recommend(models: Model[], status: Pick<Status, 'resources' | 'cpu' | 'files'>) {
  const options = models
    .map((model) => ({ model, fit: estimate(model, status) }))
    .filter(({ fit }) => fit.diskFit !== 'low' && fit.ramFit === 'ok')
  // Prefer a fully accelerated pack. On CPU favour smaller models.
  const best =
    options.find(({ fit, model }) => fit.mode === 'gpu' && model.id === 'gemma12') ??
    options.find(({ fit }) => fit.mode === 'gpu') ??
    options.sort((a, b) => a.fit.ram - b.fit.ram)[0]
  return best?.model.id ?? ''
}
