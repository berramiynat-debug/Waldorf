import { execFileSync } from 'node:child_process'

const modules = {
  'feat/cemre-material': [['material'], ['material-ui'], 'cemre'],
  'feat/caglar-forensics-vision': [['forensics', 'vision'], ['forensics', 'vision'], 'caglar'],
  'feat/deniz-scent-ai': [['scent-ai'], ['scent-ai'], 'deniz'],
  'feat/berkan-climate': [['climate'], ['climate'], 'berkan'],
}
const { GITHUB_HEAD_REF: branch, DIFF_BASE_SHA: base } = process.env
const role = modules[branch]
const berra = ['feat/berra-platform', 'feat/berra-release'].includes(branch)
if (base && (role || berra)) {
  const paths = execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', base + '...HEAD'],
    { encoding: 'utf8' }).split('\0').filter(Boolean)
  const owned = Object.values(modules).flatMap(([features]) => features)
  const invalid = paths.filter(path => {
    const feature = /^(?:client\/src\/features|server\/src\/modules)\/([^/]+)\//.exec(path)?.[1]
    if (berra) return owned.includes(feature) || (branch === 'feat/berra-release' &&
      !/^(docs\/|tests\/|scripts\/smoke\/|\.github\/|client\/src\/app\/|server\/src\/config\/|vercel\.json$|render\.yaml$|README\.md$)/.test(path))
    const [features, docs, name] = role
    if (feature) return !features.includes(feature)
    if (name === 'caglar' && ['docs/CAGLAR_COMPLETION_REPORT.md', 'docs/handoffs/CAGLAR.md',
      'docs/traceability/CAGLAR.md'].includes(path)) return false
    return ![...docs.map(doc => 'docs/api/' + doc + '.md'), 'docs/evidence/' + name + '.md',
      'docs/course/' + name + '.md', 'docs/team/requests/' + name + '.md'].includes(path)
  })
  if (invalid.length) throw new Error('Paths outside ' + branch + '\n' + invalid.join('\n'))
}
