import { useCallback, useEffect, useState } from 'react'
import { api } from '../../services/apiClient.js'

/** Canonical fibre IDs and aliases from Berra's GET /library (the single alias source for OCR parsing). */
export function useLibraryFibers() {
  const [state, setState] = useState({ loading: true, fibers: [], error: null })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    api('/library', { signal: controller.signal })
      .then(library => setState({ loading: false, error: null,
        fibers: library.fibers.map(({ id, name, synonyms }) => ({ id, name, synonyms: synonyms ?? [] })) }))
      .catch(error => { if (!controller.signal.aborted) setState({ loading: false, fibers: [], error }) })
    return () => controller.abort()
  }, [attempt])
  const retry = useCallback(() => { setState(value => ({ ...value, loading: true })); setAttempt(value => value + 1) }, [])
  return { ...state, retry }
}
