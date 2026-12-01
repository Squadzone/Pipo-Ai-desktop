import type { CharacterForm } from './characterBehavior';
import type { AmbientAudioProfile, EmotionType } from './emotionEngine';
import { NativeSpeech, isNativeSpeechSupported } from './nativeSpeech';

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
let activeTtsBufferSource: AudioBufferSourceNode | null = null;
let activeTtsHtmlAudio: HTMLAudioElement | null = null;
let ttsServerCooldownUntil = 0;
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

export function getMicStream(): MediaStream | null {
  return micStream;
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
      playTone(ctx, 640, 480, 0.08, 0, 'triangle', 0.05);
      playTone(ctx, 560, 410, 0.1, 0.085, 'triangle', 0.045);
      break;
    case 'angry':
      playTone(ctx, 620, 420, 0.09, 0, 'triangle', 0.055);
      playTone(ctx, 540, 360, 0.11, 0.09, 'triangle', 0.05);
      break;
    case 'disgusted':
      playTone(ctx, 680, 390, 0.12, 0, 'triangle', 0.045);
      playTone(ctx, 520, 330, 0.14, 0.11, 'sine', 0.05);
      break;
    case 'sad':
      playTone(ctx, 640, 460, 0.16, 0, 'sine', 0.045);
      playTone(ctx, 500, 360, 0.19, 0.15, 'sine', 0.04);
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
 * Synthesizes an adorable kitten "Meong~" vocalization with formant sweep + overtone.
 */
function playCatMeow(ctx: AudioContext, emotion: EmotionType) {
  const now = ctx.currentTime;
  const isGrumpy = emotion === 'angry' || emotion === 'pout' || emotion === 'grumpy';
  const isSleepy = emotion === 'sleepy' || emotion === 'sad';
  const duration = isSleepy ? 0.42 : isGrumpy ? 0.24 : 0.34;
  activeFormantUntil = Math.max(activeFormantUntil, Date.now() + duration * 1000 + 80);

  const fStart = isGrumpy ? 640 : isSleepy ? 520 : 590;
  const fPeak = isGrumpy ? 540 : isSleepy ? 610 : 960;
  const fEnd = isGrumpy ? 390 : isSleepy ? 410 : 620;

  const osc1 = ctx.createOscillator();
  osc1.type = 'triangle';
  osc1.frequency.setValueAtTime(fStart, now);
  osc1.frequency.exponentialRampToValueAtTime(fPeak, now + duration * 0.38);
  osc1.frequency.exponentialRampToValueAtTime(fEnd, now + duration);

  const osc2 = ctx.createOscillator();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(fStart * 2, now);
  osc2.frequency.exponentialRampToValueAtTime(fPeak * 2, now + duration * 0.38);
  osc2.frequency.exponentialRampToValueAtTime(fEnd * 2, now + duration);

  const bp = ctx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.setValueAtTime(1200, now);
  bp.frequency.exponentialRampToValueAtTime(isGrumpy ? 850 : 1950, now + duration * 0.35);
  bp.frequency.exponentialRampToValueAtTime(980, now + duration);
  bp.Q.value = 2.4;

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(0.11, now + 0.045);
  env.gain.setValueAtTime(0.095, now + duration * 0.52);
  env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc1.connect(bp);
  osc2.connect(bp);
  bp.connect(env);
  if (masterGainNode) {
    env.connect(masterGainNode);
  } else {
    env.connect(ctx.destination);
  }

  osc1.start(now);
  osc2.start(now);
  osc1.stop(now + duration + 0.03);
  osc2.stop(now + duration + 0.03);
}

/**
 * Synthesizes bouncy cute bunny chirps / squeaks + soft hop spring tone.
 */
function playBunnySqueak(ctx: AudioContext, emotion: EmotionType) {
  const isAngry = emotion === 'angry' || emotion === 'pout';
  if (isAngry) {
    playTone(ctx, 560, 320, 0.09, 0, 'triangle', 0.065);
    playTone(ctx, 480, 290, 0.08, 0.09, 'sine', 0.05);
    return;
  }
  playTone(ctx, 880, 1460, 0.075, 0, 'sine', 0.065);
  playTone(ctx, 1020, 1680, 0.08, 0.085, 'sine', 0.06);
  playTone(ctx, 540, 1180, 0.11, 0.16, 'triangle', 0.045);
}

/**
 * Plays animal- or character-matched sound effects so kitty meows, bunny squeaks,
 * and chibi kid giggles cheerfully.
 */
export function playCharacterFormSfx(
  form: CharacterForm,
  emotion: EmotionType,
  enabled: boolean,
) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  if (form === 'kitty') {
    if (emotion === 'love' || emotion === 'shy') {
      playCatMeow(ctx, emotion);
      playPurrSound(true);
    } else if (emotion === 'sleepy') {
      playPurrSound(true);
    } else {
      playCatMeow(ctx, emotion);
    }
    return;
  }

  if (form === 'bunny') {
    playBunnySqueak(ctx, emotion);
    return;
  }

  if (form === 'chibi_kid') {
    if (emotion === 'laughing' || emotion === 'excited' || emotion === 'happy' || emotion === 'love') {
      playTone(ctx, 784, 988, 0.07, 0, 'sine', 0.06);
      playTone(ctx, 988, 1318, 0.08, 0.075, 'triangle', 0.055);
      playTone(ctx, 1318, 1568, 0.1, 0.15, 'sine', 0.055);
      return;
    }
  }

  playRobotSfx(emotionToSfx(emotion), true);
}

