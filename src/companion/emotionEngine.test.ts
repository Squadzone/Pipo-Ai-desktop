import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_COMPANION_STATE,
  SENSOR_IDLE_TIMEOUT_MS,
  applyAiTurnResult,
  applyInteraction,
  clampStat,
  classifyVisorZone,
  computeAmbientAudioProfile,
  computeAutonomousBehavior,
  computeEmotionNeonProfile,
  computeIdleDecay,
  computeMotionFromLuma,
  deriveSituationalBackdrop,
  formatClockParts,
  parseHandsFreeVoiceCommand,
  selectAutonomousTopic,
  shouldKeepSensorsAwake,
  shouldTriggerAutoVision,
  zoneToAction,
} from './emotionEngine';

test('clampStat keeps values strictly within 0..100', () => {
  assert.equal(clampStat(-15), 0);
  assert.equal(clampStat(140), 100);
  assert.equal(clampStat(42.6), 43);
  assert.equal(clampStat(Number.NaN), 0);
});

test('classifyVisorZone and zoneToAction map forehead, cheeks, and chin accurately', () => {
  assert.equal(classifyVisorZone(0.5, 0.2), 'forehead');
  assert.equal(classifyVisorZone(0.2, 0.55), 'left_cheek');
  assert.equal(classifyVisorZone(0.8, 0.55), 'right_cheek');
  assert.equal(classifyVisorZone(0.5, 0.85), 'chin');

  assert.equal(zoneToAction('forehead'), 'pet');
  assert.equal(zoneToAction('left_cheek'), 'poke');
  assert.equal(zoneToAction('chin'), 'tickle');
});

test('pet and tickle interactions switch emotion to love/happy/laughing and soothe upset state to shy', () => {
  const petted = applyInteraction(INITIAL_COMPANION_STATE, 'pet', 1000);
  assert.equal(petted.emotion, 'love');
  assert.ok(petted.affection > INITIAL_COMPANION_STATE.affection);

  const soothed = applyInteraction({ ...INITIAL_COMPANION_STATE, emotion: 'angry' }, 'pet', 1500);
  assert.equal(soothed.emotion, 'shy');

  const tickled = applyInteraction({ ...INITIAL_COMPANION_STATE, mood: 85 }, 'tickle', 2000);
  assert.equal(tickled.emotion, 'laughing');
});

test('repeated pokes escalate from surprised to pout (3rd) to angry (5th)', () => {
  const p1 = applyInteraction(INITIAL_COMPANION_STATE, 'poke', 1000);
  assert.equal(p1.emotion, 'surprised');

  const p2 = applyInteraction(p1, 'poke', 2000);
  assert.equal(p2.emotion, 'surprised');

  const p3 = applyInteraction(p2, 'poke', 3000);
  assert.equal(p3.emotion, 'pout');

  const p4 = applyInteraction(p3, 'poke', 4000);
  assert.equal(p4.emotion, 'pout');

  const p5 = applyInteraction(p4, 'poke', 5000);
  assert.equal(p5.emotion, 'angry');
  assert.ok(p5.mood < INITIAL_COMPANION_STATE.mood);
});

test('repeated shaking transitions from scared to disgusted queasy reaction', () => {
  const s1 = applyInteraction(INITIAL_COMPANION_STATE, 'shake', 1000);
  assert.equal(s1.emotion, 'scared');

  const s2 = applyInteraction(s1, 'shake', 3000);
  assert.equal(s2.emotion, 'disgusted');
});

test('computeMotionFromLuma detects motion and computes mirrored gaze coordinates', () => {
  const w = 10;
  const h = 10;
  const prev = new Uint8ClampedArray(w * h).fill(50);
  const curr = new Uint8ClampedArray(w * h).fill(50);

  const staticRes = computeMotionFromLuma(prev, curr, w, h);
  assert.equal(staticRes.detected, false);

  for (let y = 2; y <= 3; y++) {
    for (let x = 8; x <= 9; x++) {
      curr[y * w + x] = 160;
    }
  }
  const moveRes = computeMotionFromLuma(prev, curr, w, h);
  assert.equal(moveRes.detected, true);
  assert.ok(moveRes.gazeX < 0);
  assert.ok(moveRes.gazeY < 0);
});

