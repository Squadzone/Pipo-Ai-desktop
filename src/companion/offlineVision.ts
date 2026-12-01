export type OfflineLightingState = 'dark' | 'dim' | 'comfortable' | 'bright';
export type OfflineLightingShift = 'brightened' | 'darkened' | null;
export type OfflineProximity = 'none' | 'far' | 'normal' | 'close';
export type OfflineDominantColor =
  | 'merah'
  | 'oranye'
  | 'kuning'
  | 'hijau'
  | 'biru'
  | 'ungu'
  | 'netral';

export interface OfflineVisionSnapshot {
  ambientLuma: number; // 0..255
  lightingState: OfflineLightingState;
  lightingShift: OfflineLightingShift;
  personPresent: boolean;
  faceGaze: { x: number; y: number } | null; // mirrored -1..1
  faceCoverage: number; // 0..1
  proximity: OfflineProximity;
  dominantColor: OfflineDominantColor;
  edgeDensity: number; // 0..1
  capturedAt: number;
}

function classifyHueBucket(r: number, g: number, b: number): Exclude<OfflineDominantColor, 'netral'> {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let hue = 0;

  if (d > 0) {
    if (max === r) {
      hue = ((g - b) / d) % 6;
    } else if (max === g) {
      hue = (b - r) / d + 2;
    } else {
      hue = (r - g) / d + 4;
    }
    hue *= 60;
    if (hue < 0) hue += 360;
  }

  if (hue < 18 || hue >= 335) return 'merah';
  if (hue < 44) return 'oranye';
  if (hue < 72) return 'kuning';
  if (hue < 165) return 'hijau';
  if (hue < 258) return 'biru';
  return 'ungu';
}

export function classifyLightingState(ambientLuma: number): OfflineLightingState {
  if (ambientLuma < 28) return 'dark';
  if (ambientLuma < 72) return 'dim';
  if (ambientLuma <= 185) return 'comfortable';
  return 'bright';
}

/**
 * Pure on-device RGBA frame analyzer (<0.4ms at 48x36) providing offline
 * face/person presence, stationary gaze centroid, proximity, dominant scene color,
 * and lighting-shift detection with zero network dependency.
 */
export function analyzeOfflineFrame(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  options: {
    prevAmbientLuma?: number | null;
    isCovered?: boolean;
    now?: number;
  } = {},
): OfflineVisionSnapshot {
  const totalPixels = width * height;
  const now = options.now ?? Date.now();
  if (totalPixels <= 0 || rgba.length < totalPixels * 4) {
    return {
      ambientLuma: 0,
      lightingState: 'dark',
      lightingShift: null,
      personPresent: false,
      faceGaze: null,
      faceCoverage: 0,
      proximity: 'none',
      dominantColor: 'netral',
      edgeDensity: 0,
      capturedAt: now,
    };
  }

  let lumaSum = 0;
  let skinCount = 0;
  let skinSumX = 0;
  let skinSumY = 0;
  let edgeHits = 0;
  let prevRowLuma = 0;

  const colorBuckets: Record<Exclude<OfflineDominantColor, 'netral'>, number> = {
    merah: 0,
    oranye: 0,
    kuning: 0,
    hijau: 0,
    biru: 0,
    ungu: 0,
  };

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x;
      const p = idx * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      lumaSum += luma;

      if (x > 0 && Math.abs(luma - prevRowLuma) >= 18) {
        edgeHits++;
      }
      prevRowLuma = luma;

      // YCbCr skin-tone chrominance segmentation (works across varied lighting & skin tones)
      const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
      const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
      const isSkin =
        luma >= 28 &&
        cb >= 76 &&
        cb <= 128 &&
        cr >= 132 &&
        cr <= 174 &&
        r > b + 6;

      if (isSkin) {
        skinCount++;
        skinSumX += x;
        skinSumY += y;
      }

      // Vivid object/clothing color vote (avoid weak warm skin false positives)
      if (luma >= 34) {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const chroma = maxC - minC;
        if (chroma >= 44 && (!isSkin || chroma >= 74)) {
          const bucket = classifyHueBucket(r, g, b);
          colorBuckets[bucket]++;
        }
      }
    }
  }

  const ambientLuma = Math.round(lumaSum / totalPixels);
  const lightingState = classifyLightingState(ambientLuma);
  const isCovered = options.isCovered ?? false;

  let lightingShift: OfflineLightingShift = null;
  if (!isCovered && typeof options.prevAmbientLuma === 'number') {
    const delta = ambientLuma - options.prevAmbientLuma;
    if (delta >= 38) lightingShift = 'brightened';
    else if (delta <= -38) lightingShift = 'darkened';
  }

  const faceCoverage = skinCount / totalPixels;
  const personPresent = !isCovered && ambientLuma > 22 && faceCoverage >= 0.022;

  let faceGaze: { x: number; y: number } | null = null;
  if (personPresent && skinCount > 0) {
    const cx = skinSumX / skinCount;
    const cy = skinSumY / skinCount;
    const normX = -((cx / Math.max(1, width - 1)) * 2 - 1);
    const normY = (cy / Math.max(1, height - 1)) * 2 - 1;
    faceGaze = {
      x: Math.max(-1, Math.min(1, Number(normX.toFixed(3)))),
      y: Math.max(-1, Math.min(1, Number(normY.toFixed(3)))),
    };
  }

  const proximity: OfflineProximity = !personPresent
    ? 'none'
    : faceCoverage >= 0.18
      ? 'close'
      : faceCoverage >= 0.045
        ? 'normal'
        : 'far';

  let dominantColor: OfflineDominantColor = 'netral';
  if (!isCovered) {
    let bestBucket: Exclude<OfflineDominantColor, 'netral'> | null = null;
    let bestCount = 0;
    for (const [bucket, count] of Object.entries(colorBuckets) as Array<
      [Exclude<OfflineDominantColor, 'netral'>, number]
    >) {
      if (count > bestCount) {
        bestCount = count;
        bestBucket = bucket;
      }
    }
    const minRatio = bestBucket === 'oranye' ? 0.14 : 0.065;
    if (bestBucket && bestCount / totalPixels >= minRatio) {
      dominantColor = bestBucket;
    }
  }

  return {
    ambientLuma,
    lightingState,
    lightingShift,
    personPresent,
    faceGaze,
    faceCoverage: Number(faceCoverage.toFixed(3)),
    proximity,
    dominantColor,
    edgeDensity: Number((edgeHits / Math.max(1, totalPixels - height)).toFixed(3)),
    capturedAt: now,
  };
}
