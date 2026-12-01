import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_GESTURE_TRACKER_STATE,
  analyzeLumaStats,
  countHorizontalOscillations,
  evaluateCameraGesture,
} from './gestureRecognizer';

function makeLumaFrame(value: number, width = 24, height = 18, noisy = false): Uint8ClampedArray {
  const arr = new Uint8ClampedArray(width * height);
  for (let i = 0; i < arr.length; i++) {
    arr[i] = noisy ? Math.min(255, Math.max(0, value + ((i % 5) - 2) * 18)) : value;
  }
  return arr;
}

test('analyzeLumaStats computes accurate mean and standard deviation', () => {
  const flat = makeLumaFrame(80);
  const statsFlat = analyzeLumaStats(flat);
  assert.equal(statsFlat.meanLuma, 80);
  assert.equal(statsFlat.stdDevLuma, 0);

  const textured = makeLumaFrame(110, 24, 18, true);
  const statsTextured = analyzeLumaStats(textured);
  assert.ok(statsTextured.stdDevLuma > 15);
});

test('countHorizontalOscillations detects wave reversals and rejects single sweep or small jitter', () => {
  // Single pass left -> right -> zero reversals
  assert.equal(
    countHorizontalOscillations([
      { t: 0, x: -0.7 },
      { t: 250, x: 0.0 },
      { t: 500, x: 0.7 },
    ]),
    0,
  );

  // Small jitter < minSwing -> zero reversals
  assert.equal(
    countHorizontalOscillations([
      { t: 0, x: -0.1 },
      { t: 200, x: 0.1 },
      { t: 400, x: -0.1 },
      { t: 600, x: 0.1 },
    ]),
    0,
  );

  // Clear hand wave: left -> right -> left -> right
  assert.ok(
    countHorizontalOscillations([
      { t: 0, x: -0.6 },
      { t: 250, x: 0.55 },
      { t: 500, x: -0.5 },
      { t: 750, x: 0.5 },
    ]) >= 2,
  );
});

test('evaluateCameraGesture triggers wave on back-and-forth hand motion and respects cooldown', () => {
  const normalFrame = makeLumaFrame(120, 24, 18, true);
  let state = INITIAL_GESTURE_TRACKER_STATE;
  const xs = [-0.65, 0.55, -0.58, 0.6];
  const detectedGestures: Array<string | null> = [];

  xs.forEach((gazeX, idx) => {
    const res = evaluateCameraGesture(
      state,
      normalFrame,
      { motionRatio: 0.18, gazeX, gazeY: 0, detected: true },
      1000 + idx * 250,
    );
    state = res.nextState;
    detectedGestures.push(res.gesture);
  });

  assert.ok(detectedGestures.includes('wave'));

  // Immediately waving again within cooldown should not re-trigger
  let secondWave: string | null = null;
  xs.forEach((gazeX, idx) => {
    const res = evaluateCameraGesture(
      state,
      normalFrame,
      { motionRatio: 0.18, gazeX, gazeY: 0, detected: true },
      2400 + idx * 250,
    );
    state = res.nextState;
    if (res.gesture) secondWave = res.gesture;
  });
  assert.equal(secondWave, null);
});

test('evaluateCameraGesture triggers cover when camera lens is covered and ignores brief blink frame', () => {
  const brightFrame = makeLumaFrame(125, 24, 18, true);
  const darkCoverFrame = makeLumaFrame(8, 24, 18, false);

  // Baseline uncovered frame
  let res = evaluateCameraGesture(INITIAL_GESTURE_TRACKER_STATE, brightFrame, null, 1000);
  assert.equal(res.gesture, null);
  assert.equal(res.isCovered, false);

  // Single dark frame -> not triggered yet
  res = evaluateCameraGesture(res.nextState, darkCoverFrame, null, 1250);
  assert.equal(res.gesture, null);

  // Recover to bright -> streak resets
  res = evaluateCameraGesture(res.nextState, brightFrame, null, 1500);
  assert.equal(res.nextState.darkStreak, 0);

  // Sustained 3-frame cover -> triggers 'cover'
  res = evaluateCameraGesture(res.nextState, darkCoverFrame, null, 2000);
  assert.equal(res.gesture, null);
  res = evaluateCameraGesture(res.nextState, darkCoverFrame, null, 2250);
  assert.equal(res.gesture, null);
  assert.equal(res.isCovered, true);
  res = evaluateCameraGesture(res.nextState, darkCoverFrame, null, 2500);
  assert.equal(res.gesture, 'cover');
  assert.equal(res.isCovered, true);
});

test('evaluateCameraGesture detects wave from moving hand pixels against background luma', () => {
  const w = 48;
  const h = 36;
  const drawFrame = (handX: number | null) => {
    const arr = new Uint8ClampedArray(w * h).fill(70);
    if (handX !== null) {
      for (let y = 10; y <= 24; y++) {
        for (let x = Math.max(0, handX - 5); x <= Math.min(w - 1, handX + 5); x++) {
          arr[y * w + x] = 210;
        }
      }
    }
    return arr;
  };

  let state = INITIAL_GESTURE_TRACKER_STATE;
  // Seed uncovered background frame
  state = evaluateCameraGesture(state, drawFrame(null), null, 1000, { width: w, height: h }).nextState;

  const wavePositions = [8, 24, 40, 24, 8, 24, 40];
  let triggered: string | null = null;
  wavePositions.forEach((hx, i) => {
    const res = evaluateCameraGesture(state, drawFrame(hx), null, 1200 + i * 160, { width: w, height: h });
    state = res.nextState;
    if (res.gesture) triggered = res.gesture;
  });

  assert.equal(triggered, 'wave');
});

test('evaluateCameraGesture triggers peekaboo when lens uncovers after sustained cover', () => {
  const brightFrame = makeLumaFrame(130, 24, 18, true);
  const darkCoverFrame = makeLumaFrame(10, 24, 18, false);

  let state = evaluateCameraGesture(INITIAL_GESTURE_TRACKER_STATE, brightFrame, null, 1000).nextState;
  // Cover for 3 frames -> triggers 'cover'
  state = evaluateCameraGesture(state, darkCoverFrame, null, 1200).nextState;
  state = evaluateCameraGesture(state, darkCoverFrame, null, 1400).nextState;
  const coverRes = evaluateCameraGesture(state, darkCoverFrame, null, 1600);
  assert.equal(coverRes.gesture, 'cover');
  state = coverRes.nextState;

  // Uncover back to bright frame -> triggers 'peekaboo'
  const peekabooRes = evaluateCameraGesture(state, brightFrame, null, 1900);
  assert.equal(peekabooRes.gesture, 'peekaboo');
  assert.equal(peekabooRes.isCovered, false);
});