test('shouldTriggerAutoVision enforces cooldown and responds to significant change or periodic interval', () => {
  assert.equal(shouldTriggerAutoVision(0.2, 5000, 0, 11000, 0.075), false);
  assert.equal(shouldTriggerAutoVision(0.12, 12000, 0, 11000, 0.075), true);
  assert.equal(shouldTriggerAutoVision(0.01, 15000, 0, 11000, 0.075), false);
  assert.equal(shouldTriggerAutoVision(0.01, 23000, 0, 11000, 0.075), true);
});

test('selectAutonomousTopic rotates time, weather, and camera observation cleanly', () => {
  assert.equal(selectAutonomousTopic({ isCameraActive: false, cycleIndex: 0, energy: 80 }), 'time_check');
  assert.equal(selectAutonomousTopic({ isCameraActive: false, cycleIndex: 1, energy: 80 }), 'weather_check');
  assert.equal(selectAutonomousTopic({ isCameraActive: true, cycleIndex: 0, energy: 80 }), 'camera_observation');
  assert.equal(selectAutonomousTopic({ isCameraActive: true, cycleIndex: 2, energy: 15 }), 'care_checkin');
});

test('applyAiTurnResult supports new human emotions including disgusted, angry, pout, sad, shy, laughing, scared', () => {
  for (const emo of ['disgusted', 'angry', 'pout', 'sad', 'shy', 'laughing', 'scared'] as const) {
    const next = applyAiTurnResult(INITIAL_COMPANION_STATE, {
      emotion: emo,
      affectionDelta: 1,
      energyDelta: -1,
      replyPreview: 'Reaksi ekspresif!',
    });
    assert.equal(next.emotion, emo);
  }
});

test('computeIdleDecay triggers sleepy when idle long and sad when battery critically low', () => {
  const sleepy = computeIdleDecay(INITIAL_COMPANION_STATE, 240000);
  assert.equal(sleepy.emotion, 'sleepy');
  assert.ok(sleepy.energy < INITIAL_COMPANION_STATE.energy);

  const lowBatt = computeIdleDecay(INITIAL_COMPANION_STATE, 120000, 15, false);
  assert.equal(lowBatt.emotion, 'sad');
});

test('deriveSituationalBackdrop classifies rain, storm, night, and lowEnergyMode', () => {
  const stormNight = deriveSituationalBackdrop({
    hour: 23,
    weatherSummary: '24°C, hujan deras',
    energy: 80,
    batteryLevel: 15,
    batteryCharging: false,
  });
  assert.equal(stormNight.timePhase, 'night');
  assert.equal(stormNight.weatherMood, 'rain');
  assert.equal(stormNight.lowEnergyMode, true);
});

test('formatClockParts formats tabular clock strings', () => {
  const parts = formatClockParts(new Date('2026-11-29T08:05:09'));
  assert.equal(parts.time, '08:05');
  assert.equal(parts.seconds, '09');
});

test('wave and cover camera gestures trigger excited greeting and sleepy nap state', () => {
  const waved = applyInteraction(INITIAL_COMPANION_STATE, 'wave', 4000);
  assert.equal(waved.emotion, 'excited');
  assert.ok(waved.mood > INITIAL_COMPANION_STATE.mood);
  assert.ok(waved.affection > INITIAL_COMPANION_STATE.affection);

  const covered = applyInteraction({ ...waved, energy: 70 }, 'cover', 6000);
  assert.equal(covered.emotion, 'sleepy');
  assert.ok(covered.energy > 70);
});

