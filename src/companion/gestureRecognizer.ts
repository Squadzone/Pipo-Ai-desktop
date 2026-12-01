import type { MotionAnalysis } from './emotionEngine';

export type CameraGesture = 'wave' | 'cover' | 'peekaboo';

export interface LumaStats {
  meanLuma: number;
  stdDevLuma: number;
}

export interface GestureSamplePoint {
  t: number;
  x: number;
}

export interface GestureTrackerState {
  sawUncoveredSample: boolean;
  baselineMeanLuma: number;
  darkStreak: number;
  bgLuma: Float32Array | null;
  motionSamples: GestureSamplePoint[];
  lastWaveAt: number | null;
  lastCoverAt: number | null;
  lastPeekabooAt?: number | null;
}

export const INITIAL_GESTURE_TRACKER_STATE: GestureTrackerState = {
  sawUncoveredSample: false,
  baselineMeanLuma: 100,
  darkStreak: 0,
  bgLuma: null,
  motionSamples: [],
  lastWaveAt: null,
  lastCoverAt: null,
  lastPeekabooAt: null,
};

export interface GestureEvaluationResult {
  gesture: CameraGesture | null;
  isCovered: boolean;
  stats: LumaStats;
  nextState: GestureTrackerState;
}

export function analyzeLumaStats(luma: Uint8ClampedArray): LumaStats {
  const n = luma.length;
  if (n === 0) return { meanLuma: 0, stdDevLuma: 0 };

  let sum = 0;
  for (let i = 0; i < n; i++) {
    sum += luma[i];
  }
  const meanLuma = sum / n;

  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const diff = luma[i] - meanLuma;
    sqSum += diff * diff;
  }
  const stdDevLuma = Math.sqrt(sqSum / n);
  return { meanLuma, stdDevLuma };
}

/**
 * Computes instantaneous foreground centroid against an adaptive background luma buffer,
 * preventing trailing-edge cancellation when a waving hand sweeps across the frame.
 */
export function computeForegroundCentroid(
  bgLuma: Float32Array,
  currLuma: Uint8ClampedArray,
  width: number,
  height: number,
  diffThreshold = 22,
): MotionAnalysis {
  const total = width * height;
  if (total <= 0 || bgLuma.length !== total || currLuma.length !== total) {
    return { motionRatio: 0, gazeX: 0, gazeY: 0, detected: false };
  }

  let changed = 0;
  let sumX = 0;
  let sumY = 0;
  for (let y = 0; y < height; y++) {
    const rowOffset = y * width;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x;
      if (Math.abs(currLuma[idx] - bgLuma[idx]) >= diffThreshold) {
        changed++;
        sumX += x;
        sumY += y;
      }
    }
  }

  const ratio = changed / total;
  if (changed === 0 || ratio < 0.02) {
    return { motionRatio: ratio, gazeX: 0, gazeY: 0, detected: false };
  }

  const cx = sumX / changed;
  const cy = sumY / changed;
  const normX = -((cx / Math.max(1, width - 1)) * 2 - 1);
  const normY = (cy / Math.max(1, height - 1)) * 2 - 1;
  return {
    motionRatio: ratio,
    gazeX: Math.max(-1, Math.min(1, normX)),
    gazeY: Math.max(-1, Math.min(1, normY)),
    detected: true,
  };
}

/**
 * Counts horizontal sweep direction reversals across a recent motion trace
 * with hysteresis so jitter or single walk-bys don't trigger false waves.
 */
export function countHorizontalOscillations(
  samples: GestureSamplePoint[],
  minSwing = 0.28,
): number {
  if (samples.length < 3) return 0;

  let anchorX = samples[0].x;
  let direction: -1 | 0 | 1 = 0;
  let reversals = 0;

  for (let i = 1; i < samples.length; i++) {
    const x = samples[i].x;
    const delta = x - anchorX;

    if (direction === 0) {
      if (Math.abs(delta) >= minSwing) {
        direction = delta > 0 ? 1 : -1;
        anchorX = x;
      }
      continue;
    }

    if (direction === 1) {
      if (x > anchorX) {
        anchorX = x;
      } else if (anchorX - x >= minSwing) {
        reversals++;
        direction = -1;
        anchorX = x;
      }
    } else {
      if (x < anchorX) {
        anchorX = x;
      } else if (x - anchorX >= minSwing) {
        reversals++;
        direction = 1;
        anchorX = x;
      }
    }
  }

  return reversals;
}

/**
 * Pure camera gesture recognizer:
 * - 'cover': lens is covered (dark & low-contrast sustained across >=3 frames) -> signal Pipo to nap.
 * - 'peekaboo': uncovering lens after sustained cover -> playful cilukba reaction.
 * - 'wave': horizontal hand wave oscillation (>=2 reversals within 2.4s) -> trigger greeting.
 */
