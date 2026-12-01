import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFaceRigFrame } from './faceRig';

test('blinkAmount produces smooth squash-and-stretch eye scaling without rigid clipping', () => {
  const open = computeFaceRigFrame({ emotion: 'idle', timeSec: 1.0, blinkAmount: 0 });
  const closed = computeFaceRigFrame({ emotion: 'idle', timeSec: 1.0, blinkAmount: 1 });

  assert.equal(open.leftEyeScaleY, 1);
  assert.ok(closed.leftEyeScaleY < 0.15);
  assert.ok(closed.leftEyeScaleX > 1.05);
});

test('curious emotion creates asymmetric eye and eyebrow lift like anime expression', () => {
  const frame = computeFaceRigFrame({ emotion: 'curious', timeSec: 0.5, blinkAmount: 0 });
  assert.ok(frame.rightEyeScaleY > frame.leftEyeScaleY);
  assert.ok(frame.rightBrowY < frame.leftBrowY);
  assert.ok(frame.headTiltDeg > 4);
});

test('pout, angry, disgusted, sad, and laughing drive distinct facial articulation parameters', () => {
  const pout = computeFaceRigFrame({ emotion: 'pout', timeSec: 1.0, blinkAmount: 0 });
  assert.ok(pout.cheekPuff > 0.7);
  assert.ok(pout.pupilJitterX < -5);

  const angry = computeFaceRigFrame({ emotion: 'angry', timeSec: 1.0, blinkAmount: 0 });
  assert.ok(angry.angerMarkScale > 0.7);
  assert.ok(angry.leftBrowAngle > 15);
  assert.ok(angry.rightBrowAngle < -15);

  const disgusted = computeFaceRigFrame({ emotion: 'disgusted', timeSec: 0.4, blinkAmount: 0 });
  assert.ok(disgusted.mouthOpen > 0.4);
  assert.ok(disgusted.vomitPhase > 0);

  const sad = computeFaceRigFrame({ emotion: 'sad', timeSec: 1.0, blinkAmount: 0 });
  assert.ok(sad.mouthCurve < -0.5);
  assert.ok(sad.tearProgress >= 0 && sad.tearProgress < 1);

  const laughing = computeFaceRigFrame({ emotion: 'laughing', timeSec: 0.25, blinkAmount: 0 });
  assert.ok(laughing.mouthOpen > 0.4);
  assert.ok(laughing.mouthCurve > 0.8);
});

test('interpolates smoothly between emotion transitions when prevFrame is supplied', () => {
  const idle = computeFaceRigFrame({ emotion: 'idle', timeSec: 0, blinkAmount: 0 });
  const transition = computeFaceRigFrame({
    emotion: 'angry',
    timeSec: 0.05,
    blinkAmount: 0,
    prevFrame: idle,
    dt: 0.016,
  });

  assert.ok(transition.leftBrowAngle > 0 && transition.leftBrowAngle < 24);
});

test('proud pose lifts head/brows with confident smile and speakingAmplitude drives mouth openness', () => {
  const proud = computeFaceRigFrame({ emotion: 'proud', timeSec: 0.4, blinkAmount: 0 });
  assert.ok(proud.headY < -2);
  assert.ok(proud.mouthCurve > 0.75);
  assert.ok(proud.leftBrowY < -2);

  const quietSpeak = computeFaceRigFrame({
    emotion: 'speaking',
    timeSec: 0.2,
    blinkAmount: 0,
    speakingAmplitude: 0.05,
    speakingPitch: 0.3,
  });
  const loudSpeak = computeFaceRigFrame({
    emotion: 'speaking',
    timeSec: 0.2,
    blinkAmount: 0,
    speakingAmplitude: 0.85,
    speakingPitch: 0.9,
  });
  assert.ok(loudSpeak.mouthOpen > quietSpeak.mouthOpen);
  assert.ok(loudSpeak.mouthWidth > quietSpeak.mouthWidth);
});

test('strokeLean shifts head toward touch coordinates and closes eyes blissfully', () => {
  const leaningRightUp = computeFaceRigFrame({
    emotion: 'love',
    timeSec: 0.4,
    blinkAmount: 0,
    strokeLean: { x: 0.8, y: -0.6 },
    eyesClosed: true,
  });

  assert.ok(leaningRightUp.headX > 15);
  assert.ok(leaningRightUp.headY < -5);
  assert.ok(leaningRightUp.headTiltDeg > 8);
  assert.equal(leaningRightUp.lidClosure, 1);
  assert.ok(leaningRightUp.leftEyeScaleY < 0.1);
  assert.ok(leaningRightUp.blushOpacity >= 0.7);

  const leaningLeftDown = computeFaceRigFrame({
    emotion: 'love',
    timeSec: 0.4,
    blinkAmount: 0,
    strokeLean: { x: -0.9, y: 0.7 },
    eyesClosed: true,
  });

  assert.ok(leaningLeftDown.headX < -15);
  assert.ok(leaningLeftDown.headY > 6);
  assert.ok(leaningLeftDown.headTiltDeg < -8);
});

test('isSpeaking preserves active disgusted, angry, and pout expressions while animating mouthOpen', () => {
  const vomitSpeak = computeFaceRigFrame({
    emotion: 'disgusted',
    timeSec: 0.6,
    blinkAmount: 0,
    isSpeaking: true,
    speakingAmplitude: 0.8,
  });
  assert.ok(vomitSpeak.vomitPhase > 0);
  assert.ok(vomitSpeak.mouthOpen > 0.7);
  assert.ok(vomitSpeak.leftBrowAngle > 10);

  const angrySpeak = computeFaceRigFrame({
    emotion: 'angry',
    timeSec: 0.5,
    blinkAmount: 0,
    isSpeaking: true,
    speakingAmplitude: 0.85,
  });
  assert.ok(angrySpeak.angerMarkScale > 0.7);
  assert.ok(angrySpeak.leftBrowAngle > 15);
  assert.ok(angrySpeak.mouthOpen > 0.7);

  const poutSpeak = computeFaceRigFrame({
    emotion: 'pout',
    timeSec: 0.5,
    blinkAmount: 0,
    isSpeaking: true,
    speakingAmplitude: 0.75,
  });
  assert.ok(poutSpeak.cheekPuff > 0.7);
  assert.ok(poutSpeak.mouthCurve < -0.5);
  assert.ok(poutSpeak.mouthOpen > 0.65);
});

