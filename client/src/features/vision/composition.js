// Label Decoder parsing (Rev.04 G07). Fibre aliases come from Berra's GET /library response
// ({id, name, synonyms}); nothing here guesses a composition that the label does not state.
// The whole heading (with its colon) is captured so split() keeps exact character offsets for spans.
const headings = /\b((?:ana\s+kumas|dis\s+kumas|outer\s+fabric|shell|lining|astar|filling|padding|dolgu|trim|garni|susleme|aksesuar|other|diger)\b\s*:?)/gi;
export const PARTS = Object.freeze(['shell', 'lining', 'filling', 'trim', 'other']);
const percentage = /%\s*(-?\s*\d{1,3}(?:[.,]\d{1,2})?)(?![\da-z]|[.,]\d)|(?<![\da-z.,])(-?\s*\d{1,3}(?:[.,]\d{1,2})?)\s*%/g;


function normalize(text) {
  return text.toLowerCase().replaceAll('ı', 'i').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[’']/g, ' ').replace(/[–—−]/g, '-');
}

function headingPart(label) {
  if (/shell|kumas|outer/.test(label)) return 'shell';
  if (/lining|astar/.test(label)) return 'lining';
  if (/filling|padding|dolgu/.test(label)) return 'filling';
  if (/trim|garni|susleme|aksesuar/.test(label)) return 'trim';
  return 'other';
}

function fiberLookup(fibers) {
  const words = text => text.replace(/[^a-z0-9]+/g, ' ').trim();
  const aliases = fibers.flatMap(({ id, name, synonyms = [] }) =>
    [id, name, ...synonyms].filter(Boolean).map(alias => ({ id, alias: words(normalize(alias)) })));
  return value => {
    const name = words(value);
    const matches = aliases.filter(({ alias }) => name && alias === name);
    const ids = new Set(matches.map(({ id }) => id));
    return ids.size === 1 ? matches[0].id : null;
  };
}

export function parseComposition(text, fibers) {
  // Keep offsets into the original UTF-16 line even when accent folding removes combining marks.
  const sections = Object.fromEntries(PARTS.map(part => [part, []]));
  const resolve = fiberLookup(fibers);
  let part = 'shell';
  for (const [lineIndex, source] of text.split(/\r?\n/).entries()) {
    const line = normalize(source);
    const offsets = [];
    if (line.length !== source.length) {
      for (let i = 0; i < source.length; i++) {
        if (normalize(source[i])) offsets.push(i);
      }
      offsets.push(source.length);
    }
    const chunks = line.split(headings);
    let offset = 0;
    for (let i = 0; i < chunks.length; i++) {
      const base = offset;
      offset += chunks[i].length;
      if (i % 2) {
        part = headingPart(chunks[i]);
        continue;
      }
      const fragment = chunks[i];
      const values = [...fragment.matchAll(percentage)];
      const first = values[0];
      if (!first) continue;
      // Position of the fibre name is independent of the side carrying the percent sign.
      const labelFirst = /[a-z]/.test(fragment.slice(0, first.index));
      const last = values.at(-1);
      const ambiguous = values.length !== fragment.split('%').length - 1 ||
        (labelFirst && /[a-z]/.test(fragment.slice(last.index + last[0].length)));
      let previous = 0;
      for (const [index, match] of values.entries()) {
        const suffix = fragment.slice(match.index + match[0].length, values[index + 1]?.index).trim().replace(/^[\s,:/-]+|[\s,:/-]+$/g, '');
        const prefix = fragment.slice(previous, match.index).trim().replace(/^[\s,:/-]+|[\s,:/-]+$/g, '');
        const label = labelFirst ? prefix : suffix;
        const pct = Number((match[1] ?? match[2]).replace(/\s/g, '').replace(',', '.'));
        const labelAt = label ? fragment.indexOf(label, labelFirst ? previous : match.index) : -1;
        const start = base + Math.min(match.index, labelAt < 0 ? match.index : labelAt);
        const end = base + Math.max(match.index + match[0].length, labelAt < 0 ? 0 : labelAt + label.length);
        const span = [offsets[start] ?? start, offsets[end] ?? end];
        sections[part].push({ label, fiberId: ambiguous ? null : resolve(label), pct, line: lineIndex, span });
        previous = match.index + match[0].length;
      }
    }
  }
  return sections;
}

/**
 * Per-part review summary. status: complete (every row mapped, unique, total exactly 100), partial
 * (rows present but not complete, e.g. 70 + 20) or unknown (no rows). Nothing is normalized or merged.
 */
export function assessComposition(rows) {
  const total = rows.reduce((sum, row) => sum + Math.round(Number(row.pct) * 100), 0) / 100;
  const conflicts = [];
  const seen = new Set();
  for (const row of rows) {
    if (!row.fiberId) conflicts.push({ code: 'UNMAPPED', label: row.label });
    else if (seen.has(row.fiberId)) conflicts.push({ code: 'DUPLICATE_FIBER', fiberId: row.fiberId });
    if (row.fiberId) seen.add(row.fiberId);
    if (!(Number(row.pct) > 0 && Number(row.pct) <= 100)) conflicts.push({ code: 'INVALID_PERCENT', label: row.label });
  }
  if (total > 100) conflicts.push({ code: 'OVER_100', total });
  const status = !rows.length ? 'unknown' : !conflicts.length && total === 100 ? 'complete' : 'partial';
  return { status, total, conflicts };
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
