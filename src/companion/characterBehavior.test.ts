import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_CHARACTER_BEHAVIOR,
  INITIAL_CHARACTER_KINEMATICS,
  adaptStatusLineForForm,
  resolveBehaviorExpiry,
  selectAutonomousCharacterBehavior,
  selectBehaviorForCamera,
  selectBehaviorForOfflinePlay,
  selectBehaviorForTouch,
  stepCharacterKinematics,
  type CharacterKinematicsFrame,
} from './characterBehavior';
import { computeChildVoicePlaybackRate } from './soundSynth';

test('touch actions preserve active character form while triggering expressive locomotion', () => {
  const stroked = selectBehaviorForTouch({
    action: 'stroke',
    emotion: 'love',
    prev: INITIAL_CHARACTER_BEHAVIOR,
    touchXNorm: 0.6,
    now: 1000,
    cycle: 0,
  });
  assert.equal(stroked.form, 'visor');
  assert.equal(stroked.action, 'nuzzle');
  assert.ok(stroked.targetX > 0);

  const tickledKitty = selectBehaviorForTouch({
    action: 'tickle',
    emotion: 'laughing',
    prev: { ...INITIAL_CHARACTER_BEHAVIOR, form: 'kitty', manualLock: true },
    now: 2000,
    cycle: 1,
  });
  assert.equal(tickledKitty.form, 'kitty');
  assert.equal(tickledKitty.action, 'run');

  const pokedAngryBunny = selectBehaviorForTouch({
    action: 'poke',
    emotion: 'angry',
    prev: { ...INITIAL_CHARACTER_BEHAVIOR, form: 'bunny', manualLock: true },
    now: 3000,
    cycle: 0,
  });
  assert.equal(pokedAngryBunny.form, 'bunny');
  assert.equal(pokedAngryBunny.action, 'stomp');

  const covered = selectBehaviorForTouch({
    action: 'cover',
    emotion: 'sleepy',
    prev: { ...INITIAL_CHARACTER_BEHAVIOR, form: 'chibi_kid', manualLock: true },
    now: 4000,
  });
  assert.equal(covered.form, 'chibi_kid');
  assert.equal(covered.action, 'curl');
});

test('camera processing transforms Pipo to greet, scamper, hop, or curl up', () => {
  const initialGreet = selectBehaviorForCamera({
    trigger: 'camera_initial',
    emotion: 'curious',
    motionRatio: 0.05,
    personPresent: true,
    proximity: 'medium',
    prev: INITIAL_CHARACTER_BEHAVIOR,
    now: 1000,
    cycle: 0,
  });
  assert.equal(initialGreet.form, 'chibi_kid');
  assert.equal(initialGreet.action, 'wave');

  const fastMotion = selectBehaviorForCamera({
    trigger: 'camera_auto',
    emotion: 'excited',
    motionRatio: 0.22,
    personPresent: true,
    prev: INITIAL_CHARACTER_BEHAVIOR,
    now: 2000,
    cycle: 0,
  });
  assert.equal(fastMotion.form, 'bunny');
  assert.equal(fastMotion.action, 'run');

  const dimRoom = selectBehaviorForCamera({
    trigger: 'camera_auto',
    emotion: 'sleepy',
    motionRatio: 0.01,
    lightingShift: 'darkened',
    prev: INITIAL_CHARACTER_BEHAVIOR,
    now: 3000,
  });
  assert.equal(dimRoom.form, 'kitty');
  assert.equal(dimRoom.action, 'curl');
});

test('stepCharacterKinematics walks/runs smoothly across stage bounds and reverses facing direction', () => {
  const runningState = {
    ...INITIAL_CHARACTER_BEHAVIOR,
    form: 'bunny' as const,
    action: 'run' as const,
    stageX: 85,
    targetX: 94,
    facing: 1 as const,
  };

  let frame: CharacterKinematicsFrame = {
    ...INITIAL_CHARACTER_KINEMATICS,
    form: 'bunny',
    action: 'run',
    morphBlend: 1,
    stageX: 85,
    facing: 1,
  };

  for (let i = 0; i < 12; i++) {
    frame = stepCharacterKinematics({
      behavior: runningState,
      prevFrame: frame,
      emotion: 'excited',
      timeSec: i * 0.03,
      dt: 0.03,
    });
  }

  assert.ok(frame.stageX <= 94 && frame.stageX >= -94);
  assert.equal(frame.facing, -1); // bounced off right boundary and turned left
  assert.ok(frame.dustAlpha > 0.3);
  assert.ok(Math.abs(frame.leftLegDeg) > 0);
});

test('resolveBehaviorExpiry returns unlocked form to visor after timeout while preserving manualLock', () => {
  const autoMorph = selectBehaviorForCamera({
    trigger: 'camera_initial',
    emotion: 'happy',
    motionRatio: 0.2,
    prev: INITIAL_CHARACTER_BEHAVIOR,
    now: 1000,
    cycle: 0,
  });
  assert.notEqual(autoMorph.form, 'visor');
  assert.equal(resolveBehaviorExpiry(autoMorph, 5000).form, autoMorph.form);
  assert.equal(resolveBehaviorExpiry(autoMorph, 50000).form, 'visor');

  const locked = { ...autoMorph, manualLock: true, expiresAt: null };
  assert.equal(resolveBehaviorExpiry(locked, 50000).form, autoMorph.form);
});