/**
 * 100% offline synthesized interactive toy & snack SFX (works offline on Android 10–16).
 */
export function playToySfx(
  toy: 'ball' | 'snack' | 'music',
  form: CharacterForm,
  enabled: boolean,
) {
  if (!enabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  if (toy === 'ball') {
    playTone(ctx, 420, 960, 0.1, 0, 'sine', 0.07);
    playTone(ctx, 640, 1180, 0.09, 0.16, 'sine', 0.06);
    if (form === 'kitty') {
      playTone(ctx, 760, 1080, 0.12, 0.28, 'triangle', 0.045);
    }
    return;
  }

  if (toy === 'snack') {
    // 3 crunchy munch pops + happy reward chord
    playTone(ctx, 320, 680, 0.055, 0, 'triangle', 0.065);
    playTone(ctx, 360, 740, 0.055, 0.14, 'triangle', 0.065);
    playTone(ctx, 420, 860, 0.06, 0.28, 'triangle', 0.065);
    playTone(ctx, 880, 1318, 0.14, 0.44, 'sine', 0.06);
    return;
  }

  // Cheerful offline music-box / celesta pentatonic melody
  const notes = form === 'kitty'
    ? [659.25, 783.99, 987.77, 1174.66, 987.77, 783.99, 659.25, 523.25]
    : [523.25, 659.25, 783.99, 880.0, 1046.5, 880.0, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    playTone(ctx, freq, freq * 1.005, 0.24, idx * 0.22, 'sine', 0.062);
    playTone(ctx, freq * 2, freq * 2, 0.14, idx * 0.22, 'triangle', 0.022);
  });
}

/**
 * Synthesizes a cute short character-specific vocal intro accent right before/alongside speech
 * so each animation form immediately sounds like its own lively character.
 */
function playCharacterSpeechSignature(
  ctx: AudioContext,
  characterForm: CharacterForm,
  emotion: EmotionType,
) {
  if (characterForm === 'kitty') {
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.08);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.19);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1650, now);
    bp.Q.value = 2.2;
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.048, now + 0.03);
    env.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
    osc.connect(bp);
    bp.connect(env);
    if (masterGainNode) env.connect(masterGainNode);
    else env.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
    return;
  }

  if (characterForm === 'bunny') {
    playTone(ctx, 960, 1580, 0.055, 0, 'sine', 0.04);
    playTone(ctx, 1140, 1740, 0.06, 0.06, 'sine', 0.038);
    return;
  }

  if (characterForm === 'chibi_kid') {
    const lift = emotion === 'laughing' || emotion === 'excited' ? 1.1 : 1.0;
    playTone(ctx, 784 * lift, 1046 * lift, 0.055, 0, 'sine', 0.038);
    playTone(ctx, 1046 * lift, 1318 * lift, 0.07, 0.06, 'triangle', 0.035);
    return;
  }

  playTone(ctx, 740, 1020, 0.05, 0, 'sine', 0.035);
  playTone(ctx, 980, 1280, 0.06, 0.055, 'triangle', 0.032);
}

