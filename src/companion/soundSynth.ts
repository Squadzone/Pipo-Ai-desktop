import type { AmbientAudioProfile, EmotionType } from './emotionEngine';

type SfxKind =
  | 'tap'
  | 'happy'
  | 'proud'
  | 'laughing'
  | 'love'
  | 'shy'
  | 'surprised'
  | 'scared'
  | 'grumpy'
  | 'pout'
  | 'angry'
  | 'disgusted'
  | 'sad'
  | 'sleepy'
  | 'complete'
  | 'focus'
  | 'purr';

export interface AudioTelemetry {
  bins: number[]; // 28 normalized frequency bands (0..1)
  waveform: number[]; // 32 normalized time-domain samples (-1..1)
  energy: number; // 0..1 RMS amplitude
  pitchCentroid: number; // 0..1 spectral brightness/intonation
  hasLiveSignal: boolean;
}

const BIN_COUNT = 28;
const WAVE_COUNT = 32;

let sharedAudioCtx: AudioContext | null = null;
let masterGainNode: GainNode | null = null;
let masterAnalyser: AnalyserNode | null = null;
let activeTtsRequestId = 0;
let activeFormantUntil = 0;
let activeFormantStops: Array<() => void> = [];
let activeFormantTimers: number[] = [];
let fallbackSpeechActive = false;
let lastPurrAt = 0;

let micAudioCtx: AudioContext | null = null;
let micAnalyser: AnalyserNode | null = null;
let micSourceNode: MediaStreamAudioSourceNode | null = null;
let micStream: MediaStream | null = null;
let micInitInFlight = false;
let externalMicRms = 0;
let externalMicRmsUntil = 0;

interface AmbientAudioNodes {
  ctx: AudioContext;
  masterGain: GainNode;
  noiseSrc: AudioBufferSourceNode;
  noiseFilter: BiquadFilterNode;
  noiseGain: GainNode;
  droneOscRoot: OscillatorNode;
  droneOscHarm: OscillatorNode;
  droneFilter: BiquadFilterNode;
  droneGain: GainNode;
  lfoOsc: OscillatorNode;
  lfoGain: GainNode;
}
let ambientNodes: AmbientAudioNodes | null = null;

const outputFreqBuf = new Uint8Array(64);
const outputWaveBuf = new Uint8Array(128);
const micFreqBuf = new Uint8Array(64);
const micWaveBuf = new Uint8Array(128);

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if ((sharedAudioCtx.state as string) !== 'running') {
    sharedAudioCtx.resume().catch(() => {});
  }
  if (!masterGainNode || !masterAnalyser) {
    masterGainNode = sharedAudioCtx.createGain();
    masterGainNode.gain.value = 1;
    masterAnalyser = sharedAudioCtx.createAnalyser();
    masterAnalyser.fftSize = 128;
    masterAnalyser.smoothingTimeConstant = 0.72;
    masterGainNode.connect(masterAnalyser);
    masterAnalyser.connect(sharedAudioCtx.destination);
  }
  return sharedAudioCtx;
}

export function unlockAudioContext() {
  getAudioContext();
}

/**
 * Starts a lightweight Web Audio AnalyserNode on the microphone so the circular
 * visualizer around Pipo's face reacts to live sound frequencies while listening.
 */
export async function startMicAnalyser(): Promise<boolean> {
  if (micAnalyser && micStream) return true;
  if (micInitInFlight) return false;
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return false;
  }

  micInitInFlight = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      video: false,
    });
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    const ctx = getAudioContext() ?? new AudioCtx();
    micAudioCtx = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.74;

    const src = ctx.createMediaStreamSource(stream);
    src.connect(analyser);

    micStream = stream;
    micSourceNode = src;
    micAnalyser = analyser;
    return true;
  } catch {
    return false;
  } finally {
    micInitInFlight = false;
  }
}

export function stopMicAnalyser() {
  if (micSourceNode) {
    try {
      micSourceNode.disconnect();
    } catch {
      // ignore
    }
    micSourceNode = null;
  }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  micAnalyser = null;
  micAudioCtx = null;
}

