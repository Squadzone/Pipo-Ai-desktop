import React, { useEffect, useRef, useState } from 'react';
import {
  Battery,
  BatteryCharging,
  Camera,
  CameraOff,
  Mic,
  Send,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  EMOTION_META,
  classifyVisorZone,
  computeEmotionNeonProfile,
  deriveSituationalBackdrop,
  formatClockParts,
  zoneToAction,
  type EmotionType,
  type TactileAction,
} from '../companion/emotionEngine';
import {
  CHARACTER_ACTION_LABELS,
  CHARACTER_FORM_META,
  INITIAL_CHARACTER_BEHAVIOR,
  INITIAL_CHARACTER_KINEMATICS,
  stepCharacterKinematics,
  type CharacterBehaviorState,
  type CharacterForm,
  type CharacterKinematicsFrame,
} from '../companion/characterBehavior';
import type { BatterySnapshot } from '../hooks/useDeviceSensors';
import { computeFaceRigFrame, type FaceRigFrame } from '../companion/faceRig';
import type { CameraGesture } from '../companion/gestureRecognizer';
import { sampleAudioTelemetry, type AudioTelemetry } from '../companion/soundSynth';
import { AnimatedCharacterForm } from './AnimatedCharacterForm';
import { CircularAudioVisualizer, FaceExpressionOverlays } from './FaceExpressionOverlays';
import { EmotionStatusBar } from './EmotionStatusBar';

interface SensoryVisorProps {
  name: string;
  emotion: EmotionType;
  statusLine: string;
  weatherSummary: string | null;
  mood: number;
  energy: number;
  battery: BatterySnapshot;
  cameraVideoRef: React.RefObject<HTMLVideoElement | null>;
  isCameraActive: boolean;
  cameraGaze: { x: number; y: number } | null;
  motionDetected: boolean;
  activeGesture: CameraGesture | null;
  isListening: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  isAudioMuted: boolean;
  noticeText: string | null;
  characterBehavior?: CharacterBehaviorState;
  onSelectForm?: (form: CharacterForm) => void;
  onToggleCamera?: () => void;
  onTouchSense: (action: TactileAction, touchXNorm?: number | null) => void;
  onTouchWake?: () => void;
  onTalkClick?: () => void;
  onSendText?: (text: string) => void;
  onToggleMute?: () => void;
}

const EMPTY_TELEMETRY: AudioTelemetry = {
  bins: new Array(28).fill(0),
  waveform: new Array(32).fill(0),
  energy: 0,
  pitchCentroid: 0.5,
  hasLiveSignal: false,
};