/**
 * Offline child-formant synthesizer routed through masterGainNode -> masterAnalyser.
 * Distinctly voices kitty mews, bunny squeaks, bubbly 4yo toddler babble, and cute EMO child-robot syllables.
 */
function playChildFormantVocalization(
  emotion: EmotionType,
  syllableCount = 2,
  characterForm: CharacterForm = 'visor',
): number {
  const ctx = getAudioContext();
  if (!ctx) return 0;

  if (characterForm === 'kitty') {
    if (syllableCount <= 2) {
      playCatMeow(ctx, emotion);
      return 340;
    }
    const reps = Math.min(4, Math.max(2, Math.ceil(syllableCount / 2)));
    for (let r = 0; r < reps; r++) {
      const tId = window.setTimeout(() => {
        if (sharedAudioCtx) playCatMeow(sharedAudioCtx, emotion);
      }, r * 300);
      activeFormantTimers.push(tId);
    }
    return reps * 320;
  }

  if (characterForm === 'bunny' && syllableCount <= 3) {
    playBunnySqueak(ctx, emotion);
    return 300;
  }

  const formLift =
    characterForm === 'bunny' ? 1.18 : characterForm === 'chibi_kid' ? 1.1 : 1.05;

  const baseF0 =
    (emotion === 'excited' || emotion === 'laughing' || emotion === 'love' || emotion === 'proud'
      ? 620
      : emotion === 'sleepy' || emotion === 'sad'
        ? 465
        : emotion === 'angry' || emotion === 'grumpy' || emotion === 'pout'
          ? 495
          : 550) * formLift;

  const syllableDuration =
    characterForm === 'bunny'
      ? 0.072
      : emotion === 'sleepy' || emotion === 'sad'
        ? 0.13
        : 0.092;
  const gapDuration =
    characterForm === 'bunny' ? 0.032 : emotion === 'sleepy' ? 0.055 : 0.036;
  const totalSec = syllableCount * (syllableDuration + gapDuration);
  activeFormantUntil = Math.max(activeFormantUntil, Date.now() + totalSec * 1000 + 80);

  const f1Centers =
    characterForm === 'chibi_kid'
      ? [980, 1140, 880, 1220, 960]
      : characterForm === 'bunny'
        ? [1060, 1260, 980, 1340, 1120]
        : [900, 1080, 820, 1160, 920];
  const f2Centers =
    characterForm === 'chibi_kid'
      ? [2760, 3120, 2580, 3260, 2900]
      : characterForm === 'bunny'
        ? [2980, 3360, 2820, 3480, 3140]
        : [2560, 2920, 2380, 3080, 2720];

  for (let i = 0; i < syllableCount; i++) {
    const startAt = ctx.currentTime + i * (syllableDuration + gapDuration);
    const stopAt = startAt + syllableDuration;

    const pitchFactor =
      emotion === 'curious' || emotion === 'surprised'
        ? 1 + (i / Math.max(1, syllableCount - 1)) * 0.28
        : emotion === 'sad' || emotion === 'sleepy'
          ? 1 - (i / Math.max(1, syllableCount - 1)) * 0.12
          : 0.96 + ((i % 3) - 1) * 0.11;

    const osc = ctx.createOscillator();
    osc.type = characterForm === 'bunny' ? 'sine' : 'triangle';
    const f0 = baseF0 * pitchFactor;
    osc.frequency.setValueAtTime(f0, startAt);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(260, f0 * (characterForm === 'bunny' ? 1.24 : emotion === 'curious' ? 1.2 : 0.96)),
      stopAt,
    );

    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(f1Centers[i % f1Centers.length], startAt);
    f1.Q.value = 3.1;

    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(f2Centers[i % f2Centers.length], startAt);
    f2.Q.value = 3.8;

    const env = ctx.createGain();
    const peak = syllableCount > 2 ? 0.105 : 0.05;
    env.gain.setValueAtTime(0.0001, startAt);
    env.gain.linearRampToValueAtTime(peak, startAt + 0.016);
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

  if (activeTtsBufferSource) {
    try {
      activeTtsBufferSource.onended = null;
      activeTtsBufferSource.stop();
      activeTtsBufferSource.disconnect();
    } catch {
      // ignore
    }
    activeTtsBufferSource = null;
  }

  if (activeTtsHtmlAudio) {
    try {
      activeTtsHtmlAudio.onended = null;
      activeTtsHtmlAudio.onerror = null;
      activeTtsHtmlAudio.pause();
      activeTtsHtmlAudio.src = '';
    } catch {
      // ignore
    }
    activeTtsHtmlAudio = null;
  }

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
  characterForm: CharacterForm = 'visor',
) {
  if (reqId !== activeTtsRequestId) return;
  const syllables = Math.min(8, Math.max(3, Math.ceil(text.trim().length / 9)));
  fallbackSpeechActive = true;
  onStart?.();
  const durationMs = playChildFormantVocalization(emotion, syllables, characterForm);
  const timerId = window.setTimeout(() => {
    if (reqId !== activeTtsRequestId) return;
    fallbackSpeechActive = false;
    onEnd?.();
  }, Math.max(420, durationMs));
  activeFormantTimers.push(timerId);
}

