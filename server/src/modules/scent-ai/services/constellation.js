import { z } from 'zod'
import { Name, Slug } from '@waldorf/contracts'
import {
  ATTRIBUTION, activeDatasetVersion, getActiveMetadata, loadPermittedNotes, loadPermittedPerfumes,
} from './catalog.js'

export const GRAPH_ALGORITHM_VERSION = 'scent-constellation-v1'
export const GRAPH_DISCLAIMER = 'Co-occurrence reflects catalog frequency only, not chemical compatibility or causality.'

export const ConstellationQuery = z.strictObject({
  layer: z.enum(['all', 'top', 'heart', 'base']).default('all'),
  family: Name.optional(),
  q: Name.optional(),
  focus: Slug.optional(),
  minSupport: z.coerce.number().int().min(1).max(1000).default(2),
  maxNodes: z.coerce.number().int().min(1).max(80).default(80),
  maxEdges: z.coerce.number().int().min(1).max(250).default(250),
  // Query strings carry text, and z.coerce would read "false" as true.
  normalized: z.union([z.boolean(), z.stringbool()]).default(false),
})
export const constellationQuerySchema = ConstellationQuery

const BOUNDS = Object.freeze({ minX: 40, maxX: 760, minY: 40, maxY: 460 })
const LAYERS = Object.freeze(['top', 'heart', 'base'])

function compareStrings(left, right) {
  const a = String(left ?? '')
  const b = String(right ?? '')
  return a < b ? -1 : a > b ? 1 : 0
}

function isUnknown(value) {
  return value === null || value === undefined
}

function normalizeNotes(notes) {
  const map = new Map()
  const add = (key, value) => {
    if (typeof key !== 'string' || key.length === 0) return
    if (typeof value === 'string') {
      map.set(key, { id: key, name: value, family: null })
      return
    }
    map.set(key, {
      id: key,
      name: typeof value?.name === 'string' && value.name.length > 0 ? value.name : key,
      family: typeof value?.family === 'string' ? value.family : null,
    })
  }
  if (notes instanceof Map) {
    for (const [key, value] of notes) add(typeof value === 'object' && value?.id ? value.id : key, value)
  } else if (notes instanceof Set) {
    for (const value of notes) add(value, value)
  } else if (Array.isArray(notes)) {
    for (const value of notes) {
      if (typeof value === 'string') add(value, value)
      else if (value && typeof value.id === 'string') add(value.id, value)
    }
  } else if (typeof notes === 'string') {
    add(notes, notes)
  }
  return map
}

function noteText(record) {
  return `${record.id} ${record.name}`.toLowerCase()
}

function hashString(value) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function round2(value) {
  const rounded = Math.round((value + Number.EPSILON) * 100) / 100
  return Object.is(rounded, -0) ? 0 : rounded
}

function computePositions(nodeRecords, edges) {
  const ordered = [...nodeRecords].sort((left, right) => compareStrings(left.id, right.id))
  const positions = ordered.map(node => {
    const hash = hashString(node.id)
    const angle = ((hash % 3600) / 3600) * Math.PI * 2
    const radial = 0.35 + (((hash >>> 12) % 1000) / 1000) * 0.55
    const centerPull = 1 / Math.sqrt(1 + node.degree + node.perfumeCount * 0.25)
    return {
      id: node.id,
      x: 400 + Math.cos(angle) * 360 * radial * centerPull,
      y: 250 + Math.sin(angle) * 210 * radial * centerPull,
    }
  })
  const indexById = new Map(ordered.map((node, index) => [node.id, index]))
  const edgeIndexes = edges.map(edge => [indexById.get(edge.source), indexById.get(edge.target)])
    .filter(([source, target]) => source !== undefined && target !== undefined)
  const iterations = positions.length > 1 && edges.length > 0 ? 36 : positions.length > 1 ? 18 : 0
  const minDistance = 72

  for (let iteration = 0; iteration < iterations; iteration += 1) {
    const forces = positions.map(() => ({ x: 0, y: 0 }))
    for (let left = 0; left < positions.length; left += 1) {
      for (let right = left + 1; right < positions.length; right += 1) {
        let dx = positions[right].x - positions[left].x
        let dy = positions[right].y - positions[left].y
        let distanceSq = dx * dx + dy * dy
        if (distanceSq < 0.0001) {
          dx = 0.01 * (left + 1)
          dy = 0.01 * (right + 1)
          distanceSq = dx * dx + dy * dy
        }
        const distance = Math.sqrt(distanceSq)
        if (distance < minDistance) {
          const force = ((minDistance - distance) / minDistance) * 12
          const fx = (dx / distance) * force
          const fy = (dy / distance) * force
          forces[left].x -= fx
          forces[left].y -= fy
          forces[right].x += fx
          forces[right].y += fy
        }
      }
    }
    for (const [source, target] of edgeIndexes) {
      let dx = positions[target].x - positions[source].x
      let dy = positions[target].y - positions[source].y
      const distanceSq = dx * dx + dy * dy
      const distance = Math.sqrt(distanceSq)
      if (distance < 0.0001) continue
      const force = (distance - 120) * 0.025
      const fx = (dx / distance) * force
      const fy = (dy / distance) * force
      forces[source].x += fx
      forces[source].y += fy
      forces[target].x -= fx
      forces[target].y -= fy
    }
    for (let index = 0; index < positions.length; index += 1) {
      positions[index].x = clamp(positions[index].x + forces[index].x * 0.5, BOUNDS.minX, BOUNDS.maxX)
      positions[index].y = clamp(positions[index].y + forces[index].y * 0.5, BOUNDS.minY, BOUNDS.maxY)
    }
  }

  const byId = new Map()
  for (const position of positions) {
    byId.set(position.id, {
      x: round2(clamp(position.x, BOUNDS.minX, BOUNDS.maxX)),
      y: round2(clamp(position.y, BOUNDS.minY, BOUNDS.maxY)),
    })
  }
  return byId
}

