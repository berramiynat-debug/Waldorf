const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const title = id => id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' ')
const layers = ['top', 'heart', 'base']

function fabricChanges(before, after) {
  const changes = []
  const old = new Map(before.composition.map(row => [row.fiberId, row.pct]))
  for (const { fiberId, pct } of after.composition) {
    if (!old.has(fiberId)) changes.push(title(fiberId) + ' added at ' + pct + '%')
    else if (old.get(fiberId) !== pct) changes.push(title(fiberId) + (pct > old.get(fiberId) ? ' raised to ' : ' lowered to ') + pct + '%')
  }
  for (const id of old.keys()) if (!after.composition.some(row => row.fiberId === id)) changes.push(title(id) + ' removed')
  if (before.structure !== after.structure) changes.push('Structure changed to ' + after.structure)
  const [from, to] = [before.pattern, after.pattern]
  if (from.kind !== to.kind) changes.push('Pattern changed to ' + to.kind)
  if (!same(from.colors, to.colors)) changes.push('Pattern colors changed')
  if (from.scale !== to.scale) changes.push('Pattern scale set to ' + to.scale)
  if (from.angleDeg !== to.angleDeg) changes.push('Pattern angle set to ' + to.angleDeg + '°')
  if (from.repeat !== to.repeat) changes.push('Pattern repeat set to ' + to.repeat)
  if (!same(before.weave, after.weave)) changes.push('Weave edited')
  if (before.targetGsm !== after.targetGsm) changes.push(after.targetGsm === null ? 'Mass target removed' : 'Mass target set to ' + after.targetGsm + ' g/m²')
  if (before.use !== after.use) changes.push(after.use === null ? 'Intended use removed' : 'Intended use changed')
  if (before.modelId !== after.modelId) changes.push('Mannequin changed to ' + after.modelId)
  if (!same(before.catalogOrigin, after.catalogOrigin)) changes.push('Catalog origin changed')
  return changes
}

function fragranceChanges(before, after) {
  const changes = []
  for (const layer of layers) {
    const old = new Map(before[layer].map(note => [note.noteId, note.intensity]))
    for (const { noteId, intensity } of after[layer]) {
      if (!old.has(noteId)) changes.push(title(noteId) + ' added to ' + layer)
      else if (old.get(noteId) !== intensity) changes.push(title(noteId) + ' set to ' + intensity + ' of 5 in ' + layer)
    }
    for (const id of old.keys()) if (!after[layer].some(note => note.noteId === id)) changes.push(title(id) + ' removed from ' + layer)
    const kept = notes => notes.map(note => note.noteId)
    if (kept(before[layer]).length === kept(after[layer]).length && !same(kept(before[layer]), kept(after[layer])) &&
      same(kept(before[layer]).toSorted(), kept(after[layer]).toSorted())) changes.push(title(layer) + ' notes reordered')
  }
  if (before.bottleStyle !== after.bottleStyle) changes.push('Bottle changed to ' + after.bottleStyle)
  return changes
}

/** What changed between two consecutive snapshots. An empty list means the recorded fields are equal. */
export function describeRevision(before, after) {
  const changes = []
  if (before.name !== after.name) changes.push('Renamed to ' + after.name)
  changes.push(...(after.kind === 'fabric' ? fabricChanges : fragranceChanges)(before.spec, after.spec))
  if (before.favorite !== after.favorite) changes.push(after.favorite ? 'Added to favorites' : 'Removed from favorites')
  if (!same(before.spec.sources, after.spec.sources)) changes.push('Sources changed')
  if (!same(before.references ?? [], after.references ?? [])) changes.push('Passport references changed')
  return changes
}

/** Revisions newest first, each with a line made from the snapshot before it, or none when nothing differs. */
export function revisionLines(revisions) {
  const ordered = revisions.toSorted((a, b) => b.version - a.version)
  return ordered.map((revision, i) => {
    const before = ordered[i + 1]
    if (!before) return { revision, line: revision.version === 1 ? 'First save' : '' }
    const [first, ...rest] = describeRevision(before.snapshot, revision.snapshot)
    return { revision, line: first ? first + (rest.length ? ' and ' + rest.length + ' more' : '') : '' }
  })
}