test('parseHandsFreeVoiceCommand recognizes natural button-free Indonesian voice controls', () => {
  assert.equal(parseHandsFreeVoiceCommand('Pipo diam dulu ya'), 'mute');
  assert.equal(parseHandsFreeVoiceCommand('pipo bicara lagi dong'), 'unmute');
  assert.equal(parseHandsFreeVoiceCommand('Pipo tidur ya'), 'sleep');
  assert.equal(parseHandsFreeVoiceCommand('Pipo bangun!'), 'wake');
  assert.equal(parseHandsFreeVoiceCommand('buka mata'), 'camera_on');
  assert.equal(parseHandsFreeVoiceCommand('tutup mata'), 'camera_off');
  assert.equal(parseHandsFreeVoiceCommand('Pipo jadi kucing'), 'form_kitty');
  assert.equal(parseHandsFreeVoiceCommand('jadi kelinci'), 'form_bunny');
  assert.equal(parseHandsFreeVoiceCommand('ubah ke anak kecil'), 'form_kid');
  assert.equal(parseHandsFreeVoiceCommand('kembali ke wajah'), 'form_visor');
  assert.equal(parseHandsFreeVoiceCommand('ayo lari'), 'action_run');
  assert.equal(parseHandsFreeVoiceCommand('Pipo jalan-jalan dong'), 'action_walk');
  assert.equal(parseHandsFreeVoiceCommand('Hari ini aku lihat kucing lucu banget lho Pipo'), null);
  assert.equal(parseHandsFreeVoiceCommand('Hari ini cuaca cerah banget ya Pipo'), null);
});

test('computeAutonomousBehavior expresses charger joy, night sleepiness, and ignored pout', () => {
  const plugged = computeAutonomousBehavior({
    state: INITIAL_COMPANION_STATE,
    hour: 14,
    idleMs: 10_000,
    cycleIndex: 0,
    batteryLevel: 50,
    batteryCharging: true,
    justPluggedCharger: true,
  });
  assert.equal(plugged.emotion, 'love');
  assert.equal(plugged.shouldSpeak, true);

  const nightNap = computeAutonomousBehavior({
    state: INITIAL_COMPANION_STATE,
    hour: 23,
    idleMs: 60_000,
    cycleIndex: 1,
    batteryLevel: 85,
    batteryCharging: false,
  });
  assert.equal(nightNap.emotion, 'sleepy');

  const lonelyPout = computeAutonomousBehavior({
    state: INITIAL_COMPANION_STATE,
    hour: 15,
    idleMs: 120_000,
    cycleIndex: 2,
    batteryLevel: 85,
    batteryCharging: false,
  });
  assert.equal(lonelyPout.emotion, 'pout');
});

test('long-term emotionalMemory remembers negative and positive streaks and shifts baselineMood and trait', () => {
  let state = INITIAL_COMPANION_STATE;
  for (let i = 0; i < 6; i++) {
    state = applyInteraction(state, 'poke', 1000 + i * 500);
  }
  assert.ok(state.emotionalMemory.negativeScore > 0);
  assert.ok(state.emotionalMemory.trustLevel < INITIAL_COMPANION_STATE.emotionalMemory.trustLevel);

  // Repeated negative shaking drives trait into waspada and lowers baselineMood
  state = applyInteraction(state, 'shake', 8000);
  state = applyInteraction(state, 'shake', 9000);
  assert.equal(state.emotionalMemory.dominantTrait, 'waspada');
  assert.ok(state.emotionalMemory.baselineMood < 68);

  // Even after idle decay, Pipo remembers the grudge with pout
  const decayed = computeIdleDecay(state, 120_000, 90, false);
  assert.equal(decayed.emotion, 'pout');

  // Repeated gentle petting warms emotionalMemory back up
  let warmState = INITIAL_COMPANION_STATE;
  for (let i = 0; i < 6; i++) {
    warmState = applyInteraction(warmState, 'pet', 20_000 + i * 1000);
  }
  assert.equal(warmState.emotionalMemory.dominantTrait, 'hangat');
  assert.ok(warmState.emotionalMemory.baselineMood >= 80);
});

