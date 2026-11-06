import { expect, it } from 'vitest'
import { readDevices } from '../src/main/hardware'
import { models, type Status } from '../src/shared/ai'
import { estimate, GiB, recommend, remaining } from '../src/shared/resources'

const gemma = models.find((m) => m.id === 'gemma12')!
const gpu = { name: 'Discrete', shared: false, free: 12 * GiB }
const hardware = { cpu: false, files: {}, resources: { ram: 11 * GiB, disk: 40 * GiB, gpu } }

it('recognizes separate and shared Vulkan budgets and keeps unknown devices unknown', () => {
  const log =
    'D ggml_vulkan: 0 = Adapter | uma: 0 | fp16: 1\nD ggml_vulkan: 1 = Integrated | uma: 1 |\n'
  const primary = '  Vulkan0: Discrete (12288 MiB, 10240 MiB free)\r\n'
  const other = '  Vulkan1: Integrated (24576 MiB, 17408 MiB free)\r\n'
  expect(readDevices(primary + other + log)).toEqual({ ...gpu, free: 10 * GiB })
  expect(readDevices(other + log)?.shared).toBe(true)
  expect(readDevices('Available devices:\n')).toBeNull()
  expect(readDevices('Available devices:\n' + primary)).toBeUndefined()
  expect(readDevices('Unexpected output')).toBeUndefined()
})

it('estimates memory for the selected backend and counts unified memory only once', () => {
  const full = estimate(gemma, hardware)
  expect(full).toMatchObject({ mode: 'gpu', ramFit: 'ok', gpuFit: 'ok', directLoad: true })
  const cpu = estimate(gemma, { ...hardware, cpu: true })
  expect(cpu.ram).toBeGreaterThan(full.ram)
  expect(cpu.directLoad).toBe(false)
  expect(cpu.ramFit).toBe('low')
  const mixed = estimate(gemma, {
    ...hardware,
    resources: { ...hardware.resources, gpu: { ...gpu, free: 6 * GiB } },
  })
  expect(mixed.mode).toBe('mixed')
  expect(mixed.directLoad).toBe(false)
  expect(mixed.gpuFit).toBe('limited')
  expect(mixed.ram).toBeGreaterThan(full.ram)
  const shared = estimate(gemma, {
    ...hardware,
    resources: { ...hardware.resources, gpu: { ...gpu, shared: true } },
  })
  expect(shared.ram).toBe(cpu.ram)
  const unknown = estimate(gemma, { ...hardware, resources: { ram: 6 * GiB } })
  expect(unknown).toMatchObject({ gpuFit: 'unknown', diskFit: 'unknown', ramFit: 'limited' })
})

it('counts only missing files and resumable bytes on the destination volume', () => {
  const [a, b] = gemma.files
  const files: Status['files'] = {
    [a.filename]: { size: a.bytes, valid: true, partial: 0 },
    [b.filename]: { size: 0, valid: false, partial: 2000 },
  }
  expect(remaining(gemma, files)).toBe(b.bytes - 2000)
  files[b.filename].partial = b.bytes + 1
  expect(remaining(gemma, files)).toBe(b.bytes)
  const low = { ...hardware, files, resources: { ...hardware.resources, disk: 0 } }
  expect(estimate(gemma, low).diskFit).toBe('low')
  expect(recommend(models, low)).toBe('')
  files[b.filename] = { size: b.bytes, valid: true, partial: 0 }
  expect(estimate(gemma, low).bytes).toBe(0)
  expect(recommend(models, low)).toBe(gemma.id)
})

it('offers a feasible pack on CPU and adapts to the available GPU budget', () => {
  expect(recommend(models, { ...hardware, cpu: true })).toBe('ministral')
  const selected = recommend(models, hardware)
  expect(
    estimate(
      models.find((m) => m.id === selected)!,
      hardware,
    ).mode,
  ).toBe('gpu')
  expect(recommend(models, { ...hardware, resources: { ...hardware.resources, ram: GiB } })).toBe(
    '',
  )
})
