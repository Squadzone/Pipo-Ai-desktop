import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeOfflineFrame, classifyLightingState } from './offlineVision';

function makeRgbaFrame(
  width: number,
  height: number,
  fill: [number, number, number],
  patch?: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    rgb: [number, number, number];
  },
): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = (y * width + x) * 4;
      const inPatch =
        patch && x >= patch.x0 && x <= patch.x1 && y >= patch.y0 && y <= patch.y1;
      const [r, g, b] = inPatch ? patch.rgb : fill;
      buf[p] = r;
      buf[p + 1] = g;
      buf[p + 2] = b;
      buf[p + 3] = 255;
    }
  }
  return buf;
}

test('analyzeOfflineFrame detects stationary person presence, proximity, and mirrored faceGaze', () => {
  const w = 48;
  const h = 36;
  // Place a skin-tone face patch on the right side of camera image (x: 30..42)
  const frame = makeRgbaFrame(w, h, [38, 42, 48], {
    x0: 30,
    y0: 8,
    x1: 42,
    y1: 22,
    rgb: [212, 162, 134],
  });

  const snap = analyzeOfflineFrame(frame, w, h);
  assert.equal(snap.personPresent, true);
  assert.equal(snap.proximity, 'normal');
  assert.ok(snap.faceGaze !== null);
  // Right side of raw camera frame maps to mirrored negative X gaze
  assert.ok((snap.faceGaze?.x ?? 0) < -0.2);
});

test('analyzeOfflineFrame detects dominant vivid object color and lighting shift offline', () => {
  const w = 48;
  const h = 36;
  const blueObjectFrame = makeRgbaFrame(w, h, [110, 115, 120], {
    x0: 14,
    y0: 8,
    x1: 34,
    y1: 28,
    rgb: [28, 95, 225],
  });

  const snap = analyzeOfflineFrame(blueObjectFrame, w, h, {
    prevAmbientLuma: 40,
  });

  assert.equal(snap.dominantColor, 'biru');
  assert.equal(snap.lightingShift, 'brightened');
  assert.equal(classifyLightingState(20), 'dark');
  assert.equal(classifyLightingState(210), 'bright');
});

test('analyzeOfflineFrame stays safe on covered or empty dark frames', () => {
  const w = 24;
  const h = 18;
  const darkFrame = makeRgbaFrame(w, h, [8, 8, 10]);

  const snap = analyzeOfflineFrame(darkFrame, w, h, { isCovered: true, prevAmbientLuma: 120 });
  assert.equal(snap.personPresent, false);
  assert.equal(snap.proximity, 'none');
  assert.equal(snap.dominantColor, 'netral');
  assert.equal(snap.lightingShift, null);
});
