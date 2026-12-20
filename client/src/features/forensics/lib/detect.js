// LOOMTRACE rule-based pixel analysis (Rev.04 K01). Runs inside a Web Worker; no LLM, no whole-roll classification.
// Features: Y = luminance (Rec.709), T = local 3x3 standard deviation (texture), G = central-difference gradient.
// Each feature is compared with the sound reference region using a robust z = |f - median| / max(1.4826*MAD, epsilon).
// Photo mode uses two-sided brightness and optional colour contrast instead of individual edge responses.
// Texture remains a check on the selected reference. The original mode also uses gradient and texture for detection.
// Optional capture aids:
//  - flattenRadius r: Y becomes Y minus its local mean over a (2r+1)² window (integral image), removing slow shading and
//    fold illumination before comparison with the reference (the spec's local-window variant).
//  - chroma: adds two opponent colour channels A = R - G and B = (R + G) / 2 - B, so colour stains on pale fabric count
//    even when their luminance contrast is below fold shading.
export const MAX_PIXELS = 1_048_576;
// Epsilon floors per feature (Y, T, G) in 8-bit luminance units keep perfectly flat references from dividing by ~0.
export const EPSILON = [1, 0.6, 1, 1.5, 1.5];
export const MAX_FLATTEN_RADIUS = 128;
// A reference whose texture and luminance spread are both below this is likely a ruler, label or background.
const FLAT_REFERENCE_MAD = 0.05;

function histogramMedian(values) {
  values.sort();
  const middle = values.length >> 1;
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function featureBaseline(channel, reference, width) {
  const samples = new Float32Array(reference.w * reference.h);
  for (let row = 0; row < reference.h; row++) {
    const start = (reference.y + row) * width + reference.x;
    samples.set(channel.subarray(start, start + reference.w), row * reference.w);
  }
  const median = histogramMedian(samples);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.abs(samples[i] - median);
  return [median, histogramMedian(samples) * 1.4826];
}

function localMeanRemoved(channel, width, height, radius) {
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y++) {
    let row = 0;
    for (let x = 0; x < width; x++) {
      row += channel[y * width + x];
      integral[(y + 1) * (width + 1) + x + 1] = integral[y * (width + 1) + x + 1] + row;
    }
  }
  const out = new Float32Array(channel.length);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height, y + radius + 1);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width, x + radius + 1);
      const sum = integral[y1 * (width + 1) + x1] - integral[y0 * (width + 1) + x1]
        - integral[y1 * (width + 1) + x0] + integral[y0 * (width + 1) + x0];
      out[y * width + x] = channel[y * width + x] - sum / ((y1 - y0) * (x1 - x0));
    }
  }
  return out;
}

function chromaFeatures(rgba, count) {
  const a = new Float32Array(count);
  const b = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const offset = i * 4;
    a[i] = rgba[offset] - rgba[offset + 1];
    b[i] = (rgba[offset] + rgba[offset + 1]) / 2 - rgba[offset + 2];
  }
  return [a, b];
}

function readFeatures(rgba, width, height, photoMode) {
  const count = width * height;
  const luminance = new Float32Array(count);
  const texture = new Float32Array(count);
  const gradient = photoMode ? null : new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const offset = i * 4;
    luminance[i] = 0.2126 * rgba[offset] + 0.7152 * rgba[offset + 1] + 0.0722 * rgba[offset + 2];
  }
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      let sum = 0;
      let squares = 0;
      // Fixed 3 × 3 kernel keeps processing bounded per pixel.
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const value = luminance[i + dy * width + dx];
          sum += value;
          squares += value * value;
        }
      }
      texture[i] = Math.sqrt(Math.max(0, squares / 9 - (sum / 9) ** 2));
      if (gradient) gradient[i] = Math.hypot(luminance[i + 1] - luminance[i - 1], luminance[i + width] - luminance[i - width]);
    }
  }
  return gradient ? [luminance, texture, gradient] : [luminance, texture];
}

function morph(src, width, roi, dilate) {
  const out = new Uint8Array(src.length);
  for (let y = roi.y; y < roi.y + roi.h; y++) {
    for (let x = roi.x; x < roi.x + roi.w; x++) {
      const i = y * width + x;
      const up = y === roi.y ? 0 : src[i - width];
      const left = x === roi.x ? 0 : src[i - 1];
      const right = x + 1 === roi.x + roi.w ? 0 : src[i + 1];
      const down = y + 1 === roi.y + roi.h ? 0 : src[i + width];
      out[i] = dilate ? src[i] | up | left | right | down : src[i] & up & left & right & down;
    }
  }
  return out;
}

