import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  EMOTION_META,
  INITIAL_COMPANION_STATE,
  INITIAL_EMOTIONAL_MEMORY,
  SENSOR_IDLE_TIMEOUT_MS,
  applyAiTurnResult,
  applyInteraction,
  clampStat,
  computeAmbientAudioProfile,
  computeAutonomousBehavior,
  computeIdleDecay,
  parseHandsFreeVoiceCommand,
  recordEmotionalMemory,
  selectAutonomousTopic,
  shouldKeepSensorsAwake,
  type AutonomousTopic,
  type CompanionState,
  type EmotionType,
  type TactileAction,
} from './companion/emotionEngine';
import {
  deriveOfflineAmbientLabel,
  evaluateOfflineInteraction,
} from './companion/offlineBrain';
import {
  clearExternalMicRms,
  emotionToSfx,
  playPurrSound,
  playRobotSfx,
  pushExternalMicRms,
  sampleMicLevel,
  speakCuteAiVoice,
  startMicAnalyser,
  stopActiveSpeech,
  stopAmbientAudio,
  stopMicAnalyser,
  syncAmbientAudio,
  unlockAudioContext,
} from './companion/soundSynth';
import { NativeSpeech, isNativeSpeechSupported } from './companion/nativeSpeech';
import { SensoryVisor } from './components/SensoryVisor';
import { useCameraVision } from './hooks/useCameraVision';
import {
  useDeviceBattery,
  useShakeDetector,
  useWakeLock,
} from './hooks/useDeviceSensors';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onspeechstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const STORAGE_KEY_STATE = 'mochi_sensory_state_v2';

function loadInitialState(): CompanionState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_STATE);
    if (!raw) return INITIAL_COMPANION_STATE;
    const parsed = JSON.parse(raw) as Partial<CompanionState>;
    const migratedName = parsed.name && parsed.name !== 'Mochi' ? parsed.name : 'Pipo';
    const rawStatus =
      typeof parsed.statusLine === 'string'
        ? parsed.statusLine.replace(/Mochi/g, 'Pipo')
        : INITIAL_COMPANION_STATE.statusLine;
    const migratedStatus = rawStatus.includes('ketuk Bicara')
      ? INITIAL_COMPANION_STATE.statusLine
      : rawStatus;
    return {
      ...INITIAL_COMPANION_STATE,
      ...parsed,
      name: migratedName,
      statusLine: migratedStatus,
      emotion: parsed.emotion && EMOTION_META[parsed.emotion] ? parsed.emotion : 'idle',
      emotionalMemory: parsed.emotionalMemory
        ? { ...INITIAL_EMOTIONAL_MEMORY, ...parsed.emotionalMemory }
        : INITIAL_EMOTIONAL_MEMORY,
    };
  } catch {
    return INITIAL_COMPANION_STATE;
  }
}

