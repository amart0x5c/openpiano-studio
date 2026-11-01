import init from 'verovio/wasm'
import { VerovioToolkit } from 'verovio/esm'

const ready = init()
self.onmessage = async ({ data }: MessageEvent<{ xml: string; demo: boolean; index: number }>) => {
  try {
    const toolkit = new VerovioToolkit(await ready)
    try {
      toolkit.setOptions({
        pageWidth: 2180,
        pageHeight: 60000,
        scale: 50,
        breaks: data.demo ? 'encoded' : 'auto',
        header: 'none',
        footer: 'none',
        svgViewBox: true,
        adjustPageHeight: true,
        pageMarginLeft: 25,
        pageMarginRight: 25,
        pageMarginTop: 52,
        pageMarginBottom: 46,
        spacingSystem: 16,
        spacingStaff: 10,
      })
      if (!toolkit.loadData(data.xml)) throw Error('Cannot engrave')
      const pages = Array.from({ length: toolkit.getPageCount() }, (_, i) =>
        toolkit.renderToSVG(i + 1),
      )
      self.postMessage({ index: data.index, pages, mei: toolkit.getMEI() })
    } finally {
      toolkit.destroy()
    }
  } catch {
    self.postMessage({ index: data.index, error: true })
  }
}