const HOLE_HINT_Z = 12;

function findRegions(mask, response, width, roi, minArea, scaleX, scaleY, seedThreshold = 0) {
  const visited = new Uint8Array(mask.length);
  const queue = new Uint32Array(roi.w * roi.h);
  const regions = [];
  const support = Math.min(200, roi.w * roi.h / 1200);
  for (let y = roi.y; y < roi.y + roi.h; y++) {
    for (let x = roi.x; x < roi.x + roi.w; x++) {
      const index = y * width + x;
      if (!mask[index] || visited[index]) continue;
      let tail = 1;
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let sumX = 0;
      let sumY = 0;
      let squareX = 0;
      let squareY = 0;
      let cross = 0;
      let deviation = 0;
      let energy = 0;
      queue[0] = index;
      visited[index] = 1;
      for (let head = 0; head < tail; head++) {
        const pixel = queue[head];
        const px = pixel % width;
        const py = Math.floor(pixel / width);
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
        minY = Math.min(minY, py);
        maxY = Math.max(maxY, py);
        sumX += px;
        sumY += py;
        squareX += px * px;
        squareY += py * py;
        cross += px * py;
        deviation = Math.max(deviation, response[pixel]);
        if (seedThreshold) energy += response[pixel] ** 2;
        for (let ny = Math.max(roi.y, py - 1); ny <= Math.min(roi.y + roi.h - 1, py + 1); ny++) {
          for (let nx = Math.max(roi.x, px - 1); nx <= Math.min(roi.x + roi.w - 1, px + 1); nx++) {
            const neighbour = ny * width + nx;
            if (!mask[neighbour] || visited[neighbour]) continue;
            visited[neighbour] = 1;
            queue[tail++] = neighbour;
          }
        }
      }
      // Photo mode keeps a region only if its summed squared z reaches
      // seed² × max(support, area), i.e. an RMS z of seed (2 × threshold) once
      // the region is larger than support, or if its peak reaches 3 × seed.
      // This removes small isolated peaks, but also broad regions whose
      // contrast stays below seed, such as faint wide stains. Support is capped
      // at 200 px so a compact, high-contrast hole can survive on a large preview.
      if (seedThreshold && energy < seedThreshold ** 2 * Math.max(support, tail) && deviation < seedThreshold * 3) {
        for (let k = 0; k < tail; k++) mask[queue[k]] = 0;
        continue;
      }
      if (tail < minArea) continue;
      const boxPx = { x: minX * scaleX, y: minY * scaleY, w: (maxX + 1 - minX) * scaleX, h: (maxY + 1 - minY) * scaleY };
      const meanX = sumX / tail;
      const meanY = sumY / tail;
      const covariance = (cross / tail - meanX * meanY) * scaleX * scaleY;
      const varX = (squareX / tail - meanX ** 2) * scaleX ** 2;
      const varY = (squareY / tail - meanY ** 2) * scaleY ** 2;
      regions.push({
        id: 'candidate-' + index, boxPx, areaPx: Math.max(1, Math.round(tail * scaleX * scaleY)),
        centroidPx: { x: (meanX + 0.5) * scaleX, y: (meanY + 0.5) * scaleY },
        maxLengthPx: Math.max(boxPx.w, boxPx.h),
        orientationDeg: Math.atan2(2 * covariance, varX - varY) * 90 / Math.PI,
        // Heuristic hints only; the operator selects the final type.
        typeHint: Math.max(boxPx.w, boxPx.h) >= 4 * Math.min(boxPx.w, boxPx.h) ? 'yarn-anomaly'
          : deviation >= HOLE_HINT_Z ? 'hole' : 'stain',
        deviation: Math.round(deviation * 100) / 100,
      });
    }
  }
  return regions;
}

function validateRegion(rect, width, height) {
  if (!rect || ![rect.x, rect.y, rect.w, rect.h].every(Number.isInteger)
    || rect.x < 1 || rect.y < 1 || rect.w < 3 || rect.h < 3
    || rect.x + rect.w >= width || rect.y + rect.h >= height) {
    throw new RangeError('Select a region of at least 3 × 3 pixels inside the image border.');
  }
}

// A ridge or spot differs in the same direction from BOTH sides. A single
// step or a smooth illumination ramp has no such two-sided contrast.
function ridge(a, b) {
  return a * b > 0 ? Math.min(Math.abs(a), Math.abs(b)) : 0;
}

