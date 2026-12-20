// Local OCR with Tesseract.js (Apache-2.0). Worker and core are bundled from node_modules; Turkish and English
// traineddata are served from VITE_TESSDATA_URL (default /tessdata). Images never leave the browser.
import workerPath from 'tesseract.js/dist/worker.min.js?url'
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'

export const TESSDATA_URL = (import.meta.env.VITE_TESSDATA_URL || '/tessdata').replace(/\/$/, '')

/** Recognizes a prepared label crop; returns full text, mean confidence and per-line confidence. */
export async function recognizeLabel(canvas, { onProgress, signal, createWorker } = {}) {
  const create = createWorker ?? (await import('tesseract.js')).createWorker
  if (signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError')
  let worker
  try {
    worker = await create(['tur', 'eng'], 1, {
      workerPath, corePath, langPath: TESSDATA_URL, cacheMethod: 'none', workerBlobURL: false,
      logger: ({ progress, status }) => { if (!signal?.aborted) onProgress?.({ progress, status }) },
    })
  } catch (error) {
    throw new Error('Local OCR could not start. The Turkish/English language files may be missing at ' + TESSDATA_URL +
      '. You can type the label text instead. (' + (error?.message ?? error) + ')')
  }
  // Terminating Tesseract alone may leave recognize() pending. Reject our wait too.
  let abort
  try {
    if (signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError')
    const cancelled = new Promise((_, reject) => {
      abort = () => reject(new DOMException('OCR cancelled.', 'AbortError'))
      signal?.addEventListener('abort', abort, { once: true })
    })
    const { data } = await Promise.race([worker.recognize(canvas, {}, { text: true, blocks: true }), cancelled])
    if (signal?.aborted) throw new DOMException('OCR cancelled.', 'AbortError')
    const lines = (data.blocks ?? []).flatMap(block => block.paragraphs ?? []).flatMap(paragraph => paragraph.lines ?? [])
      .map(line => ({ text: line.text.trim(), confidence: line.confidence }))
    return { text: data.text, confidence: data.confidence, lines }
  } finally {
    if (abort) signal?.removeEventListener('abort', abort)
    await worker.terminate().catch(() => {})
  }
}
