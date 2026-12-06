export async function findPage(Model, query, { page, limit }, sort = { createdAt: -1, _id: 1 }) {
  const [items, total] = await Promise.all([
    Model.find(query).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Model.countDocuments(query),
  ])
  return { items, meta: { page, limit, total } }
}

export function literalSearch(value) {
  return new RegExp(value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu')
}