function decodeBase64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/^data:[^;]+;base64,/, '');
  const binary = window.atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function computeChildVoicePlaybackRate(
  emotion: EmotionType,
  characterForm: CharacterForm = 'visor',
): number {
  const emotionLift =
    emotion === 'excited' || emotion === 'laughing' || emotion === 'love' || emotion === 'proud'
      ? 0.05
      : emotion === 'surprised' || emotion === 'curious' || emotion === 'shy'
        ? 0.03
        : emotion === 'sleepy' || emotion === 'sad'
          ? -0.07
          : emotion === 'pout' || emotion === 'grumpy' || emotion === 'angry'
            ? -0.02
            : 0;

  const formBase =
    characterForm === 'kitty'
      ? 1.44
      : characterForm === 'bunny'
        ? 1.4
        : characterForm === 'chibi_kid'
          ? 1.36
          : 1.32;

  return Math.max(1.22, Math.min(1.5, Number((formBase + emotionLift).toFixed(2))));
}

function getCharacterVocalTractProfile(characterForm: CharacterForm) {
  switch (characterForm) {
    case 'kitty':
      return {
        highpassHz: 280,
        formantHz: 1580,
        formantQ: 1.55,
        formantGainDb: 3.4,
        sparkleHz: 3650,
        sparkleGainDb: 3.2,
      };
    case 'bunny':
      return {
        highpassHz: 260,
        formantHz: 1920,
        formantQ: 1.4,
        formantGainDb: 3.0,
        sparkleHz: 3850,
        sparkleGainDb: 3.4,
      };
    case 'chibi_kid':
      return {
        highpassHz: 240,
        formantHz: 1360,
        formantQ: 1.25,
        formantGainDb: 2.9,
        sparkleHz: 3420,
        sparkleGainDb: 3.0,
      };
    default:
      return {
        highpassHz: 215,
        formantHz: 1700,
        formantQ: 1.3,
        formantGainDb: 2.5,
        sparkleHz: 3300,
        sparkleGainDb: 2.8,
      };
  }
}

