// Label Decoder parsing (Rev.04 G07). Fibre aliases come from Berra's GET /library response
// ({id, name, synonyms}); nothing here guesses a composition that the label does not state.
const headings = /\b(ana\s+kumas|dis\s+kumas|outer\s+fabric|shell|lining|astar|filling|padding|dolgu|trim|susleme|other|diger)\b\s*:?/gi;
const percentage = /%\s*(\d{1,3}(?:[.,]\d{1,2})?)(?![\d.,])|(?<![\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s*%/g;


function normalize(text) {
  return text.toLowerCase().replaceAll('ı', 'i').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[’']/g, ' ').replace(/[–—]/g, '-');
}

function headingPart(label) {
  if (/shell|kumas|outer/.test(label)) return 'shell';
  if (/lining|astar/.test(label)) return 'lining';
  if (/filling|padding|dolgu/.test(label)) return 'filling';
  return 'other';
}

function fiberLookup(fibers) {
  const aliases = fibers.flatMap(({ id, name, synonyms = [] }) =>
    [id, name, ...synonyms].filter(Boolean).map(alias => ({ id, alias: normalize(alias).trim() })));
  aliases.sort((a, b) => b.alias.length - a.alias.length);
  return value => {
    const words = ' ' + value.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
    const matches = aliases.filter(({ alias }) => words.includes(' ' + alias + ' '));
    const ids = new Set(matches.map(({ id }) => id));
    return ids.size === 1 ? matches[0].id : null;
  };
}

export function parseComposition(text, fibers) {
  const cleaned = normalize(text);
  const sections = { shell: [], lining: [], filling: [], other: [] };
  const resolve = fiberLookup(fibers);
  let part = 'shell';
  for (const [lineIndex, line] of cleaned.split(/\r?\n/).entries()) {
    const chunks = line.split(headings);
    for (let i = 0; i < chunks.length; i++) {
      if (i % 2) {
        part = headingPart(chunks[i]);
        continue;
      }
      const fragment = chunks[i];
      const values = [...fragment.matchAll(percentage)];
      const first = values[0];
      const prefixFormat = first && !first[1] && /[a-z]/.test(fragment.slice(0, first.index));
      let previous = 0;
      for (const [index, match] of values.entries()) {
        const suffix = fragment.slice(match.index + match[0].length, values[index + 1]?.index).trim().replace(/^[\s,:/-]+|[\s,:/-]+$/g, '');
        const prefix = fragment.slice(previous, match.index).trim().replace(/^[\s,:/-]+|[\s,:/-]+$/g, '');
        const label = prefixFormat && !match[1] ? prefix : suffix;
        const pct = Number((match[1] ?? match[2]).replace(',', '.'));
        sections[part].push({ label, fiberId: resolve(label), pct, line: lineIndex });
        previous = match.index + match[0].length;
      }
    }
  }
  return sections;
}

export function validateShell(rows, fibers) {
  const valid = new Set(fibers.map(({ id }) => id));
  const ids = new Set();
  let total = 0;
  for (const { fiberId, pct } of rows) {
    const points = Math.round(pct * 100);
    if (!valid.has(fiberId) || ids.has(fiberId) || !Number.isFinite(pct) || pct <= 0 || pct > 100
      || Math.abs(pct * 100 - points) > 1e-6) throw new RangeError('Confirm each fibre and enter a valid unique percentage.');
    ids.add(fiberId);
    total += points;
  }
  if (total !== 10_000) throw new RangeError('Main fabric percentages must total exactly 100.');
  return rows.map(({ fiberId, pct }) => ({ fiberId, pct }));
}