test('offline interactive toys configure playMode, preserve locked forms, bounce the ball, and expire cleanly', () => {
  const ballState = selectBehaviorForOfflinePlay({
    playMode: 'ball',
    prev: INITIAL_CHARACTER_BEHAVIOR,
    now: 1000,
    cycle: 0,
  });
  assert.equal(ballState.playMode, 'ball');
  assert.equal(ballState.form, 'kitty');
  assert.equal(ballState.action, 'run');

  const lockedBunny = {
    ...INITIAL_CHARACTER_BEHAVIOR,
    form: 'bunny' as const,
    manualLock: true,
  };
  const snackState = selectBehaviorForOfflinePlay({
    playMode: 'snack',
    prev: lockedBunny,
    now: 2000,
  });
  assert.equal(snackState.form, 'bunny');
  assert.equal(snackState.playMode, 'snack');
  assert.equal(snackState.action, 'hop');

  let ballFrame: CharacterKinematicsFrame = INITIAL_CHARACTER_KINEMATICS;
  for (let i = 0; i < 20; i++) {
    ballFrame = stepCharacterKinematics({
      behavior: ballState,
      prevFrame: ballFrame,
      emotion: 'excited',
      timeSec: i * 0.03,
      dt: 0.03,
    });
  }
  assert.equal(ballFrame.playMode, 'ball');
  assert.ok(ballFrame.ballX >= -118 && ballFrame.ballX <= 118);
  assert.ok(ballFrame.ballY >= 78 && ballFrame.ballY <= 244);

  const expiredBall = resolveBehaviorExpiry(ballState, 13000);
  assert.equal(expiredBall.playMode, 'none');
  assert.equal(expiredBall.form, 'visor');

  const expiredLockedSnack = resolveBehaviorExpiry(snackState, 10000);
  assert.equal(expiredLockedSnack.playMode, 'none');
  assert.equal(expiredLockedSnack.form, 'bunny');
});

test('adaptStatusLineForForm matches Pipo dialogue prefix to animal animation form', () => {
  assert.equal(adaptStatusLineForForm('Halo teman!', 'kitty'), 'Meong~ Halo teman!');
  assert.equal(adaptStatusLineForForm('Meong~ sudah makan!', 'kitty'), 'Meong~ sudah makan!');
  assert.equal(adaptStatusLineForForm('Ayo main!', 'bunny'), 'Hop hop~ Ayo main!');
  assert.equal(adaptStatusLineForForm('Halo teman!', 'chibi_kid'), 'Halo teman!');
  assert.equal(adaptStatusLineForForm('Halo teman!', 'visor'), 'Halo teman!');
});

test('selectAutonomousCharacterBehavior triggers ball, snack, music, and roaming autonomously without user selection', () => {
  const ballChoice = selectAutonomousCharacterBehavior({
    prev: INITIAL_CHARACTER_BEHAVIOR,
    emotion: 'idle',
    hour: 14,
    energy: 80,
    now: 1000,
    cycle: 0,
  });
  assert.equal(ballChoice.activity, 'ball');
  assert.equal(ballChoice.toy, 'ball');
  assert.equal(ballChoice.behavior.playMode, 'ball');
  assert.notEqual(ballChoice.behavior.form, 'visor');

  const roamChoice = selectAutonomousCharacterBehavior({
    prev: INITIAL_CHARACTER_BEHAVIOR,
    emotion: 'idle',
    hour: 14,
    energy: 80,
    now: 2000,
    cycle: 1,
  });
  assert.equal(roamChoice.activity, 'roam');
  assert.equal(roamChoice.toy, null);
  assert.notEqual(roamChoice.behavior.form, 'visor');

  const snackChoice = selectAutonomousCharacterBehavior({
    prev: INITIAL_CHARACTER_BEHAVIOR,
    emotion: 'idle',
    hour: 14,
    energy: 80,
    now: 3000,
    cycle: 2,
  });
  assert.equal(snackChoice.activity, 'snack');
  assert.equal(snackChoice.toy, 'snack');
  assert.equal(snackChoice.behavior.playMode, 'snack');

  const musicChoice = selectAutonomousCharacterBehavior({
    prev: INITIAL_CHARACTER_BEHAVIOR,
    emotion: 'idle',
    hour: 14,
    energy: 80,
    now: 4000,
    cycle: 4,
  });
  assert.equal(musicChoice.activity, 'music');
  assert.equal(musicChoice.toy, 'music');
  assert.equal(musicChoice.behavior.action, 'dance');

  const nightRest = selectAutonomousCharacterBehavior({
    prev: INITIAL_CHARACTER_BEHAVIOR,
    emotion: 'idle',
    hour: 23,
    energy: 60,
    now: 5000,
    cycle: 0,
  });
  assert.equal(nightRest.activity, 'rest');
  assert.equal(nightRest.behavior.action, 'curl');
});

test('computeChildVoicePlaybackRate applies strong child pitch shift differentiated by animation form', () => {
  const visorRate = computeChildVoicePlaybackRate('happy', 'visor');
  const kidRate = computeChildVoicePlaybackRate('happy', 'chibi_kid');
  const bunnyRate = computeChildVoicePlaybackRate('happy', 'bunny');
  const kittyRate = computeChildVoicePlaybackRate('happy', 'kitty');

  assert.ok(visorRate >= 1.32);
  assert.ok(kidRate > visorRate);
  assert.ok(bunnyRate > kidRate);
  assert.ok(kittyRate > bunnyRate);
  assert.ok(computeChildVoicePlaybackRate('sleepy', 'kitty') >= 1.34);
});
