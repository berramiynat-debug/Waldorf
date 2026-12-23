const fields = [['composition', 'a composition'], ['structure', 'a structure'], ['measuredGsm', 'a mass']]
const known = value => Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined
const list = (words, type) => new Intl.ListFormat('en', { type }).format(words)

/** Says once what the records leave out, so the list does not repeat a missing value on every row. */
export function describeGaps(samples, structures) {
  if (!samples.length) return ''
  const counts = fields.map(([key, words]) => ({ key, words, count: samples.filter(sample => known(sample[key])).length }))
  const names = [...new Set(samples.map(sample => structures.find(item => item.id === sample.structure)?.name).filter(Boolean))]
  const sentences = []
  const missing = counts.filter(item => item.count === 0)
  if (missing.length) sentences.push((samples.length === 1 ? 'This record does not report ' : 'None of these records reports ') +
    list(missing.map(item => item.words), 'disjunction') + '.')
  for (const { key, words, count } of counts) {
    if (count === 0) continue
    sentences.push((count === samples.length ? 'All of them report ' : count + ' of ' + samples.length + (count === 1 ? ' reports ' : ' report ')) +
      words + (key === 'structure' && names.length ? ' (' + list(names, 'conjunction').toLowerCase() + ')' : '') + '.')
  }
  return sentences.join(' ')
}