export function evaluateCameraGesture(
  state: GestureTrackerState,
  currLuma: Uint8ClampedArray,
  motion: MotionAnalysis | null,
  now: number,
  options: {
    width?: number;
    height?: number;
    waveCooldownMs?: number;
    coverCooldownMs?: number;
    waveWindowMs?: number;
  } = {},
): GestureEvaluationResult {
  const waveCooldownMs = options.waveCooldownMs ?? 5500;
  const coverCooldownMs = options.coverCooldownMs ?? 8000;
  const peekabooCooldownMs = 6500;
  const waveWindowMs = options.waveWindowMs ?? 2400;
  const width = options.width ?? 48;
  const height = options.height ?? 36;

  const stats = analyzeLumaStats(currLuma);
  const isPitchDarkCover = stats.meanLuma <= 24 && stats.stdDevLuma <= 14;
  const isPalmGlowCover =
    state.sawUncoveredSample &&
    state.baselineMeanLuma >= 55 &&
    stats.meanLuma <= state.baselineMeanLuma * 0.42 &&
    stats.stdDevLuma <= 11;

  const looksCoveredFrame = isPitchDarkCover || isPalmGlowCover;

  const nextDarkStreak = looksCoveredFrame ? state.darkStreak + 1 : 0;
  const nextSawUncovered = state.sawUncoveredSample || !looksCoveredFrame;
  const nextBaseline = looksCoveredFrame
    ? state.baselineMeanLuma
    : state.sawUncoveredSample
      ? state.baselineMeanLuma * 0.85 + stats.meanLuma * 0.15
      : stats.meanLuma;

  const isCovered = nextDarkStreak >= 2;
  const minFramesForCover = nextSawUncovered ? 3 : 5;
  const coverCooldownReady =
    state.lastCoverAt === null || now - state.lastCoverAt >= coverCooldownMs;

  if (nextDarkStreak >= minFramesForCover && coverCooldownReady) {
    return {
      gesture: 'cover',
      isCovered: true,
      stats,
      nextState: {
        sawUncoveredSample: nextSawUncovered,
        baselineMeanLuma: nextBaseline,
        darkStreak: nextDarkStreak,
        bgLuma: state.bgLuma,
        motionSamples: [],
        lastWaveAt: state.lastWaveAt,
        lastCoverAt: now,
        lastPeekabooAt: state.lastPeekabooAt ?? null,
      },
    };
  }

  // Detect peekaboo when uncovering lens after a sustained cover (>=3 dark frames)
  const peekabooCooldownReady =
    state.lastPeekabooAt === null ||
    state.lastPeekabooAt === undefined ||
    now - state.lastPeekabooAt >= peekabooCooldownMs;
  if (
    !looksCoveredFrame &&
    state.darkStreak >= 3 &&
    stats.meanLuma >= 38 &&
    peekabooCooldownReady
  ) {
    return {
      gesture: 'peekaboo',
      isCovered: false,
      stats,
      nextState: {
        sawUncoveredSample: nextSawUncovered,
        baselineMeanLuma: nextBaseline,
        darkStreak: 0,
        bgLuma: currLuma.length === width * height ? Float32Array.from(currLuma) : state.bgLuma,
        motionSamples: [],
        lastWaveAt: state.lastWaveAt,
        lastCoverAt: state.lastCoverAt,
        lastPeekabooAt: now,
      },
    };
  }

  // Update adaptive background luma when uncovered (adaptive diffThreshold helps dim rooms)
  const adaptiveDiffThreshold = Math.max(12, Math.min(22, Math.round(stats.meanLuma * 0.24)));
  let nextBg = state.bgLuma;
  let fgMotion: MotionAnalysis | null = null;
  if (!looksCoveredFrame && currLuma.length === width * height) {
    if (!state.bgLuma || state.bgLuma.length !== currLuma.length) {
      nextBg = Float32Array.from(currLuma);
    } else {
      fgMotion = computeForegroundCentroid(
        state.bgLuma,
        currLuma,
        width,
        height,
        adaptiveDiffThreshold,
      );
      nextBg = new Float32Array(currLuma.length);
      for (let i = 0; i < currLuma.length; i++) {
        nextBg[i] = state.bgLuma[i] * 0.88 + currLuma[i] * 0.12;
      }
    }
  }

  // Prefer foreground centroid (tracks actual moving hand without trailing-edge cancellation)
  const activeMotion =
    fgMotion && fgMotion.detected && fgMotion.motionRatio >= 0.02 && fgMotion.motionRatio <= 0.65
      ? fgMotion
      : motion;

  // Prune stale wave samples
  let nextSamples = state.motionSamples.filter((s) => now - s.t <= waveWindowMs);

  if (
    !looksCoveredFrame &&
    state.darkStreak === 0 &&
    activeMotion &&
    activeMotion.detected &&
    activeMotion.motionRatio >= 0.025 &&
    activeMotion.motionRatio <= 0.76
  ) {
    nextSamples = [...nextSamples, { t: now, x: activeMotion.gazeX }];
    const reversals = countHorizontalOscillations(nextSamples, 0.28);
    const waveCooldownReady =
      state.lastWaveAt === null || now - state.lastWaveAt >= waveCooldownMs;

    if (reversals >= 2 && waveCooldownReady) {
      return {
        gesture: 'wave',
        isCovered: false,
        stats,
        nextState: {
          sawUncoveredSample: nextSawUncovered,
          baselineMeanLuma: nextBaseline,
          darkStreak: 0,
          bgLuma: nextBg,
          motionSamples: [],
          lastWaveAt: now,
          lastCoverAt: state.lastCoverAt,
          lastPeekabooAt: state.lastPeekabooAt ?? null,
        },
      };
    }
  } else if (looksCoveredFrame) {
    nextSamples = [];
  }

  return {
    gesture: null,
    isCovered,
    stats,
    nextState: {
      sawUncoveredSample: nextSawUncovered,
      baselineMeanLuma: nextBaseline,
      darkStreak: nextDarkStreak,
      bgLuma: nextBg,
      motionSamples: nextSamples,
      lastWaveAt: state.lastWaveAt,
      lastCoverAt: state.lastCoverAt,
      lastPeekabooAt: state.lastPeekabooAt ?? null,
    },
  };
}