export default function App() {
  const [companion, setCompanion] = useState<CompanionState>(loadInitialState);
  const [lastHeardText, setLastHeardText] = useState<string | null>(null);
  const [ambientLabel, setAmbientLabel] = useState<string>(() =>
    deriveOfflineAmbientLabel({
      hour: new Date().getHours(),
      cameraActive: false,
      ambientLuma: null,
    }),
  );
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [noticeText, setNoticeText] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const nativeListeningActiveRef = useRef(false);
  const nativeSpeechUnavailableRef = useRef(false);
  const nativeRestartTimerRef = useRef<number | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const voiceLoopEnabledRef = useRef(false);
  const micPermissionBlockedRef = useRef(false);
  const speechEngineOfflineBlockedRef = useRef(false);
  const micAnalyserBlockedRef = useRef(false);
  const speechRestartBackoffMsRef = useRef(700);
  const hasUserGestureRef = useRef(false);
  const cameraErrorShownRef = useRef(false);
  const lastTouchAtRef = useRef<number | null>(null);
  const sensorSleepTimerRef = useRef<number | null>(null);
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const isAudioMutedRef = useRef(isAudioMuted);
  isAudioMutedRef.current = isAudioMuted;
  const autoCycleRef = useRef(0);
  const localBehaviorCycleRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const lastGestureAtRef = useRef(0);
  const lastSpontaneousVoiceAtRef = useRef(0);
  const prevChargingRef = useRef<boolean | null>(null);
  const recentRepliesRef = useRef<string[]>([]);
  const companionRef = useRef(companion);
  companionRef.current = companion;

  const battery = useDeviceBattery();
  const wakeLock = useWakeLock();

  // Auto-dismiss transient notices gently without requiring a close button
  useEffect(() => {
    if (!noticeText) return;
    const id = window.setTimeout(() => setNoticeText(null), 5000);
    return () => window.clearTimeout(id);
  }, [noticeText]);

  // Persist companion state completely locally on device
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_STATE, JSON.stringify(companion));
    } catch {
      // Ignore storage quota errors
    }
  }, [companion]);

  // Idle energy/sleepy/low-battery decay
  useEffect(() => {
    const id = window.setInterval(() => {
      setCompanion((prev) => {
        const elapsed = Date.now() - (prev.lastInteractionAt || Date.now());
        return computeIdleDecay(prev, elapsed, battery.level, battery.charging);
      });
    }, 60000);
    return () => window.clearInterval(id);
  }, [battery.charging, battery.level]);

  const stopVadFallback = useCallback(() => {
    if (vadTimerRef.current !== null) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
  }, []);

  const stopPassiveListening = useCallback(() => {
    if (nativeRestartTimerRef.current !== null) {
      window.clearTimeout(nativeRestartTimerRef.current);
      nativeRestartTimerRef.current = null;
    }
    stopVadFallback();
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    if (nativeListeningActiveRef.current) {
      nativeListeningActiveRef.current = false;
      clearExternalMicRms();
      if (isNativeSpeechSupported()) {
        void NativeSpeech.stopListening().catch(() => {});
      }
    }
    isListeningRef.current = false;
    setIsListening(false);
  }, [stopVadFallback]);

  const startPassiveListeningRef = useRef<() => void>(() => {});

  const speakAutonomously = useCallback(
    (text: string, targetEmotion: EmotionType, restoreEmotion?: EmotionType) => {
      if (isAudioMutedRef.current || !text.trim()) return;
      // Pause voice recognition briefly so Pipo never hears its own voice
      stopPassiveListening();
      void speakCuteAiVoice(
        text,
        targetEmotion,
        true,
        () => {
          isSpeakingRef.current = true;
          setIsSpeaking(true);
          if (targetEmotion !== 'sleepy') {
            setCompanion((c) => ({ ...c, emotion: 'speaking' }));
          }
        },
        () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          setCompanion((c) => ({ ...c, emotion: restoreEmotion ?? targetEmotion }));
          if (
            voiceLoopEnabledRef.current &&
            shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
            !micPermissionBlockedRef.current
          ) {
            window.setTimeout(() => {
              if (!isSpeakingRef.current && voiceLoopEnabledRef.current) {
                startPassiveListeningRef.current();
              }
            }, 450);
          }
        },
      );
    },
    [stopPassiveListening],
  );

  const runOfflineInteractRef = useRef<(payload: {
    transcript?: string;
    autonomousTopic?: AutonomousTopic;
    trigger?: 'voice' | 'touch' | 'camera_initial' | 'camera_auto' | 'autonomous';
    ambientLuma?: number | null;
    motionRatio?: number;
  }) => void>(() => {});

  const camera = useCameraVision({
    onPresenceWake: () => {
      setCompanion((prev) => {
        if (prev.emotion === 'sleepy' || prev.emotion === 'idle') {
          const next = applyInteraction(prev, 'wake');
          playRobotSfx('tap', !isAudioMutedRef.current);
          return next;
        }
        return prev;
      });
    },
    onGesture: (gesture) => {
      lastGestureAtRef.current = Date.now();
      const next = applyInteraction(companionRef.current, gesture);
      setCompanion(next);
      playRobotSfx(emotionToSfx(next.emotion), !isAudioMutedRef.current);
      if (hasUserGestureRef.current && !isAudioMutedRef.current) {
        speakAutonomously(next.statusLine, next.emotion, next.emotion);
      }
    },
    onAutoSceneCapture: ({ ambientLuma, motionRatio, isInitial }) => {
      if (isSpeakingRef.current) {
        return;
      }
      runOfflineInteractRef.current({
        ambientLuma,
        motionRatio,
        trigger: isInitial ? 'camera_initial' : 'camera_auto',
      });
    },
  });

  // Power off camera and microphone hardware completely to preserve Android battery
  const sleepSensoryHardware = useCallback(() => {
    if (sensorSleepTimerRef.current !== null) {
      window.clearTimeout(sensorSleepTimerRef.current);
      sensorSleepTimerRef.current = null;
    }
    voiceLoopEnabledRef.current = false;
    lastTouchAtRef.current = null;
    camera.stopCamera();
    stopPassiveListening();
    stopMicAnalyser();
  }, [camera, stopPassiveListening]);

  const sleepSensoryHardwareRef = useRef(sleepSensoryHardware);
  sleepSensoryHardwareRef.current = sleepSensoryHardware;

  // Keep circadian & local ambient brightness label fresh 100% offline
  useEffect(() => {
    const updateAmbient = () => {
      setAmbientLabel(
        deriveOfflineAmbientLabel({
          hour: new Date().getHours(),
          cameraActive: camera.isActive,
          ambientLuma: camera.ambientLuma,
        }),
      );
    };
    updateAmbient();
    const id = window.setInterval(updateAmbient, 60000);
    return () => window.clearInterval(id);
  }, [camera.ambientLuma, camera.isActive]);

  // 100% On-Device Sensory & Conversational Brain (zero network calls)
  const runOfflineInteract = useCallback(
    (payload: {
      transcript?: string;
      autonomousTopic?: AutonomousTopic;
      trigger?: 'voice' | 'touch' | 'camera_initial' | 'camera_auto' | 'autonomous';
      ambientLuma?: number | null;
      motionRatio?: number;
    }) => {
      const trigger = payload.trigger ?? 'voice';
      const requestStartedAt = Date.now();

      if (
        (trigger === 'camera_initial' || trigger === 'camera_auto') &&
        (lastGestureAtRef.current > requestStartedAt - 1500 ||
          (lastTouchAtRef.current !== null && requestStartedAt - lastTouchAtRef.current < 2500))
      ) {
        return;
      }

      if (payload.transcript) {
        setLastHeardText(payload.transcript);
      } else if (
        trigger === 'autonomous' ||
        trigger === 'camera_auto' ||
        trigger === 'camera_initial'
      ) {
        setLastHeardText(null);
      }

      const result = evaluateOfflineInteraction({
        transcript: payload.transcript,
        trigger,
        autonomousTopic: payload.autonomousTopic,
        state: companionRef.current,
        now: new Date(),
        cameraActive: camera.isActive,
        ambientLuma: payload.ambientLuma ?? camera.ambientLuma,
        motionRatio: payload.motionRatio,
        batteryLevel: battery.level,
        batteryCharging: battery.charging,
        recentReplies: recentRepliesRef.current,
      });

      recentRepliesRef.current = [...recentRepliesRef.current.slice(-7), result.reply];

      setCompanion((prev) =>
        applyAiTurnResult(prev, {
          emotion: result.emotion,
          energyDelta: result.energyDelta,
          affectionDelta: result.affectionDelta,
          replyPreview: result.reply,
        }),
      );

      playRobotSfx(emotionToSfx(result.emotion), !isAudioMutedRef.current);

      if (!isAudioMutedRef.current && (trigger === 'voice' || hasUserGestureRef.current)) {
        speakAutonomously(result.reply, result.emotion, result.emotion);
      }
    },
    [battery.charging, battery.level, camera.ambientLuma, camera.isActive, speakAutonomously],
  );

  runOfflineInteractRef.current = runOfflineInteract;

  const getSpeechRecognitionCtor = () => {
    if (typeof window === 'undefined') return null;
    return (
      (window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition ||
      null
    );
  };

  const handleVoiceCommand = useCallback(
    (transcript: string): boolean => {
      const cmd = parseHandsFreeVoiceCommand(transcript);
      if (!cmd) return false;
      setLastHeardText(transcript);

      switch (cmd) {
        case 'mute': {
          setIsAudioMuted(true);
          isAudioMutedRef.current = true;
          stopActiveSpeech();
          setCompanion((prev) => ({
            ...prev,
            emotion: 'shy',
            lastInteractionAt: Date.now(),
            statusLine: 'Oke, Pipo diam dulu ya~ Bilang "Pipo bicara lagi" kalau kangen!',
          }));
          return true;
        }
        case 'unmute': {
          setIsAudioMuted(false);
          isAudioMutedRef.current = false;
          const line = 'Hore! Suara Pipo nyala lagi nih, ayo ngobrol!';
          setCompanion((prev) => ({
            ...prev,
            emotion: 'excited',
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playRobotSfx('happy', true);
          speakAutonomously(line, 'excited', 'happy');
          return true;
        }
        case 'sleep': {
          const next = applyInteraction(companionRef.current, 'cover');
          setCompanion(next);
          sleepSensoryHardware();
          playRobotSfx('sleepy', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously('Oke deh, Pipo bobo hemat daya dulu ya~ Zzz...', 'sleepy', 'sleepy');
          }
          return true;
        }
        case 'wake': {
          const line = 'Pagi! Pipo udah bangun dan siap main lagi nih!';
          setCompanion((prev) => ({
            ...prev,
            emotion: 'excited',
            mood: clampStat(prev.mood + 6),
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playRobotSfx('happy', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously(line, 'excited', 'happy');
          }
          return true;
        }
        case 'camera_on': {
          void camera.startCamera(false).then((ok) => {
            if (ok) {
              const line = 'Mata Pipo udah kebuka! Halo kamu~';
              setCompanion((prev) => ({
                ...prev,
                emotion: 'curious',
                lastInteractionAt: Date.now(),
                statusLine: line,
              }));
              playRobotSfx('happy', !isAudioMutedRef.current);
              if (!isAudioMutedRef.current) {
                speakAutonomously(line, 'curious', 'curious');
              }
            }
          });
          return true;
        }
        case 'camera_off': {
          camera.stopCamera();
          const line = 'Oke, Pipo tutup mata kameranya dulu biar hemat baterai~';
          setCompanion((prev) => ({
            ...prev,
            emotion: 'shy',
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playRobotSfx('shy', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously(line, 'shy', 'idle');
          }
          return true;
        }
      }
    },
    [camera, sleepSensoryHardware, speakAutonomously],
  );

  const startVadFallback = useCallback(async () => {
    if (
      vadTimerRef.current !== null ||
      !voiceLoopEnabledRef.current ||
      !shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) ||
      micPermissionBlockedRef.current ||
      isSpeakingRef.current
    ) {
      return;
    }
    const micReady = await startMicAnalyser();
    if (!micReady) return;
    if (!voiceLoopEnabledRef.current || isSpeakingRef.current) return;

    isListeningRef.current = true;
    setIsListening(true);

    let activeVoiceTicks = 0;
    let silenceTicks = 0;
    let hasSpoken = false;
    let lastTurnAt = 0;

    vadTimerRef.current = window.setInterval(() => {
      if (
        !voiceLoopEnabledRef.current ||
        !shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) ||
        isSpeakingRef.current
      ) {
        return;
      }
      const level = sampleMicLevel();
      if (level > 0.16) {
        activeVoiceTicks += 1;
        silenceTicks = 0;
        if (activeVoiceTicks >= 3 && !hasSpoken) {
          hasSpoken = true;
          setCompanion((prev) =>
            prev.emotion === 'sleepy' || prev.emotion === 'idle' || prev.emotion === 'curious'
              ? { ...prev, emotion: 'listening', statusLine: 'Pipo dengerin nih...' }
              : prev,
          );
        }
      } else {
        if (hasSpoken) {
          silenceTicks += 1;
          if (silenceTicks >= 6 && Date.now() - lastTurnAt > 2800) {
            lastTurnAt = Date.now();
            hasSpoken = false;
            activeVoiceTicks = 0;
            silenceTicks = 0;
            stopVadFallback();
            isListeningRef.current = false;
            setIsListening(false);
            runOfflineInteractRef.current({ trigger: 'voice' });
          }
        } else {
          activeVoiceTicks = Math.max(0, activeVoiceTicks - 1);
        }
      }
    }, 120);
  }, [stopVadFallback]);

  const startPassiveListening = useCallback(() => {
    if (
      !voiceLoopEnabledRef.current ||
      !shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) ||
      micPermissionBlockedRef.current ||
      isListeningRef.current ||
      recognitionRef.current !== null ||
      nativeListeningActiveRef.current ||
      isSpeakingRef.current
    ) {
      return;
    }

    // 1. Android APK Native SpeechRecognizer Bridge (handles Android 10–16 WebView)
    if (isNativeSpeechSupported() && !nativeSpeechUnavailableRef.current) {
      // Release WebRTC mic analyser so Android SpeechRecognizer gets exclusive Audio HAL access
      stopMicAnalyser();
      micAnalyserBlockedRef.current = true;
      nativeListeningActiveRef.current = true;
      isListeningRef.current = true;
      setIsListening(true);

      void NativeSpeech.startListening({ language: 'id-ID' })
        .then((res) => {
          if (!res.started) {
            nativeListeningActiveRef.current = false;
            isListeningRef.current = false;
            setIsListening(false);
            if (res.permissionDenied) {
              micPermissionBlockedRef.current = true;
              setNoticeText('Izin mikrofon diperlukan agar Pipo bisa mendengar suaramu.');
            } else if (res.unavailable) {
              nativeSpeechUnavailableRef.current = true;
              micAnalyserBlockedRef.current = false;
              void startVadFallback();
            }
          }
        })
        .catch(() => {
          nativeListeningActiveRef.current = false;
          isListeningRef.current = false;
          setIsListening(false);
          nativeSpeechUnavailableRef.current = true;
          micAnalyserBlockedRef.current = false;
          void startVadFallback();
        });
      return;
    }

    // 2. Standard Web Speech API (Chrome / Desktop browser)
    const SpeechCtor = speechEngineOfflineBlockedRef.current ? null : getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      // 3. Offline Web Audio VAD fallback if neither NativeSpeech nor Web Speech API exists
      void startVadFallback();
      return;
    }

    try {
      const rec = new SpeechCtor();
      rec.lang = 'id-ID';
      rec.interimResults = false;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onspeechstart = () => {
        speechRestartBackoffMsRef.current = 700;
        setCompanion((prev) =>
          prev.emotion === 'sleepy' || prev.emotion === 'idle' || prev.emotion === 'curious'
            ? { ...prev, emotion: 'listening', statusLine: 'Pipo dengerin nih...' }
            : prev,
        );
      };

      rec.onresult = (event) => {
        speechRestartBackoffMsRef.current = 700;
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        setIsListening(false);
        if (!transcript) return;
        if (handleVoiceCommand(transcript)) {
          return;
        }
        setLastHeardText(transcript);
        runOfflineInteractRef.current({
          transcript,
          trigger: 'voice',
        });
      };

      rec.onerror = (ev) => {
        setIsListening(false);
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          micPermissionBlockedRef.current = true;
        } else if (ev?.error === 'network' || ev?.error === 'language-not-supported') {
          speechEngineOfflineBlockedRef.current = true;
        } else if (ev?.error === 'audio-capture') {
          micAnalyserBlockedRef.current = true;
          stopMicAnalyser();
          speechRestartBackoffMsRef.current = Math.min(6000, speechRestartBackoffMsRef.current * 2);
        } else if (ev?.error === 'aborted') {
          speechRestartBackoffMsRef.current = Math.min(4000, speechRestartBackoffMsRef.current + 800);
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        setIsListening(false);
        if (
          voiceLoopEnabledRef.current &&
          shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
          !micPermissionBlockedRef.current &&
          !isSpeakingRef.current
        ) {
          const delay = speechRestartBackoffMsRef.current;
          window.setTimeout(() => {
            if (!isSpeakingRef.current && voiceLoopEnabledRef.current) {
              startPassiveListeningRef.current();
            }
          }, delay);
        }
      };

      recognitionRef.current = rec;
      isListeningRef.current = true;
      setIsListening(true);
      rec.start();
    } catch {
      recognitionRef.current = null;
      isListeningRef.current = false;
      setIsListening(false);
      void startVadFallback();
    }
  }, [handleVoiceCommand, startVadFallback]);

  startPassiveListeningRef.current = startPassiveListening;

  // Bind Capacitor NativeSpeech event listeners once for Android APK speech recognition
  useEffect(() => {
    if (!isNativeSpeechSupported()) return;

    const handlesPromise = Promise.all([
      NativeSpeech.addListener('speechState', ({ state }) => {
        if (state === 'speech_start') {
          speechRestartBackoffMsRef.current = 700;
          setCompanion((prev) =>
            prev.emotion === 'sleepy' || prev.emotion === 'idle' || prev.emotion === 'curious'
              ? { ...prev, emotion: 'listening', statusLine: 'Pipo dengerin nih...' }
              : prev,
          );
        } else if (state === 'listening') {
          nativeListeningActiveRef.current = true;
          isListeningRef.current = true;
          setIsListening(true);
        } else if (state === 'idle') {
          nativeListeningActiveRef.current = false;
          isListeningRef.current = false;
          setIsListening(false);
          clearExternalMicRms();
        }
      }),
      NativeSpeech.addListener('speechRms', ({ level }) => {
        pushExternalMicRms(level);
      }),
      NativeSpeech.addListener('speechPartial', ({ transcript }) => {
        if (transcript.trim()) {
          setLastHeardText(transcript.trim());
        }
      }),
      NativeSpeech.addListener('speechResult', ({ transcript }) => {
        nativeListeningActiveRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        clearExternalMicRms();
        speechRestartBackoffMsRef.current = 700;

        const clean = transcript.trim();
        if (!clean) return;
        if (handleVoiceCommand(clean)) {
          return;
        }
        setLastHeardText(clean);
        runOfflineInteractRef.current({
          transcript: clean,
          trigger: 'voice',
        });
      }),
      NativeSpeech.addListener('speechError', ({ reason }) => {
        nativeListeningActiveRef.current = false;
        isListeningRef.current = false;
        setIsListening(false);
        clearExternalMicRms();

        if (reason === 'insufficient_permissions') {
          micPermissionBlockedRef.current = true;
          setNoticeText('Izin mikrofon diperlukan agar Pipo bisa mendengar suaramu.');
          return;
        }
        if (
          reason === 'recognition_not_available' ||
          reason === 'language_unavailable' ||
          reason === 'network'
        ) {
          nativeSpeechUnavailableRef.current = true;
          micAnalyserBlockedRef.current = false;
          if (
            voiceLoopEnabledRef.current &&
            shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
            !isSpeakingRef.current
          ) {
            void startVadFallback();
          }
          return;
        }

        if (
          voiceLoopEnabledRef.current &&
          shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
          !micPermissionBlockedRef.current &&
          !isSpeakingRef.current
        ) {
          const delay =
            reason === 'no_match' || reason === 'speech_timeout'
              ? 650
              : Math.min(5000, speechRestartBackoffMsRef.current + 600);
          speechRestartBackoffMsRef.current = delay;
          if (nativeRestartTimerRef.current !== null) {
            window.clearTimeout(nativeRestartTimerRef.current);
          }
          nativeRestartTimerRef.current = window.setTimeout(() => {
            nativeRestartTimerRef.current = null;
            if (!isSpeakingRef.current && voiceLoopEnabledRef.current) {
              startPassiveListeningRef.current();
            }
          }, delay);
        }
      }),
    ]);

    return () => {
      void handlesPromise.then((handles) => {
        handles.forEach((h) => void h.remove());
      });
    };
  }, [handleVoiceCommand, startVadFallback]);

  // Generative Ambient Background Audio synced to mood, environment, and speaking/listening ducking
  useEffect(() => {
    if (!hasUserGestureRef.current) return;
    const profile = computeAmbientAudioProfile({
      emotion: companion.emotion,
      mood: companion.mood,
      energy: companion.energy,
      hour: new Date().getHours(),
      weatherSummary: ambientLabel,
      ambientLuma: camera.ambientLuma,
      ducked: isSpeaking || isListening,
    });
    syncAmbientAudio({
      enabled: !isAudioMuted,
      profile,
    });
  }, [
    ambientLabel,
    camera.ambientLuma,
    companion.emotion,
    companion.energy,
    companion.mood,
    isAudioMuted,
    isListening,
    isSpeaking,
  ]);

  // Battery-saving lifecycle: camera & mic start OFF until touched, and sleep ONLY on hide/unmount
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        sleepSensoryHardwareRef.current();
        stopAmbientAudio();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      sleepSensoryHardwareRef.current();
      stopAmbientAudio();
    };
  }, []);

  // Charger plug-in reaction: Pipo celebrates immediately when power cable connects
  useEffect(() => {
    if (!battery.supported) return;
    if (prevChargingRef.current === false && battery.charging) {
      const behavior = computeAutonomousBehavior({
        state: companionRef.current,
        hour: new Date().getHours(),
        idleMs: 0,
        cycleIndex: localBehaviorCycleRef.current++,
        batteryLevel: battery.level,
        batteryCharging: true,
        justPluggedCharger: true,
      });
      setCompanion((prev) => ({
        ...prev,
        emotion: behavior.emotion,
        mood: clampStat(prev.mood + behavior.moodDelta),
        energy: clampStat(prev.energy + behavior.energyDelta),
        lastInteractionAt: Date.now(),
        emotionalMemory: recordEmotionalMemory(prev.emotionalMemory, {
          valence: 'positive',
          weight: 4,
          highlight: 'Senang dikasih daya charger',
        }),
        statusLine: behavior.statusLine,
      }));
      playRobotSfx('love', !isAudioMutedRef.current);
      if (hasUserGestureRef.current && !isAudioMutedRef.current) {
        speakAutonomously(behavior.statusLine, behavior.emotion, 'happy');
      }
    }
    prevChargingRef.current = battery.charging;
  }, [battery.charging, battery.level, battery.supported, speakAutonomously]);

  // Local Autonomous Living Creature Micro-Behaviors (runs every ~24s completely offline without camera/mic)
  useEffect(() => {
    const id = window.setInterval(() => {
      if (isSpeakingRef.current) return;
      const prev = companionRef.current;
      const now = Date.now();
      const idleMs = now - (prev.lastInteractionAt || now);
      if (idleMs < 18000) return;

      const behavior = computeAutonomousBehavior({
        state: prev,
        hour: new Date().getHours(),
        idleMs,
        cycleIndex: localBehaviorCycleRef.current++,
        batteryLevel: battery.level,
        batteryCharging: battery.charging,
      });

      setCompanion((curr) => ({
        ...curr,
        emotion: behavior.emotion,
        mood: clampStat(curr.mood + behavior.moodDelta),
        energy: clampStat(curr.energy + behavior.energyDelta),
        statusLine: behavior.statusLine,
      }));

      // Speak softly at most once every 50 seconds on spontaneous thoughts once audio is unlocked
      if (
        behavior.shouldSpeak &&
        hasUserGestureRef.current &&
        !isAudioMutedRef.current &&
        now - lastSpontaneousVoiceAtRef.current > 50000
      ) {
        lastSpontaneousVoiceAtRef.current = now;
        playRobotSfx(emotionToSfx(behavior.emotion), true);
        speakAutonomously(behavior.statusLine, behavior.emotion, behavior.emotion);
      }
    }, 24000);

    return () => window.clearInterval(id);
  }, [battery.charging, battery.level, speakAutonomously]);

  // Autonomous Offline Thought Heartbeat (circadian, memory & battery awareness)
  useEffect(() => {
    const triggerAutonomous = () => {
      if (isSpeakingRef.current) return;
      const topic = selectAutonomousTopic({
        isCameraActive: camera.isActive,
        cycleIndex: autoCycleRef.current++,
        energy: companionRef.current.energy,
      });
      runOfflineInteractRef.current({
        autonomousTopic: topic,
        trigger: 'autonomous',
      });
    };

    const firstTimer = window.setTimeout(triggerAutonomous, 42000);
    const loopTimer = window.setInterval(triggerAutonomous, 160000);

    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(loopTimer);
    };
  }, [camera.isActive]);

  const wakeSensorsOnTouch = useCallback(() => {
    hasUserGestureRef.current = true;
    lastTouchAtRef.current = Date.now();
    unlockAudioContext();

    if (!isAudioMutedRef.current) {
      const curr = companionRef.current;
      syncAmbientAudio({
        enabled: true,
        profile: computeAmbientAudioProfile({
          emotion: curr.emotion,
          mood: curr.mood,
          energy: curr.energy,
          hour: new Date().getHours(),
          weatherSummary: ambientLabel,
          ambientLuma: camera.ambientLuma,
          ducked: isSpeakingRef.current || isListeningRef.current,
        }),
      });
    }

    if (wakeLock.supported && !wakeLock.active) {
      void wakeLock.enable();
    }

    // Schedule automatic battery-saving shutdown of camera & mic when there is no touch
    if (sensorSleepTimerRef.current !== null) {
      window.clearTimeout(sensorSleepTimerRef.current);
    }
    sensorSleepTimerRef.current = window.setTimeout(() => {
      sleepSensoryHardwareRef.current();
    }, SENSOR_IDLE_TIMEOUT_MS);

    const startVoicePipeline = () => {
      if (!shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now())) return;
      voiceLoopEnabledRef.current = true;
      if (!isListeningRef.current && !recognitionRef.current && !nativeListeningActiveRef.current) {
        micPermissionBlockedRef.current = false;
        speechEngineOfflineBlockedRef.current = false;
        speechRestartBackoffMsRef.current = 700;
        startPassiveListeningRef.current();
      }
      // Only open Web Audio mic analyser when NativeSpeech isn't actively holding Android's Audio HAL
      if (!isNativeSpeechSupported() || nativeSpeechUnavailableRef.current) {
        window.setTimeout(() => {
          if (!micAnalyserBlockedRef.current && shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now())) {
            void startMicAnalyser();
          }
        }, 280);
      }
    };

    if (!camera.isActive) {
      const silent = cameraErrorShownRef.current;
      cameraErrorShownRef.current = true;
      void camera.startCamera(silent).finally(startVoicePipeline);
    } else {
      startVoicePipeline();
    }
  }, [ambientLabel, camera, wakeLock]);

  const handleTouchSense = useCallback(
    (action: TactileAction, fromScreenTouch = true) => {
      if (fromScreenTouch) {
        wakeSensorsOnTouch();
      } else {
        unlockAudioContext();
      }

      const next = applyInteraction(companionRef.current, action);
      setCompanion(next);
      if (action === 'stroke') {
        playPurrSound(!isAudioMutedRef.current);
      } else {
        playRobotSfx(emotionToSfx(next.emotion), !isAudioMutedRef.current);
      }
    },
    [wakeSensorsOnTouch],
  );

  useShakeDetector(true, () => {
    handleTouchSense('shake', false);
  });

  return (
    <SensoryVisor
      name={companion.name}
      emotion={companion.emotion}
      statusLine={companion.statusLine}
      lastHeardText={lastHeardText}
      weatherSummary={ambientLabel}
      mood={companion.mood}
      energy={companion.energy}
      affection={companion.affection}
      memoryTrait={companion.emotionalMemory?.dominantTrait ?? 'ceria'}
      memoryTrust={companion.emotionalMemory?.trustLevel ?? 68}
      battery={battery}
      cameraVideoRef={camera.videoRef}
      isCameraActive={camera.isActive}
      cameraGaze={camera.cameraGaze}
      motionDetected={camera.motionDetected}
      activeGesture={camera.activeGesture}
      isListening={isListening}
      isSpeaking={isSpeaking}
      isThinking={false}
      isAudioMuted={isAudioMuted}
      wakeLockActive={wakeLock.active}
      noticeText={noticeText || camera.error}
      onTouchSense={handleTouchSense}
      onTouchWake={wakeSensorsOnTouch}
    />
  );
}
