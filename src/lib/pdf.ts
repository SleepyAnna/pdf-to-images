import { PDFiumLibrary } from '@hyzyla/pdfium'
import type { PDFiumDocument, PDFiumPage } from '@hyzyla/pdfium'
import pdfiumWasmUrl from '@hyzyla/pdfium/dist/pdfium.wasm?url'

// 使用 PDFium(Chrome 内置 PDF 引擎)的 WASM 版本渲染,
// 渲染结果与浏览器环境完全无关,字体/符号始终与 PDF 源文件一致
let libPromise: Promise<PDFiumLibrary> | null = null

function getLibrary(): Promise<PDFiumLibrary> {
  if (!libPromise) {
    libPromise = PDFiumLibrary.init({ wasmUrl: pdfiumWasmUrl })
  }
  return libPromise
}

export type PdfDoc = PDFiumDocument

export async function loadPdf(file: File): Promise<PDFiumDocument> {
  const lib = await getLibrary()
  const data = new Uint8Array(await file.arrayBuffer())
  return lib.loadDocument(data)
}

export interface RenderOptions {
  scale: number
  format: 'png' | 'jpeg'
  quality?: number
}

async function renderPageToCanvas(page: PDFiumPage, scale: number): Promise<HTMLCanvasElement> {
  const image = await page.render({ scale })
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  // 库默认加了 FPDF_REVERSE_BYTE_ORDER 标志,输出已是 RGBA,复制一份直接用
  const rgba = new Uint8ClampedArray(image.data)
  canvas.getContext('2d')!.putImageData(new ImageData(rgba, image.width, image.height), 0, 0)
  return canvas
}

export async function renderPageToBlob(page: PDFiumPage, opts: RenderOptions): Promise<Blob> {
  const canvas = await renderPageToCanvas(page, opts.scale)
  const mime = opts.format === 'png' ? 'image/png' : 'image/jpeg'
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('图片编码失败'))),
      mime,
      opts.quality,
    )
  })
}

export async function renderThumbnail(page: PDFiumPage, targetWidth = 220): Promise<string> {
  const { originalWidth } = page.getOriginalSize()
  const scale = targetWidth / originalWidth
  const canvas = await renderPageToCanvas(page, scale)
  return canvas.toDataURL('image/png')
}

export function baseName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '') || 'document'
}
