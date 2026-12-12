import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { migrateModels } from '../src/main/modelFiles'

let root: string
let folder: string
let legacy: string

beforeEach(() => {
  const temp = resolve('.studio/Temp')
  mkdirSync(temp, { recursive: true })
  root = mkdtempSync(join(temp, 'model-test-'))
  folder = join(root, 'Models')
  legacy = join(folder, 'Assistant')
  mkdirSync(folder)
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

it('keeps clean installs flat and moves existing models and partial downloads in place', () => {
  expect(migrateModels(folder)).toBe(false)
  expect(existsSync(legacy)).toBe(false)
  mkdirSync(legacy)
  const names = ['piano.gguf', 'mmproj.gguf', 'download.gguf.part']
  for (const name of names) writeFileSync(join(legacy, name), name)
  const id = statSync(join(legacy, names[0]), { bigint: true }).ino
  expect(migrateModels(folder)).toBe(false)
  expect(statSync(join(folder, names[0]), { bigint: true }).ino).toBe(id)
  expect(migrateModels(folder)).toBe(false)
  expect(existsSync(legacy)).toBe(false)
  for (const name of names) expect(readFileSync(join(folder, name), 'utf8')).toBe(name)
})

it('keeps both versions on a conflict, leaves unrelated files alone and continues migrating', () => {
  mkdirSync(legacy)
  for (const name of ['piano.gguf', 'other.gguf.part']) {
    writeFileSync(join(legacy, name), 'old')
    writeFileSync(join(folder, name), 'new')
  }
  writeFileSync(join(legacy, 'readme.txt'), 'user')
  writeFileSync(join(legacy, 'another.gguf'), 'another')
  expect(migrateModels(folder)).toBe(true)
  for (const name of ['piano.gguf', 'other.gguf.part']) {
    expect(readFileSync(join(legacy, name), 'utf8')).toBe('old')
    expect(readFileSync(join(folder, name), 'utf8')).toBe('new')
  }
  expect(readFileSync(join(legacy, 'readme.txt'), 'utf8')).toBe('user')
  expect(readFileSync(join(folder, 'another.gguf'), 'utf8')).toBe('another')
})

it('finishes an interrupted move when both paths already point to the same file', () => {
  mkdirSync(legacy)
  writeFileSync(join(legacy, 'piano.gguf'), 'same')
  linkSync(join(legacy, 'piano.gguf'), join(folder, 'piano.gguf'))
  expect(migrateModels(folder)).toBe(false)
  expect(existsSync(legacy)).toBe(false)
  expect(readFileSync(join(folder, 'piano.gguf'), 'utf8')).toBe('same')
})

it('does not follow a redirected legacy folder', () => {
  const outside = join(root, 'separate')
  mkdirSync(outside)
  writeFileSync(join(outside, 'piano.gguf'), 'keep')
  symlinkSync(outside, legacy, 'junction')
  expect(migrateModels(folder)).toBe(true)
  expect(existsSync(join(folder, 'piano.gguf'))).toBe(false)
  expect(readFileSync(join(outside, 'piano.gguf'), 'utf8')).toBe('keep')
})
