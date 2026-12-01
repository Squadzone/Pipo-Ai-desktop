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
  CHARACTER_FORM_META,
  INITIAL_CHARACTER_BEHAVIOR,
  adaptStatusLineForForm,
  resolveBehaviorExpiry,
  selectAutonomousCharacterBehavior,
  selectBehaviorForCamera,
  selectBehaviorForTouch,
  type CharacterAction,
  type CharacterBehaviorState,
  type CharacterForm,
} from './companion/characterBehavior';
import type { OfflineVisionSnapshot } from './companion/offlineVision';
import {
  clearExternalMicRms,
  getMicStream,
  playCharacterFormSfx,
  playPurrSound,
  playToySfx,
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

interface ConversationTurn {
  role: 'user' | 'model';
  text: string;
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

function blobToBase64Payload(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Gagal membaca rekaman suara.'));
    reader.readAsDataURL(blob);
  });
}

export default function App() {
  const [companion, setCompanion] = useState<CompanionState>(loadInitialState);
  const [ambientLabel, setAmbientLabel] = useState<string>(() =>
    deriveOfflineAmbientLabel({
      hour: new Date().getHours(),
      cameraActive: false,
      ambientLuma: null,
    }),
  );
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [noticeText, setNoticeText] = useState<string | null>(null);
  const [characterBehavior, setCharacterBehavior] = useState<CharacterBehaviorState>(
    INITIAL_CHARACTER_BEHAVIOR,
  );

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const nativeListeningActiveRef = useRef(false);
  const nativeSpeechUnavailableRef = useRef(false);
  const nativeRestartTimerRef = useRef<number | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const cancelRecorderRef = useRef(false);
  const submitOnRecorderStopRef = useRef(false);
  const voiceLoopEnabledRef = useRef(false);
  const micPermissionBlockedRef = useRef(false);
  const speechEngineOfflineBlockedRef = useRef(false);
  const speechRestartBackoffMsRef = useRef(700);
  const aiServerCooldownUntilRef = useRef(0);
  const quotaNoticeShownRef = useRef(false);
  const hasUserGestureRef = useRef(isNativeSpeechSupported());
  const cameraErrorShownRef = useRef(false);
  const lastTouchAtRef = useRef<number | null>(null);
  const sensorSleepTimerRef = useRef<number | null>(null);
  const isListeningRef = useRef(isListening);
  isListeningRef.current = isListening;
  const isAudioMutedRef = useRef(isAudioMuted);
  isAudioMutedRef.current = isAudioMuted;
  const autoCycleRef = useRef(0);
  const localBehaviorCycleRef = useRef(0);
  const characterCycleRef = useRef(0);
  const isSpeakingRef = useRef(false);
  const isThinkingRef = useRef(false);
  const lastGestureAtRef = useRef(0);
  const lastSpontaneousVoiceAtRef = useRef(0);
  const lastStrokeVoiceAtRef = useRef(0);
  const prevChargingRef = useRef<boolean | null>(null);
  const recentRepliesRef = useRef<string[]>([]);
  const conversationHistoryRef = useRef<ConversationTurn[]>([]);
  const companionRef = useRef(companion);
  companionRef.current = companion;
  const characterBehaviorRef = useRef(characterBehavior);
  characterBehaviorRef.current = characterBehavior;

  const battery = useDeviceBattery();
  const wakeLock = useWakeLock();

  // Keep screen awake automatically on Android 10–16 while Pipo is running
  useEffect(() => {
    if (wakeLock.supported) {
      void wakeLock.enable();
    }
  }, [wakeLock.enable, wakeLock.supported]);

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

  // Gently return unlocked temporary animal/child transformations to OLED visor after playtime
  useEffect(() => {
    const id = window.setInterval(() => {
      setCharacterBehavior((prev) => resolveBehaviorExpiry(prev, Date.now()));
    }, 2000);
    return () => window.clearInterval(id);
  }, []);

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
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      cancelRecorderRef.current = true;
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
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
    (
      text: string,
      targetEmotion: EmotionType,
      restoreEmotion?: EmotionType,
      formOverride?: CharacterForm,
    ) => {
      if (isAudioMutedRef.current || !text.trim()) return;
      const activeForm = formOverride ?? characterBehaviorRef.current.form;
      // Pause voice recognition briefly so Pipo never hears its own voice
      stopPassiveListening();
      void speakCuteAiVoice(
        text,
        targetEmotion,
        true,
        () => {
          isSpeakingRef.current = true;
          setIsSpeaking(true);
          // Keep current active expression intact while speaking (e.g. disgusted/vomit, angry, pout, love)
        },
        () => {
          isSpeakingRef.current = false;
          setIsSpeaking(false);
          if (restoreEmotion && restoreEmotion !== targetEmotion) {
            setCompanion((c) => (c.emotion === targetEmotion ? { ...c, emotion: restoreEmotion } : c));
          }
          if (
            voiceLoopEnabledRef.current &&
            shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
            !micPermissionBlockedRef.current &&
            !isThinkingRef.current
          ) {
            window.setTimeout(() => {
              if (!isSpeakingRef.current && !isThinkingRef.current && voiceLoopEnabledRef.current) {
                startPassiveListeningRef.current();
              }
            }, 480);
          }
        },
        activeForm,
      );
    },
    [stopPassiveListening],
  );

  const runSmartInteractRef = useRef<
    (payload: {
      transcript?: string;
      audioBase64?: string;
      audioMimeType?: string;
      autonomousTopic?: AutonomousTopic;
      trigger?: 'voice' | 'text' | 'touch' | 'camera_initial' | 'camera_auto' | 'autonomous';
      ambientLuma?: number | null;
      motionRatio?: number;
      visionSnapshot?: OfflineVisionSnapshot | null;
    }) => Promise<void>
  >(async () => {});

  const refreshSensorAwakeWindowRef = useRef<() => void>(() => {});

  const camera = useCameraVision({
    onPresenceWake: () => {
      setCompanion((prev) => {
        if (prev.emotion === 'sleepy' || prev.emotion === 'idle') {
          const next = applyInteraction(prev, 'wake');
          playCharacterFormSfx(
            characterBehaviorRef.current.form,
            next.emotion,
            !isAudioMutedRef.current,
          );
          return next;
        }
        return prev;
      });
    },
    onGesture: (gesture) => {
      lastGestureAtRef.current = Date.now();
      if (gesture === 'wave' || gesture === 'peekaboo') {
        refreshSensorAwakeWindowRef.current();
      }
      const next = applyInteraction(companionRef.current, gesture);
      const nextBehavior = selectBehaviorForTouch({
        action: gesture,
        emotion: next.emotion,
        prev: characterBehaviorRef.current,
        now: Date.now(),
        cycle: characterCycleRef.current++,
      });
      characterBehaviorRef.current = nextBehavior;
      setCharacterBehavior(nextBehavior);

      const adaptedLine = adaptStatusLineForForm(next.statusLine, nextBehavior.form);
      setCompanion({ ...next, statusLine: adaptedLine });
      playCharacterFormSfx(nextBehavior.form, next.emotion, !isAudioMutedRef.current);
      if (hasUserGestureRef.current && !isAudioMutedRef.current) {
        speakAutonomously(adaptedLine, next.emotion, next.emotion, nextBehavior.form);
      }
    },
    onAutoSceneCapture: ({ ambientLuma, motionRatio, isInitial, visionSnapshot }) => {
      if (isSpeakingRef.current || isThinkingRef.current) {
        return;
      }
      void runSmartInteractRef.current({
        ambientLuma,
        motionRatio,
        visionSnapshot,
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

  const refreshSensorAwakeWindow = useCallback(() => {
    lastTouchAtRef.current = Date.now();
    if (sensorSleepTimerRef.current !== null) {
      window.clearTimeout(sensorSleepTimerRef.current);
    }
    sensorSleepTimerRef.current = window.setTimeout(() => {
      sleepSensoryHardwareRef.current();
    }, SENSOR_IDLE_TIMEOUT_MS);
  }, []);

  refreshSensorAwakeWindowRef.current = refreshSensorAwakeWindow;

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

  const handleVoiceCommandRef = useRef<(transcript: string) => boolean>(() => false);

  // Hybrid AI + On-Device Sensory & Conversational Brain (Gemini API with seamless offline fallback)
  const runSmartInteract = useCallback(
    async (payload: {
      transcript?: string;
      audioBase64?: string;
      audioMimeType?: string;
      autonomousTopic?: AutonomousTopic;
      trigger?: 'voice' | 'text' | 'touch' | 'camera_initial' | 'camera_auto' | 'autonomous';
      ambientLuma?: number | null;
      motionRatio?: number;
      visionSnapshot?: OfflineVisionSnapshot | null;
    }) => {
      const trigger = payload.trigger ?? 'voice';
      const requestStartedAt = Date.now();

      if (
        trigger === 'camera_auto' &&
        (lastGestureAtRef.current > requestStartedAt - 1500 ||
          (lastTouchAtRef.current !== null && requestStartedAt - lastTouchAtRef.current < 2500))
      ) {
        return;
      }

      const isDirectTalk = trigger === 'voice' || trigger === 'text';
      if (isDirectTalk) {
        stopPassiveListening();
        isThinkingRef.current = true;
        setIsThinking(true);
        setCompanion((prev) => ({
          ...prev,
          emotion: 'thinking',
        }));
      }

      const canTryServer =
        (typeof navigator === 'undefined' || navigator.onLine !== false) &&
        Date.now() >= aiServerCooldownUntilRef.current &&
        (isDirectTalk || trigger === 'autonomous' || Boolean(payload.audioBase64));

      if (canTryServer) {
        const controller = new AbortController();
        const timeoutId = window.setTimeout(() => controller.abort(), 12000);
        try {
          const now = new Date();
          const imageBase64 = camera.isActive ? camera.captureJpegBase64() : null;
          const curr = companionRef.current;

          const resp = await fetch('/api/companion/interact', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              transcript: payload.transcript,
              audioBase64: payload.audioBase64,
              audioMimeType: payload.audioMimeType,
              imageBase64: imageBase64 ?? undefined,
              autonomousTopic: payload.autonomousTopic,
              trigger,
              clientTimeIso: now.toISOString(),
              clientTimeLabel: now.toLocaleString('id-ID'),
              companionName: curr.name,
              history: conversationHistoryRef.current,
              stats: {
                mood: curr.mood,
                energy: curr.energy,
                affection: curr.affection,
                emotion: curr.emotion,
              },
              emotionalMemory: curr.emotionalMemory,
            }),
          });
          window.clearTimeout(timeoutId);

          if (resp.ok) {
            const data = (await resp.json()) as {
              transcript?: string | null;
              reply: string;
              emotion: EmotionType;
              energyDelta?: number;
              affectionDelta?: number;
              weather?: { summary?: string } | null;
            };

            const resolvedTranscript = (data.transcript ?? payload.transcript ?? '').trim();
            if (resolvedTranscript) {
              if (payload.audioBase64 && handleVoiceCommandRef.current(resolvedTranscript)) {
                isThinkingRef.current = false;
                setIsThinking(false);
                return;
              }
              conversationHistoryRef.current = [
                ...conversationHistoryRef.current,
                { role: 'user' as const, text: resolvedTranscript },
                { role: 'model' as const, text: data.reply },
              ].slice(-6);
            }

            if (data.weather?.summary) {
              setAmbientLabel(data.weather.summary);
            }

            recentRepliesRef.current = [...recentRepliesRef.current.slice(-7), data.reply];
            isThinkingRef.current = false;
            setIsThinking(false);

            setCompanion((prev) =>
              applyAiTurnResult(prev, {
                emotion: data.emotion,
                energyDelta: data.energyDelta,
                affectionDelta: data.affectionDelta,
                replyPreview: data.reply,
              }),
            );

            let activeForm = characterBehaviorRef.current.form;
            if (trigger === 'camera_initial' || trigger === 'camera_auto') {
              const snap = payload.visionSnapshot ?? camera.getVisionSnapshot();
              const nextBehavior = selectBehaviorForCamera({
                trigger,
                emotion: data.emotion,
                motionRatio: payload.motionRatio ?? 0.04,
                personPresent: snap?.personPresent,
                proximity: snap?.proximity,
                lightingShift: snap?.lightingShift,
                prev: characterBehaviorRef.current,
                now: Date.now(),
                cycle: characterCycleRef.current++,
              });
              activeForm = nextBehavior.form;
              characterBehaviorRef.current = nextBehavior;
              setCharacterBehavior(nextBehavior);
            }

            playCharacterFormSfx(activeForm, data.emotion, !isAudioMutedRef.current);
            if (!isAudioMutedRef.current && (isDirectTalk || hasUserGestureRef.current)) {
              speakAutonomously(data.reply, data.emotion, data.emotion, activeForm);
            }
            return;
          }

          if (resp.status === 429 || resp.status === 503) {
            aiServerCooldownUntilRef.current = Date.now() + 5 * 60 * 1000;
            if (resp.status === 429 && !quotaNoticeShownRef.current) {
              quotaNoticeShownRef.current = true;
              setNoticeText('Kuota AI server penuh sementara — Pipo lanjut pakai otak offline.');
            }
          }
        } catch {
          window.clearTimeout(timeoutId);
          // Network/offline error: fall back seamlessly to local offlineBrain
        }
      }

      isThinkingRef.current = false;
      setIsThinking(false);

      const snapshot = payload.visionSnapshot ?? camera.getVisionSnapshot();
      const result = evaluateOfflineInteraction({
        transcript: payload.transcript,
        trigger,
        autonomousTopic: payload.autonomousTopic,
        state: companionRef.current,
        now: new Date(),
        cameraActive: camera.isActive,
        ambientLuma: payload.ambientLuma ?? camera.ambientLuma,
        motionRatio: payload.motionRatio,
        visionSnapshot: snapshot,
        batteryLevel: battery.level,
        batteryCharging: battery.charging,
        recentReplies: recentRepliesRef.current,
      });

      recentRepliesRef.current = [...recentRepliesRef.current.slice(-7), result.reply];
      if (payload.transcript) {
        conversationHistoryRef.current = [
          ...conversationHistoryRef.current,
          { role: 'user' as const, text: payload.transcript },
          { role: 'model' as const, text: result.reply },
        ].slice(-6);
      }

      setCompanion((prev) =>
        applyAiTurnResult(prev, {
          emotion: result.emotion,
          energyDelta: result.energyDelta,
          affectionDelta: result.affectionDelta,
          replyPreview: result.reply,
        }),
      );

      let activeForm = characterBehaviorRef.current.form;
      if (trigger === 'camera_initial' || trigger === 'camera_auto') {
        const nextBehavior = selectBehaviorForCamera({
          trigger,
          emotion: result.emotion,
          motionRatio: payload.motionRatio ?? 0.04,
          personPresent: snapshot?.personPresent,
          proximity: snapshot?.proximity,
          lightingShift: snapshot?.lightingShift,
          prev: characterBehaviorRef.current,
          now: Date.now(),
          cycle: characterCycleRef.current++,
        });
        activeForm = nextBehavior.form;
        characterBehaviorRef.current = nextBehavior;
        setCharacterBehavior(nextBehavior);
      }

      playCharacterFormSfx(activeForm, result.emotion, !isAudioMutedRef.current);

      if (!isAudioMutedRef.current && (isDirectTalk || hasUserGestureRef.current)) {
        speakAutonomously(result.reply, result.emotion, result.emotion, activeForm);
      }
    },
    [battery.charging, battery.level, camera, speakAutonomously, stopPassiveListening],
  );

  runSmartInteractRef.current = runSmartInteract;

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
          const activeForm = characterBehaviorRef.current.form;
          const line = adaptStatusLineForForm(
            'Hore! Suara Pipo nyala lagi nih, ayo ngobrol!',
            activeForm,
          );
          setCompanion((prev) => ({
            ...prev,
            emotion: 'excited',
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playCharacterFormSfx(activeForm, 'excited', true);
          speakAutonomously(line, 'excited', 'happy', activeForm);
          return true;
        }
        case 'sleep': {
          const next = applyInteraction(companionRef.current, 'cover');
          const activeForm = characterBehaviorRef.current.form;
          setCompanion(next);
          sleepSensoryHardware();
          playCharacterFormSfx(activeForm, 'sleepy', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously(
              'Oke deh, Pipo bobo hemat daya dulu ya~ Zzz...',
              'sleepy',
              'sleepy',
              activeForm,
            );
          }
          return true;
        }
        case 'wake': {
          const activeForm = characterBehaviorRef.current.form;
          const line = adaptStatusLineForForm(
            'Pagi! Pipo udah bangun dan siap main lagi nih!',
            activeForm,
          );
          setCompanion((prev) => ({
            ...prev,
            emotion: 'excited',
            mood: clampStat(prev.mood + 6),
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playCharacterFormSfx(activeForm, 'excited', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously(line, 'excited', 'happy', activeForm);
          }
          return true;
        }
        case 'camera_on': {
          refreshSensorAwakeWindow();
          void camera.startCamera(false).then((ok) => {
            if (ok) {
              refreshSensorAwakeWindow();
              const activeForm = characterBehaviorRef.current.form;
              const line = adaptStatusLineForForm(
                'Mata Pipo udah kebuka! Halo kamu~',
                activeForm,
              );
              setCompanion((prev) => ({
                ...prev,
                emotion: 'curious',
                lastInteractionAt: Date.now(),
                statusLine: line,
              }));
              playCharacterFormSfx(activeForm, 'curious', !isAudioMutedRef.current);
              if (!isAudioMutedRef.current) {
                speakAutonomously(line, 'curious', 'curious', activeForm);
              }
            }
          });
          return true;
        }
        case 'camera_off': {
          camera.stopCamera();
          const activeForm = characterBehaviorRef.current.form;
          const line = adaptStatusLineForForm(
            'Oke, Pipo tutup mata kameranya dulu biar hemat baterai~',
            activeForm,
          );
          setCompanion((prev) => ({
            ...prev,
            emotion: 'shy',
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playCharacterFormSfx(activeForm, 'shy', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously(line, 'shy', 'idle', activeForm);
          }
          return true;
        }
        case 'form_kitty':
        case 'form_bunny':
        case 'form_kid':
        case 'form_visor': {
          const targetForm: CharacterForm =
            cmd === 'form_kitty'
              ? 'kitty'
              : cmd === 'form_bunny'
                ? 'bunny'
                : cmd === 'form_kid'
                  ? 'chibi_kid'
                  : 'visor';
          const nextBehavior: CharacterBehaviorState = {
            ...characterBehaviorRef.current,
            form: targetForm,
            action: targetForm === 'visor' ? 'stand' : targetForm === 'bunny' ? 'hop' : 'walk',
            targetX: targetForm === 'visor' ? 0 : 72,
            facing: 1,
            startedAt: Date.now(),
            expiresAt: null,
            manualLock: targetForm !== 'visor',
            triggerSource: 'voice',
            burstKey: characterBehaviorRef.current.burstKey + 1,
          };
          characterBehaviorRef.current = nextBehavior;
          setCharacterBehavior(nextBehavior);
          const line =
            targetForm === 'visor'
              ? 'Cling! Pipo kembali ke layar wajah nih~'
              : adaptStatusLineForForm(
                  `Cling! Pipo berubah jadi ${CHARACTER_FORM_META[targetForm].title} nih! Lucu kan?!`,
                  targetForm,
                );
          setCompanion((prev) => ({
            ...prev,
            emotion: 'excited',
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playCharacterFormSfx(targetForm, 'excited', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously(line, 'excited', 'happy', targetForm);
          }
          return true;
        }
        case 'action_run':
        case 'action_walk':
        case 'action_hop': {
          const act: CharacterAction =
            cmd === 'action_run' ? 'run' : cmd === 'action_walk' ? 'walk' : 'hop';
          const prev = characterBehaviorRef.current;
          const nextForm: CharacterForm =
            prev.form === 'visor' ? (act === 'hop' ? 'bunny' : 'chibi_kid') : prev.form;
          const nextBehavior: CharacterBehaviorState = {
            ...prev,
            form: nextForm,
            action: act,
            targetX: prev.stageX >= 0 ? -90 : 90,
            facing: prev.stageX >= 0 ? -1 : 1,
            startedAt: Date.now(),
            expiresAt: prev.manualLock ? null : Date.now() + 14000,
            triggerSource: 'voice',
            burstKey: prev.burstKey + 1,
          };
          characterBehaviorRef.current = nextBehavior;
          setCharacterBehavior(nextBehavior);
          const rawLine =
            act === 'run'
              ? 'Wuuush! Lihat nih Pipo lagi lari-lari lincah!'
              : act === 'walk'
                ? 'Tap tap tap~ Pipo lagi jalan-jalan santai di layar!'
                : 'Boing boing! Pipo lompat tinggi nih!';
          const line = adaptStatusLineForForm(rawLine, nextForm);
          setCompanion((p) => ({
            ...p,
            emotion: 'happy',
            lastInteractionAt: Date.now(),
            statusLine: line,
          }));
          playCharacterFormSfx(nextForm, 'happy', !isAudioMutedRef.current);
          if (!isAudioMutedRef.current) {
            speakAutonomously(line, 'happy', 'happy', nextForm);
          }
          return true;
        }
      }
    },
    [camera, refreshSensorAwakeWindow, sleepSensoryHardware, speakAutonomously],
  );

  handleVoiceCommandRef.current = handleVoiceCommand;

  // Shared microphone stream VAD + MediaRecorder fallback (for browsers/WebViews without SpeechRecognition)
  const startAudioCaptureFallback = useCallback(async () => {
    if (
      vadTimerRef.current !== null ||
      !voiceLoopEnabledRef.current ||
      !shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) ||
      micPermissionBlockedRef.current ||
      isSpeakingRef.current ||
      isThinkingRef.current
    ) {
      return;
    }

    const micReady = await startMicAnalyser();
    if (!micReady) {
      micPermissionBlockedRef.current = true;
      setNoticeText('Izin mikrofon belum aktif—kamu tetap bisa ketik pesan di bawah.');
      setCompanion((prev) =>
        prev.emotion === 'listening'
          ? { ...prev, emotion: 'idle', statusLine: 'Ketik obrolan di bawah kalau mikrofon belum aktif ya~' }
          : prev,
      );
      return;
    }

    if (!voiceLoopEnabledRef.current || isSpeakingRef.current || isThinkingRef.current) return;

    const stream = getMicStream();
    const chunks: BlobPart[] = [];
    let chosenMimeType = 'audio/webm';
    cancelRecorderRef.current = false;
    submitOnRecorderStopRef.current = false;

    let hasSpoken = false;
    let activeVoiceTicks = 0;
    let silenceTicks = 0;
    const startedAt = Date.now();

    if (stream && typeof MediaRecorder !== 'undefined') {
      try {
        const candidateTypes = [
          'audio/webm;codecs=opus',
          'audio/webm',
          'audio/mp4',
        ];
        const supportedType = candidateTypes.find((t) => MediaRecorder.isTypeSupported?.(t));
        const recorder = supportedType
          ? new MediaRecorder(stream, { mimeType: supportedType })
          : new MediaRecorder(stream);
        chosenMimeType = recorder.mimeType || supportedType || 'audio/webm';

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunks.push(ev.data);
          }
        };

        recorder.onstop = () => {
          if (mediaRecorderRef.current === recorder) {
            mediaRecorderRef.current = null;
          }
          const wasCancelled = cancelRecorderRef.current;
          const forceSubmit = submitOnRecorderStopRef.current;
          cancelRecorderRef.current = false;
          submitOnRecorderStopRef.current = false;

          if (wasCancelled) return;
          if (!hasSpoken && !forceSubmit) return;

          const audioBlob = new Blob(chunks, { type: chosenMimeType });
          if (audioBlob.size < 600) {
            void runSmartInteractRef.current({ trigger: 'voice' });
            return;
          }

          void blobToBase64Payload(audioBlob)
            .then((audioBase64) => {
              if (audioBase64) {
                void runSmartInteractRef.current({
                  audioBase64,
                  audioMimeType: chosenMimeType.split(';')[0] || 'audio/webm',
                  trigger: 'voice',
                });
              } else {
                void runSmartInteractRef.current({ trigger: 'voice' });
              }
            })
            .catch(() => {
              void runSmartInteractRef.current({ trigger: 'voice' });
            });
        };

        mediaRecorderRef.current = recorder;
        recorder.start(250);
      } catch {
        mediaRecorderRef.current = null;
      }
    }

    isListeningRef.current = true;
    setIsListening(true);

    vadTimerRef.current = window.setInterval(() => {
      if (
        !voiceLoopEnabledRef.current ||
        !shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) ||
        isSpeakingRef.current
      ) {
        return;
      }

      const level = sampleMicLevel();
      if (level > 0.12) {
        activeVoiceTicks += 1;
        silenceTicks = 0;
        if (activeVoiceTicks >= 2 && !hasSpoken) {
          hasSpoken = true;
          setCompanion((prev) =>
            prev.emotion === 'sleepy' || prev.emotion === 'idle' || prev.emotion === 'curious'
              ? { ...prev, emotion: 'listening', statusLine: 'Pipo dengerin nih...' }
              : prev,
          );
        }
      } else if (hasSpoken) {
        silenceTicks += 1;
        if (silenceTicks >= 8 || Date.now() - startedAt > 10000) {
          hasSpoken = true;
          if (vadTimerRef.current !== null) {
            window.clearInterval(vadTimerRef.current);
            vadTimerRef.current = null;
          }
          isListeningRef.current = false;
          setIsListening(false);
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            cancelRecorderRef.current = false;
            submitOnRecorderStopRef.current = true;
            mediaRecorderRef.current.stop();
          } else {
            void runSmartInteractRef.current({ trigger: 'voice' });
          }
        }
      } else {
        activeVoiceTicks = Math.max(0, activeVoiceTicks - 1);
      }
    }, 120);
  }, []);

  const startPassiveListening = useCallback(() => {
    if (
      !voiceLoopEnabledRef.current ||
      !shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) ||
      micPermissionBlockedRef.current ||
      isListeningRef.current ||
      recognitionRef.current !== null ||
      nativeListeningActiveRef.current ||
      isSpeakingRef.current ||
      isThinkingRef.current
    ) {
      return;
    }

    // 1. Android APK Native SpeechRecognizer Bridge
    if (isNativeSpeechSupported() && !nativeSpeechUnavailableRef.current) {
      stopMicAnalyser();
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
              void startAudioCaptureFallback();
            }
          }
        })
        .catch(() => {
          nativeListeningActiveRef.current = false;
          isListeningRef.current = false;
          setIsListening(false);
          nativeSpeechUnavailableRef.current = true;
          void startAudioCaptureFallback();
        });
      return;
    }

    // 2. Standard Web Speech API (Chrome / Desktop browser)
    // Make sure Web Audio mic stream is released first so SpeechRecognition never collides with getUserMedia
    const SpeechCtor = speechEngineOfflineBlockedRef.current ? null : getSpeechRecognitionCtor();
    if (!SpeechCtor) {
      // 3. MediaRecorder + VAD fallback when Web Speech API is absent/blocked
      void startAudioCaptureFallback();
      return;
    }

    stopMicAnalyser();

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
        isListeningRef.current = false;
        setIsListening(false);
        if (!transcript) return;
        if (handleVoiceCommand(transcript)) {
          return;
        }
        void runSmartInteractRef.current({
          transcript,
          trigger: 'voice',
        });
      };

      rec.onerror = (ev) => {
        isListeningRef.current = false;
        setIsListening(false);
        if (ev?.error === 'not-allowed' || ev?.error === 'service-not-allowed') {
          micPermissionBlockedRef.current = true;
          voiceLoopEnabledRef.current = false;
          setNoticeText('Izin mikrofon diblokir browser—kamu tetap bisa ketik obrolan di bawah.');
        } else if (
          ev?.error === 'network' ||
          ev?.error === 'language-not-supported' ||
          ev?.error === 'audio-capture'
        ) {
          speechEngineOfflineBlockedRef.current = true;
        } else if (ev?.error === 'aborted') {
          speechRestartBackoffMsRef.current = Math.min(3500, speechRestartBackoffMsRef.current + 600);
        }
      };

      rec.onend = () => {
        recognitionRef.current = null;
        isListeningRef.current = false;
        setIsListening(false);
        if (
          voiceLoopEnabledRef.current &&
          shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
          !micPermissionBlockedRef.current &&
          !isSpeakingRef.current &&
          !isThinkingRef.current
        ) {
          if (speechEngineOfflineBlockedRef.current) {
            void startAudioCaptureFallback();
            return;
          }
          const delay = speechRestartBackoffMsRef.current;
          window.setTimeout(() => {
            if (!isSpeakingRef.current && !isThinkingRef.current && voiceLoopEnabledRef.current) {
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
      void startAudioCaptureFallback();
    }
  }, [handleVoiceCommand, startAudioCaptureFallback]);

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
      NativeSpeech.addListener('speechPartial', () => {
        // Keep input hidden until response; output-only display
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
        void runSmartInteractRef.current({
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
          if (
            voiceLoopEnabledRef.current &&
            shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
            !isSpeakingRef.current &&
            !isThinkingRef.current
          ) {
            void startAudioCaptureFallback();
          }
          return;
        }

        if (
          voiceLoopEnabledRef.current &&
          shouldKeepSensorsAwake(lastTouchAtRef.current, Date.now()) &&
          !micPermissionBlockedRef.current &&
          !isSpeakingRef.current &&
          !isThinkingRef.current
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
            if (!isSpeakingRef.current && !isThinkingRef.current && voiceLoopEnabledRef.current) {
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
  }, [handleVoiceCommand, startAudioCaptureFallback]);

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
      playCharacterFormSfx(characterBehaviorRef.current.form, 'love', !isAudioMutedRef.current);
      if (hasUserGestureRef.current && !isAudioMutedRef.current) {
        speakAutonomously(behavior.statusLine, behavior.emotion, 'happy');
      }
    }
    prevChargingRef.current = battery.charging;
  }, [battery.charging, battery.level, battery.supported, speakAutonomously]);

  // Local Autonomous Living Creature Loop: spontaneously plays ball/snack/music, roams, morphs & chats offline
  useEffect(() => {
    const id = window.setInterval(() => {
      if (isSpeakingRef.current || isThinkingRef.current || isListeningRef.current) return;
      const prev = companionRef.current;
      const now = Date.now();
      const idleMs = now - (prev.lastInteractionAt || now);
      if (idleMs < 10000) return;

      const cycle = localBehaviorCycleRef.current++;
      const hour = new Date().getHours();

      // Every 4th beat (or when battery low / late night / long lonely), use emotional/daydream chatter
      const useMoodChatter =
        cycle % 4 === 3 ||
        (battery.level !== null && battery.level <= 20 && !battery.charging);

      if (useMoodChatter) {
        const behavior = computeAutonomousBehavior({
          state: prev,
          hour,
          idleMs,
          cycleIndex: cycle,
          batteryLevel: battery.level,
          batteryCharging: battery.charging,
        });
        const activeForm = characterBehaviorRef.current.form;
        const adaptedLine = adaptStatusLineForForm(behavior.statusLine, activeForm);
        setCompanion((curr) => ({
          ...curr,
          emotion: behavior.emotion,
          mood: clampStat(curr.mood + behavior.moodDelta),
          energy: clampStat(curr.energy + behavior.energyDelta),
          statusLine: adaptedLine,
        }));

        if (
          hasUserGestureRef.current &&
          !isAudioMutedRef.current &&
          now - lastSpontaneousVoiceAtRef.current > 18000
        ) {
          lastSpontaneousVoiceAtRef.current = now;
          playCharacterFormSfx(activeForm, behavior.emotion, true);
          speakAutonomously(adaptedLine, behavior.emotion, behavior.emotion, activeForm);
        }
        return;
      }

      const choice = selectAutonomousCharacterBehavior({
        prev: characterBehaviorRef.current,
        emotion: prev.emotion,
        hour,
        energy: prev.energy,
        now,
        cycle,
      });

      characterBehaviorRef.current = choice.behavior;
      setCharacterBehavior(choice.behavior);
      setCompanion((curr) => ({
        ...curr,
        emotion: choice.emotion,
        mood: clampStat(curr.mood + choice.moodDelta),
        energy: clampStat(curr.energy + choice.energyDelta),
        statusLine: choice.line,
      }));

      if (hasUserGestureRef.current && !isAudioMutedRef.current) {
        if (choice.toy) {
          playToySfx(choice.toy, choice.behavior.form, true);
        } else {
          playCharacterFormSfx(choice.behavior.form, choice.emotion, true);
        }

        if (now - lastSpontaneousVoiceAtRef.current > 18000) {
          lastSpontaneousVoiceAtRef.current = now;
          if (choice.toy === 'music') {
            window.setTimeout(() => {
              if (!isSpeakingRef.current && !isListeningRef.current && !isAudioMutedRef.current) {
                speakAutonomously(
                  choice.line,
                  choice.emotion,
                  choice.emotion,
                  choice.behavior.form,
                );
              }
            }, 1900);
          } else {
            speakAutonomously(
              choice.line,
              choice.emotion,
              choice.emotion,
              choice.behavior.form,
            );
          }
        }
      }
    }, 13000);

    return () => window.clearInterval(id);
  }, [battery.charging, battery.level, speakAutonomously]);

  // Autonomous Thought Heartbeat (circadian, memory, weather & free-form talk)
  useEffect(() => {
    const triggerAutonomous = () => {
      if (isSpeakingRef.current || isThinkingRef.current || isListeningRef.current) return;
      const now = Date.now();
      const idleMs = now - (companionRef.current.lastInteractionAt || now);
      if (idleMs < 11000) return;

      const topic = selectAutonomousTopic({
        isCameraActive: camera.isActive,
        cycleIndex: autoCycleRef.current++,
        energy: companionRef.current.energy,
      });
      void runSmartInteractRef.current({
        autonomousTopic: topic,
        trigger: 'autonomous',
      });
    };

    const firstTimer = window.setTimeout(triggerAutonomous, 26000);
    const loopTimer = window.setInterval(triggerAutonomous, 58000);

    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(loopTimer);
    };
  }, [camera.isActive]);

  // Touching the screen unlocks audio & screen wake-lock ONLY—never auto-starts camera or mic
  const wakeSensorsOnTouch = useCallback(() => {
    hasUserGestureRef.current = true;
    unlockAudioContext();

    if (isListeningRef.current || voiceLoopEnabledRef.current || camera.isActive) {
      refreshSensorAwakeWindow();
    }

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
  }, [ambientLabel, camera.ambientLuma, camera.isActive, refreshSensorAwakeWindow, wakeLock]);

  const handleTouchSense = useCallback(
    (action: TactileAction, touchXNorm: number | null = null, fromScreenTouch = true) => {
      if (fromScreenTouch) {
        wakeSensorsOnTouch();
      } else {
        unlockAudioContext();
      }

      const next = applyInteraction(companionRef.current, action);
      const nextBehavior = selectBehaviorForTouch({
        action,
        emotion: next.emotion,
        prev: characterBehaviorRef.current,
        touchXNorm,
        now: Date.now(),
        cycle: characterCycleRef.current++,
      });
      characterBehaviorRef.current = nextBehavior;
      setCharacterBehavior(nextBehavior);

      const adaptedLine = adaptStatusLineForForm(next.statusLine, nextBehavior.form);
      setCompanion({ ...next, statusLine: adaptedLine });

      if (action === 'stroke' && nextBehavior.form !== 'kitty') {
        playPurrSound(!isAudioMutedRef.current);
      } else {
        playCharacterFormSfx(nextBehavior.form, next.emotion, !isAudioMutedRef.current);
      }

      if (!isAudioMutedRef.current && (fromScreenTouch || hasUserGestureRef.current)) {
        const now = Date.now();
        if (action === 'stroke') {
          if (now - lastStrokeVoiceAtRef.current > 4500) {
            lastStrokeVoiceAtRef.current = now;
            speakAutonomously(adaptedLine, next.emotion, next.emotion, nextBehavior.form);
          }
        } else if (action !== 'poke' || next.emotion !== 'surprised' || next.pokeStreak === 1) {
          speakAutonomously(adaptedLine, next.emotion, next.emotion, nextBehavior.form);
        }
      }
    },
    [speakAutonomously, wakeSensorsOnTouch],
  );

  const handleSelectForm = useCallback(
    (form: CharacterForm) => {
      hasUserGestureRef.current = true;
      unlockAudioContext();
      if (isListeningRef.current || voiceLoopEnabledRef.current || camera.isActive) {
        refreshSensorAwakeWindow();
      }

      const prev = characterBehaviorRef.current;
      const nextBehavior: CharacterBehaviorState = {
        ...prev,
        form,
        action: form === 'visor' ? 'stand' : form === 'bunny' ? 'hop' : 'walk',
        targetX: form === 'visor' ? 0 : prev.stageX >= 0 ? -74 : 74,
        facing: prev.stageX >= 0 ? -1 : 1,
        startedAt: Date.now(),
        expiresAt: null,
        manualLock: form !== 'visor',
        triggerSource: 'manual',
        burstKey: prev.burstKey + 1,
      };
      characterBehaviorRef.current = nextBehavior;
      setCharacterBehavior(nextBehavior);

      const nextEmotion: EmotionType = form === 'visor' ? 'happy' : 'excited';
      const line =
        form === 'visor'
          ? 'Cling! Pipo balik ke wajah OLED biasa~'
          : form === 'kitty'
            ? 'Meong~ Halo! Pipo jadi kucing mungil yang manja!'
            : form === 'bunny'
              ? 'Hop hop~ Pipo jadi kelinci lincah sekarang!'
              : 'Yey! Pipo jadi anak kecil imut yang ceria nih!';

      setCompanion((p) => ({
        ...p,
        emotion: nextEmotion,
        lastInteractionAt: Date.now(),
        statusLine: line,
      }));
      playCharacterFormSfx(form, nextEmotion, !isAudioMutedRef.current);
      if (!isAudioMutedRef.current) {
        speakAutonomously(line, nextEmotion, form === 'visor' ? 'idle' : 'happy', form);
      }
    },
    [camera.isActive, refreshSensorAwakeWindow, speakAutonomously],
  );

  // Explicit "Kamera" button handler so camera only turns on when requested
  const handleToggleCamera = useCallback(() => {
    hasUserGestureRef.current = true;
    unlockAudioContext();

    if (wakeLock.supported && !wakeLock.active) {
      void wakeLock.enable();
    }

    const activeForm = characterBehaviorRef.current.form;
    if (camera.isActive) {
      camera.stopCamera();
      const line = adaptStatusLineForForm(
        'Kamera Pipo dimatikan dulu biar lebih hemat & privasi terjaga~',
        activeForm,
      );
      setCompanion((prev) => ({
        ...prev,
        emotion: 'shy',
        lastInteractionAt: Date.now(),
        statusLine: line,
      }));
      playCharacterFormSfx(activeForm, 'shy', !isAudioMutedRef.current);
      return;
    }

    refreshSensorAwakeWindow();
    cameraErrorShownRef.current = true;
    void camera.startCamera(false).then((ok) => {
      if (ok) {
        refreshSensorAwakeWindow();
        const formNow = characterBehaviorRef.current.form;
        const line = adaptStatusLineForForm(
          'Kamera Pipo aktif! Lambaikan tangan atau senyum di depan layar~',
          formNow,
        );
        setCompanion((prev) => ({
          ...prev,
          emotion: 'curious',
          lastInteractionAt: Date.now(),
          statusLine: line,
        }));
        playCharacterFormSfx(formNow, 'curious', !isAudioMutedRef.current);
      }
    });
  }, [camera, refreshSensorAwakeWindow, wakeLock]);

  // Explicit "Bicara" button handler (push-to-talk / interrupt speech / submit recorded voice)
  const handleTalkClick = useCallback(() => {
    hasUserGestureRef.current = true;
    refreshSensorAwakeWindow();
    unlockAudioContext();

    if (wakeLock.supported && !wakeLock.active) {
      void wakeLock.enable();
    }

    // If Pipo is currently speaking, stop speech and listen immediately
    if (isSpeakingRef.current) {
      stopActiveSpeech();
      isSpeakingRef.current = false;
      setIsSpeaking(false);
    }

    // If already listening, either flush MediaRecorder audio or stop listening cleanly
    if (isListeningRef.current) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
        if (vadTimerRef.current !== null) {
          window.clearInterval(vadTimerRef.current);
          vadTimerRef.current = null;
        }
        isListeningRef.current = false;
        setIsListening(false);
        cancelRecorderRef.current = false;
        submitOnRecorderStopRef.current = true;
        mediaRecorderRef.current.stop();
        return;
      }

      voiceLoopEnabledRef.current = false;
      stopPassiveListening();
      setCompanion((prev) =>
        prev.emotion === 'listening'
          ? { ...prev, emotion: 'idle', statusLine: 'Ketuk Bicara kapan aja kalau mau ngobrol lagi~' }
          : prev,
      );
      return;
    }

    // Start fresh listening session
    micPermissionBlockedRef.current = false;
    speechRestartBackoffMsRef.current = 700;
    voiceLoopEnabledRef.current = true;
    setNoticeText(null);
    const activeForm = characterBehaviorRef.current.form;
    setCompanion((prev) => ({
      ...prev,
      emotion: 'listening',
      statusLine: adaptStatusLineForForm('Silakan bicara, Pipo dengerin nih...', activeForm),
    }));
    playCharacterFormSfx(activeForm, 'curious', !isAudioMutedRef.current);
    startPassiveListeningRef.current();
  }, [refreshSensorAwakeWindow, stopPassiveListening, wakeLock]);

  // Text talk fallback & quick chat handler (clears visible input, outputs reply only)
  const handleSendText = useCallback(
    (text: string) => {
      const clean = text.trim();
      if (!clean) return;
      hasUserGestureRef.current = true;
      unlockAudioContext();
      if (isListeningRef.current || voiceLoopEnabledRef.current || camera.isActive) {
        refreshSensorAwakeWindow();
      }

      if (isSpeakingRef.current) {
        stopActiveSpeech();
        isSpeakingRef.current = false;
        setIsSpeaking(false);
      }

      if (handleVoiceCommand(clean)) {
        return;
      }

      void runSmartInteractRef.current({
        transcript: clean,
        trigger: 'text',
      });
    },
    [camera.isActive, handleVoiceCommand, refreshSensorAwakeWindow],
  );

  // Voice output mute/unmute toggle
  const handleToggleMute = useCallback(() => {
    hasUserGestureRef.current = true;
    unlockAudioContext();
    setIsAudioMuted((prev) => {
      const nextMuted = !prev;
      isAudioMutedRef.current = nextMuted;
      const activeForm = characterBehaviorRef.current.form;
      if (nextMuted) {
        stopActiveSpeech();
        isSpeakingRef.current = false;
        setIsSpeaking(false);
        setCompanion((c) => ({
          ...c,
          emotion: c.emotion === 'speaking' ? 'idle' : c.emotion,
          statusLine: 'Suara Pipo dimatikan dulu ya~',
        }));
      } else {
        const line = adaptStatusLineForForm('Hore! Suara Pipo nyala lagi!', activeForm);
        playCharacterFormSfx(activeForm, 'happy', true);
        setCompanion((c) => ({
          ...c,
          statusLine: line,
        }));
      }
      return nextMuted;
    });
  }, []);

  useShakeDetector(true, () => {
    handleTouchSense('shake', null, false);
  });

  return (
    <SensoryVisor
      name={companion.name}
      emotion={companion.emotion}
      statusLine={companion.statusLine}
      weatherSummary={ambientLabel}
      mood={companion.mood}
      energy={companion.energy}
      battery={battery}
      cameraVideoRef={camera.videoRef}
      isCameraActive={camera.isActive}
      cameraGaze={camera.cameraGaze}
      motionDetected={camera.motionDetected}
      activeGesture={camera.activeGesture}
      isListening={isListening}
      isSpeaking={isSpeaking}
      isThinking={isThinking}
      isAudioMuted={isAudioMuted}
      noticeText={noticeText || camera.error}
      characterBehavior={characterBehavior}
      onSelectForm={handleSelectForm}
      onToggleCamera={handleToggleCamera}
      onTouchSense={handleTouchSense}
      onTouchWake={wakeSensorsOnTouch}
      onTalkClick={handleTalkClick}
      onSendText={handleSendText}
      onToggleMute={handleToggleMute}
    />
  );
}