export function pushExternalMicRms(level: number) {
  externalMicRms = Math.max(0, Math.min(1, level));
  externalMicRmsUntil = Date.now() + 260;
}

export function clearExternalMicRms() {
  externalMicRms = 0;
  externalMicRmsUntil = 0;
}

/**
 * Samples real-time microphone RMS energy (0..1) from either native SpeechRecognizer RMS
 * or Web Audio AnalyserNode for Voice Activity Detection when STT is unavailable.
 */
export function sampleMicLevel(): number {
  if (Date.now() < externalMicRmsUntil) {
    return externalMicRms;
  }
  if (!micAnalyser || !micAudioCtx || micAudioCtx.state !== 'running') {
    return 0;
  }
  micAnalyser.getByteTimeDomainData(micWaveBuf);
  let sumSq = 0;
  for (let i = 0; i < micWaveBuf.length; i++) {
    const sample = (micWaveBuf[i] - 128) / 128;
    sumSq += sample * sample;
  }
  return Math.min(1, Math.sqrt(sumSq / micWaveBuf.length) * 4.5);
}

/**
 * Samples real-time Web Audio API frequency bins and time-domain intonation waveform
 * from output playback (Gemini TTS + robot SFX) or microphone input while listening.
 */
export function sampleAudioTelemetry(options: {
  isListening: boolean;
  isSpeaking: boolean;
  timeSec: number;
}): AudioTelemetry {
  const { isListening, isSpeaking, timeSec } = options;

  // Prefer live output analyser whenever Pipo is outputting formant voice or SFX
  if (masterAnalyser && (Date.now() < activeFormantUntil || isSpeaking)) {
    masterAnalyser.getByteFrequencyData(outputFreqBuf);
    masterAnalyser.getByteTimeDomainData(outputWaveBuf);

    let sumSq = 0;
    const waveform: number[] = new Array(WAVE_COUNT);
    const stepW = Math.floor(outputWaveBuf.length / WAVE_COUNT);
    for (let i = 0; i < WAVE_COUNT; i++) {
      const sample = (outputWaveBuf[i * stepW] - 128) / 128;
      waveform[i] = sample;
      sumSq += sample * sample;
    }
    const rms = Math.min(1, Math.sqrt(sumSq / WAVE_COUNT) * 3.4);

    let weightedBinSum = 0;
    let totalMag = 0;
    const bins: number[] = new Array(BIN_COUNT);
    for (let i = 0; i < BIN_COUNT; i++) {
      const idx = Math.min(outputFreqBuf.length - 1, Math.floor((i / BIN_COUNT) * 44));
      const v = outputFreqBuf[idx] / 255;
      bins[i] = v;
      weightedBinSum += v * (i / BIN_COUNT);
      totalMag += v;
    }

    if (totalMag > 0.08 || rms > 0.025) {
      return {
        bins,
        waveform,
        energy: Math.max(rms, Math.min(1, totalMag / BIN_COUNT * 2.1)),
        pitchCentroid: totalMag > 0 ? Math.min(1, weightedBinSum / totalMag) : 0.5,
        hasLiveSignal: true,
      };
    }
  }

  // Fallback speaking wave only when browser speechSynthesis fallback is actively speaking
  if (fallbackSpeechActive || isSpeaking) {
    const bins: number[] = new Array(BIN_COUNT);
    const waveform: number[] = new Array(WAVE_COUNT);
    const syllabic = Math.abs(Math.sin(timeSec * 8.4) * 0.65 + Math.sin(timeSec * 13.7) * 0.35);
    for (let i = 0; i < BIN_COUNT; i++) {
      const centerDist = Math.abs(i / (BIN_COUNT - 1) - 0.38);
      bins[i] = Math.max(
        0.05,
        Math.min(1, (0.28 + syllabic * 0.65) * Math.exp(-centerDist * 3.1) * (0.75 + 0.25 * Math.sin(timeSec * 14 + i * 0.7))),
      );
    }
    for (let i = 0; i < WAVE_COUNT; i++) {
      const env = Math.sin((i / (WAVE_COUNT - 1)) * Math.PI);
      waveform[i] =
        env *
        (0.18 + syllabic * 0.68) *
        Math.sin(timeSec * 16 + i * 0.55) *
        Math.cos(timeSec * 5.2 + i * 0.22);
    }
    return {
      bins,
      waveform,
      energy: 0.22 + syllabic * 0.52,
      pitchCentroid: 0.45 + 0.25 * Math.sin(timeSec * 6.2),
      hasLiveSignal: true,
    };
  }

  // Live microphone frequency capture while Pipo is listening
  if (isListening && micAnalyser && micAudioCtx && micAudioCtx.state === 'running') {
    micAnalyser.getByteFrequencyData(micFreqBuf);
    micAnalyser.getByteTimeDomainData(micWaveBuf);

    let totalMag = 0;
    const bins: number[] = new Array(BIN_COUNT);
    for (let i = 0; i < BIN_COUNT; i++) {
      const idx = Math.min(micFreqBuf.length - 1, Math.floor((i / BIN_COUNT) * 42));
      const v = micFreqBuf[idx] / 255;
      bins[i] = v;
      totalMag += v;
    }

    const waveform: number[] = new Array(WAVE_COUNT);
    const stepW = Math.floor(micWaveBuf.length / WAVE_COUNT);
    for (let i = 0; i < WAVE_COUNT; i++) {
      waveform[i] = (micWaveBuf[i * stepW] - 128) / 128;
    }

    const micEnergy = Math.min(1, (totalMag / BIN_COUNT) * 2.4);
    if (micEnergy > 0.03) {
      return {
        bins,
        waveform,
        energy: micEnergy,
        pitchCentroid: 0.5,
        hasLiveSignal: true,
      };
    }
  }

  // Native Android SpeechRecognizer RMS ring feedback while listening
  if (isListening && Date.now() < externalMicRmsUntil && externalMicRms > 0.02) {
    const bins: number[] = new Array(BIN_COUNT);
    const waveform: number[] = new Array(WAVE_COUNT);
    for (let i = 0; i < BIN_COUNT; i++) {
      bins[i] = Math.min(1, 0.1 + externalMicRms * (0.55 + 0.45 * Math.sin(timeSec * 9.5 + i * 0.6)));
    }
    for (let i = 0; i < WAVE_COUNT; i++) {
      waveform[i] = externalMicRms * Math.sin(timeSec * 14 + i * 0.5) * 0.7;
    }
    return {
      bins,
      waveform,
      energy: externalMicRms,
      pitchCentroid: 0.5,
      hasLiveSignal: true,
    };
  }

  // Gentle idle listening ring when mic is awaiting speech
  if (isListening) {
    const bins: number[] = new Array(BIN_COUNT);
    const waveform: number[] = new Array(WAVE_COUNT).fill(0);
    for (let i = 0; i < BIN_COUNT; i++) {
      bins[i] = 0.08 + 0.07 * Math.sin(timeSec * 3.4 + i * 0.45);
    }
    return {
      bins,
      waveform,
      energy: 0.1,
      pitchCentroid: 0.4,
      hasLiveSignal: false,
    };
  }

  // Also expose subtle SFX decay even right after a tap/poke chirp
  if (masterAnalyser) {
    masterAnalyser.getByteFrequencyData(outputFreqBuf);
    let total = 0;
    const bins: number[] = new Array(BIN_COUNT);
    for (let i = 0; i < BIN_COUNT; i++) {
      const idx = Math.min(outputFreqBuf.length - 1, Math.floor((i / BIN_COUNT) * 42));
      const v = outputFreqBuf[idx] / 255;
      bins[i] = v;
      total += v;
    }
    const energy = Math.min(1, (total / BIN_COUNT) * 2.2);
    if (energy > 0.035) {
      return {
        bins,
        waveform: new Array(WAVE_COUNT).fill(0),
        energy,
        pitchCentroid: 0.6,
        hasLiveSignal: true,
      };
    }
  }

  return {
    bins: new Array(BIN_COUNT).fill(0),
    waveform: new Array(WAVE_COUNT).fill(0),
    energy: 0,
    pitchCentroid: 0.5,
    hasLiveSignal: false,
  };
}

function playTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  durationSec: number,
  startOffsetSec: number,
  type: OscillatorType = 'sine',
  peakGain = 0.08,
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(60, freqEnd), now + durationSec);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(peakGain, now + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  if (masterGainNode) {
    gain.connect(masterGainNode);
  } else {
    gain.connect(ctx.destination);
  }
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

/**
 * Cute high-chibi robot chirps inspired by EMO / Wall-E.
 */
export function playRobotSfx(kind: SfxKind, enabled: boolean) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  switch (kind) {
    case 'tap':
      playTone(ctx, 760, 1080, 0.06, 0, 'sine', 0.055);
      playTone(ctx, 1140, 1360, 0.07, 0.055, 'triangle', 0.045);
      break;
    case 'happy':
      playTone(ctx, 680, 880, 0.08, 0, 'triangle', 0.065);
      playTone(ctx, 920, 1240, 0.09, 0.075, 'sine', 0.065);
      playTone(ctx, 1320, 1660, 0.12, 0.15, 'sine', 0.055);
      break;
    case 'proud':
      playTone(ctx, 784, 988, 0.08, 0, 'triangle', 0.065);
      playTone(ctx, 1046, 1318, 0.09, 0.08, 'sine', 0.065);
      playTone(ctx, 1568, 1760, 0.16, 0.16, 'triangle', 0.06);
      break;
    case 'laughing':
      playTone(ctx, 880, 1280, 0.06, 0, 'sine', 0.06);
      playTone(ctx, 980, 1420, 0.06, 0.075, 'sine', 0.06);
      playTone(ctx, 1100, 1620, 0.08, 0.15, 'triangle', 0.06);
      break;
    case 'love':
      playTone(ctx, 740, 988, 0.09, 0, 'sine', 0.06);
      playTone(ctx, 988, 1318, 0.1, 0.085, 'sine', 0.065);
      playTone(ctx, 1318, 1760, 0.14, 0.18, 'sine', 0.055);
      break;
    case 'shy':
      playTone(ctx, 820, 1040, 0.08, 0, 'sine', 0.045);
      playTone(ctx, 960, 860, 0.09, 0.09, 'sine', 0.04);
      break;
    case 'surprised':
      playTone(ctx, 520, 1480, 0.13, 0, 'sine', 0.075);
      playTone(ctx, 1280, 1520, 0.07, 0.11, 'triangle', 0.04);
      break;
    case 'scared':
      playTone(ctx, 940, 620, 0.07, 0, 'triangle', 0.06);
      playTone(ctx, 1020, 580, 0.09, 0.075, 'triangle', 0.055);
      break;
    case 'grumpy':
    case 'pout':
      playTone(ctx, 440, 310, 0.09, 0, 'triangle', 0.055);
      playTone(ctx, 360, 250, 0.11, 0.095, 'triangle', 0.05);
      break;
    case 'angry':
      playTone(ctx, 320, 180, 0.11, 0, 'sawtooth', 0.05);
      playTone(ctx, 290, 140, 0.14, 0.11, 'sawtooth', 0.045);
      break;
    case 'disgusted':
      playTone(ctx, 480, 210, 0.14, 0, 'sawtooth', 0.04);
      playTone(ctx, 330, 155, 0.18, 0.13, 'triangle', 0.055);
      break;
    case 'sad':
      playTone(ctx, 520, 360, 0.18, 0, 'sine', 0.045);
      playTone(ctx, 380, 260, 0.22, 0.17, 'sine', 0.04);
      break;
    case 'sleepy':
      playTone(ctx, 580, 390, 0.22, 0, 'sine', 0.045);
      playTone(ctx, 410, 280, 0.24, 0.18, 'sine', 0.035);
      break;
    case 'focus':
      playTone(ctx, 620, 780, 0.1, 0, 'sine', 0.055);
      playTone(ctx, 880, 1046, 0.14, 0.1, 'sine', 0.055);
      break;
    case 'complete':
      playTone(ctx, 659, 659, 0.09, 0, 'triangle', 0.07);
      playTone(ctx, 880, 880, 0.09, 0.1, 'triangle', 0.07);
      playTone(ctx, 1175, 1175, 0.11, 0.2, 'triangle', 0.07);
      playTone(ctx, 1568, 1568, 0.24, 0.32, 'sine', 0.075);
      break;
    case 'purr':
      playPurrSound(true);
      break;
  }
}

