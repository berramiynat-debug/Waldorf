import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
// Only these two schemas belong in the entry bundle.
import { FabricSpec } from '@waldorf/contracts/material'
import { FragranceSpec } from '@waldorf/contracts/scent-ai'
import { useAuth } from './AuthProvider.jsx'

const WorkspaceContext = createContext(null)
const schemas = { fabric: FabricSpec, fragrance: FragranceSpec }
const key = (scope, kind) => `waldorf.draft.v2.${scope}.${kind}`

function readDraft(scope, kind) {
  if (scope === 'locked') return null
  try {
    const parsed = schemas[kind].safeParse(JSON.parse(sessionStorage.getItem(key(scope, kind))))
    return parsed.success ? parsed.data : null
  } catch { return null }
}

function storeDraft(scope, kind, draft) {
  if (scope === 'locked') return
  try {
    if (draft === null) sessionStorage.removeItem(key(scope, kind))
    else sessionStorage.setItem(key(scope, kind), JSON.stringify(draft))
  } catch { /* Storage permissions or quota may prevent recovery. */ }
}

export function WorkspaceProvider({ children }) {
  const { user, pending, error } = useAuth()
  const scope = pending || error ? 'locked' : user ? 'user.' + user.id : 'guest'
  const previousScope = useRef(scope)
  const promoteGuest = scope.startsWith('user.') && previousScope.current === 'guest'
  useEffect(() => {
    if (scope === 'locked') return
    const previous = previousScope.current
    if (previous !== scope) {
      for (const kind of Object.keys(schemas)) {
        if (promoteGuest && !readDraft(scope, kind)) storeDraft(scope, kind, readDraft('guest', kind))
        storeDraft(previous, kind, null)
      }
    }
    previousScope.current = scope
  }, [scope, promoteGuest])

  return <ScopedWorkspace key={scope} scope={scope} promoteGuest={promoteGuest}>{children}</ScopedWorkspace>
}

function ScopedWorkspace({ scope, promoteGuest, children }) {
  const [fabricDraft, setFabric] = useState(() => readDraft(scope, 'fabric') ??
    (promoteGuest ? readDraft('guest', 'fabric') : null))
  const [fragranceDraft, setFragrance] = useState(() => readDraft(scope, 'fragrance') ??
    (promoteGuest ? readDraft('guest', 'fragrance') : null))
  const [activeLook, setActiveLook] = useState(null)

  const value = useMemo(() => {
    function setDraft(kind, spec) {
      if (!Object.hasOwn(schemas, kind)) throw new TypeError('Unknown draft kind.')
      const draft = spec === null ? null : schemas[kind].parse(spec)
      storeDraft(scope, kind, draft)
      const update = kind === 'fabric' ? setFabric : setFragrance
      update(draft)
    }
    return { fabricDraft, fragranceDraft, activeLook, setDraft, setActiveLook,
      clearDraft: kind => setDraft(kind, null) }
  }, [scope, fabricDraft, fragranceDraft, activeLook])

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>
}

export function useWorkspace() {
  const context = useContext(WorkspaceContext)
  if (!context) throw new Error('WorkspaceProvider is required.')
  return context
}
