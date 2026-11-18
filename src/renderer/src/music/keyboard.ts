// The roll and keyboard use the same relative positions, including black keys.
export function keyLayout(low: number, high: number, full: boolean) {
  const start = Math.min(full ? 21 : 36, Math.floor(low / 12) * 12)
  const finish = Math.max(full ? 108 : 96, Math.ceil(high / 12) * 12)
  const keys = []
  let whites = 0
  for (let pitch = start; pitch <= finish; pitch++) {
    const index = [0, 2, 4, 5, 7, 9, 11].indexOf(pitch % 12)
    const black = index === -1
    keys.push({ pitch, index, black, x: whites - (black ? 0.315 : 0), w: black ? 0.63 : 1 })
    if (!black) whites++
  }
  for (const key of keys) {
    key.x /= whites
    key.w /= whites
  }
  return keys
}
export type Layout = ReturnType<typeof keyLayout>
