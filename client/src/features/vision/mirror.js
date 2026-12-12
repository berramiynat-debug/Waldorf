// The Mirror (Rev.04 G06): optional style suggestion through Deniz's /dorota endpoint, only after explicit consent.
// Never infers fibre composition from a photo. Without the AI path the manual mode remains fully usable.
export const PATTERN_KINDS = ['solid', 'stripe', 'plaid', 'floral', 'dot', 'geometric'];
const MAX_IMAGE_CHARS = 2_000_000;

export async function requestMirror({ api, consent, imageBase64, signal }) {
  if (consent !== true) throw new Error('Explicit consent is required before sending an image.');
  if (typeof api !== 'function') throw new Error('Dorota integration is unavailable.');
  if (typeof imageBase64 !== 'string' || imageBase64.length > MAX_IMAGE_CHARS
    || !/^data:image\/(jpeg|png|webp);base64,[a-z\d+/]+={0,2}$/i.test(imageBase64)) {
    throw new TypeError('Invalid or oversized Mirror image.');
  }
  return api('/dorota', {
    method: 'POST',
    signal,
    body: {
      message: 'Use extractStyle to suggest only visible pattern, garment category and style. Do not infer fibre composition.',
      context: { feature: 'mirror' },
      consentImage: true,
      imageBase64: imageBase64.slice(imageBase64.indexOf(',') + 1),
    },
  });
}

const cleanText = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 60
  && !/[\p{Cc}\p{Cf}<>]/u.test(value) ? value.trim() : null;

/**
 * Reads a typed extractStyle proposal from the Dorota response. Accepted shapes (pending Deniz's final DTO):
 * {proposals:[{tool:'extractStyle', args}]}, {proposal:{tool:'extractStyle', args}} or {styleSuggestion: args},
 * where args = {pattern, category, styleTags}. Unknown or composition fields are dropped.
 */
export function readStyleProposal(data) {
  const candidates = [...(Array.isArray(data?.proposals) ? data.proposals : []), data?.proposal]
    .filter(item => item?.tool === 'extractStyle').map(item => item.args ?? item.input);
  const args = candidates[0] ?? data?.styleSuggestion;
  if (!args || typeof args !== 'object') return null;
  const pattern = PATTERN_KINDS.includes(args.pattern) ? args.pattern : null;
  const category = cleanText(args.category);
  const styleTags = Array.isArray(args.styleTags) ? [...new Set(args.styleTags.map(cleanText).filter(Boolean))].slice(0, 8) : [];
  if (!pattern && !category && !styleTags.length) return null;
  return { pattern, category, styleTags };
}

/** Downscales the chosen crop to a bounded JPEG data URL before any consented transfer. */
export function mirrorImage(canvas, maxSide = 768) {
  const ratio = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(canvas.width * ratio));
  out.height = Math.max(1, Math.round(canvas.height * ratio));
  out.getContext('2d').drawImage(canvas, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.85);
}
