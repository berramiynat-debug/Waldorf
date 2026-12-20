import { useCallback, useEffect, useRef, useState } from 'react'
import { scanImage } from './lib/scan.js'

/** Runs the LOOMTRACE worker with real progress and cancel; the worker is terminated on unmount. */
export function useScan() {
  const controller = useRef(null)
  const [state, setState] = useState({ running: false, progress: 0, error: '', result: null })
  useEffect(() => () => {
    controller.current?.abort()
    controller.current = null
  }, [])

  const run = useCallback(async input => {
    controller.current?.abort()
    const current = new AbortController()
    controller.current = current
    setState({ running: true, progress: 0, error: '', result: null })
    try {
      const result = await scanImage(input, { signal: current.signal,
        onProgress: progress => {
          if (controller.current === current) setState(value => ({ ...value, progress }))
        } })
      if (controller.current !== current || current.signal.aborted) return null
      setState({ running: false, progress: 1, error: '', result })
      return result
    } catch (error) {
      if (controller.current !== current) return null
      const cancelled = current.signal.aborted
      setState({ running: false, progress: 0, error: cancelled ? 'Scan cancelled.' : error.message, result: null })
      return null
    } finally {
      if (controller.current === current) controller.current = null
    }
  }, [])
  const cancel = useCallback(() => controller.current?.abort(new DOMException('Scan cancelled.', 'AbortError')), [])
  const reset = useCallback(() => {
    controller.current?.abort()
    controller.current = null
    setState({ running: false, progress: 0, error: '', result: null })
  }, [])
  return { ...state, run, cancel, reset }
}
