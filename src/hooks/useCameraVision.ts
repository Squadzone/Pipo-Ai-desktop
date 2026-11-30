import { useCallback, useEffect, useRef, useState } from 'react';
import { computeMotionFromLuma, shouldTriggerAutoVision } from '../companion/emotionEngine';
import {
  INITIAL_GESTURE_TRACKER_STATE,
  evaluateCameraGesture,
  type CameraGesture,
  type GestureTrackerState,
} from '../companion/gestureRecognizer';

interface UseCameraVisionOptions {
  onPresenceWake?: (gaze: { x: number; y: number }) => void;
  onAutoSceneCapture?: (info: { ambientLuma: number; motionRatio: number; isInitial: boolean }) => void;
  onGesture?: (gesture: CameraGesture) => void;
}

export function useCameraVision({
  onPresenceWake,
  onAutoSceneCapture,
  onGesture,
}: UseCameraVisionOptions = {}) {
  const [isActive, setIsActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraGaze, setCameraGaze] = useState<{ x: number; y: number } | null>(null);
  const [motionDetected, setMotionDetected] = useState(false);
  const [activeGesture, setActiveGesture] = useState<CameraGesture | null>(null);
  const [ambientLuma, setAmbientLuma] = useState<number | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isStartingRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const prevLumaRef = useRef<Uint8ClampedArray | null>(null);
  const lastWakeRef = useRef(0);
  const lastSceneAnalyzedRef = useRef(0);
  const hasAnalyzedInitialFrameRef = useRef(false);
  const gestureStateRef = useRef<GestureTrackerState>(INITIAL_GESTURE_TRACKER_STATE);
  const napGraceUntilRef = useRef(0);
  const gestureClearTimerRef = useRef<number | null>(null);
  const onPresenceWakeRef = useRef(onPresenceWake);
  onPresenceWakeRef.current = onPresenceWake;
  const onAutoSceneCaptureRef = useRef(onAutoSceneCapture);
  onAutoSceneCaptureRef.current = onAutoSceneCapture;
  const onGestureRef = useRef(onGesture);
  onGestureRef.current = onGesture;

  const stopCamera = useCallback(() => {
    stopRequestedRef.current = true;
    isStartingRef.current = false;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    if (gestureClearTimerRef.current !== null) {
      window.clearTimeout(gestureClearTimerRef.current);
      gestureClearTimerRef.current = null;
    }
    prevLumaRef.current = null;
    hasAnalyzedInitialFrameRef.current = false;
    gestureStateRef.current = INITIAL_GESTURE_TRACKER_STATE;
    napGraceUntilRef.current = 0;
    setIsActive(false);
    setCameraGaze(null);
    setMotionDetected(false);
    setActiveGesture(null);
    setAmbientLuma(null);
  }, []);

  const captureJpegBase64 = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0) return null;

    const canvas = document.createElement('canvas');
    const targetW = 480;
    const ratio = video.videoHeight && video.videoWidth ? video.videoHeight / video.videoWidth : 0.75;
    canvas.width = targetW;
    canvas.height = Math.round(targetW * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  }, []);

  const startCamera = useCallback(async (silent = false) => {
    if (streamRef.current) {
      setIsActive(true);
      return true;
    }
    if (isStartingRef.current) {
      return true;
    }
    stopRequestedRef.current = false;
    isStartingRef.current = true;
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      isStartingRef.current = false;
      if (!silent) {
        setError('Perangkat atau browser ini tidak mendukung akses kamera.');
      }
      return false;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 480 },
            height: { ideal: 360 },
          },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      if (stopRequestedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        isStartingRef.current = false;
        return false;
      }

      streamRef.current = stream;
      isStartingRef.current = false;
      hasAnalyzedInitialFrameRef.current = false;
      lastSceneAnalyzedRef.current = 0;
      gestureStateRef.current = INITIAL_GESTURE_TRACKER_STATE;
      napGraceUntilRef.current = 0;
      setActiveGesture(null);
      setIsActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      return true;
    } catch {
      isStartingRef.current = false;
      if (!silent) {
        setError('Izin kamera belum diberikan atau kamera tidak tersedia.');
      }
      setIsActive(false);
      return false;
    }
  }, []);

  const toggleCamera = useCallback(async () => {
    if (isActive) {
      stopCamera();
      return false;
    }
    return startCamera();
  }, [isActive, startCamera, stopCamera]);

  // Attach stream whenever video element mounts
  useEffect(() => {
    if (isActive && videoRef.current && streamRef.current && videoRef.current.srcObject !== streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [isActive]);

  // Real-time motion eye tracking + immediate & continuous scene processing
  useEffect(() => {
    if (!isActive) return;

    const sampleW = 48;
    const sampleH = 36;
    const canvas = document.createElement('canvas');
    canvas.width = sampleW;
    canvas.height = sampleH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    const intervalId = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      const now = Date.now();

      ctx.drawImage(video, 0, 0, sampleW, sampleH);
      const imgData = ctx.getImageData(0, 0, sampleW, sampleH).data;
      const currLuma = new Uint8ClampedArray(sampleW * sampleH);
      for (let i = 0; i < currLuma.length; i++) {
        const p = i * 4;
        currLuma[i] = Math.round(imgData[p] * 0.299 + imgData[p + 1] * 0.587 + imgData[p + 2] * 0.114);
      }

      const analysis = prevLumaRef.current
        ? computeMotionFromLuma(prevLumaRef.current, currLuma, sampleW, sampleH)
        : null;

      const gestureEval = evaluateCameraGesture(gestureStateRef.current, currLuma, analysis, now, {
        width: sampleW,
        height: sampleH,
      });
      gestureStateRef.current = gestureEval.nextState;
      setAmbientLuma(Math.round(gestureEval.stats.meanLuma));

      // Immediately process the very first frame once the camera feed is live
      if (!hasAnalyzedInitialFrameRef.current) {
        hasAnalyzedInitialFrameRef.current = true;
        lastSceneAnalyzedRef.current = now;
        onAutoSceneCaptureRef.current?.({
          ambientLuma: gestureEval.stats.meanLuma,
          motionRatio: 1,
          isInitial: true,
        });
      }

      if (gestureEval.gesture) {
        lastSceneAnalyzedRef.current = now;
        if (gestureEval.gesture === 'cover') {
          napGraceUntilRef.current = now + 7000;
        }
        setActiveGesture(gestureEval.gesture);
        if (gestureClearTimerRef.current !== null) {
          window.clearTimeout(gestureClearTimerRef.current);
        }
        gestureClearTimerRef.current = window.setTimeout(() => {
          setActiveGesture(null);
        }, 3600);
        onGestureRef.current?.(gestureEval.gesture);
      }

      if (analysis) {
        if (analysis.detected && !gestureEval.isCovered) {
          setMotionDetected(true);
          setCameraGaze({ x: analysis.gazeX * 14, y: analysis.gazeY * 8 });
          if (now >= napGraceUntilRef.current && now - lastWakeRef.current > 10000) {
            lastWakeRef.current = now;
            onPresenceWakeRef.current?.({ x: analysis.gazeX * 14, y: analysis.gazeY * 8 });
          }
        } else {
          setMotionDetected(false);
        }

        // React naturally on device when scene changes (~22s cooldown), skipping dark covered frames
        if (
          !gestureEval.isCovered &&
          now >= napGraceUntilRef.current &&
          shouldTriggerAutoVision(analysis.motionRatio, now, lastSceneAnalyzedRef.current, 22000, 0.085)
        ) {
          lastSceneAnalyzedRef.current = now;
          onAutoSceneCaptureRef.current?.({
            ambientLuma: gestureEval.stats.meanLuma,
            motionRatio: analysis.motionRatio,
            isInitial: false,
          });
        }
      }
      prevLumaRef.current = currLuma;
    }, 160);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isActive]);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  return {
    videoRef,
    isActive,
    error,
    cameraGaze,
    motionDetected,
    activeGesture,
    ambientLuma,
    startCamera,
    stopCamera,
    toggleCamera,
    captureJpegBase64: () => (isActive ? captureJpegBase64() : null),
    clearError: () => setError(null),
  };
}