function photoResponse(channel, input, radius, heat, floor, smooth, response) {
  const { width, height, roi, reference } = input;
  // A 3 × 3 average suppresses individual weave pixels without subsampling thin threads.
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      smooth[i] = (channel[i - width - 1] + channel[i - width] + channel[i - width + 1]
        + channel[i - 1] + channel[i] + channel[i + 1]
        + channel[i + width - 1] + channel[i + width] + channel[i + width + 1]) / 9;
    }
  }
  // Opponent channels span -255..255. Only ROI pixels contribute to the
  // noise estimate, even when the reference is nested in the ROI.
  const counts = new Uint32Array(511);
  for (const rect of reference === roi ? [roi] : [reference, roi]) {
    for (let y = rect.y; y < rect.y + rect.h; y++) {
      const dy = Math.min(radius, y - 1, height - 2 - y) * width;
      for (let x = rect.x; x < rect.x + rect.w; x++) {
        const dx = Math.min(radius, x - 1, width - 2 - x);
        const i = y * width + x;
        const v = smooth[i];
        response[i] = Math.max(ridge(v - smooth[i - dx], v - smooth[i + dx]),
          ridge(v - smooth[i - dy], v - smooth[i + dy]));
        if (rect === roi) counts[Math.round(response[i])]++;
      }
    }
  }
  const [center, spread] = featureBaseline(response, reference, width);
  // Don't let a smooth reference amplify the weave. At z = 3 the response
  // must exceed 4/3 of the ROI's 90th percentile even with zero MAD.
  let upper = 0;
  let n = counts[0];
  while (upper < counts.length - 1 && n < roi.w * roi.h * 0.90) n += counts[++upper];
  const sigma = Math.max(floor, spread, upper / 2.25);
  for (let y = roi.y; y < roi.y + roi.h; y++) {
    for (let x = roi.x; x < roi.x + roi.w; x++) {
      const i = y * width + x;
      heat[i] = Math.max(heat[i], (response[i] - center) / sigma);
    }
  }
}