/**
 * Synthesizes a cozy cat/robot purr using a low warm harmonic pair amplitude-modulated
 * at ~25 Hz plus soft breathy rumble, throttled so continuous stroking flows seamlessly.
 */
export function playPurrSound(enabled: boolean) {
  if (!enabled) return;
  const nowMs = Date.now();
  if (nowMs - lastPurrAt < 680) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  lastPurrAt = nowMs;
  const now = ctx.currentTime;
  const duration = 0.82;
  activeFormantUntil = Math.max(activeFormantUntil, nowMs + duration * 1000);

  const subOsc = ctx.createOscillator();
  subOsc.type = 'sine';
  subOsc.frequency.setValueAtTime(54, now);
  subOsc.frequency.linearRampToValueAtTime(58, now + duration * 0.45);
  subOsc.frequency.linearRampToValueAtTime(50, now + duration);

  const warmOsc = ctx.createOscillator();
  warmOsc.type = 'triangle';
  warmOsc.frequency.setValueAtTime(108, now);
  warmOsc.frequency.linearRampToValueAtTime(116, now + duration * 0.45);
  warmOsc.frequency.linearRampToValueAtTime(100, now + duration);

  const toneFilter = ctx.createBiquadFilter();
  toneFilter.type = 'lowpass';
  toneFilter.frequency.setValueAtTime(220, now);

  // 25 Hz rhythmic purr flutter
  const purrModGain = ctx.createGain();
  purrModGain.gain.setValueAtTime(0.55, now);

  const lfo = ctx.createOscillator();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(25, now);

  const lfoDepth = ctx.createGain();
  lfoDepth.gain.setValueAtTime(0.42, now);
  lfo.connect(lfoDepth);
  lfoDepth.connect(purrModGain.gain);

  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0.0001, now);
  envelope.gain.linearRampToValueAtTime(0.08, now + 0.14);
  envelope.gain.setValueAtTime(0.075, now + duration * 0.65);
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  // Soft breathy purr air texture
  const airSrc = ctx.createBufferSource();
  airSrc.buffer = createPinkNoiseBuffer(ctx, 1);
  const airFilter = ctx.createBiquadFilter();
  airFilter.type = 'bandpass';
  airFilter.frequency.setValueAtTime(260, now);
  airFilter.Q.value = 1.4;
  const airGain = ctx.createGain();
  airGain.gain.setValueAtTime(0.028, now);

  subOsc.connect(toneFilter);
  warmOsc.connect(toneFilter);
  toneFilter.connect(purrModGain);
  airSrc.connect(airFilter);
  airFilter.connect(airGain);
  airGain.connect(purrModGain);
  purrModGain.connect(envelope);

  if (masterGainNode) {
    envelope.connect(masterGainNode);
  } else {
    envelope.connect(ctx.destination);
  }

  subOsc.start(now);
  warmOsc.start(now);
  lfo.start(now);
  airSrc.start(now);

  const stopAt = now + duration + 0.03;
  subOsc.stop(stopAt);
  warmOsc.stop(stopAt);
  lfo.stop(stopAt);
  airSrc.stop(stopAt);
}

