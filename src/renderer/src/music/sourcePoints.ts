import type { Note } from './score'

type Point = { n: Note; x: number; y: number }

// homr can place a whole page's centres a little to one side of the ink.
// Look for one small shared offset on a thumbnail. Never search for a
// different neighbouring note per key or alter the stored score coordinates.
export function alignSourcePoints(image: HTMLImageElement, hits: Point[]) {
  const filled = hits.filter(({ n }) =>
    /\b(quarter|eighth|16th|32nd|64th|128th)\b/.test(n.written ?? ''),
  )
  if (filled.length < 24 || !image.src.startsWith('data:image/')) return
  const canvas = document.createElement('canvas')
  const width = 720
  canvas.width = width
  const height = Math.round((width * image.naturalHeight) / image.naturalWidth)
  if (height < 16 || height > 1600) return
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, width, height)
  ctx.drawImage(image, 0, 0, width, height)
  const pixels = ctx.getImageData(0, 0, width, height).data
  const samples = filled
    .map((hit) => ({
      hit,
      x: Math.floor((hit.x * width) / 100),
      y: Math.floor((hit.y * height) / 100),
    }))
    .filter(({ x, y }) => x >= 6 && x < width - 6 && y >= 6 && y < height - 6)
  if (samples.length < 24) return

  function ink(x: number, y: number) {
    let sum = 0
    for (let row = y - 2; row <= y + 2; row++) {
      for (let col = x - 2; col <= x + 2; col++) sum += 255 - pixels[4 * (row * width + col) + 1]
    }
    return sum / (25 * 255)
  }
  // Require a six percentage point improvement in mean ink coverage.
  // Four thumbnail pixels cap the shift regardless of the scan resolution.
  const original = samples.map(({ x, y }) => ink(x, y))
  let best = 0.06 * samples.length,
    dx = 0,
    dy = 0
  for (let y = -4; y <= 4; y++) {
    for (let x = -4; x <= 4; x++) {
      if (x * x + y * y > 16) continue
      let gain = 0
      for (const [i, p] of samples.entries()) gain += ink(p.x + x, p.y + y) - original[i]
      if (gain > best) {
        best = gain
        dx = x
        dy = y
      }
    }
  }
  if (!dx && !dy) return
  // Protect already centred notes, hollow heads and ambiguous local matches.
  samples.forEach(({ hit, x, y }, i) => {
    const target = ink(x + dx, y + dy)
    if (target < 0.55 || target - original[i] < 0.18 || original[i] >= 0.55) return
    hit.x += (dx * 100) / width
    hit.y += (dy * 100) / height
  })
}