export function detectDefects(input, reportProgress = () => {}) {
  const { rgba, width, height, roi, reference, threshold = 3, minArea = 10,
    scaleX = 1, scaleY = 1, cleanMask = true, flattenRadius = 0, chroma = false, photoMode = false } = input;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 5 || height < 5
    || width * height > MAX_PIXELS || !(rgba instanceof Uint8ClampedArray) || rgba.length !== width * height * 4) {
    throw new RangeError('Invalid worker image dimensions.');
  }
  validateRegion(roi, width, height);
  validateRegion(reference, width, height);
  if (![threshold, scaleX, scaleY].every(value => Number.isFinite(value) && value > 0)
    || !Number.isInteger(minArea) || minArea < 1 || typeof chroma !== 'boolean' || typeof photoMode !== 'boolean'
    || !Number.isInteger(flattenRadius) || flattenRadius < 0 || flattenRadius > MAX_FLATTEN_RADIUS) {
    throw new RangeError('Invalid detector settings.');
  }

  // Hidden RGB can look like weave and contaminate the MAD, gradient or local mean.
  // Require opaque pixels throughout the support of every selected feature.
  const radius = photoMode ? Math.max(16, Math.round(Math.max(width, height) / 24)) : 0;
  for (const [name, rect] of [['reference', reference], ['inspection region', roi]]) {
    const pad = photoMode ? radius + 1 + flattenRadius : Math.max(1, flattenRadius);
    const bottom = Math.min(height, rect.y + rect.h + pad);
    const right = Math.min(width, rect.x + rect.w + pad);
    for (let y = Math.max(0, rect.y - pad); y < bottom; y++) {
      for (let x = Math.max(0, rect.x - pad); x < right; x++) {
        if (rgba[(y * width + x) * 4 + 3] < 250) {
          throw new RangeError('Transparent pixels in or near the ' + name + '. Select opaque fabric away from the border.');
        }
      }
    }
  }

  reportProgress(0.1);
  const base = readFeatures(rgba, width, height, photoMode);
  const features = [...base];
  if (flattenRadius) features[0] = localMeanRemoved(base[0], width, height, flattenRadius);
  if (chroma) features.push(...chromaFeatures(rgba, width * height));
  const baselines = (photoMode ? base : features).map(channel => featureBaseline(channel, reference, width));
  if (baselines[0][1] < FLAT_REFERENCE_MAD && baselines[1][1] < FLAT_REFERENCE_MAD) {
    throw new RangeError('Unsupported reference: select an intact area of the same fabric, not a ruler, label or background.');
  }
  const first = 4 * (roi.y * width + roi.x);
  let varied = false;
  for (let y = roi.y; !varied && y < roi.y + roi.h; y++) {
    for (let x = roi.x; x < roi.x + roi.w; x++) {
      const i = 4 * (y * width + x);
      if (rgba[i] !== rgba[first] || rgba[i + 1] !== rgba[first + 1] || rgba[i + 2] !== rgba[first + 2]) {
        varied = true;
        break;
      }
    }
  }
  if (!varied) throw new RangeError('The inspection region has no visible texture. Check exposure and select fabric.');
  let mask = new Uint8Array(width * height);
  const heat = new Float32Array(mask.length);
  if (photoMode) {
    const smooth = new Float32Array(mask.length);
    const response = new Float32Array(mask.length);
    const channels = [features[0], ...features.slice(base.length)];
    channels.forEach((channel, index) => {
      reportProgress(0.25 + 0.2 * index / channels.length);
      photoResponse(channel, input, radius, heat, index === 0 ? 5 : 4, smooth, response);
    });
  }
  reportProgress(0.45);
  for (let y = roi.y; y < roi.y + roi.h; y++) {
    // Progress follows the real row position so the UI scan line reflects actual work.
    if ((y - roi.y) % 16 === 0) reportProgress(0.45 + 0.3 * (y - roi.y) / roi.h);
    for (let x = roi.x; x < roi.x + roi.w; x++) {
      const i = y * width + x;
      if (photoMode) {
        if (heat[i] > threshold) mask[i] = 1;
        continue;
      }
      let max = 0;
      for (let feature = 0; feature < features.length; feature++) {
        const [median, scale] = baselines[feature];
        const score = Math.abs(features[feature][i] - median) / Math.max(scale, EPSILON[feature]);
        max = Math.max(max, score);
      }
      heat[i] = max;
      if (max > threshold) mask[i] = 1;
    }
  }
  if (cleanMask) {
    mask = morph(morph(mask, width, roi, false), width, roi, true);
    mask = morph(morph(mask, width, roi, true), width, roi, false);
  }
  reportProgress(0.75);
  const candidates = findRegions(mask, heat, width, roi, minArea, scaleX, scaleY, photoMode ? 2 * threshold : 0);
  const warnings = qualityWarnings(base[0], mask, width, roi);
  if (photoMode && !warnings.some(w => w.code === 'REFERENCE_MISMATCH')) {
    const typical = Math.max(1, baselines[1][0]);
    let different = 0;
    for (let y = roi.y; y < roi.y + roi.h; y++) {
      for (let x = roi.x; x < roi.x + roi.w; x++) {
        const texture = Math.max(1, base[1][y * width + x]);
        if (texture > 3 * typical || typical > 3 * texture) different++;
      }
    }
    if (different > roi.w * roi.h / 2) warnings.push({ code: 'REFERENCE_MISMATCH',
      message: 'The reference texture differs from most of the inspected fabric. Choose a clean area of the same weave and lighting, then re-scan.' });
  }
  reportProgress(1);
  return { candidates, mask, heat, warnings };
}

/**
 * Capture-quality warnings: uneven lighting (quadrant mean luminance spread) and a reference that does not
 * represent the ROI (too many flagged pixels, e.g. a patterned fabric whose repeat phase differs).
 */
export function qualityWarnings(luminance, mask, width, roi) {
  const warnings = [];
  const halfW = roi.w >> 1;
  const halfH = roi.h >> 1;
  const means = [];
  for (const [ox, oy] of [[0, 0], [halfW, 0], [0, halfH], [halfW, halfH]]) {
    let sum = 0;
    let count = 0;
    for (let y = roi.y + oy; y < roi.y + oy + halfH; y += 2) {
      for (let x = roi.x + ox; x < roi.x + ox + halfW; x += 2) {
        sum += luminance[y * width + x];
        count++;
      }
    }
    if (count) means.push(sum / count);
  }
  const brightest = Math.max(...means);
  if (means.length === 4 && brightest > 0 && (brightest - Math.min(...means)) / brightest > 0.2) {
    warnings.push({ code: 'UNEVEN_LIGHT', message: 'Lighting differs by more than 20% across the region. Shadows can look like defects.' });
  }
  let flagged = 0;
  for (let y = roi.y; y < roi.y + roi.h; y++) {
    for (let x = roi.x; x < roi.x + roi.w; x++) flagged += mask[y * width + x];
  }
  if (flagged / (roi.w * roi.h) > 0.25) {
    warnings.push({ code: 'REFERENCE_MISMATCH', message: 'Over 25% of the region differs from the reference. For a patterned fabric, '
      + 'choose a reference that covers whole repeats in the same phase.' });
  }
  return warnings;
}