export function emotionToSfx(emotion: EmotionType): SfxKind {
  switch (emotion) {
    case 'love':
      return 'love';
    case 'proud':
      return 'proud';
    case 'shy':
      return 'shy';
    case 'laughing':
      return 'laughing';
    case 'happy':
    case 'excited':
      return 'happy';
    case 'surprised':
      return 'surprised';
    case 'scared':
      return 'scared';
    case 'grumpy':
      return 'grumpy';
    case 'pout':
      return 'pout';
    case 'angry':
      return 'angry';
    case 'disgusted':
      return 'disgusted';
    case 'sad':
      return 'sad';
    case 'sleepy':
      return 'sleepy';
    case 'focus':
      return 'focus';
    default:
      return 'tap';
  }
}

/**
 * Offline child-formant synthesizer routed through masterGainNode -> masterAnalyser.
 * Synthesizes playful childlike vocal syllables (F0 ~390–560 Hz + dual vocal-tract
 * formants F1/F2) so Pipo speaks expressively with live spectrum & waveform telemetry
 * even with zero internet connection.
 */
function playChildFormantVocalization(emotion: EmotionType, syllableCount = 2): number {
  const ctx = getAudioContext();
  if (!ctx) return 0;

  const baseF0 =
    emotion === 'excited' || emotion === 'laughing' || emotion === 'love' || emotion === 'proud'
      ? 510
      : emotion === 'sleepy' || emotion === 'sad'
        ? 370
        : emotion === 'angry' || emotion === 'grumpy'
          ? 350
          : 445;

  const syllableDuration = emotion === 'sleepy' || emotion === 'sad' ? 0.14 : 0.095;
  const gapDuration = emotion === 'sleepy' ? 0.065 : 0.038;
  const totalSec = syllableCount * (syllableDuration + gapDuration);
  activeFormantUntil = Math.max(activeFormantUntil, Date.now() + totalSec * 1000 + 80);

  const f1Centers = [740, 880, 620, 960, 700];
  const f2Centers = [2250, 2600, 1980, 2750, 2380];

  for (let i = 0; i < syllableCount; i++) {
    const startAt = ctx.currentTime + i * (syllableDuration + gapDuration);
    const stopAt = startAt + syllableDuration;

    const pitchFactor =
      emotion === 'curious' || emotion === 'surprised'
        ? 1 + (i / Math.max(1, syllableCount - 1)) * 0.24
        : emotion === 'sad' || emotion === 'sleepy'
          ? 1 - (i / Math.max(1, syllableCount - 1)) * 0.14
          : 0.96 + ((i % 3) - 1) * 0.09;

    const osc = ctx.createOscillator();
    osc.type = emotion === 'angry' ? 'sawtooth' : 'triangle';
    const f0 = baseF0 * pitchFactor;
    osc.frequency.setValueAtTime(f0, startAt);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(140, f0 * (emotion === 'curious' ? 1.18 : 0.94)),
      stopAt,
    );

    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(f1Centers[i % f1Centers.length], startAt);
    f1.Q.value = 3.2;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(f2Centers[i % f2Centers.length], startAt);
    f2.Q.value = 4.0;

    const env = ctx.createGain();
    const peak = syllableCount > 2 ? 0.11 : 0.065;
    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(peak, startAt + 0.018);
    env.gain.exponentialRampToValueAtTime(0.0001, stopAt);

    osc.connect(f1);
    osc.connect(f2);
    f1.connect(env);
    f2.connect(env);
    if (masterGainNode) {
      env.connect(masterGainNode);
    } else {
      env.connect(ctx.destination);
    }

    osc.start(startAt);
    osc.stop(stopAt + 0.02);

    activeFormantStops.push(() => {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // ignore already stopped
      }
    });
  }

  return Math.round(totalSec * 1000);
}

