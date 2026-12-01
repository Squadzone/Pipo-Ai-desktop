import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_COMPANION_STATE, recordEmotionalMemory } from './emotionEngine';
import {
  deriveOfflineAmbientLabel,
  evaluateOfflineInteraction,
} from './offlineBrain';

test('evaluateOfflineInteraction responds with proud emotion to praise', () => {
  const result = evaluateOfflineInteraction({
    transcript: 'Pipo pintar banget hari ini!',
    trigger: 'text',
    state: INITIAL_COMPANION_STATE,
    now: new Date(2026, 10, 30, 10, 15),
    cameraActive: false,
    batteryLevel: 82,
    batteryCharging: false,
  });

  assert.equal(result.emotion, 'proud');
  assert.ok(result.affectionDelta > 0);
  assert.ok(result.reply.length > 0);
});

test('evaluateOfflineInteraction reports real device clock and battery offline', () => {
  const timeRes = evaluateOfflineInteraction({
    transcript: 'Sekarang jam berapa ya?',
    trigger: 'voice',
    state: INITIAL_COMPANION_STATE,
    now: new Date(2026, 10, 30, 14, 5),
    cameraActive: false,
    batteryLevel: 65,
    batteryCharging: false,
  });

  assert.ok(timeRes.reply.includes('14:05'));

  const batteryRes = evaluateOfflineInteraction({
    transcript: 'Baterai masih berapa?',
    trigger: 'text',
    state: INITIAL_COMPANION_STATE,
    now: new Date(2026, 10, 30, 14, 5),
    cameraActive: false,
    batteryLevel: 15,
    batteryCharging: false,
  });

  assert.equal(batteryRes.emotion, 'sad');
  assert.ok(batteryRes.reply.includes('15%'));
});

test('evaluateOfflineInteraction adapts tone based on long-term emotional memory', () => {
  let memory = INITIAL_COMPANION_STATE.emotionalMemory;
  for (let i = 0; i < 6; i++) {
    memory = recordEmotionalMemory(memory, {
      valence: 'negative',
      weight: 5,
      highlight: 'Dicolek terus',
    });
  }

  const waryState = {
    ...INITIAL_COMPANION_STATE,
    mood: 28,
    emotionalMemory: memory,
  };

  const greetingRes = evaluateOfflineInteraction({
    transcript: 'Halo Pipo!',
    trigger: 'text',
    state: waryState,
    now: new Date(2026, 10, 30, 9, 0),
    cameraActive: false,
    batteryLevel: 80,
    batteryCharging: false,
  });

  assert.equal(greetingRes.emotion, 'shy');

  const memoryInquiry = evaluateOfflineInteraction({
    transcript: 'Kamu ingat perasaan kamu sekarang?',
    trigger: 'text',
    state: waryState,
    now: new Date(2026, 10, 30, 9, 0),
    cameraActive: false,
    batteryLevel: 80,
    batteryCharging: false,
  });

  assert.equal(memoryInquiry.emotion, 'pout');
  assert.ok(memoryInquiry.reply.includes('Dicolek terus'));
});

test('evaluateOfflineInteraction reacts locally to camera ambientLuma and motion', () => {
  const darkInitial = evaluateOfflineInteraction({
    trigger: 'camera_initial',
    state: INITIAL_COMPANION_STATE,
    cameraActive: true,
    ambientLuma: 22,
    batteryLevel: 90,
    batteryCharging: true,
  });

  assert.equal(darkInitial.emotion, 'curious');
  assert.ok(darkInitial.reply.toLowerCase().includes('gelap'));

  const highMotion = evaluateOfflineInteraction({
    trigger: 'camera_auto',
    state: INITIAL_COMPANION_STATE,
    cameraActive: true,
    ambientLuma: 140,
    motionRatio: 0.25,
    batteryLevel: 90,
    batteryCharging: false,
  });

  assert.equal(highMotion.emotion, 'surprised');
});

test('deriveOfflineAmbientLabel reflects camera luma and circadian phase offline', () => {
  assert.equal(
    deriveOfflineAmbientLabel({ hour: 10, cameraActive: true, ambientLuma: 25 }),
    'Ruangan redup · Mode malam',
  );
  assert.equal(
    deriveOfflineAmbientLabel({ hour: 9, cameraActive: false, ambientLuma: null }),
    'Pagi cerah · Mode offline',
  );
  assert.equal(
    deriveOfflineAmbientLabel({ hour: 23, cameraActive: false, ambientLuma: null }),
    'Larut malam · Mode tenang',
  );
});

test('evaluateOfflineInteraction responds warmly when voice activity is heard without transcript', () => {
  const voiceRes = evaluateOfflineInteraction({
    trigger: 'voice',
    state: INITIAL_COMPANION_STATE,
    cameraActive: false,
    batteryLevel: 85,
    batteryCharging: false,
  });

  assert.equal(voiceRes.emotion, 'happy');
  assert.ok(voiceRes.affectionDelta > 0);
  assert.ok(voiceRes.reply.toLowerCase().includes('suara') || voiceRes.reply.toLowerCase().includes('denger'));
});

test('evaluateOfflineInteraction uses OfflineVisionSnapshot for color, presence, and lighting shifts', () => {
  const colorRes = evaluateOfflineInteraction({
    transcript: 'Pipo ini warna apa?',
    trigger: 'text',
    state: INITIAL_COMPANION_STATE,
    cameraActive: true,
    visionSnapshot: {
      ambientLuma: 120,
      lightingState: 'comfortable',
      lightingShift: null,
      personPresent: true,
      faceGaze: { x: 0.1, y: 0 },
      faceCoverage: 0.12,
      proximity: 'normal',
      dominantColor: 'biru',
      edgeDensity: 0.25,
      capturedAt: Date.now(),
    },
    batteryLevel: 85,
    batteryCharging: false,
  });

  assert.equal(colorRes.emotion, 'excited');
  assert.ok(colorRes.reply.toLowerCase().includes('biru'));

  const lightOnRes = evaluateOfflineInteraction({
    trigger: 'camera_auto',
    state: INITIAL_COMPANION_STATE,
    cameraActive: true,
    visionSnapshot: {
      ambientLuma: 165,
      lightingState: 'comfortable',
      lightingShift: 'brightened',
      personPresent: false,
      faceGaze: null,
      faceCoverage: 0,
      proximity: 'none',
      dominantColor: 'netral',
      edgeDensity: 0.2,
      capturedAt: Date.now(),
    },
    batteryLevel: 85,
    batteryCharging: false,
  });

  assert.equal(lightOnRes.emotion, 'excited');
  assert.ok(lightOnRes.reply.toLowerCase().includes('lampu'));
});


