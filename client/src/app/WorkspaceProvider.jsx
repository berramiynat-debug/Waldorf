import { createContext, useContext, useMemo, useState } from 'react'
import { FabricSpec, FragranceSpec } from '@waldorf/contracts'

const WorkspaceContext = createContext(null)
const schemas = { fabric: FabricSpec, fragrance: FragranceSpec }
const key = kind => 'waldorf.draft.v1.' + kind

function readDraft(kind) {
  try {
    const parsed = schemas[kind].safeParse(JSON.parse(localStorage.getItem(key(kind))))
    return parsed.success ? parsed.data : null
  } catch { return null }
}

export function WorkspaceProvider({ children }) {
  const [fabricDraft, setFabric] = useState(() => readDraft('fabric'))
  const [fragranceDraft, setFragrance] = useState(() => readDraft('fragrance'))
  const [activeLook, setActiveLook] = useState(null)

  const value = useMemo(() => {
    function setDraft(kind, spec) {
      if (!Object.hasOwn(schemas, kind)) throw new TypeError('Unknown draft kind.')
      const draft = spec === null ? null : schemas[kind].parse(spec)
      try {
        if (draft === null) localStorage.removeItem(key(kind))
        else localStorage.setItem(key(kind), JSON.stringify(draft))
      } catch { /* Storage permissions or quota may prevent recovery. */ }
      const update = kind === 'fabric' ? setFabric : setFragrance
      update(draft)
    }
    return { fabricDraft, fragranceDraft, activeLook, setDraft, setActiveLook,
      clearDraft: kind => setDraft(kind, null) }
  }, [fabricDraft, fragranceDraft, activeLook])

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext)
  if (!context) throw new Error('WorkspaceProvider is required.')
  return context
}