test('applyAiTurnResult handles proud emotion and updates emotionalMemory highlights', () => {
  const proud = applyAiTurnResult(INITIAL_COMPANION_STATE, {
    emotion: 'proud',
    affectionDelta: 4,
    energyDelta: 1,
    replyPreview: 'Hehe Pipo bangga banget!',
  });
  assert.equal(proud.emotion, 'proud');
  assert.ok(proud.emotionalMemory.recentHighlights.includes('Merasa bangga saat ngobrol'));
});

test('shouldKeepSensorsAwake keeps camera and mic off without touch and turns off after idle timeout', () => {
  const t0 = 100_000;
  assert.equal(shouldKeepSensorsAwake(null, t0), false);
  assert.equal(shouldKeepSensorsAwake(t0, t0 + 10_000), true);
  assert.equal(shouldKeepSensorsAwake(t0, t0 + SENSOR_IDLE_TIMEOUT_MS - 1), true);
  assert.equal(shouldKeepSensorsAwake(t0, t0 + SENSOR_IDLE_TIMEOUT_MS), false);
});

test('computeEmotionNeonProfile scales neon color and intensity dynamically by emotion and mood level', () => {
  const sleepy = computeEmotionNeonProfile({ emotion: 'sleepy', mood: 50, energy: 20 });
  const excited = computeEmotionNeonProfile({ emotion: 'excited', mood: 95, energy: 90 });
  const angry = computeEmotionNeonProfile({ emotion: 'angry', mood: 15, energy: 70 });

  assert.equal(sleepy.colorHex, '#A78BFA');
  assert.equal(excited.colorHex, '#F59E0B');
  assert.equal(angry.colorHex, '#EF4444');
  assert.ok(excited.intensity > sleepy.intensity * 2);
  assert.ok(angry.intensity > 0.9);
  assert.ok(angry.phosphorRadiusPx > sleepy.phosphorRadiusPx);
});

test('computeAmbientAudioProfile adapts soundscape to mood, environment, and ducking', () => {
  const sleepy = computeAmbientAudioProfile({
    emotion: 'sleepy',
    mood: 60,
    energy: 25,
    hour: 23,
  });
  assert.equal(sleepy.texture, 'lullaby');
  assert.equal(sleepy.duckMultiplier, 1);

  const rainy = computeAmbientAudioProfile({
    emotion: 'happy',
    mood: 80,
    energy: 75,
    hour: 14,
    weatherSummary: 'Hujan ringan sore hari',
    ducked: true,
  });
  assert.equal(rainy.texture, 'rain');
  assert.ok(rainy.duckMultiplier < 0.5);

  const dayJoy = computeAmbientAudioProfile({
    emotion: 'excited',
    mood: 92,
    energy: 90,
    hour: 10,
    ambientLuma: 170,
  });
  assert.equal(dayJoy.texture, 'day_breeze');
  assert.ok(dayJoy.noiseCutoffHz > sleepy.noiseCutoffHz);

  const dimNight = computeAmbientAudioProfile({
    emotion: 'idle',
    mood: 70,
    energy: 65,
    hour: 14,
    ambientLuma: 20,
  });
  assert.equal(dimNight.texture, 'night_breeze');
});

test('stroke gesture builds affection and mood, records emotionalMemory, and soothes upset state', () => {
  const stroked = applyInteraction(INITIAL_COMPANION_STATE, 'stroke', 5000);
  assert.equal(stroked.emotion, 'love');
  assert.equal(stroked.affection, INITIAL_COMPANION_STATE.affection + 8);
  assert.equal(stroked.mood, INITIAL_COMPANION_STATE.mood + 8);
  assert.ok(stroked.emotionalMemory.recentHighlights.includes('Diusap hangat sambil mendengkur nyaman'));

  const soothed = applyInteraction({ ...INITIAL_COMPANION_STATE, emotion: 'angry', pokeStreak: 5 }, 'stroke', 6000);
  assert.equal(soothed.emotion, 'shy');
  assert.equal(soothed.pokeStreak, 0);
});
