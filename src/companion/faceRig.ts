import type { EmotionType } from './emotionEngine';

export interface FaceRigFrame {
  /** Subtle organic head translation & squash-stretch (never rigid shaking) */
  headX: number;
  headY: number;
  headTiltDeg: number;
  headSquashX: number;
  headSquashY: number;

  /** Eyelid & eye geometry */
  leftEyeScaleX: number;
  leftEyeScaleY: number;
  rightEyeScaleX: number;
  rightEyeScaleY: number;
  /** 0 = wide open, 1 = closed lid */
  lidClosure: number;

  /** Iris / pupil subtle life */
  irisScale: number;
  pupilJitterX: number;
  pupilJitterY: number;
  sparklePulse: number;

  /** Independent eyebrows */
  leftBrowY: number;
  leftBrowAngle: number;
  rightBrowY: number;
  rightBrowAngle: number;

  /** Cheeks & mouth articulation */
  cheekPuff: number;
  blushOpacity: number;
  mouthOpen: number; // 0..1
  mouthWidth: number; // 0.6..1.35
  mouthCurve: number; // -1 (frown) .. +1 (smile)

  /** Anime secondary overlays (0..1) */
  vomitPhase: number;
  angerMarkScale: number;
  tearProgress: number; // 0..1 loop
  sweatDropY: number;
  sleepBreath: number;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export interface TargetPose {
  headY: number;
  headTiltDeg: number;
  headSquashX: number;
  headSquashY: number;
  leftEyeScaleX: number;
  leftEyeScaleY: number;
  rightEyeScaleX: number;
  rightEyeScaleY: number;
  irisScale: number;
  leftBrowY: number;
  leftBrowAngle: number;
  rightBrowY: number;
  rightBrowAngle: number;
  cheekPuff: number;
  blushOpacity: number;
  mouthOpen: number;
  mouthWidth: number;
  mouthCurve: number;
}

/**
 * Evaluates a smooth, film-grade anime rig frame with overlapping action,
 * breathing, squash-and-stretch blinking, and emotion-specific micro-motion.
 */
export function computeFaceRigFrame(params: {
  emotion: EmotionType;
  timeSec: number;
  blinkAmount: number; // 0..1 smooth curve
  lowEnergyMode?: boolean;
  isSpeaking?: boolean;
  speakingAmplitude?: number; // 0..1 real-time audio envelope
  speakingPitch?: number; // 0..1 normalized pitch centroid
  strokeLean?: { x: number; y: number } | null; // -1..1 touch position to lean into
  eyesClosed?: boolean;
  prevFrame?: FaceRigFrame | null;
  dt?: number;
}): FaceRigFrame {
  const {
    emotion,
    timeSec: t,
    blinkAmount,
    lowEnergyMode = false,
    isSpeaking = false,
    speakingAmplitude = 0,
    speakingPitch = 0.5,
    strokeLean = null,
    eyesClosed = false,
    prevFrame,
    dt = 0.016,
  } = params;

  const breathRate = lowEnergyMode || emotion === 'sleepy' || emotion === 'sad' ? 1.45 : 2.1;
  const breath = Math.sin(t * breathRate);
  const secondaryBreath = Math.sin(t * breathRate - 0.65); // overlapping follow-through

  // Base pose per emotion
  const base: TargetPose = {
    headY: breath * 2.4,
    headTiltDeg: Math.sin(t * 0.7) * 1.1,
    headSquashX: 1 - breath * 0.012,
    headSquashY: 1 + breath * 0.012,
    leftEyeScaleX: 1,
    leftEyeScaleY: 1,
    rightEyeScaleX: 1,
    rightEyeScaleY: 1,
    irisScale: 1,
    leftBrowY: secondaryBreath * 1.2,
    leftBrowAngle: 0,
    rightBrowY: secondaryBreath * 1.2,
    rightBrowAngle: 0,
    cheekPuff: 0,
    blushOpacity: 0,
    mouthOpen: 0.05,
    mouthWidth: 1,
    mouthCurve: 0.45,
  };

  let headX = Math.sin(t * 0.55) * 1.5;
  let pupilJitterX = Math.sin(t * 1.3) * 0.6;
  let pupilJitterY = Math.cos(t * 1.1) * 0.4;
  let vomitPhase = 0;
  let angerMarkScale = 0;
  let tearProgress = 0;
  let sweatDropY = 0;
  let sleepBreath = 0;

  switch (emotion) {
    case 'happy': {
      const groove = Math.sin(t * 3.6);
      base.headY = Math.abs(groove) * -4.5;
      base.headTiltDeg = Math.sin(t * 1.8) * 3.2;
      base.headSquashX = 1 + groove * 0.025;
      base.headSquashY = 1 - groove * 0.022;
      base.cheekPuff = 0.25;
      base.blushOpacity = 0.45;
      base.mouthOpen = 0.18 + Math.max(0, groove) * 0.14;
      base.mouthCurve = 0.9;
      break;
    }
    case 'excited': {
      const hop = Math.abs(Math.sin(t * 5.2));
      base.headY = -hop * 7.5;
      base.headTiltDeg = Math.sin(t * 2.6) * 4;
      base.headSquashX = 1 - hop * 0.04;
      base.headSquashY = 1 + hop * 0.05;
      base.irisScale = 1.08 + Math.sin(t * 7) * 0.05;
      base.blushOpacity = 0.48;
      base.mouthOpen = 0.38 + hop * 0.22;
      base.mouthCurve = 1;
      break;
    }
    case 'proud': {
      const puff = Math.sin(t * 2.4);
      base.headY = -5 + puff * 1.4;
      base.headTiltDeg = -4.5 + Math.sin(t * 1.5) * 1.8;
      base.headSquashX = 1.02;
      base.headSquashY = 1.02;
      base.leftEyeScaleY = 0.9;
      base.rightEyeScaleY = 0.9;
      base.leftBrowY = -6 + puff * 1.2;
      base.rightBrowY = -3 + puff * 1.0;
      base.leftBrowAngle = -6;
      base.rightBrowAngle = 4;
      base.cheekPuff = 0.36;
      base.blushOpacity = 0.52;
      base.mouthOpen = 0.16 + Math.max(0, puff) * 0.08;
      base.mouthWidth = 0.95;
      base.mouthCurve = 0.88;
      break;
    }
    case 'laughing': {
      // Rhythmic 2-beat anime chuckle: shoulders/cheeks lift, mouth opens in cadence
      const chuckle = Math.abs(Math.sin(t * 6.8));
      base.headY = -chuckle * 5.5 + breath * 1.5;
      base.headTiltDeg = Math.sin(t * 3.4) * 3.5;
      base.headSquashX = 1 + chuckle * 0.035;
      base.headSquashY = 1 - chuckle * 0.035;
      base.cheekPuff = 0.35 + chuckle * 0.15;
      base.blushOpacity = 0.52;
      base.mouthOpen = 0.45 + chuckle * 0.45;
      base.mouthWidth = 1.15;
      base.mouthCurve = 1;
      break;
    }
    case 'love': {
      const sway = Math.sin(t * 2.1);
      base.headTiltDeg = sway * 4.5;
      base.headY = Math.sin(t * 4.2) * 2.2;
      base.irisScale = 1.12 + Math.sin(t * 3.5) * 0.06;
      base.cheekPuff = 0.3;
      base.blushOpacity = 0.62;
      base.mouthOpen = 0.15;
      base.mouthCurve = 0.95;
      break;
    }
    case 'shy': {
      const fidget = Math.sin(t * 1.9);
      base.headTiltDeg = 5.5 + fidget * 2.2;
      base.headY = 3 + Math.abs(fidget) * 2;
      base.leftBrowY = -3 + fidget * 1.5;
      base.rightBrowY = -3 + fidget * 1.5;
      base.cheekPuff = 0.28;
      base.blushOpacity = 0.78;
      base.mouthWidth = 0.72;
      base.mouthCurve = 0.5;
      sweatDropY = ((t * 0.5) % 1);
      break;
    }
    case 'curious': {
      base.headTiltDeg = 6.5 + Math.sin(t * 1.4) * 2.2;
      base.leftEyeScaleX = 0.92;
      base.leftEyeScaleY = 0.9;
      base.rightEyeScaleX = 1.12;
      base.rightEyeScaleY = 1.14;
      base.leftBrowY = 2;
      base.rightBrowY = -7 + Math.sin(t * 1.8) * 1.8;
      base.rightBrowAngle = -6;
      base.mouthWidth = 0.68;
      base.mouthOpen = 0.18;
      base.mouthCurve = 0.15;
      break;
    }
    case 'thinking': {
      base.headTiltDeg = -4 + Math.sin(t * 1.1) * 1.5;
      base.headY = -2 + breath * 1.8;
      base.leftBrowY = -4;
      base.rightBrowY = 2;
      base.rightBrowAngle = 8;
      base.mouthWidth = 0.65;
      base.mouthCurve = -0.1;
      pupilJitterX = Math.sin(t * 0.9) * 5;
      pupilJitterY = -5 + Math.cos(t * 1.2) * 1.5;
      break;
    }
    case 'listening': {
      const attentive = Math.sin(t * 3.0);
      base.headTiltDeg = 2.5 + attentive * 1.2;
      base.irisScale = 1.06;
      base.leftBrowY = -3 + attentive * 1.4;
      base.rightBrowY = -3 + attentive * 1.4;
      base.mouthOpen = 0.12 + Math.abs(Math.sin(t * 4.2)) * 0.15;
      base.mouthWidth = 0.78;
      base.mouthCurve = 0.35;
      break;
    }
    case 'speaking': {
      // Real-time audio amplitude & pitch intonation drive mouth & brow articulation
      const fallbackSyl = Math.abs(Math.sin(t * 7.8) * 0.65 + Math.sin(t * 13.4) * 0.35);
      const energy = speakingAmplitude > 0.03 ? Math.min(1, speakingAmplitude * 1.45) : fallbackSyl * 0.65;
      const pitchBoost = (speakingPitch - 0.5) * 4.5;
      base.headY = -energy * 3.2 - Math.max(0, pitchBoost * 0.5) + breath * 1.4;
      base.headTiltDeg = Math.sin(t * 2.4) * 2.2 + pitchBoost * 0.7;
      base.leftBrowY = -energy * 3.8 - pitchBoost * 0.8;
      base.rightBrowY = -energy * 3.8 - pitchBoost * 0.8;
      base.mouthOpen = clamp01(0.12 + energy * 0.84);
      base.mouthWidth = 0.74 + speakingPitch * 0.28 + Math.sin(t * 5.2) * 0.08;
      base.mouthCurve = 0.42 + speakingPitch * 0.22;
      break;
    }
    case 'sleepy': {
      // Nodding off gently, catching itself softly every ~5s
      const nodCycle = (t * 0.22) % 1;
      const nodDrop = nodCycle < 0.75 ? Math.sin((nodCycle / 0.75) * Math.PI * 0.5) * 9 : Math.cos(((nodCycle - 0.75) / 0.25) * Math.PI * 0.5) * 2;
      base.headY = 4 + nodDrop;
      base.headTiltDeg = 4 + nodDrop * 0.45;
      base.headSquashX = 1.02;
      base.headSquashY = 0.97;
      base.leftEyeScaleY = 0.32;
      base.rightEyeScaleY = 0.32;
      sleepBreath = (Math.sin(t * 1.4) + 1) * 0.5;
      base.mouthOpen = 0.12 + sleepBreath * 0.2;
      base.mouthWidth = 0.55;
      base.mouthCurve = 0;
      break;
    }
    case 'surprised': {
      const pop = Math.exp(-((t % 1.8) * 3.5));
      base.headY = -6 * pop;
      base.headSquashX = 1 - 0.06 * pop;
      base.headSquashY = 1 + 0.08 * pop;
      base.leftEyeScaleX = 1.14;
      base.leftEyeScaleY = 1.14;
      base.rightEyeScaleX = 1.14;
      base.rightEyeScaleY = 1.14;
      base.irisScale = 0.72;
      base.leftBrowY = -9;
      base.rightBrowY = -9;
      base.mouthOpen = 0.65;
      base.mouthWidth = 0.65;
      base.mouthCurve = -0.15;
      break;
    }
    case 'scared': {
      // Nervous breathing + trembling irises + sweat drop
      const tremble = Math.sin(t * 28) * 0.9;
      base.headY = 3 + breath * 1.5;
      base.headSquashX = 0.97;
      base.headSquashY = 1.03;
      base.irisScale = 0.58;
      pupilJitterX = tremble + Math.sin(t * 5.2) * 2.8;
      pupilJitterY = Math.cos(t * 6.1) * 1.8;
      base.leftBrowY = -8 + Math.sin(t * 10) * 1.2;
      base.rightBrowY = -8 + Math.cos(t * 10) * 1.2;
      base.leftBrowAngle = -14;
      base.rightBrowAngle = 14;
      base.mouthOpen = 0.28 + Math.abs(Math.sin(t * 14)) * 0.16;
      base.mouthWidth = 0.85;
      base.mouthCurve = -0.65;
      sweatDropY = (t * 0.75) % 1;
      break;
    }
    case 'pout': {
      // Puffed cheeks, sideward glare, asymmetric tilt
      const sulk = Math.sin(t * 1.7);
      headX = -4 + sulk * 2.5;
      base.headY = 2 + Math.abs(sulk) * 1.5;
      base.headTiltDeg = -6 + sulk * 1.8;
      base.cheekPuff = 0.85 + Math.sin(t * 2.5) * 0.1;
      base.blushOpacity = 0.52;
      base.leftBrowY = 3;
      base.rightBrowY = 1;
      base.leftBrowAngle = 12;
      base.rightBrowAngle = -10;
      pupilJitterX = -9;
      pupilJitterY = 2;
      base.mouthWidth = 0.62;
      base.mouthCurve = -0.65;
      break;
    }
    case 'grumpy': {
      base.headTiltDeg = -3 + Math.sin(t * 1.5) * 1.5;
      base.leftBrowY = 4;
      base.rightBrowY = 4;
      base.leftBrowAngle = 16;
      base.rightBrowAngle = -16;
      base.cheekPuff = 0.4;
      base.mouthCurve = -0.55;
      break;
    }
    case 'angry': {
      // Intense breath heave + sharp brows + anime anger mark pulse (no whole-image wiggle)
      const pulse = Math.sin(t * 9.5);
      base.headY = 2 + Math.sin(t * 5) * 1.8;
      base.headSquashX = 1.03 + pulse * 0.015;
      base.headSquashY = 0.96 - pulse * 0.015;
      base.leftEyeScaleY = 0.76;
      base.rightEyeScaleY = 0.76;
      base.irisScale = 0.84;
      base.leftBrowY = 6 + pulse * 1.4;
      base.rightBrowY = 6 + pulse * 1.4;
      base.leftBrowAngle = 24;
      base.rightBrowAngle = -24;
      base.mouthOpen = 0.2 + Math.max(0, pulse) * 0.25;
      base.mouthWidth = 1.12;
      base.mouthCurve = -0.95;
      angerMarkScale = 0.88 + Math.abs(Math.sin(t * 6.5)) * 0.26;
      break;
    }
    case 'disgusted': {
      // Multi-phase cinematic gag-heave cycle (compress/heave -> open gag & flowing vomit stream)
      const cycle = (t * 0.68) % 1;
      const heave = Math.sin(cycle * Math.PI * 2);
      base.headY = 4 + Math.max(0, heave) * 6;
      base.headTiltDeg = -4 + Math.sin(t * 2.2) * 2.2;
      base.headSquashX = 1 + Math.max(0, heave) * 0.06;
      base.headSquashY = 1 - Math.max(0, heave) * 0.07;
      base.leftBrowY = 7;
      base.rightBrowY = 7;
      base.leftBrowAngle = 16;
      base.rightBrowAngle = -16;
      base.cheekPuff = 0.55 + Math.max(0, -heave) * 0.35;
      base.mouthOpen = 0.55 + Math.max(0, heave) * 0.42;
      base.mouthWidth = 1.08;
      base.mouthCurve = -0.8;
      vomitPhase = t;
      break;
    }
    case 'sad': {
      const sigh = Math.sin(t * 1.5);
      base.headY = 5 + Math.max(0, -sigh) * 3.5;
      base.headTiltDeg = -3.5 + sigh * 1.2;
      base.headSquashX = 0.98;
      base.headSquashY = 1.01;
      base.leftBrowY = -4 + sigh * 1.5;
      base.rightBrowY = -4 + sigh * 1.5;
      base.leftBrowAngle = -17;
      base.rightBrowAngle = 17;
      base.irisScale = 1.1;
      base.mouthOpen = 0.08;
      base.mouthWidth = 0.85;
      base.mouthCurve = -0.78;
      tearProgress = (t * 0.48) % 1;
      break;
    }
    case 'focus': {
      base.headY = breath * 1.2;
      base.headTiltDeg = 0;
      base.leftBrowY = 1;
      base.rightBrowY = 1;
      base.mouthWidth = 0.72;
      base.mouthCurve = 0.2;
      break;
    }
    default:
      break;
  }

  // Layer live speech lip-sync ON TOP of the active emotion without overwriting eyes/brows/vomit/anger
  if (isSpeaking && emotion !== 'speaking' && !strokeLean) {
    const speechSyl = Math.abs(Math.sin(t * 7.8) * 0.65 + Math.sin(t * 13.4) * 0.35);
    const speechEnergy =
      speakingAmplitude > 0.03 ? Math.min(1, speakingAmplitude * 1.45) : speechSyl * 0.58;
    if (emotion === 'disgusted') {
      base.mouthOpen = clamp01(Math.max(base.mouthOpen, 0.48 + speechEnergy * 0.45));
    } else if (emotion === 'sleepy') {
      base.mouthOpen = clamp01(Math.max(base.mouthOpen, 0.1 + speechEnergy * 0.26));
    } else {
      base.headY -= speechEnergy * 2.1;
      base.mouthOpen = clamp01(Math.max(base.mouthOpen, 0.16 + speechEnergy * 0.72));
      base.mouthWidth = Math.max(base.mouthWidth, 0.76 + speakingPitch * 0.16);
    }
  }

  // Lean head affectionately into where the stroke touch happens and close eyes
  if (strokeLean) {
    const lx = Math.max(-1, Math.min(1, strokeLean.x));
    const ly = Math.max(-1, Math.min(1, strokeLean.y));
    headX += lx * 26;
    base.headY += ly * 17;
    base.headTiltDeg += lx * 13;
    base.cheekPuff = Math.max(base.cheekPuff, 0.42);
    base.blushOpacity = Math.max(base.blushOpacity, 0.72);
    base.mouthCurve = Math.max(base.mouthCurve, 0.92);
    base.mouthOpen = Math.min(base.mouthOpen, 0.14);
  }

  // Smooth squash-and-stretch blink or blissful closed-eye interpolation
  const lid = clamp01(eyesClosed || strokeLean ? 1 : blinkAmount);
  const blinkSquashX = 1 + lid * 0.14;
  const blinkSquashY = Math.max(0.06, 1 - lid * 0.94);

  const target: FaceRigFrame = {
    headX,
    headY: base.headY,
    headTiltDeg: base.headTiltDeg,
    headSquashX: base.headSquashX,
    headSquashY: base.headSquashY,
    leftEyeScaleX: base.leftEyeScaleX * blinkSquashX,
    leftEyeScaleY: base.leftEyeScaleY * blinkSquashY,
    rightEyeScaleX: base.rightEyeScaleX * blinkSquashX,
    rightEyeScaleY: base.rightEyeScaleY * blinkSquashY,
    lidClosure: lid,
    irisScale: base.irisScale,
    pupilJitterX,
    pupilJitterY,
    sparklePulse: 0.7 + 0.3 * Math.sin(t * 4.5),
    leftBrowY: base.leftBrowY,
    leftBrowAngle: base.leftBrowAngle,
    rightBrowY: base.rightBrowY,
    rightBrowAngle: base.rightBrowAngle,
    cheekPuff: base.cheekPuff,
    blushOpacity: base.blushOpacity,
    mouthOpen: base.mouthOpen,
    mouthWidth: base.mouthWidth,
    mouthCurve: base.mouthCurve,
    vomitPhase,
    angerMarkScale,
    tearProgress,
    sweatDropY,
    sleepBreath,
  };

  if (!prevFrame) {
    return target;
  }

  // Cinematic easing between emotion transitions (~14 rad/s critically damped feel)
  const alpha = Math.min(1, dt * 14);
  return {
    headX: lerp(prevFrame.headX, target.headX, alpha),
    headY: lerp(prevFrame.headY, target.headY, alpha),
    headTiltDeg: lerp(prevFrame.headTiltDeg, target.headTiltDeg, alpha),
    headSquashX: lerp(prevFrame.headSquashX, target.headSquashX, alpha),
    headSquashY: lerp(prevFrame.headSquashY, target.headSquashY, alpha),
    leftEyeScaleX: lerp(prevFrame.leftEyeScaleX, target.leftEyeScaleX, Math.min(1, dt * 26)),
    leftEyeScaleY: lerp(prevFrame.leftEyeScaleY, target.leftEyeScaleY, Math.min(1, dt * 26)),
    rightEyeScaleX: lerp(prevFrame.rightEyeScaleX, target.rightEyeScaleX, Math.min(1, dt * 26)),
    rightEyeScaleY: lerp(prevFrame.rightEyeScaleY, target.rightEyeScaleY, Math.min(1, dt * 26)),
    lidClosure: target.lidClosure,
    irisScale: lerp(prevFrame.irisScale, target.irisScale, alpha),
    pupilJitterX: lerp(prevFrame.pupilJitterX, target.pupilJitterX, alpha),
    pupilJitterY: lerp(prevFrame.pupilJitterY, target.pupilJitterY, alpha),
    sparklePulse: target.sparklePulse,
    leftBrowY: lerp(prevFrame.leftBrowY, target.leftBrowY, alpha),
    leftBrowAngle: lerp(prevFrame.leftBrowAngle, target.leftBrowAngle, alpha),
    rightBrowY: lerp(prevFrame.rightBrowY, target.rightBrowY, alpha),
    rightBrowAngle: lerp(prevFrame.rightBrowAngle, target.rightBrowAngle, alpha),
    cheekPuff: lerp(prevFrame.cheekPuff, target.cheekPuff, alpha),
    blushOpacity: lerp(prevFrame.blushOpacity, target.blushOpacity, alpha),
    mouthOpen: lerp(prevFrame.mouthOpen, target.mouthOpen, Math.min(1, dt * 20)),
    mouthWidth: lerp(prevFrame.mouthWidth, target.mouthWidth, alpha),
    mouthCurve: lerp(prevFrame.mouthCurve, target.mouthCurve, alpha),
    vomitPhase: target.vomitPhase,
    angerMarkScale: lerp(prevFrame.angerMarkScale, target.angerMarkScale, alpha),
    tearProgress: target.tearProgress,
    sweatDropY: target.sweatDropY,
    sleepBreath: target.sleepBreath,
  };
}
