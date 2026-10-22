import { strFromU8, unzipSync } from 'fflate'
import { readXML } from '../music/score'
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

export type Sheet = { key: string; name: string; image?: string; xml?: string }
export const extensions = '.pdf,.jpg,.jpeg,.webp,.png,.musicxml,.xml,.mxl'
export const isScore = (name: string) => /\.(musicxml|mxl|xml)$/i.test(name)

function readMXL(bytes: Uint8Array) {
  let size = 0
  const files = unzipSync(bytes, {
    filter: (file) => {
      if (!/\.(xml|musicxml)$/i.test(file.name)) return false
      size += file.originalSize
      if (size > 25_000_000) throw Error('Large archive')
      return true
    },
  })
  const container = files['META-INF/container.xml']
  const main =
    container &&
    new DOMParser()
      .parseFromString(strFromU8(container), 'application/xml')
      .querySelector('rootfile')
      ?.getAttribute('full-path')
  const name = main || Object.keys(files).find((n) => !n.startsWith('META-INF/'))
  if (!name || !files[name]) throw Error('Missing score')
  return strFromU8(files[name])
}

function canvas(width: number, height: number) {
  const c = document.createElement('canvas')
  c.width = Math.round(width)
  c.height = Math.round(height)
  const ctx = c.getContext('2d', { alpha: false })!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, c.width, c.height)
  return ctx
}

export async function rotate(image: string) {
  const img = new Image()
  img.src = image
  await img.decode()
  const ctx = canvas(img.height, img.width)
  ctx.translate(img.height, 0)
  ctx.rotate(Math.PI / 2)
  ctx.drawImage(img, 0, 0)
  return ctx.canvas.toDataURL()
}

export async function prepare(files: File[], signal: AbortSignal) {
  const sheets: Sheet[] = []
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  let bytes = 0
  function add(name: string, image?: string, xml?: string) {
    signal.throwIfAborted()
    bytes += image?.length || xml?.length || 0
    if (bytes > 120_000_000 || sheets.length >= 50) throw Error('limit')
    sheets.push({ key: crypto.randomUUID(), name, image, xml })
  }
  for (const file of files) {
    signal.throwIfAborted()
    if (file.size > 75_000_000) throw Error('limit')
    if (isScore(file.name)) {
      if (files.length > 1) throw Error('mixed')
      const xml = /\.mxl$/i.test(file.name)
        ? readMXL(new Uint8Array(await file.arrayBuffer()))
        : await file.text()
      readXML(xml)
      add(file.name, undefined, xml)
    } else if (/\.pdf$/i.test(file.name)) {
      const pdf = await import('pdfjs-dist')
      pdf.GlobalWorkerOptions.workerSrc = worker
      const task = pdf.getDocument({
        data: new Uint8Array(await file.arrayBuffer()),
        useSystemFonts: true,
        isEvalSupported: false,
      } as Parameters<typeof pdf.getDocument>[0])
      try {
        const doc = await task.promise
        if (doc.numPages > 50) throw Error('limit')
        for (let i = 1; i <= doc.numPages; i++) {
          signal.throwIfAborted()
          const page = await doc.getPage(i)
          const dims = page.getViewport({ scale: 1 })
          const viewport = page.getViewport({
            scale: Math.min(300 / 72, 3600 / Math.max(dims.width, dims.height)),
          })
          const ctx = canvas(viewport.width, viewport.height)
          await page.render({ canvas: ctx.canvas, viewport }).promise
          add(file.name + ' · ' + i, ctx.canvas.toDataURL())
          page.cleanup()
        }
      } finally {
        await task.destroy()
      }
    } else {
      if (!/\.(png|jpg|jpeg|webp)$/i.test(file.name)) throw Error('invalid')
      const img = await createImageBitmap(file)
      const ratio = Math.min(1, 3600 / Math.max(img.width, img.height))
      const ctx = canvas(img.width * ratio, img.height * ratio)
      ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height)
      img.close()
      add(file.name, ctx.canvas.toDataURL())
    }
  }
  return sheets
}