async function playChildShiftedAudioBuffer(options: {
  audioBase64: string;
  mimeType: string;
  emotion: EmotionType;
  characterForm: CharacterForm;
  reqId: number;
  onStart?: () => void;
  onEnd?: () => void;
}): Promise<boolean> {
  const { audioBase64, mimeType, emotion, characterForm, reqId, onStart, onEnd } = options;
  const childPlaybackRate = computeChildVoicePlaybackRate(emotion, characterForm);
  const bytes = decodeBase64ToBytes(audioBase64);
  const ctx = getAudioContext();

  if (ctx) {
    try {
      if ((ctx.state as string) !== 'running') {
        await ctx.resume();
      }
      const arrayBuf = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(arrayBuf).set(bytes);
      const decoded = await ctx.decodeAudioData(arrayBuf);
      if (reqId !== activeTtsRequestId) return true;

      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.playbackRate.value = childPlaybackRate;

      // Remove adult chest resonance & shape character-specific child vocal-tract formants
      const tract = getCharacterVocalTractProfile(characterForm);
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = tract.highpassHz;
      highpass.Q.value = 0.72;

      const formant = ctx.createBiquadFilter();
      formant.type = 'peaking';
      formant.frequency.value = tract.formantHz;
      formant.Q.value = tract.formantQ;
      formant.gain.value = tract.formantGainDb;

      const sparkle = ctx.createBiquadFilter();
      sparkle.type = 'peaking';
      sparkle.frequency.value = tract.sparkleHz;
      sparkle.Q.value = 0.9;
      sparkle.gain.value = tract.sparkleGainDb;

      src.connect(highpass);
      highpass.connect(formant);
      formant.connect(sparkle);
      if (masterGainNode) {
        sparkle.connect(masterGainNode);
      } else {
        sparkle.connect(ctx.destination);
      }

      const effectiveDurationMs = (decoded.duration / childPlaybackRate) * 1000;
      activeTtsBufferSource = src;
      activeFormantUntil = Date.now() + effectiveDurationMs + 160;
      playCharacterSpeechSignature(ctx, characterForm, emotion);
      onStart?.();

      let ended = false;
      const finishBuffer = () => {
        if (ended) return;
        ended = true;
        if (activeTtsBufferSource === src) {
          activeTtsBufferSource = null;
        }
        activeFormantUntil = 0;
        if (reqId === activeTtsRequestId) {
          onEnd?.();
        }
      };

      src.onended = finishBuffer;
      src.start();
      const safetyId = window.setTimeout(
        finishBuffer,
        Math.max(1500, Math.round(effectiveDurationMs) + 600),
      );
      activeFormantTimers.push(safetyId);
      return true;
    } catch {
      // Fall through to HTMLAudioElement playback
    }
  }

  const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
  audio.playbackRate = childPlaybackRate;
  const pitchAudio = audio as HTMLAudioElement & {
    preservesPitch?: boolean;
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  pitchAudio.preservesPitch = false;
  pitchAudio.mozPreservesPitch = false;
  pitchAudio.webkitPreservesPitch = false;

  activeTtsHtmlAudio = audio;
  let finished = false;
  const finishHtml = () => {
    if (finished) return;
    finished = true;
    fallbackSpeechActive = false;
    if (activeTtsHtmlAudio === audio) {
      activeTtsHtmlAudio = null;
    }
    if (reqId === activeTtsRequestId) {
      onEnd?.();
    }
  };
  audio.onplay = () => {
    if (reqId !== activeTtsRequestId) return;
    fallbackSpeechActive = true;
    onStart?.();
  };
  audio.onended = finishHtml;
  audio.onerror = finishHtml;
  await audio.play();
  return true;
}

async function tryPlayGeminiTts(
  text: string,
  emotion: EmotionType,
  reqId: number,
  onStart?: () => void,
  onEnd?: () => void,
  characterForm: CharacterForm = 'visor',
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  if (Date.now() < ttsServerCooldownUntil) {
    return false;
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 7500);
  try {
    const resp = await fetch('/api/companion/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, emotion, characterForm }),
      signal: controller.signal,
    });
    window.clearTimeout(timeoutId);

    if (reqId !== activeTtsRequestId) return true;

    if (!resp.ok) {
      if (resp.status === 429 || resp.status === 503) {
        ttsServerCooldownUntil = Date.now() + 10 * 60 * 1000;
      }
      return false;
    }

    const data = (await resp.json()) as {
      audioBase64?: string | null;
      mimeType?: string;
      fallback?: boolean;
      quotaExceeded?: boolean;
    };

    if (data.quotaExceeded || data.fallback || !data.audioBase64) {
      if (data.quotaExceeded) {
        ttsServerCooldownUntil = Date.now() + 10 * 60 * 1000;
      }
      return false;
    }

    if (reqId !== activeTtsRequestId) return true;

    return await playChildShiftedAudioBuffer({
      audioBase64: data.audioBase64,
      mimeType: data.mimeType || 'audio/wav',
      emotion,
      characterForm,
      reqId,
      onStart,
      onEnd,
    });
  } catch {
    window.clearTimeout(timeoutId);
    return false;
  }
}

async function tryPlayAndroidNativeChildTts(
  text: string,
  emotion: EmotionType,
  reqId: number,
  onStart?: () => void,
  onEnd?: () => void,
  characterForm: CharacterForm = 'visor',
): Promise<boolean> {
  if (!isNativeSpeechSupported()) return false;
  try {
    const nativeRate =
      characterForm === 'bunny' ? 0.82 : emotion === 'sleepy' || emotion === 'sad' ? 0.72 : 0.76;
    const res = await NativeSpeech.synthesizeSpeech({
      text,
      language: 'id-ID',
      rate: nativeRate,
      pitch: 1.24,
    });
    if (reqId !== activeTtsRequestId) return true;
    if (!res.available || !res.audioBase64) return false;

    return await playChildShiftedAudioBuffer({
      audioBase64: res.audioBase64,
      mimeType: res.mimeType || 'audio/wav',
      emotion,
      characterForm,
      reqId,
      onStart,
      onEnd,
    });
  } catch {
    return false;
  }
}

