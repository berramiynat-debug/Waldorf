// Vision -> Fabric Lab handoff using Cemre's published port (docs/api/material-ui.md):
// navigate('/fabric', {state:{materialHandoff:{kind:'palette'|'label', payload}}}).
// Payloads are version 1 and carry a manual source reference; no image data is included.
import { normalizePalette } from './palette.js';
import { validateShell } from './composition.js';

export function paletteHandoff(colors, sourceRef) {
  const normalized = normalizePalette(colors);
  if (!normalized.length) throw new RangeError('Keep at least one palette color.');
  if (normalized.length > 32) throw new RangeError('Use at most 32 colors.');
  return { kind: 'palette', payload: { version: 1, sourceRef, colors: normalized } };
}

/** Requires a reviewed shell totaling exactly 100% with canonical library fibre IDs. */
export function labelHandoff(shell, fibers, sourceRef, reviewed) {
  if (reviewed !== true) throw new Error('Confirm that you reviewed the label values.');
  const composition = validateShell(shell, fibers);
  return { kind: 'label', payload: { version: 1, reviewed: true, sourceRef, composition } };
}

export function sourceReference(kind, capturedAt = new Date()) {
  return `${kind} captured ${capturedAt.toISOString()}`;
}

/** Applies a pattern kind to an existing workspace fabric draft through the shared setDraft contract. */
export function applyPatternToDraft(fabricDraft, setDraft, patternKind) {
  if (!fabricDraft) throw new Error('Open a Fabric Lab draft first, or transfer the palette instead.');
  const spec = { ...fabricDraft, pattern: { ...fabricDraft.pattern, kind: patternKind } };
  setDraft('fabric', spec);
  return spec;
}
