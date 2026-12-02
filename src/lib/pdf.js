// pdf.js 封装：worker 以同源静态资源加载（public/vendor/pdf.worker.min.mjs），
// 文档/页/文本内容均做缓存，翻页与搜索按需解析，不一次性渲染整本。
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs'
import { VENDOR_BASE } from './utils'

pdfjsLib.GlobalWorkerOptions.workerSrc = `${VENDOR_BASE}pdf.worker.min.mjs`
// 降低 pdf.js 内部冗余日志
try {
  pdfjsLib.GlobalWorkerOptions.verbosity = 0 // Errors only
} catch {
  /* noop */
}

export { pdfjsLib }

export async function openPdfDocument(buffer) {
  const task = pdfjsLib.getDocument({
    data: buffer,
    isEvalSupported: false,
    // 大文件读取进度（对 ArrayBuffer 入参通常一次性回调，进度主要在加载层展示）
    onProgress: (p) => {
      if (p && p.total) {
        // 由调用方通过事件/回调消费；这里仅保留钩子
        openPdfDocument._lastProgress = p
      }
    },
  })
  const doc = await task.promise
  return doc
}

/**
 * 每个 PdfViewer 持有一个 PdfDoc：缓存 getPage 与 getTextContent 的 Promise，
 * 避免重复解析；损坏页的 reject 也会被缓存，重试时可 invalidate。
 */
export class PdfDoc {
  constructor(doc) {
    this.doc = doc
    this.numPages = doc.numPages
    this._pagePromises = new Map()
    this._textPromises = new Map()
  }

  getPage(n) {
    if (!this._pagePromises.has(n)) {
      this._pagePromises.set(n, this.doc.getPage(n))
    }
    return this._pagePromises.get(n)
  }

  getTextContent(n) {
    if (!this._textPromises.has(n)) {
      this._textPromises.set(
        n,
        this.getPage(n).then((page) => page.getTextContent()),
      )
    }
    return this._textPromises.get(n)
  }

  invalidatePage(n) {
    this._pagePromises.delete(n)
    this._textPromises.delete(n)
  }

  async destroy() {
    try {
      await this.doc.destroy()
    } catch {
      /* noop */
    }
  }
}

/** 带进度地读取样例文件（fetch 流）或本地 Blob */
export async function readBlobWithProgress(blobOrUrl, onProgress) {
  if (typeof blobOrUrl === 'string') {
    const res = await fetch(blobOrUrl)
    if (!res.ok) throw new Error(`样例文件加载失败（HTTP ${res.status}）`)
    const total = Number(res.headers.get('content-length')) || 0
    if (!res.body || !total) {
      const buf = await res.arrayBuffer()
      onProgress?.({ loaded: buf.byteLength, total: buf.byteLength })
      return buf
    }
    const reader = res.body.getReader()
    const chunks = []
    let loaded = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      if (value) {
        chunks.push(value)
        loaded += value.length
        onProgress?.({ loaded, total })
      }
    }
    const blob = new Blob(chunks, { type: 'application/pdf' })
    return await blob.arrayBuffer()
  }
  // 本地 Blob（上传文件已在 IndexedDB）
  const buf = await blobOrUrl.arrayBuffer()
  onProgress?.({ loaded: buf.byteLength, total: buf.byteLength })
  return buf
}