export function buildConstellation(perfumes = [], notes = [], options = {}) {
  const queryInput = { ...(options ?? {}) }
  const datasetVersion = typeof queryInput.datasetVersion === 'string' ? queryInput.datasetVersion : null
  delete queryInput.datasetVersion
  const query = ConstellationQuery.parse(queryInput)
  const perfumeList = Array.isArray(perfumes) ? perfumes : []
  const noteMap = normalizeNotes(notes)

  if (noteMap.size === 0) {
    for (const perfume of perfumeList) {
      for (const layer of LAYERS) {
        if (!Array.isArray(perfume?.[layer])) continue
        for (const noteId of perfume[layer]) {
          if (typeof noteId === 'string' && !noteMap.has(noteId)) {
            noteMap.set(noteId, { id: noteId, name: noteId, family: null })
          }
        }
      }
    }
  }

  const allowedIds = new Set(noteMap.keys())
  if (query.family !== undefined) {
    for (const id of [...allowedIds]) {
      if (noteMap.get(id).family !== query.family) allowedIds.delete(id)
    }
  }
  if (query.q !== undefined) {
    const needle = query.q.toLowerCase()
    for (const id of [...allowedIds]) {
      if (!noteText(noteMap.get(id)).includes(needle)) allowedIds.delete(id)
    }
  }

  const pairCounts = new Map()
  const noteCounts = new Map()
  let sampleSize = 0
  let unknownLayerCount = 0

  for (const perfume of perfumeList) {
    let layerNotes
    if (query.layer === 'all') {
      if (isUnknown(perfume?.top) && isUnknown(perfume?.heart) && isUnknown(perfume?.base)) continue
      const unique = new Set()
      for (const layer of LAYERS) {
        const values = perfume?.[layer]
        if (!Array.isArray(values)) continue
        for (const noteId of values) if (typeof noteId === 'string') unique.add(noteId)
      }
      layerNotes = [...unique]
      sampleSize += 1
    } else {
      const values = perfume?.[query.layer]
      if (isUnknown(values)) {
        unknownLayerCount += 1
        continue
      }
      sampleSize += 1
      layerNotes = Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string'))] : []
    }

    const usable = layerNotes.filter(noteId => noteMap.has(noteId)).sort(compareStrings)
    for (const noteId of usable) noteCounts.set(noteId, (noteCounts.get(noteId) ?? 0) + 1)
    for (let left = 0; left < usable.length; left += 1) {
      for (let right = left + 1; right < usable.length; right += 1) {
        const source = usable[left] < usable[right] ? usable[left] : usable[right]
        const target = usable[left] < usable[right] ? usable[right] : usable[left]
        const key = `${source}\u0000${target}`
        pairCounts.set(key, (pairCounts.get(key) ?? 0) + 1)
      }
    }
  }

  let edges = []
  for (const [key, count] of pairCounts) {
    if (count < query.minSupport) continue
    const separator = key.indexOf('\u0000')
    const source = key.slice(0, separator)
    const target = key.slice(separator + 1)
    if (!allowedIds.has(source) || !allowedIds.has(target)) continue
    const sourceCount = noteCounts.get(source) ?? 0
    const targetCount = noteCounts.get(target) ?? 0
    const union = sourceCount + targetCount - count
    const jaccard = union > 0 ? count / union : 0
    edges.push({
      source,
      target,
      count,
      ...(query.normalized ? { jaccard } : {}),
    })
  }

  const compareEdges = (left, right) => {
    if (query.normalized) {
      const diff = right.jaccard - left.jaccard
      if (diff !== 0) return diff
    } else {
      const diff = right.count - left.count
      if (diff !== 0) return diff
    }
    return compareStrings(left.source, right.source) || compareStrings(left.target, right.target)
  }
  edges.sort(compareEdges)

  let focusNodeId = null
  if (query.focus !== undefined) {
    focusNodeId = query.focus
    const neighborhood = new Set([focusNodeId])
    for (const edge of edges) {
      if (edge.source === focusNodeId) neighborhood.add(edge.target)
      else if (edge.target === focusNodeId) neighborhood.add(edge.source)
    }
    edges = edges.filter(edge => neighborhood.has(edge.source) && neighborhood.has(edge.target))
  }

  const degreeMap = new Map()
  for (const edge of edges) {
    degreeMap.set(edge.source, (degreeMap.get(edge.source) ?? 0) + 1)
    degreeMap.set(edge.target, (degreeMap.get(edge.target) ?? 0) + 1)
  }

  const candidateIds = new Set()
  for (const edge of edges) {
    candidateIds.add(edge.source)
    candidateIds.add(edge.target)
  }
  if (focusNodeId !== null && noteMap.has(focusNodeId) &&
      (allowedIds.has(focusNodeId) || (query.family === undefined && query.q === undefined))) {
    candidateIds.add(focusNodeId)
  }
  if (query.q !== undefined) {
    for (const id of allowedIds) candidateIds.add(id)
  }

  const nodeOrder = [...candidateIds].sort((left, right) => (
    (degreeMap.get(right) ?? 0) - (degreeMap.get(left) ?? 0) ||
    (noteCounts.get(right) ?? 0) - (noteCounts.get(left) ?? 0) ||
    compareStrings(left, right)
  ))
  const retainedIds = nodeOrder.slice(0, query.maxNodes)
  const retainedSet = new Set(retainedIds)
  let truncated = nodeOrder.length > retainedIds.length

  let retainedEdges = edges.filter(edge => retainedSet.has(edge.source) && retainedSet.has(edge.target))
  if (retainedEdges.length > query.maxEdges) {
    truncated = true
    retainedEdges = retainedEdges.slice(0, query.maxEdges)
  }

  const finalDegree = new Map(retainedIds.map(id => [id, 0]))
  for (const edge of retainedEdges) {
    finalDegree.set(edge.source, (finalDegree.get(edge.source) ?? 0) + 1)
    finalDegree.set(edge.target, (finalDegree.get(edge.target) ?? 0) + 1)
  }

  const sortedNodeIds = [...retainedIds].sort((left, right) => (
    (finalDegree.get(right) ?? 0) - (finalDegree.get(left) ?? 0) ||
    (noteCounts.get(right) ?? 0) - (noteCounts.get(left) ?? 0) ||
    compareStrings(left, right)
  ))
  const nodeRecords = sortedNodeIds.map(id => {
    const note = noteMap.get(id) ?? { id, name: id, family: null }
    return {
      id,
      name: note.name,
      family: note.family,
      perfumeCount: noteCounts.get(id) ?? 0,
      degree: finalDegree.get(id) ?? 0,
    }
  })
  const positions = computePositions(nodeRecords, retainedEdges)
  const nodes = nodeRecords.map(node => ({
    ...node,
    x: positions.get(node.id)?.x ?? BOUNDS.minX,
    y: positions.get(node.id)?.y ?? BOUNDS.minY,
  }))

  return {
    nodes,
    edges: retainedEdges,
    meta: {
      algorithmVersion: GRAPH_ALGORITHM_VERSION,
      datasetVersion,
      sampleSize,
      unknownLayerCount,
      layer: query.layer,
      minSupport: query.minSupport,
      maxNodes: query.maxNodes,
      maxEdges: query.maxEdges,
      truncated,
      attribution: ATTRIBUTION,
      disclaimer: GRAPH_DISCLAIMER,
    },
  }
}

export async function getNoteRelations(query = {}, ctx) {
  const parsed = ConstellationQuery.parse(query ?? {})
  const [active, perfumes, notes] = await Promise.all([
    getActiveMetadata(),
    loadPermittedPerfumes(ctx),
    loadPermittedNotes(ctx),
  ])
  return buildConstellation(perfumes, notes, {
    ...parsed,
    datasetVersion: activeDatasetVersion(active),
  })
}