export function stopActiveSpeech() {
  activeTtsRequestId++;
  fallbackSpeechActive = false;
  activeFormantUntil = 0;

  for (const timerId of activeFormantTimers) {
    window.clearTimeout(timerId);
  }
  activeFormantTimers = [];

  for (const stopFn of activeFormantStops) {
    stopFn();
  }
  activeFormantStops = [];

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function speakOfflineFormantCadence(
  text: string,
  emotion: EmotionType,
  reqId: number,
  onStart?: () => void,
  onEnd?: () => void,
) {
  if (reqId !== activeTtsRequestId) return;
  const syllables = Math.min(8, Math.max(3, Math.ceil(text.trim().length / 9)));
  fallbackSpeechActive = true;
  onStart?.();
  const durationMs = playChildFormantVocalization(emotion, syllables);
  const timerId = window.setTimeout(() => {
    if (reqId !== activeTtsRequestId) return;
    fallbackSpeechActive = false;
    onEnd?.();
  }, Math.max(420, durationMs));
  activeFormantTimers.push(timerId);
}

/**
 * 100% offline childlike voice synthesizer:
 * Combines Web Audio child-formant chirps (driving live FFT spectrum & waveform)
 * with on-device SpeechSynthesis (prioritizing localService offline Indonesian voices)
 * and gracefully falls back to expressive child-robot formant speech if TTS is absent.
 */
export async function speakCuteAiVoice(
  text: string,
  emotion: EmotionType,
  enabled: boolean,
  onStart?: () => void,
  onEnd?: () => void,
) {
  if (!enabled || !text.trim()) return;

  stopActiveSpeech();
  const reqId = ++activeTtsRequestId;

  // Play a cute 2-syllable child vocalization chirp through masterAnalyser on onset
  playChildFormantVocalization(emotion, 2);

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd);
    return;
  }

  let started = false;
  let finished = false;
  let safetyTimer: number | undefined;
  let startWatchdog: number | undefined;

  const clearTimers = () => {
    if (safetyTimer !== undefined) {
      window.clearTimeout(safetyTimer);
      safetyTimer = undefined;
    }
    if (startWatchdog !== undefined) {
      window.clearTimeout(startWatchdog);
      startWatchdog = undefined;
    }
  };

  const finishOnce = () => {
    if (finished) return;
    finished = true;
    clearTimers();
    fallbackSpeechActive = false;
    if (reqId === activeTtsRequestId) {
      onEnd?.();
    }
  };

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID';
    utterance.pitch = 2.0;
    utterance.rate = emotion === 'sleepy' || emotion === 'sad' ? 0.96 : 1.05;

    const voices = window.speechSynthesis.getVoices();
    const idVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('id'));
    const chosenVoice =
      idVoices.find((v) => v.localService && /female|gadis|damayanti/i.test(v.name)) ||
      idVoices.find((v) => v.localService) ||
      idVoices.find((v) => /female|gadis|damayanti|google/i.test(v.name)) ||
      idVoices[0];
    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }

    // If Android WebView lacks an offline speech engine and never starts within 550ms,
    // seamlessly play the multi-syllable child-robot formant cadence instead.
    startWatchdog = window.setTimeout(() => {
      if (!started && !finished && reqId === activeTtsRequestId) {
        finished = true;
        clearTimers();
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd);
      }
    }, 550);

    safetyTimer = window.setTimeout(finishOnce, Math.max(4500, text.length * 140));
    utterance.onstart = () => {
      if (finished || reqId !== activeTtsRequestId) return;
      started = true;
      if (startWatchdog !== undefined) {
        window.clearTimeout(startWatchdog);
        startWatchdog = undefined;
      }
      fallbackSpeechActive = true;
      onStart?.();
    };
    utterance.onend = finishOnce;
    utterance.onerror = () => {
      if (!started && !finished && reqId === activeTtsRequestId) {
        finished = true;
        clearTimers();
        speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd);
      } else {
        finishOnce();
      }
    };

    window.speechSynthesis.speak(utterance);
  } catch {
    if (!finished && reqId === activeTtsRequestId) {
      finished = true;
      clearTimers();
      speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd);
    }
  }
}

