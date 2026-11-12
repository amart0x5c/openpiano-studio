// Regenerate the Windows icon from the actual sidebar mark after a UI build.
import { _electron as electron } from 'playwright-core'
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'

const app = await electron.launch({
  executablePath: resolve('node_modules/electron/dist/electron.exe'),
  args: ['.', '--studio-smoke'],
})
try {
  const page = await app.firstWindow()
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
  const pngs = await page.locator('nav .mark').evaluate(async (mark, sizes) => {
    const svg = mark.cloneNode(true)
    svg.setAttribute('color', getComputedStyle(mark).color)
    svg.setAttribute('width', '512')
    svg.setAttribute('height', '512')
    const image = new Image()
    image.src =
      'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(new XMLSerializer().serializeToString(svg))
    await image.decode()
    return sizes.map((size) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0, size, size)
      return canvas.toDataURL().split(',')[1]
    })
  }, sizes)
  const frames = pngs.map((png) => Buffer.from(png, 'base64'))
  const directory = Buffer.alloc(6 + 16 * frames.length)
  directory.writeUInt16LE(1, 2)
  directory.writeUInt16LE(frames.length, 4)
  let offset = directory.length
  frames.forEach((frame, i) => {
    const entry = 6 + 16 * i
    directory[entry] = directory[entry + 1] = sizes[i] % 256
    directory.writeUInt16LE(1, entry + 4)
    directory.writeUInt16LE(32, entry + 6)
    directory.writeUInt32LE(frame.length, entry + 8)
    directory.writeUInt32LE(offset, entry + 12)
    offset += frame.length
  })
  writeFileSync('src/main/studio.ico', Buffer.concat([directory, ...frames]))
} finally {
  await app.close()
}
