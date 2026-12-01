import { useCallback, useEffect, useRef, useState } from 'react';
import { computeMotionFromLuma, shouldTriggerAutoVision } from '../companion/emotionEngine';
import {
  INITIAL_GESTURE_TRACKER_STATE,
  evaluateCameraGesture,
  type CameraGesture,
  type GestureTrackerState,
} from '../companion/gestureRecognizer';
import { analyzeOfflineFrame, type OfflineVisionSnapshot } from '../companion/offlineVision';

interface UseCameraVisionOptions {
  onPresenceWake?: (gaze: { x: number; y: number }) => void;
  onAutoSceneCapture?: (info: {
    ambientLuma: number;
    motionRatio: number;
    isInitial: boolean;
    visionSnapshot: OfflineVisionSnapshot;
  }) => void;
  onGesture?: (gesture: CameraGesture) => void;
}

function hasLiveVideoTrack(stream: MediaStream | null): boolean {
  if (!stream) return false;
  return stream.getVideoTracks().some((t) => t.readyState === 'live');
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
  const [visionSnapshot, setVisionSnapshot] = useState<OfflineVisionSnapshot | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isStartingRef = useRef(false);
  const stopRequestedRef = useRef(false);
  const prevLumaRef = useRef<Uint8ClampedArray | null>(null);
  const prevSceneLumaRef = useRef<number | null>(null);
  const visionSnapshotRef = useRef<OfflineVisionSnapshot | null>(null);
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
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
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
    prevSceneLumaRef.current = null;
    visionSnapshotRef.current = null;
    hasAnalyzedInitialFrameRef.current = false;
    gestureStateRef.current = INITIAL_GESTURE_TRACKER_STATE;
    napGraceUntilRef.current = 0;
    setIsActive(false);
    setCameraGaze(null);
    setMotionDetected(false);
    setActiveGesture(null);
    setAmbientLuma(null);
    setVisionSnapshot(null);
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
    if (hasLiveVideoTrack(streamRef.current)) {
      setIsActive(true);
      if (videoRef.current && videoRef.current.paused) {
        void videoRef.current.play().catch(() => {});
      }
      return true;
    }
    if (streamRef.current) {
      // Clean up stale/ended stream before re-acquiring
      streamRef.current.getTracks().forEach((track) => {
        track.onended = null;
        track.stop();
      });
      streamRef.current = null;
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

      // Guard against Android WebView / OS unexpectedly ending the camera track
      stream.getVideoTracks().forEach((track) => {
        track.onended = () => {
          if (streamRef.current === stream) {
            streamRef.current = null;
            setIsActive(false);
            setMotionDetected(false);
          }
        };
      });

      streamRef.current = stream;
      isStartingRef.current = false;
      hasAnalyzedInitialFrameRef.current = false;
      lastSceneAnalyzedRef.current = 0;
      prevLumaRef.current = null;
      prevSceneLumaRef.current = null;
      visionSnapshotRef.current = null;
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

  // Real-time offline computer vision (gaze, presence, color, lighting shifts & gestures)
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
      if (!video) return;

      if (!hasLiveVideoTrack(streamRef.current)) {
        streamRef.current = null;
        setIsActive(false);
        return;
      }

      if (video.paused) {
        void video.play().catch(() => {});
      }

      if (video.readyState < 2 || video.videoWidth === 0) return;

      const now = Date.now();

      ctx.drawImage(video, 0, 0, sampleW, sampleH);
      const imgData = ctx.getImageData(0, 0, sampleW, sampleH).data;
      const currLuma = new Uint8ClampedArray(sampleW * sampleH);
      for (let i = 0; i < currLuma.length; i++) {
        const p = i * 4;
        currLuma[i] = Math.round(imgData[p] * 0.299 + imgData[p + 1] * 0.587 + imgData[p + 2] * 0.114);
      }

      // Adaptive threshold lowers gracefully in dim indoor rooms
      const roughMean = prevSceneLumaRef.current ?? 100;
      const adaptiveMotionDiff = Math.max(14, Math.min(24, Math.round(roughMean * 0.24)));
      const analysis = prevLumaRef.current
        ? computeMotionFromLuma(prevLumaRef.current, currLuma, sampleW, sampleH, adaptiveMotionDiff, 0.02)
        : null;

      const gestureEval = evaluateCameraGesture(gestureStateRef.current, currLuma, analysis, now, {
        width: sampleW,
        height: sampleH,
      });
      gestureStateRef.current = gestureEval.nextState;

      const snap = analyzeOfflineFrame(imgData, sampleW, sampleH, {
        prevAmbientLuma: prevSceneLumaRef.current,
        isCovered: gestureEval.isCovered,
        now,
      });
      prevSceneLumaRef.current = gestureEval.stats.meanLuma;
      visionSnapshotRef.current = snap;
      setVisionSnapshot(snap);
      setAmbientLuma(snap.ambientLuma);

      // Immediately process the very first frame once the camera feed is live
      if (!hasAnalyzedInitialFrameRef.current) {
        hasAnalyzedInitialFrameRef.current = true;
        lastSceneAnalyzedRef.current = now;
        onAutoSceneCaptureRef.current?.({
          ambientLuma: snap.ambientLuma,
          motionRatio: 1,
          isInitial: true,
          visionSnapshot: snap,
        });
      }

      if (gestureEval.gesture) {
        lastSceneAnalyzedRef.current = now;
        if (gestureEval.gesture === 'cover') {
          napGraceUntilRef.current = now + 7000;
        } else if (gestureEval.gesture === 'peekaboo') {
          napGraceUntilRef.current = 0;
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

      if (analysis && analysis.detected && !gestureEval.isCovered) {
        setMotionDetected(true);
        const targetX =
          snap.personPresent && snap.faceGaze
            ? analysis.gazeX * 0.7 + snap.faceGaze.x * 0.3
            : analysis.gazeX;
        const targetY =
          snap.personPresent && snap.faceGaze
            ? analysis.gazeY * 0.7 + snap.faceGaze.y * 0.3
            : analysis.gazeY;
        const gaze = { x: targetX * 14, y: targetY * 8 };
        setCameraGaze(gaze);

        if (now >= napGraceUntilRef.current && now - lastWakeRef.current > 10000) {
          lastWakeRef.current = now;
          onPresenceWakeRef.current?.(gaze);
        }
      } else {
        setMotionDetected(false);
        // Maintain eye contact on stationary user face completely offline
        if (!gestureEval.isCovered && snap.personPresent && snap.faceGaze) {
          setCameraGaze({ x: snap.faceGaze.x * 14, y: snap.faceGaze.y * 8 });
        }
      }

      // React naturally on device when lighting shifts sharply or scene changes
      const hasLightingShift = snap.lightingShift !== null && now - lastSceneAnalyzedRef.current >= 6500;
      const shouldCaptureScene =
        !gestureEval.isCovered &&
        now >= napGraceUntilRef.current &&
        (hasLightingShift ||
          (analysis !== null &&
            shouldTriggerAutoVision(analysis.motionRatio, now, lastSceneAnalyzedRef.current, 22000, 0.085)));

      if (shouldCaptureScene) {
        lastSceneAnalyzedRef.current = now;
        onAutoSceneCaptureRef.current?.({
          ambientLuma: snap.ambientLuma,
          motionRatio: analysis?.motionRatio ?? 0.05,
          isInitial: false,
          visionSnapshot: snap,
        });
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
    visionSnapshot,
    getVisionSnapshot: () => visionSnapshotRef.current,
    startCamera,
    stopCamera,
    toggleCamera,
    captureJpegBase64: () => (isActive ? captureJpegBase64() : null),
    clearError: () => setError(null),
  };
}