async function resolveSpeechSynthesisVoices(): Promise<SpeechSynthesisVoice[]> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return [];
  const existing = window.speechSynthesis.getVoices();
  if (existing.length > 0) return existing;

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener?.('voiceschanged', finish);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener?.('voiceschanged', finish);
    window.setTimeout(finish, 220);
  });
}

/**
 * Multi-tier childlike & character-matched voice synthesizer:
 * 1. Gemini TTS (`/api/companion/tts`) routed through Web Audio child-formant & pitch shifter.
 * 2. Android 10–16 native offline `TextToSpeech` synthesized WAV routed through Web Audio child-formant shifter.
 * 3. On-device SpeechSynthesis (pitched up to 2.0) + character-matched vocal motif.
 * 4. Offline child/animal formant synthesis fallback when TTS engines are absent.
 */
export async function speakCuteAiVoice(
  text: string,
  emotion: EmotionType,
  enabled: boolean,
  onStart?: () => void,
  onEnd?: () => void,
  characterForm: CharacterForm = 'visor',
) {
  if (!enabled || !text.trim()) return;

  stopActiveSpeech();
  const reqId = ++activeTtsRequestId;

  const playedGeminiTts = await tryPlayGeminiTts(
    text,
    emotion,
    reqId,
    onStart,
    onEnd,
    characterForm,
  );
  if (playedGeminiTts || reqId !== activeTtsRequestId) {
    return;
  }

  const playedAndroidNativeChildTts = await tryPlayAndroidNativeChildTts(
    text,
    emotion,
    reqId,
    onStart,
    onEnd,
    characterForm,
  );
  if (playedAndroidNativeChildTts || reqId !== activeTtsRequestId) {
    return;
  }

  // Play a gentle onset chirp matched to the active form (kitty meow / bunny squeak / child chirp)
  const ctx = getAudioContext();
  if (ctx) {
    playCharacterSpeechSignature(ctx, characterForm, emotion);
  }

  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd, characterForm);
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
    const voices = await resolveSpeechSynthesisVoices();
    if (reqId !== activeTtsRequestId) return;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'id-ID';
    const basePitch =
      emotion === 'sleepy' || emotion === 'sad'
        ? 1.9
        : 2.0;
    utterance.pitch =
      characterForm === 'visor'
        ? basePitch
        : 2.0;

    const baseRate =
      emotion === 'sleepy' || emotion === 'sad'
        ? 0.96
        : emotion === 'excited' || emotion === 'laughing'
          ? 1.12
          : 1.07;
    utterance.rate =
      characterForm === 'bunny'
        ? Math.min(1.18, baseRate + 0.05)
        : characterForm === 'kitty'
          ? Math.min(1.14, baseRate + 0.02)
          : baseRate;

    const idVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('id'));
    const chosenVoice =
      idVoices.find((v) => v.localService && /female|gadis|damayanti/i.test(v.name)) ||
      idVoices.find((v) => v.localService) ||
      idVoices.find((v) => /female|gadis|damayanti|google/i.test(v.name)) ||
      idVoices[0];
    if (chosenVoice) {
      utterance.voice = chosenVoice;
    }

    // Allow up to 2.2s for browser/Android speechSynthesis to initialize before falling back
    startWatchdog = window.setTimeout(() => {
      if (!started && !finished && reqId === activeTtsRequestId) {
        finished = true;
        clearTimers();
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
        speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd, characterForm);
      }
    }, 2200);

    safetyTimer = window.setTimeout(finishOnce, Math.max(5500, text.length * 160));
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
        speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd, characterForm);
      } else {
        finishOnce();
      }
    };

    window.speechSynthesis.speak(utterance);
  } catch {
    if (!finished && reqId === activeTtsRequestId) {
      finished = true;
      clearTimers();
      speakOfflineFormantCadence(text, emotion, reqId, onStart, onEnd, characterForm);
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