function createPinkNoiseBuffer(ctx: AudioContext, durationSec = 3): AudioBuffer {
  const length = Math.max(1, Math.round(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  // Paul Kellet pink-noise approximation for warm natural rain/wind texture
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
    b6 = white * 0.115926;
    data[i] = Math.max(-0.95, Math.min(0.95, sample));
  }

  // Smooth fade edges for click-free seamless loop
  const fadeSamples = Math.min(512, Math.floor(length / 10));
  for (let i = 0; i < fadeSamples; i++) {
    const k = i / fadeSamples;
    data[i] *= k;
    data[length - 1 - i] *= k;
  }

  return buffer;
}

/**
 * Starts or smoothly crossfades subtle generative background audio (pink-noise nature texture,
 * breathing LFO wind/rain filter, and soft harmonic hum) routed directly to destination
 * so it never interferes with masterAnalyser speaking waveforms.
 */
export function syncAmbientAudio(options: {
  enabled: boolean;
  profile: AmbientAudioProfile;
}) {
  const { enabled, profile } = options;
  if (!enabled) {
    if (ambientNodes) {
      const now = ambientNodes.ctx.currentTime;
      ambientNodes.masterGain.gain.setTargetAtTime(0, now, 0.2);
    }
    return;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  if (!ambientNodes || ambientNodes.ctx !== ctx) {
    stopAmbientAudio();

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(ctx.destination);

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = createPinkNoiseBuffer(ctx, 3);
    noiseSrc.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'lowpass';
    noiseFilter.frequency.value = profile.noiseCutoffHz;
    noiseFilter.Q.value = profile.noiseQ;

    const noiseGain = ctx.createGain();
    noiseGain.gain.value = profile.noiseGain;

    noiseSrc.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(masterGain);

    const droneOscRoot = ctx.createOscillator();
    droneOscRoot.type = 'sine';
    droneOscRoot.frequency.value = profile.droneFreqHz;

    const droneOscHarm = ctx.createOscillator();
    droneOscHarm.type = 'triangle';
    droneOscHarm.frequency.value = profile.droneFreqHz * profile.harmonyRatio;

    const droneFilter = ctx.createBiquadFilter();
    droneFilter.type = 'lowpass';
    droneFilter.frequency.value = 340;

    const harmGain = ctx.createGain();
    harmGain.gain.value = 0.36;

    const droneGain = ctx.createGain();
    droneGain.gain.value = profile.droneGain;

    droneOscRoot.connect(droneFilter);
    droneOscHarm.connect(harmGain);
    harmGain.connect(droneFilter);
    droneFilter.connect(droneGain);
    droneGain.connect(masterGain);

    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = profile.lfoRateHz;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 135;

    lfoOsc.connect(lfoGain);
    lfoGain.connect(noiseFilter.frequency);

    noiseSrc.start();
    droneOscRoot.start();
    droneOscHarm.start();
    lfoOsc.start();

    ambientNodes = {
      ctx,
      masterGain,
      noiseSrc,
      noiseFilter,
      noiseGain,
      droneOscRoot,
      droneOscHarm,
      droneFilter,
      droneGain,
      lfoOsc,
      lfoGain,
    };
  }

  const now = ctx.currentTime;
  const nodes = ambientNodes;
  nodes.noiseFilter.type = profile.texture === 'day_breeze' || profile.texture === 'night_breeze' ? 'bandpass' : 'lowpass';
  nodes.noiseFilter.frequency.setTargetAtTime(profile.noiseCutoffHz, now, 0.55);
  nodes.noiseFilter.Q.setTargetAtTime(profile.noiseQ, now, 0.55);
  nodes.noiseGain.gain.setTargetAtTime(profile.noiseGain, now, 0.55);
  nodes.droneOscRoot.frequency.setTargetAtTime(profile.droneFreqHz, now, 0.65);
  nodes.droneOscHarm.frequency.setTargetAtTime(profile.droneFreqHz * profile.harmonyRatio, now, 0.65);
  nodes.droneGain.gain.setTargetAtTime(profile.droneGain, now, 0.55);
  nodes.lfoOsc.frequency.setTargetAtTime(profile.lfoRateHz, now, 0.55);
  nodes.lfoGain.gain.setTargetAtTime(profile.texture === 'rain' ? 95 : 150, now, 0.55);
  nodes.masterGain.gain.setTargetAtTime(profile.duckMultiplier, now, 0.35);
}

export function stopAmbientAudio() {
  if (!ambientNodes) return;
  const nodes = ambientNodes;
  ambientNodes = null;
  try {
    nodes.noiseSrc.stop();
    nodes.droneOscRoot.stop();
    nodes.droneOscHarm.stop();
    nodes.lfoOsc.stop();
  } catch {
    // ignore already stopped
  }
  try {
    nodes.masterGain.disconnect();
  } catch {
    // ignore
  }
}