export const SensoryVisor: React.FC<SensoryVisorProps> = ({
  name,
  emotion,
  statusLine,
  weatherSummary,
  mood,
  energy,
  battery,
  cameraVideoRef,
  isCameraActive,
  cameraGaze,
  motionDetected,
  activeGesture,
  isListening,
  isSpeaking,
  isThinking,
  isAudioMuted,
  noticeText,
  characterBehavior = INITIAL_CHARACTER_BEHAVIOR,
  onSelectForm,
  onToggleCamera,
  onTouchSense,
  onTouchWake,
  onTalkClick,
  onSendText,
  onToggleMute,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [draftText, setDraftText] = useState('');
  const [pointerGaze, setPointerGaze] = useState<{ x: number; y: number } | null>(null);
  const [idleGaze, setIdleGaze] = useState({ x: 0, y: 0 });
  const [smoothGaze, setSmoothGaze] = useState({ x: 0, y: 0 });
  const [rig, setRig] = useState<FaceRigFrame>(() =>
    computeFaceRigFrame({
      emotion,
      timeSec: 0,
      blinkAmount: 0,
      lowEnergyMode: false,
    }),
  );
  const [kinematics, setKinematics] = useState<CharacterKinematicsFrame>(INITIAL_CHARACTER_KINEMATICS);
  const [audioTelemetry, setAudioTelemetry] = useState<AudioTelemetry>(EMPTY_TELEMETRY);
  const [touchRipple, setTouchRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const [strokeTarget, setStrokeTarget] = useState<{ x: number; y: number } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const targetGazeRef = useRef({ x: 0, y: 0 });
  const smoothGazeRef = useRef({ x: 0, y: 0 });
  const prevRigRef = useRef<FaceRigFrame | null>(null);
  const prevKinematicsRef = useRef<CharacterKinematicsFrame | null>(null);
  const characterBehaviorRef = useRef<CharacterBehaviorState>(characterBehavior);
  const emotionRef = useRef<EmotionType>(emotion);
  const isListeningRef = useRef(isListening);
  const isSpeakingRef = useRef(isSpeaking);
  const lowEnergyRef = useRef(false);
  const swipeDistanceRef = useRef(0);
  const lastPointerPosRef = useRef<{ x: number; y: number } | null>(null);
  const pointerDownRef = useRef(false);
  const didStrokeMoveRef = useRef(false);
  const strokeTargetRef = useRef<{ x: number; y: number } | null>(null);
  const strokeClearTimerRef = useRef<number | null>(null);
  const touchRippleTimerRef = useRef<number | null>(null);

  characterBehaviorRef.current = characterBehavior;
  emotionRef.current = emotion;
  isListeningRef.current = isListening;
  isSpeakingRef.current = isSpeaking;

  useEffect(() => {
    return () => {
      if (strokeClearTimerRef.current !== null) {
        window.clearTimeout(strokeClearTimerRef.current);
      }
      if (touchRippleTimerRef.current !== null) {
        window.clearTimeout(touchRippleTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Autonomous organic micro-saccades & glances
  useEffect(() => {
    if (emotion !== 'idle' && emotion !== 'curious' && emotion !== 'thinking' && emotion !== 'pout') {
      setIdleGaze({ x: 0, y: 0 });
      return;
    }
    const timer = window.setInterval(() => {
      if (emotion === 'thinking') {
        setIdleGaze({ x: (Math.random() - 0.5) * 18, y: -8 });
      } else if (emotion === 'pout') {
        setIdleGaze({ x: -10 + (Math.random() - 0.5) * 4, y: 2 });
      } else {
        setIdleGaze({
          x: (Math.random() - 0.5) * 16,
          y: (Math.random() - 0.5) * 9,
        });
      }
    }, 1500);
    return () => window.clearInterval(timer);
  }, [emotion]);

  targetGazeRef.current = pointerGaze ?? cameraGaze ?? idleGaze;

  // 60fps continuous anime kinematics loop (squash-stretch blink, overlapping action, gaze easing)
  useEffect(() => {
    let rafId = 0;
    let lastTick = performance.now();
    const startMs = lastTick;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;

    let nextBlinkAt = startMs + 1800 + Math.random() * 2000;
    let blinkStartAt = -1;
    let blinkDuration = 165;
    let queuedDoubleBlink = false;

    const loop = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (ts - lastTick) / 1000));
      lastTick = ts;

      // Smooth gaze interpolation
      const tx = targetGazeRef.current.x;
      const ty = targetGazeRef.current.y;
      const curr = smoothGazeRef.current;
      const dx = tx - curr.x;
      const dy = ty - curr.y;

      if (Math.abs(dx) > 0.05 || Math.abs(dy) > 0.05) {
        const next = {
          x: curr.x + dx * Math.min(1, dt * 11),
          y: curr.y + dy * Math.min(1, dt * 11),
        };
        smoothGazeRef.current = next;
        setSmoothGaze(next);
      }

      const activeEmotion = emotionRef.current;
      const canBlink =
        !reducedMotion &&
        activeEmotion !== 'sleepy' &&
        activeEmotion !== 'love' &&
        activeEmotion !== 'happy' &&
        activeEmotion !== 'proud' &&
        activeEmotion !== 'laughing' &&
        activeEmotion !== 'disgusted';

      let blinkAmount = 0;
      if (canBlink) {
        if (blinkStartAt < 0 && ts >= nextBlinkAt) {
          blinkStartAt = ts;
          blinkDuration = queuedDoubleBlink ? 135 : 170;
        }
        if (blinkStartAt >= 0) {
          const progress = (ts - blinkStartAt) / blinkDuration;
          if (progress >= 1) {
            blinkStartAt = -1;
            if (!queuedDoubleBlink && Math.random() < 0.24) {
              queuedDoubleBlink = true;
              nextBlinkAt = ts + 95;
            } else {
              queuedDoubleBlink = false;
              nextBlinkAt = ts + 2100 + Math.random() * 2800;
            }
          } else {
            // Smooth sine-squared curve: fast snap shut, gentle elastic open
            const s = Math.sin(progress * Math.PI);
            blinkAmount = s * s;
          }
        }
      } else {
        blinkStartAt = -1;
        queuedDoubleBlink = false;
      }

      const timeSec = reducedMotion ? 0.25 : (ts - startMs) / 1000;
      const telemetry = sampleAudioTelemetry({
        isListening: isListeningRef.current,
        isSpeaking: isSpeakingRef.current || activeEmotion === 'speaking',
        timeSec,
      });
      setAudioTelemetry(telemetry);

      const nextRig = computeFaceRigFrame({
        emotion: activeEmotion,
        timeSec,
        blinkAmount,
        lowEnergyMode: lowEnergyRef.current,
        isSpeaking: isSpeakingRef.current || activeEmotion === 'speaking',
        speakingAmplitude: telemetry.energy,
        speakingPitch: telemetry.pitchCentroid,
        strokeLean: strokeTargetRef.current,
        eyesClosed: strokeTargetRef.current !== null,
        prevFrame: reducedMotion ? null : prevRigRef.current,
        dt,
      });
      prevRigRef.current = nextRig;
      setRig(nextRig);

      const nextKinematics = stepCharacterKinematics({
        behavior: characterBehaviorRef.current,
        prevFrame: prevKinematicsRef.current,
        emotion: activeEmotion,
        timeSec,
        dt,
        reducedMotion,
      });
      prevKinematicsRef.current = nextKinematics;
      setKinematics(nextKinematics);

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const getNormalizedCoords = (clientX: number, clientY: number) => {
    if (!stageRef.current) return { nx: 0, ny: 0 };
    const rect = stageRef.current.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2));
    const ny = Math.max(-1, Math.min(1, ((clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2));
    return { nx, ny };
  };

  const clearStrokeSoon = (delayMs: number) => {
    if (strokeClearTimerRef.current !== null) {
      window.clearTimeout(strokeClearTimerRef.current);
    }
    strokeClearTimerRef.current = window.setTimeout(() => {
      strokeClearTimerRef.current = null;
      strokeTargetRef.current = null;
      setStrokeTarget(null);
    }, delayMs);
  };

  const updatePointerGaze = (clientX: number, clientY: number) => {
    if (!stageRef.current) return;
    const { nx, ny } = getNormalizedCoords(clientX, clientY);
    setPointerGaze({
      x: Math.max(-14, Math.min(14, nx * 14)),
      y: Math.max(-8, Math.min(8, ny * 8)),
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (strokeClearTimerRef.current !== null) {
      window.clearTimeout(strokeClearTimerRef.current);
      strokeClearTimerRef.current = null;
    }
    pointerDownRef.current = true;
    swipeDistanceRef.current = 0;
    didStrokeMoveRef.current = false;
    lastPointerPosRef.current = { x: e.clientX, y: e.clientY };
    updatePointerGaze(e.clientX, e.clientY);
    onTouchWake?.();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    updatePointerGaze(e.clientX, e.clientY);
    if (!pointerDownRef.current || !lastPointerPosRef.current) return;

    const dx = e.clientX - lastPointerPosRef.current.x;
    const dy = e.clientY - lastPointerPosRef.current.y;
    swipeDistanceRef.current += Math.hypot(dx, dy);
    lastPointerPosRef.current = { x: e.clientX, y: e.clientY };

    if (didStrokeMoveRef.current || swipeDistanceRef.current > 10) {
      didStrokeMoveRef.current = true;
      const { nx, ny } = getNormalizedCoords(e.clientX, e.clientY);
      const nextTarget = { x: nx, y: ny };
      strokeTargetRef.current = nextTarget;
      setStrokeTarget(nextTarget);
      clearStrokeSoon(650);
    }

    if (swipeDistanceRef.current > 34) {
      swipeDistanceRef.current = 0;
      const { nx } = getNormalizedCoords(e.clientX, e.clientY);
      onTouchSense('stroke', nx);
    }
  };

  const handlePointerUpOrCancel = () => {
    pointerDownRef.current = false;
    lastPointerPosRef.current = null;
    if (strokeTargetRef.current !== null) {
      clearStrokeSoon(480);
    }
  };

  const handleVisorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (didStrokeMoveRef.current) {
      didStrokeMoveRef.current = false;
      return;
    }
    if (!stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const relX = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const relY = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    const nx = relX * 2 - 1;

    if (touchRippleTimerRef.current !== null) {
      window.clearTimeout(touchRippleTimerRef.current);
    }
    setTouchRipple({ x: relX * 100, y: relY * 100, key: Date.now() });
    touchRippleTimerRef.current = window.setTimeout(() => {
      touchRippleTimerRef.current = null;
      setTouchRipple(null);
    }, 420);

    onTouchWake?.();
    const zone = classifyVisorZone(relX, relY);
    onTouchSense(zoneToAction(zone), nx);
  };

  const handleVisorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTouchSense('pet');
    }
  };

  const clock = formatClockParts(now);
  const meta = EMOTION_META[emotion];
  const accent = meta.accentHex;
  const backdrop = deriveSituationalBackdrop({
    hour: now.getHours(),
    weatherSummary,
    energy,
    batteryLevel: battery.level,
    batteryCharging: battery.charging,
  });
  lowEnergyRef.current = backdrop.lowEnergyMode;

  const renderBrow = (side: 'left' | 'right') => {
    const cx = side === 'left' ? 148 : 292;
    const cy = 145;
    const gx = cx + smoothGaze.x * 0.72;
    const gy = cy + smoothGaze.y * 0.65;
    const browY = side === 'left' ? rig.leftBrowY : rig.rightBrowY;
    const browAngle = side === 'left' ? rig.leftBrowAngle : rig.rightBrowAngle;

    if (emotion === 'sleepy' || emotion === 'disgusted' || emotion === 'laughing') {
      return null;
    }

    const isAngryOrPout = emotion === 'angry' || emotion === 'pout' || emotion === 'grumpy';
    const isWorried = emotion === 'sad' || emotion === 'scared';

    return (
      <g
        key={`brow-${side}`}
        transform={`translate(${gx}, ${gy - 49 + browY}) rotate(${browAngle})`}
      >
        {isAngryOrPout && (
          <line
            x1="-36"
            y1="2"
            x2="36"
            y2="2"
            stroke="#050608"
            strokeWidth={emotion === 'angry' ? 14 : 11}
            strokeLinecap="round"
          />
        )}
        <path
          d={
            isWorried
              ? 'M -33 3 Q 0 -7 33 3'
              : isAngryOrPout
                ? 'M -34 0 L 34 0'
                : 'M -30 2 Q 0 -6 30 2'
          }
          stroke={accent}
          strokeWidth={emotion === 'angry' ? 7.5 : 5.5}
          strokeLinecap="round"
          fill="none"
          opacity={emotion === 'idle' || emotion === 'focus' ? 0.55 : 0.92}
        />
      </g>
    );
  };

  const renderEye = (side: 'left' | 'right') => {
    const cx = side === 'left' ? 148 : 292;
    const cy = 145;
    const gx = cx + smoothGaze.x;
    const gy = cy + smoothGaze.y;
    const scaleX = side === 'left' ? rig.leftEyeScaleX : rig.rightEyeScaleX;
    const scaleY = side === 'left' ? rig.leftEyeScaleY : rig.rightEyeScaleY;

    const pupilDx = smoothGaze.x * 0.28 + rig.pupilJitterX;
    const pupilDy = smoothGaze.y * 0.28 + rig.pupilJitterY;
    const irisR = 14.5 * rig.irisScale;
    const sparkleAlpha = 0.72 + rig.sparklePulse * 0.26;

    // Blissfully closed eyes while being stroked across the screen
    if (strokeTarget !== null) {
      return (
        <g key={side} transform={`translate(${gx}, ${gy + 2}) scale(${scaleX}, 1)`}>
          <path
            d="M -38 2 Q 0 18 38 2"
            stroke={accent}
            strokeWidth="9.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={side === 'left' ? 'M -35 3 L -44 -2' : 'M 35 3 L 44 -2'}
            stroke={accent}
            strokeWidth="4.5"
            strokeLinecap="round"
            opacity="0.88"
          />
        </g>
      );
    }

    // Smooth closed eyelid during peak of squash-stretch blink
    if (
      rig.lidClosure > 0.74 &&
      emotion !== 'disgusted' &&
      emotion !== 'laughing' &&
      emotion !== 'happy' &&
      emotion !== 'love' &&
      emotion !== 'sleepy'
    ) {
      return (
        <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, 1)`}>
          <path
            d="M -38 0 Q 0 11 38 0"
            stroke={accent}
            strokeWidth="8.5"
            strokeLinecap="round"
            fill="none"
          />
          <path
            d={side === 'left' ? 'M -34 2 L -43 -4' : 'M 34 2 L 43 -4'}
            stroke={accent}
            strokeWidth="4.5"
            strokeLinecap="round"
            opacity="0.85"
          />
        </g>
      );
    }

    switch (emotion) {
      case 'happy':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <path
              d="M -36 10 Q 0 -32 36 10"
              stroke={accent}
              strokeWidth="11"
              strokeLinecap="round"
              fill="none"
            />
          </g>
        );
      case 'proud':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <path
              d="M -36 6 Q 0 -24 36 6"
              stroke={accent}
              strokeWidth="11.5"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M -28 12 Q 0 -4 28 12"
              stroke="#FEF3C7"
              strokeWidth="3.5"
              strokeLinecap="round"
              fill="none"
              opacity="0.72"
            />
          </g>
        );
      case 'laughing':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <path
              d="M -36 12 Q 0 -36 36 12"
              stroke={accent}
              strokeWidth="12"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M -26 14 Q 0 -6 26 14"
              stroke={accent}
              strokeWidth="4"
              strokeLinecap="round"
              fill="none"
              opacity="0.48"
            />
          </g>
        );
      case 'love': {
        const beat = 1 + (rig.irisScale - 1) * 0.55;
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX * beat}, ${scaleY * beat})`}>
            <path
              d="M 0 30 C -46 -2 -32 -38 0 -12 C 32 -38 46 -2 0 30 Z"
              fill={accent}
            />
            <circle cx="-13" cy="-11" r="4.5" fill="#FFFFFF" opacity={sparkleAlpha} />
          </g>
        );
      }
      case 'shy':
        return (
          <g key={side} transform={`translate(${gx + 7}, ${gy + 6}) scale(${scaleX}, ${scaleY})`}>
            <path
              d="M -32 6 Q 0 -18 32 6"
              stroke={accent}
              strokeWidth="9.5"
              strokeLinecap="round"
              fill="none"
            />
          </g>
        );
      case 'sleepy':
        return (
          <g key={side} transform={`translate(${gx}, ${gy})`}>
            <rect x="-35" y="-6" width="70" height="14" rx="7" fill={accent} opacity="0.82" />
            <path
              d="M -36 -4 Q 0 5 36 -4"
              stroke="#050608"
              strokeWidth="4"
              fill="none"
            />
          </g>
        );
      case 'surprised':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <circle cx="0" cy="0" r="39" fill={accent} />
            <circle cx={pupilDx * 0.5} cy={pupilDy * 0.5} r={16 * rig.irisScale} fill="#050608" />
            <circle cx={-12 + pupilDx * 0.4} cy={-14 + pupilDy * 0.4} r="7.5" fill="#FFFFFF" opacity={sparkleAlpha} />
            <circle cx={11 + pupilDx * 0.4} cy={11 + pupilDy * 0.4} r="3.5" fill="#FFFFFF" opacity="0.72" />
          </g>
        );
      case 'scared':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <circle cx="0" cy="0" r="37" fill={accent} opacity="0.92" />
            <circle
              cx={(side === 'left' ? -3 : 3) + pupilDx}
              cy={2 + pupilDy}
              r={14 * rig.irisScale}
              fill="#050608"
            />
            <circle cx={-10 + pupilDx * 0.5} cy={-14 + pupilDy * 0.5} r="5.5" fill="#FFFFFF" opacity={sparkleAlpha} />
          </g>
        );
      case 'angry':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <rect x="-34" y="-16" width="68" height="38" rx="16" fill={accent} />
            <circle
              cx={(side === 'left' ? 5 : -5) + pupilDx * 0.6}
              cy={5 + pupilDy * 0.6}
              r={10.5 * rig.irisScale}
              fill="#050608"
            />
            <circle
              cx={(side === 'left' ? 1 : -9) + pupilDx * 0.4}
              cy={1 + pupilDy * 0.4}
              r="3.5"
              fill="#FFFFFF"
              opacity={sparkleAlpha}
            />
          </g>
        );
      case 'pout':
      case 'grumpy': {
        const lookAside = emotion === 'pout' ? -6 : 0;
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <rect x="-32" y="-14" width="64" height="40" rx="18" fill={accent} />
            <circle
              cx={lookAside + pupilDx * 0.75}
              cy={6 + pupilDy * 0.6}
              r={10.5 * rig.irisScale}
              fill="#050608"
              opacity="0.78"
            />
            <circle
              cx={lookAside - 4 + pupilDx * 0.5}
              cy={1 + pupilDy * 0.5}
              r="3.8"
              fill="#FFFFFF"
              opacity={sparkleAlpha}
            />
          </g>
        );
      }
      case 'disgusted': {
        const dir = side === 'left' ? 1 : -1;
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <path
              d={`M ${-26 * dir} -22 L ${22 * dir} 0 L ${-26 * dir} 22`}
              stroke={accent}
              strokeWidth="10"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
        );
      }
      case 'sad': {
        const tearY = 30 + rig.tearProgress * 34;
        const tearAlpha = Math.sin(rig.tearProgress * Math.PI);
        const tearX = side === 'left' ? -15 : 15;
        return (
          <g key={side}>
            <g transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
              <rect x="-30" y="-18" width="60" height="52" rx="26" fill={accent} opacity="0.9" />
              <circle cx={pupilDx * 0.55} cy={9 + pupilDy * 0.55} r={11.5 * rig.irisScale} fill="#050608" opacity="0.58" />
              <circle cx={-9 + pupilDx * 0.35} cy={-5 + pupilDy * 0.35} r="8" fill="#FFFFFF" opacity={sparkleAlpha} />
              <circle cx={10 + pupilDx * 0.35} cy={18 + pupilDy * 0.35} r="4.8" fill="#E0F2FE" opacity="0.88" />
            </g>
            {/* Smooth anime tear sliding down cheek */}
            <path
              d={`M ${gx + tearX} ${gy + tearY} C ${gx + tearX - 6} ${gy + tearY + 11} ${gx + tearX + 6} ${gy + tearY + 11} ${gx + tearX} ${gy + tearY} Z`}
              fill="#93C5FD"
              opacity={Math.max(0, tearAlpha * 0.92)}
            />
          </g>
        );
      }
      case 'listening':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <rect x="-35" y="-41" width="70" height="82" rx="33" fill={accent} />
            <circle cx={pupilDx * 0.6} cy={pupilDy * 0.6} r={irisR} fill="#050608" opacity="0.28" />
            <circle cx={-12 + pupilDx * 0.4} cy={-18 + pupilDy * 0.4} r="9" fill="#FFFFFF" opacity={sparkleAlpha} />
            <circle cx={11 + pupilDx * 0.4} cy={14 + pupilDy * 0.4} r="4" fill="#FFFFFF" opacity="0.55" />
          </g>
        );
      case 'excited':
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <rect x="-35" y="-41" width="70" height="82" rx="33" fill={accent} />
            <circle cx={pupilDx * 0.5} cy={pupilDy * 0.5} r={irisR * 0.9} fill="#050608" opacity="0.18" />
            <circle cx={-11 + pupilDx * 0.35} cy={-16 + pupilDy * 0.35} r="11" fill="#FFFFFF" opacity={sparkleAlpha} />
            <circle cx={14 + pupilDx * 0.35} cy={12 + pupilDy * 0.35} r="6" fill="#FFFFFF" opacity="0.78" />
          </g>
        );
      default:
        return (
          <g key={side} transform={`translate(${gx}, ${gy}) scale(${scaleX}, ${scaleY})`}>
            <rect x="-33" y="-40" width="66" height="80" rx="30" fill={accent} />
            <circle cx={pupilDx} cy={pupilDy} r={irisR} fill="#050608" opacity="0.26" />
            <circle cx={-11 + pupilDx * 0.45} cy={-17 + pupilDy * 0.45} r="9" fill="#FFFFFF" opacity={sparkleAlpha} />
            <circle cx={12 + pupilDx * 0.45} cy={14 + pupilDy * 0.45} r="4" fill="#FFFFFF" opacity="0.54" />
          </g>
        );
    }
  };

  const renderMouth = () => {
    const mx = 220 + smoothGaze.x * 0.42;
    const my = 217 + smoothGaze.y * 0.32;
    const halfW = 22 * rig.mouthWidth;
    const openH = 26 * rig.mouthOpen;
    const curve = rig.mouthCurve;
    const mouthSpeaking = isSpeaking || emotion === 'speaking';

    if (emotion === 'disgusted') {
      const waveA = Math.sin(rig.vomitPhase * 7.5) * 4;
      const waveB = Math.cos(rig.vomitPhase * 9.2) * 5;
      return (
        <g>
          <ellipse
            cx={mx}
            cy={my + 2}
            rx={18 + rig.mouthOpen * 6}
            ry={8 + rig.mouthOpen * 8}
            fill="#1A2E05"
            stroke={accent}
            strokeWidth="5.5"
          />
          <path
            d={`M ${mx - 12} ${my + 6} C ${mx - 17 + waveA} ${my + 22} ${mx - 9 + waveB} ${my + 40} ${mx + waveA * 0.5} ${my + 45} C ${mx + 9 + waveB} ${my + 40} ${mx + 17 + waveA} ${my + 22} ${mx + 12} ${my + 6} Z`}
            fill="#84CC16"
            opacity="0.92"
          />
          <circle cx={mx - 10 + waveB} cy={my + 48 + Math.abs(waveA)} r="4" fill="#A3E635" opacity="0.85" />
          <circle cx={mx + 11 - waveA} cy={my + 44 + Math.abs(waveB)} r="3.2" fill="#A3E635" opacity="0.8" />
        </g>
      );
    }

    const isPositiveSpeakingEmotion =
      emotion === 'speaking' ||
      emotion === 'happy' ||
      emotion === 'excited' ||
      emotion === 'proud' ||
      emotion === 'love' ||
      emotion === 'curious' ||
      emotion === 'idle' ||
      emotion === 'focus' ||
      emotion === 'listening';

    if (emotion === 'laughing' || (mouthSpeaking && rig.mouthOpen > 0.18 && isPositiveSpeakingEmotion)) {
      const topOffset = emotion === 'laughing' ? -6 : -3;
      const bottomY = my + topOffset + Math.max(10, openH * 1.15);
      return (
        <g>
          <path
            d={`M ${mx - halfW} ${my + topOffset} Q ${mx} ${my + topOffset + (emotion === 'laughing' ? 4 : 1)} ${mx + halfW} ${my + topOffset} Q ${mx} ${bottomY} ${mx - halfW} ${my + topOffset} Z`}
            fill={accent}
          />
          {openH > 9 && (
            <ellipse
              cx={mx}
              cy={my + topOffset + openH * 0.45}
              rx={Math.max(5, halfW * 0.44)}
              ry={Math.max(3, openH * 0.22)}
              fill="#FB7185"
              opacity="0.88"
            />
          )}
        </g>
      );
    }

    if (emotion === 'surprised') {
      return (
        <ellipse
          cx={mx}
          cy={my + 2}
          rx={9 + rig.mouthOpen * 6}
          ry={10 + rig.mouthOpen * 8}
          fill={accent}
          opacity="0.92"
        />
      );
    }

    if (emotion === 'sleepy') {
      return (
        <ellipse
          cx={mx}
          cy={my + 4}
          rx={7 + rig.mouthOpen * 4}
          ry={3.5 + rig.mouthOpen * 6}
          fill={accent}
          opacity="0.76"
        />
      );
    }

    // Preserve angry, pout, grumpy, sad, scared, shy, thinking expressions while mouth opens to speak
    if (mouthSpeaking && rig.mouthOpen > 0.16) {
      const openRy = Math.max(5, rig.mouthOpen * 13);
      const isFrown = curve < 0;
      const cornerY = my + (isFrown ? 5 : 1);
      const topCtrlY = my + (isFrown ? -5 : 2);
      const botCtrlY = my + (isFrown ? 4 + openRy * 0.85 : openRy * 1.15);
      return (
        <g>
          <path
            d={`M ${mx - halfW * 0.86} ${cornerY} Q ${mx} ${topCtrlY} ${mx + halfW * 0.86} ${cornerY} Q ${mx} ${botCtrlY} ${mx - halfW * 0.86} ${cornerY} Z`}
            fill="#0F172A"
            stroke={accent}
            strokeWidth={emotion === 'angry' ? 5.5 : 4.5}
            strokeLinejoin="round"
          />
          {openRy > 7.5 && (
            <ellipse
              cx={mx}
              cy={my + openRy * 0.52}
              rx={Math.max(4, halfW * 0.34)}
              ry={Math.max(2.2, openRy * 0.22)}
              fill="#FB7185"
              opacity="0.8"
            />
          )}
          {emotion === 'pout' && (
            <circle cx={mx - 4} cy={my + 16} r="3.2" fill={accent} opacity="0.62" />
          )}
        </g>
      );
    }

    if (emotion === 'shy') {
      return (
        <path
          d={`M ${mx - 14} ${my + 2} Q ${mx - 7} ${my + 10} ${mx} ${my + 3} Q ${mx + 7} ${my + 10} ${mx + 14} ${my + 2}`}
          stroke={accent}
          strokeWidth="5.5"
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    if (emotion === 'scared') {
      const jitter = Math.sin(rig.pupilJitterX * 2) * 2;
      return (
        <path
          d={`M ${mx - 20} ${my + 4} Q ${mx - 10} ${my - 4 + jitter} ${mx} ${my + 4} Q ${mx + 10} ${my + 12 - jitter} ${mx + 20} ${my + 4}`}
          stroke={accent}
          strokeWidth="5.5"
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    if (emotion === 'grumpy') {
      return (
        <path
          d={`M ${mx - 20} ${my + 8} Q ${mx - 7} ${my - 2} ${mx} ${my + 6} Q ${mx + 7} ${my - 2} ${mx + 20} ${my + 8}`}
          stroke={accent}
          strokeWidth="6"
          strokeLinecap="round"
          fill="none"
        />
      );
    }

    // Smooth parametric anime mouth for happy, excited, love, angry, pout, sad, speaking-closed, listening, curious, idle
    const endOffsetY = curve < 0 ? 8 : -2;
    const ctrlOffsetY = curve * 20 + rig.mouthOpen * 8;
    return (
      <g>
        <path
          d={`M ${mx - halfW} ${my + endOffsetY} Q ${mx} ${my + endOffsetY + ctrlOffsetY} ${mx + halfW} ${my + endOffsetY}`}
          stroke={accent}
          strokeWidth={emotion === 'angry' ? 7 : 6}
          strokeLinecap="round"
          fill="none"
        />
        {emotion === 'pout' && (
          <circle cx={mx - 4} cy={my + 14} r="3.2" fill={accent} opacity="0.62" />
        )}
      </g>
    );
  };

  const showSpeakingWave = isSpeaking || emotion === 'speaking' || (audioTelemetry.hasLiveSignal && !isListening);
  const neon = computeEmotionNeonProfile({ emotion, mood, energy });
  const liveNeonIntensity = Math.min(
    1,
    neon.intensity + (showSpeakingWave ? audioTelemetry.energy * 0.16 : 0),
  );
  const hexAlpha = (alpha: number) =>
    Math.round(Math.max(0, Math.min(1, alpha)) * 255)
      .toString(16)
      .padStart(2, '0');
  const outerGlowPx = Math.round(28 + liveNeonIntensity * 54);
  const innerGlowPx = Math.round(24 + liveNeonIntensity * 46);
  const neonBorderColor = `${neon.colorHex}${hexAlpha(neon.borderAlpha)}`;
  const neonBoxShadow = `0 0 ${outerGlowPx}px -8px ${neon.colorHex}${hexAlpha(neon.outerGlowAlpha)}, inset 0 0 ${innerGlowPx}px -10px ${neon.colorHex}${hexAlpha(neon.innerGlowAlpha)}, 0 24px 48px rgba(0, 0, 0, 0.72)`;

  // Build smooth SVG intonation waveform path
  const wavePoints = audioTelemetry.waveform.map((sample, idx) => {
    const x = (idx / Math.max(1, audioTelemetry.waveform.length - 1)) * 220;
    const y = 18 + sample * 15;
    return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative h-dvh min-h-viewport w-full bg-[#050608] text-zinc-100 safe-area-viewport flex flex-col select-none overflow-hidden">
        <div className="relative flex-1 w-full flex flex-col justify-between p-0 sm:p-3">
          {/* Global Subtle Retro OLED Grain & Scanline Overlay */}
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-40 oled-scanlines"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-40 oled-film-grain"
          />

          {/* Main Fullscreen Autonomous OLED Sensory Visor with Dynamic Emotion Neon Glow */}
          <motion.main
            data-emotion={emotion}
            data-neon-intensity={liveNeonIntensity.toFixed(2)}
            data-neon-color={neon.colorHex}
            animate={{
              borderColor: neonBorderColor,
              boxShadow: neonBoxShadow,
            }}
            transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
            className="relative flex-1 w-full max-w-none sm:max-w-6xl mx-auto my-0 sm:my-1 rounded-none sm:rounded-3xl border-0 sm:border bg-[#07090D] oled-crt-vignette overflow-hidden flex flex-col items-center justify-between px-4 py-4 sm:px-8 sm:py-7"
          >
            {/* Ambient OLED Perimeter & Edge Neon Glow Layer */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden rounded-none sm:rounded-3xl">
            <motion.div
              className="absolute inset-0"
              animate={{ opacity: 0.3 + liveNeonIntensity * 0.7 }}
              transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
              style={{
                background: `radial-gradient(65% 42% at 50% 0%, ${neon.colorHex}${hexAlpha(neon.innerGlowAlpha * 0.85)} 0%, transparent 72%), radial-gradient(75% 46% at 50% 100%, ${neon.colorHex}${hexAlpha(neon.innerGlowAlpha)} 0%, transparent 74%)`,
              }}
            />
            <motion.div
              className="absolute top-0 left-1/2 -translate-x-1/2 h-[1.5px] w-3/5 rounded-full"
              animate={{
                opacity: 0.22 + liveNeonIntensity * 0.75,
                scaleX: 0.72 + liveNeonIntensity * 0.28,
              }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              style={{
                background: `linear-gradient(90deg, transparent, ${neon.colorHex}, transparent)`,
                boxShadow: `0 0 ${10 + liveNeonIntensity * 16}px ${neon.colorHex}`,
              }}
            />
            <motion.div
              className="absolute bottom-0 left-1/2 -translate-x-1/2 h-[1.5px] w-2/3 rounded-full"
              animate={{
                opacity: 0.2 + liveNeonIntensity * 0.7,
                scaleX: 0.7 + liveNeonIntensity * 0.3,
              }}
              transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
              style={{
                background: `linear-gradient(90deg, transparent, ${neon.colorHex}, transparent)`,
                boxShadow: `0 0 ${10 + liveNeonIntensity * 18}px ${neon.colorHex}`,
              }}
            />
          </div>

          {/* Top Centered Desk Clock, Date & Battery Indicator + Top-Right Camera Lens */}
          <div
            className={`relative w-full flex items-start ${
              isCameraActive ? 'justify-start sm:justify-center pr-20 sm:pr-0' : 'justify-center'
            } min-h-[56px] sm:min-h-[76px] z-10 pointer-events-none`}
          >
            <div className="flex items-center justify-center gap-3 sm:gap-4">
              <div className="flex flex-col items-center text-center">
                <div className="flex items-baseline justify-center gap-1.5">
                  <span className="font-mono-tabular text-3xl sm:text-5xl font-bold tracking-tight text-zinc-100">
                    {clock.time}
                  </span>
                  <span className="font-mono-tabular text-sm sm:text-base text-zinc-500">
                    {clock.seconds}
                  </span>
                </div>
                <div className="flex items-center justify-center text-xs sm:text-sm text-zinc-400 mt-0.5">
                  <span>{clock.dateLabel}</span>
                </div>
              </div>

              {battery.supported && battery.level !== null && (
                <div
                  className="flex items-center gap-2 font-mono-tabular text-xs sm:text-sm text-zinc-300"
                  aria-label={`Daya perangkat ${battery.level}%`}
                >
                  <span aria-hidden="true" className="h-7 w-px bg-white/10" />
                  <span className="inline-flex items-center gap-1">
                    {battery.charging ? (
                      <BatteryCharging className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    ) : (
                      <Battery
                        className={`w-4 h-4 shrink-0 ${battery.level <= 20 ? 'text-rose-400' : 'text-zinc-400'}`}
                        aria-hidden="true"
                      />
                    )}
                    <span>{battery.level}%</span>
                  </span>
                </div>
              )}
            </div>

            {isCameraActive && (
              <div className="absolute right-0 top-0 w-16 h-12 sm:w-32 sm:h-24 rounded-xl overflow-hidden border border-cyan-400/35 bg-black shadow-lg">
                <video
                  ref={cameraVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover scale-x-[-1]"
                />
                {/* Subtle AI Vision Scan Corner Reticles */}
                <span aria-hidden="true" className="absolute top-1 left-1 w-2 h-2 border-t border-l border-cyan-300/80" />
                <span aria-hidden="true" className="absolute top-1 right-1 w-2 h-2 border-t border-r border-cyan-300/80" />
                <span aria-hidden="true" className="absolute bottom-1 left-1 w-2 h-2 border-b border-l border-cyan-300/80" />
                <span aria-hidden="true" className="absolute bottom-1 right-1 w-2 h-2 border-b border-r border-cyan-300/80" />
                <span className="absolute top-1 right-1.5 sm:top-1.5 sm:right-2 flex items-center gap-1 rounded-md bg-black/65 px-1 sm:px-1.5 py-0.5 text-[8px] sm:text-[9px] font-medium text-cyan-200">
                  <span className={`w-1.5 h-1.5 rounded-full ${isThinking || motionDetected ? 'bg-cyan-300 animate-pulse' : 'bg-emerald-400'}`} />
                  <span className="hidden sm:inline">{isThinking ? 'Melihat' : 'Aktif'}</span>
                </span>
              </div>
            )}
          </div>

          {/* Center Living OLED Face with Motion Organic Morph, Circular Audio Visualizer & Complex Overlays */}
          <div className="relative flex flex-col items-center justify-center w-full my-1 pointer-events-none z-10">
            {/* Circadian sky & living ambient particles */}
            {backdrop.timePhase === 'night' ? (
              <svg
                viewBox="0 0 440 270"
                className="absolute inset-0 w-full max-w-[330px] sm:max-w-[490px] lg:max-w-[560px] mx-auto h-auto opacity-45"
                aria-hidden="true"
              >
                {[
                  { x: 46, y: 42, delay: '0s', r: 1.8 },
                  { x: 112, y: 26, delay: '0.5s', r: 1.4 },
                  { x: 332, y: 34, delay: '0.9s', r: 1.9 },
                  { x: 394, y: 66, delay: '1.3s', r: 1.5 },
                  { x: 64, y: 218, delay: '0.7s', r: 1.4 },
                  { x: 382, y: 222, delay: '1.1s', r: 1.7 },
                ].map((star, i) => (
                  <circle
                    key={i}
                    cx={star.x}
                    cy={star.y}
                    r={star.r}
                    fill="#CBD5E1"
                    className="animate-twinkle"
                    style={{ transformOrigin: `${star.x}px ${star.y}px`, animationDelay: star.delay }}
                  />
                ))}
              </svg>
            ) : (
              <svg
                viewBox="0 0 440 270"
                className="absolute inset-0 w-full max-w-[330px] sm:max-w-[490px] lg:max-w-[560px] mx-auto h-auto opacity-30"
                aria-hidden="true"
              >
                {[
                  { x: 56, y: 210, delay: '0s' },
                  { x: 138, y: 230, delay: '0.8s' },
                  { x: 308, y: 224, delay: '0.4s' },
                  { x: 384, y: 205, delay: '1.2s' },
                ].map((mote, i) => (
                  <circle
                    key={i}
                    cx={mote.x}
                    cy={mote.y}
                    r="2"
                    fill={accent}
                    className="animate-particle-rise"
                    style={{ animationDelay: mote.delay }}
                  />
                ))}
              </svg>
            )}

            {/* Subtle weather rain atmosphere when live weather reports rain/storm */}
            {(backdrop.weatherMood === 'rain' || backdrop.weatherMood === 'storm') && (
              <svg
                viewBox="0 0 440 270"
                className="absolute inset-0 w-full max-w-[330px] sm:max-w-[490px] lg:max-w-[560px] mx-auto h-auto opacity-45"
                aria-hidden="true"
              >
                {[48, 108, 172, 268, 336, 392].map((rx, i) => (
                  <line
                    key={rx}
                    x1={rx}
                    y1="10"
                    x2={rx - 6}
                    y2="28"
                    stroke="#38BDF8"
                    strokeWidth="2"
                    strokeLinecap="round"
                    className="animate-rain-fall"
                    style={{ animationDelay: `${i * 0.28}s` }}
                  />
                ))}
              </svg>
            )}

            {/* Touch-Focused Animation Stage (only touching the character/face animation triggers expressions) */}
            <div
              ref={stageRef}
              role="region"
              tabIndex={0}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUpOrCancel}
              onPointerCancel={handlePointerUpOrCancel}
              onPointerLeave={() => {
                handlePointerUpOrCancel();
                setPointerGaze(null);
              }}
              onClick={handleVisorClick}
              onKeyDown={handleVisorKeyDown}
              aria-label={`Area sentuh animasi ${name}. Usap animasi untuk mengelus, ketuk pipi untuk mencolek, atau ketuk dagu untuk menggelitik.`}
              className="relative z-10 w-full max-w-[340px] sm:max-w-[510px] lg:max-w-[580px] mx-auto pointer-events-auto cursor-pointer touch-none rounded-2xl focus-visible:outline-2 focus-visible:outline-sky-400"
            >
              {/* One-Shot Touch Ripple Feedback inside the animation area */}
              {touchRipple && (
                <motion.span
                  key={touchRipple.key}
                  aria-hidden="true"
                  initial={{ scale: 0.3, opacity: 0.45 }}
                  animate={{ scale: 1.45, opacity: 0 }}
                  transition={{ duration: 0.38, ease: 'easeOut' }}
                  style={{
                    left: `${touchRipple.x}%`,
                    top: `${touchRipple.y}%`,
                    borderColor: accent,
                  }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-14 h-14 rounded-full border-2 z-20"
                />
              )}

              {/* Framer Motion Organic Elastic Face Stage (spring morph on emotion switch) */}
              <motion.div
                key={emotion}
                initial={{ scale: 0.94, y: 4 }}
                animate={{ scale: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 320, damping: 16, mass: 0.75 }}
                className="w-full flex items-center justify-center pointer-events-none"
              >
                <svg
                  viewBox="0 0 440 286"
                  className="w-full h-auto overflow-visible"
                  aria-hidden="true"
                >
                <defs>
                  <radialGradient id="sensoryGlow" cx="50%" cy="50%" r="50%">
                    <stop
                      offset="0%"
                      stopColor={neon.colorHex}
                      stopOpacity={Math.max(backdrop.ambientGlowOpacity, neon.faceCoreOpacity)}
                    />
                    <stop offset="58%" stopColor={neon.colorHex} stopOpacity={0.05 + liveNeonIntensity * 0.09} />
                    <stop offset="100%" stopColor={neon.colorHex} stopOpacity="0" />
                  </radialGradient>
                  <filter id="oledNeonPhosphor" x="-20%" y="-20%" width="140%" height="140%">
                    <feGaussianBlur
                      in="SourceGraphic"
                      stdDeviation={Math.min(4.2, neon.phosphorRadiusPx)}
                      result="neonBlur"
                    />
                    <feMerge>
                      <feMergeNode in="neonBlur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                </defs>
                <ellipse cx="220" cy="148" rx="205" ry="118" fill="url(#sensoryGlow)" />

                {/* Circular Music / Sound Frequency Visualizer around Pipo's stage */}
                <CircularAudioVisualizer
                  accent={accent}
                  audioTelemetry={audioTelemetry}
                  isListening={isListening}
                  isSpeaking={isSpeaking || emotion === 'speaking'}
                />

                {(() => {
                  const renderFaceElements = () => (
                    <>
                      <FaceExpressionOverlays
                        emotion={emotion}
                        accent={accent}
                        rig={rig}
                        audioTelemetry={audioTelemetry}
                        isListening={isListening}
                        isSpeaking={isSpeaking || emotion === 'speaking'}
                      />

                      {/* Dynamic anime blush & puffed cheeks */}
                      {(rig.blushOpacity > 0.03 || rig.cheekPuff > 0.1) && (
                        <g opacity={Math.max(rig.blushOpacity * 0.72, rig.cheekPuff * 0.36)}>
                          <ellipse
                            cx={108 + smoothGaze.x * 0.5}
                            cy={186 + smoothGaze.y * 0.5}
                            rx={18 + rig.cheekPuff * 10}
                            ry={9 + rig.cheekPuff * 6}
                            fill="#FB7185"
                          />
                          <ellipse
                            cx={332 + smoothGaze.x * 0.5}
                            cy={186 + smoothGaze.y * 0.5}
                            rx={18 + rig.cheekPuff * 10}
                            ry={9 + rig.cheekPuff * 6}
                            fill="#FB7185"
                          />
                          {rig.blushOpacity > 0.35 && (
                            <g stroke="#FDA4AF" strokeWidth="2.5" strokeLinecap="round" opacity={rig.blushOpacity * 0.85}>
                              <line x1={96 + smoothGaze.x * 0.5} y1={190 + smoothGaze.y * 0.5} x2={102 + smoothGaze.x * 0.5} y2={182 + smoothGaze.y * 0.5} />
                              <line x1={105 + smoothGaze.x * 0.5} y1={190 + smoothGaze.y * 0.5} x2={111 + smoothGaze.x * 0.5} y2={182 + smoothGaze.y * 0.5} />
                              <line x1={114 + smoothGaze.x * 0.5} y1={190 + smoothGaze.y * 0.5} x2={120 + smoothGaze.x * 0.5} y2={182 + smoothGaze.y * 0.5} />
                              <line x1={320 + smoothGaze.x * 0.5} y1={190 + smoothGaze.y * 0.5} x2={326 + smoothGaze.x * 0.5} y2={182 + smoothGaze.y * 0.5} />
                              <line x1={329 + smoothGaze.x * 0.5} y1={190 + smoothGaze.y * 0.5} x2={335 + smoothGaze.x * 0.5} y2={182 + smoothGaze.y * 0.5} />
                              <line x1={338 + smoothGaze.x * 0.5} y1={190 + smoothGaze.y * 0.5} x2={344 + smoothGaze.x * 0.5} y2={182 + smoothGaze.y * 0.5} />
                            </g>
                          )}
                        </g>
                      )}

                      {renderEye('left')}
                      {renderEye('right')}
                      {renderBrow('left')}
                      {renderBrow('right')}
                      {renderMouth()}

                      {/* Anime sleep breath bubble + Zzz */}
                      {emotion === 'sleepy' && (
                        <>
                          <circle
                            cx={236}
                            cy={208 - rig.sleepBreath * 4}
                            r={6 + rig.sleepBreath * 7}
                            fill={accent}
                            fillOpacity="0.16"
                            stroke={accent}
                            strokeWidth="2.5"
                            opacity="0.82"
                          />
                          <g className="animate-zzz" fill={accent} fontFamily="var(--font-display)" fontWeight="700">
                            <text x="342" y="88" fontSize="24">Z</text>
                            <text x="366" y="64" fontSize="17" opacity="0.75">z</text>
                          </g>
                        </>
                      )}
                    </>
                  );

                  const visorOpacity = Math.max(0, 1 - kinematics.morphBlend);
                  const visorShrink = 1 - kinematics.morphBlend * 0.35;

                  return (
                    <>
                      {/* Morph sparkle burst halo when transforming */}
                      {characterBehavior.burstKey > 0 && kinematics.form !== 'visor' && (
                        <motion.ellipse
                          key={characterBehavior.burstKey}
                          cx={220 + kinematics.stageX}
                          cy={152}
                          rx={92}
                          ry={64}
                          fill="none"
                          stroke={accent}
                          strokeWidth="2.5"
                          initial={{ scale: 0.5, opacity: 0.72 }}
                          animate={{ scale: 1.35, opacity: 0 }}
                          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                        />
                      )}

                      {/* Classic OLED Face Visor Layer (fades smoothly during morph into animal/child body) */}
                      {visorOpacity > 0.02 && (
                        <g
                          opacity={visorOpacity}
                          filter="url(#oledNeonPhosphor)"
                          transform={`translate(${220 + rig.headX}, ${148 + rig.headY}) rotate(${rig.headTiltDeg}) scale(${rig.headSquashX * visorShrink}, ${rig.headSquashY * visorShrink}) translate(-220, -148)`}
                        >
                          {renderFaceElements()}
                        </g>
                      )}

                      {/* Articulated Cute Animal / Chibi Child Form (walk, run, hop, wave, nuzzle, curl, stomp) */}
                      {kinematics.morphBlend > 0.02 && (
                        <AnimatedCharacterForm
                          kinematics={kinematics}
                          emotion={emotion}
                          accent={accent}
                          renderHeadFace={renderFaceElements}
                        />
                      )}
                    </>
                  );
                })()}
                </svg>
              </motion.div>
            </div>

            {/* Fixed-height slot for Intonation Audio Waveform so controls below never jump on touch */}
            <div className="h-9 mt-1 flex items-center justify-center pointer-events-none" aria-hidden="true">
              <AnimatePresence>
                {showSpeakingWave && (
                  <motion.div
                    key="speaking-intonation-wave"
                    initial={{ opacity: 0, scaleY: 0.4 }}
                    animate={{ opacity: 1, scaleY: 1 }}
                    exit={{ opacity: 0, scaleY: 0.4 }}
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    className="flex items-center justify-center"
                  >
                    <svg width="220" height="36" viewBox="0 0 220 36" className="overflow-visible">
                      <path
                        d={wavePoints}
                        fill="none"
                        stroke={accent}
                        strokeWidth="2.6"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.9"
                      />
                      <path
                        d={wavePoints}
                        fill="none"
                        stroke="#FFFFFF"
                        strokeWidth="1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        opacity="0.45"
                      />
                    </svg>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Dynamic Mini-Badge Emotion Status Bar below Pipo's face */}
            <EmotionStatusBar
              emotion={emotion}
              mood={mood}
              energy={energy}
              isCameraActive={isCameraActive}
              isListening={isListening}
              formLabel={
                characterBehavior.form !== 'visor'
                  ? `${CHARACTER_FORM_META[characterBehavior.form].label} · ${CHARACTER_ACTION_LABELS[characterBehavior.action]}`
                  : undefined
              }
            />

            {/* Compact Character Form Selector (44px+ touch targets, isolated from animation stage) */}
            {onSelectForm && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                onTouchStart={(e) => e.stopPropagation()}
                onTouchEnd={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="relative z-30 pointer-events-auto mt-2.5 flex items-center justify-center gap-1.5 flex-wrap"
                role="group"
                aria-label={`Ubah wujud ${name}`}
              >
                <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#0B0E14]/90 p-1">
                  {(['visor', 'kitty', 'bunny', 'chibi_kid'] as const).map((formId) => {
                    const active = characterBehavior.form === formId;
                    return (
                      <button
                        key={formId}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectForm(formId);
                        }}
                        aria-pressed={active}
                        className={`min-h-[44px] min-w-[44px] px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer touch-manipulation focus-visible:outline-2 focus-visible:outline-sky-400 ${
                          active
                            ? 'bg-sky-400/20 text-sky-300 border border-sky-400/45'
                            : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5 border border-transparent'
                        }`}
                      >
                        {CHARACTER_FORM_META[formId].label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Spoken Voice Subtitle & Thumb-Friendly Bicara Dock (Output-only, input cleared) */}
          <div className="w-full max-w-xl flex flex-col items-center gap-2.5 z-20 pointer-events-none text-center">
            <p className="text-sm sm:text-base font-medium text-zinc-100 text-balance leading-relaxed">
              {isThinking
                ? 'Sedang mencerna...'
                : statusLine}
            </p>

            {noticeText && (
              <p role="status" className="text-xs text-amber-300/90">
                {noticeText}
              </p>
            )}

            {(onTalkClick || onSendText || onToggleCamera || onToggleMute) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = draftText.trim();
                  if (!clean || !onSendText) return;
                  setDraftText('');
                  onSendText(clean);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto w-full flex items-center gap-1.5 sm:gap-2 rounded-2xl border border-white/10 bg-[#0B0E14]/90 p-1.5 backdrop-blur-md shadow-xl"
              >
                {onTalkClick && (
                  <button
                    type="button"
                    onClick={onTalkClick}
                    aria-label={
                      isListening
                        ? 'Matikan mikrofon'
                        : isSpeaking
                          ? 'Hentikan suara Pipo dan mulai bicara'
                          : 'Aktifkan mikrofon untuk bicara'
                    }
                    aria-pressed={isListening}
                    className={`min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      isListening
                        ? 'bg-rose-500 hover:bg-rose-400 text-white'
                        : isSpeaking
                          ? 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                          : 'bg-sky-400 hover:bg-sky-300 text-slate-950'
                    }`}
                  >
                    {isListening ? (
                      <Square className="w-3.5 h-3.5 shrink-0 fill-current" aria-hidden="true" />
                    ) : isSpeaking ? (
                      <Square className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Mic className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>{isListening ? 'Mendengar' : isSpeaking ? 'Stop' : 'Bicara'}</span>
                  </button>
                )}

                {onSendText && (
                  <>
                    <input
                      type="text"
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      placeholder="Ketik obrolan..."
                      aria-label={`Ketik pesan untuk bicara dengan ${name}`}
                      className="flex-1 min-w-0 min-h-[44px] bg-transparent px-2 sm:px-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={!draftText.trim() || isThinking}
                      aria-label="Kirim pesan ke Pipo"
                      className="min-h-[44px] min-w-[44px] px-2.5 sm:px-3 rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 disabled:cursor-not-allowed text-zinc-100 text-xs sm:text-sm font-medium flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
                    >
                      <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="hidden sm:inline">Kirim</span>
                    </button>
                  </>
                )}

                {onToggleCamera && (
                  <button
                    type="button"
                    onClick={onToggleCamera}
                    aria-label={isCameraActive ? 'Matikan kamera' : 'Aktifkan kamera'}
                    aria-pressed={isCameraActive}
                    title={isCameraActive ? 'Matikan kamera' : 'Aktifkan kamera'}
                    className={`min-h-[44px] min-w-[44px] px-2 sm:px-2.5 rounded-xl border flex items-center justify-center gap-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      isCameraActive
                        ? 'border-cyan-400/50 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                        : 'border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10'
                    }`}
                  >
                    {isCameraActive ? (
                      <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <CameraOff className="w-4 h-4 shrink-0 text-zinc-400" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Kamera</span>
                  </button>
                )}

                {onToggleMute && (
                  <button
                    type="button"
                    onClick={onToggleMute}
                    aria-label={isAudioMuted ? 'Aktifkan suara Pipo' : 'Matikan suara Pipo'}
                    aria-pressed={!isAudioMuted}
                    title={isAudioMuted ? 'Aktifkan suara' : 'Matikan suara'}
                    className={`min-h-[44px] min-w-[44px] px-2 sm:px-2.5 rounded-xl border flex items-center justify-center gap-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400 ${
                      isAudioMuted
                        ? 'border-amber-400/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
                        : 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    }`}
                  >
                    {isAudioMuted ? (
                      <VolumeX className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <Volume2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="hidden sm:inline">Suara</span>
                  </button>
                )}
              </form>
            )}

            <p className="text-[11px] text-zinc-500/85">
              Ketuk Bicara, ketik pesan, atau usap &amp; sentuh animasi
            </p>
          </div>
        </motion.main>
        </div>
      </div>
    </MotionConfig>
  );
};
