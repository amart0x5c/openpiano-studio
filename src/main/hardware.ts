import { execFile } from 'node:child_process'
import { dirname } from 'node:path'
import { freemem } from 'node:os'
import { statfsSync } from 'node:fs'
import type { GPU } from '../shared/resources'

// Read the same Vulkan backend the assistant uses. b13525 prints UMA flags
// on stderr at debug level and the available budget on stdout.
export function readDevices(output: string): GPU | null | undefined {
  const devices: GPU[] = []
  for (const [, id, name, total, free] of output.matchAll(
    /^\s*Vulkan(\d+): (.+) \((\d+) MiB, (\d+) MiB free\)/gm,
  )) {
    const line = output.split('\n').find((l) => l.includes('ggml_vulkan: ' + id + ' = '))
    const shared = line?.match(/\buma: ([01])\b/)
    if (!shared) continue
    devices.push({
      name,
      shared: shared[1] === '1',
      free: Math.min(Number(free), Number(total)) * 1024 ** 2,
    })
  }
  if (devices.length)
    return devices.sort((a, b) => Number(a.shared) - Number(b.shared) || b.free - a.free)[0]
  return output.includes('Available devices:') && !/Vulkan\d+:/.test(output) ? null : undefined
}

export function probeGpu(server: string, update: (gpu: GPU | null | undefined) => void) {
  execFile(
    server,
    ['--verbosity', '5', '--list-devices'],
    {
      cwd: dirname(server),
      windowsHide: true,
      timeout: 7000,
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        TMP: process.env.TMP,
        HF_HUB_OFFLINE: '1',
      },
    },
    (error, out, log) => update(error ? undefined : readDevices(out + '\n' + log)),
  )
}

export function available(folder: string) {
  let disk: number | undefined
  try {
    const { bavail, bsize } = statfsSync(folder)
    disk = bavail * bsize
  } catch {
    // A volume may not expose its free space. Downloads check again before writing.
  }
  return { ram: freemem(), disk }
}
