import { linkSync, lstatSync, readdirSync, renameSync, rmdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

function moveFile(from: string, to: string) {
  try {
    // Link first to avoid overwriting a concurrent download or copying gigabytes.
    linkSync(from, to)
  } catch (error) {
    const current = lstatSync(to, { bigint: true, throwIfNoEntry: false })
    if (!current) {
      // A portable drive such as exFAT may not support hard links.
      renameSync(from, to)
      return
    }
    // Only finish an interrupted move when both names refer to the same file.
    const old = lstatSync(from, { bigint: true })
    if (!old.ino || old.dev !== current.dev || old.ino !== current.ino) throw error
  }
  unlinkSync(from)
}

// Run before inspecting the catalog, including on a retry after an interrupted update.
// Return true if any model still needs attention in the old folder.
export function migrateModels(folder: string): boolean {
  const legacy = join(folder, 'Assistant')
  let pending = false
  try {
    const source = lstatSync(legacy, { throwIfNoEntry: false })
    if (!source) return false
    if (!source.isDirectory() || !lstatSync(folder).isDirectory()) return true
    for (const file of readdirSync(legacy, { withFileTypes: true })) {
      if (!file.isFile() || !/\.gguf(?:\.part)?$/i.test(file.name)) continue
      try {
        moveFile(join(legacy, file.name), join(folder, file.name))
      } catch {
        pending = true
      }
    }
    if (!readdirSync(legacy).length) rmdirSync(legacy)
  } catch {
    return true
  }
  return pending
}
