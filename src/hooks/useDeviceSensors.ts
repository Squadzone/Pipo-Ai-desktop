import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor } from '@capacitor/core';

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}

function isNativeAndroidPlatform(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function useWakeLock() {
  const isNative = isNativeAndroidPlatform();
  const hasWebWakeLock = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  const hasCanvasStreamFallback =
    typeof document !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof HTMLCanvasElement.prototype.captureStream === 'function';

  const [supported] = useState(() => isNative || hasWebWakeLock || hasCanvasStreamFallback);
  const [active, setActive] = useState(isNative);
  const sentinelRef = useRef<WakeLockSentinel | null>(null);
  const desiredActiveRef = useRef(isNative);
  const fallbackVideoRef = useRef<HTMLVideoElement | null>(null);
  const fallbackStreamRef = useRef<MediaStream | null>(null);

  const stopVideoFallback = useCallback(() => {
    if (fallbackVideoRef.current) {
      try {
        fallbackVideoRef.current.pause();
        fallbackVideoRef.current.srcObject = null;
        fallbackVideoRef.current.remove();
      } catch {
        // ignore
      }
      fallbackVideoRef.current = null;
    }
    if (fallbackStreamRef.current) {
      fallbackStreamRef.current.getTracks().forEach((t) => t.stop());
      fallbackStreamRef.current = null;
    }
  }, []);

  const startVideoFallback = useCallback(async () => {
    if (isNative || !hasCanvasStreamFallback || typeof document === 'undefined') {
      return false;
    }
    if (fallbackVideoRef.current && !fallbackVideoRef.current.paused) {
      return true;
    }
    try {
      let video = fallbackVideoRef.current;
      if (!video) {
        const canvas = document.createElement('canvas');
        canvas.width = 2;
        canvas.height = 2;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#050608';
          ctx.fillRect(0, 0, 2, 2);
        }
        const stream = canvas.captureStream(1);
        fallbackStreamRef.current = stream;

        video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.loop = true;
        video.setAttribute('aria-hidden', 'true');
        video.setAttribute('playsinline', '');
        video.setAttribute('muted', '');
        video.className = 'fixed bottom-0 right-0 w-px h-px opacity-[0.001] pointer-events-none';
        video.srcObject = stream;
        document.body.appendChild(video);
        fallbackVideoRef.current = video;
      }
      await video.play();
      setActive(true);
      return true;
    } catch {
      return false;
    }
  }, [hasCanvasStreamFallback, isNative]);

  const enable = useCallback(async () => {
    desiredActiveRef.current = true;
    if (isNative) {
      // MainActivity holds WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON + WebView.setKeepScreenOn(true)
      setActive(true);
    }

    if (hasWebWakeLock) {
      if (sentinelRef.current) {
        setActive(true);
        return true;
      }
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        sentinelRef.current = sentinel;
        stopVideoFallback();
        setActive(true);
        sentinel.addEventListener('release', () => {
          sentinelRef.current = null;
          if (!isNative && !fallbackVideoRef.current) {
            setActive(false);
          }
        });
        return true;
      } catch {
        // Fall through to silent video fallback for older Android 10 WebViews or gesture-gated environments
      }
    }

    if (isNative) {
      return true;
    }

    const fallbackOk = await startVideoFallback();
    if (!fallbackOk) {
      setActive(false);
    }
    return fallbackOk;
  }, [hasWebWakeLock, isNative, startVideoFallback, stopVideoFallback]);

  const disable = useCallback(async () => {
    desiredActiveRef.current = false;
    stopVideoFallback();
    if (sentinelRef.current) {
      try {
        await sentinelRef.current.release();
      } catch {
        // Ignore release errors
      }
      sentinelRef.current = null;
    }
    setActive(isNative);
  }, [isNative, stopVideoFallback]);

  const toggle = useCallback(async () => {
    if (active) {
      await disable();
      return false;
    }
    return enable();
  }, [active, disable, enable]);

  useEffect(() => {
    const reacquireIfDesired = () => {
      if (
        document.visibilityState === 'visible' &&
        desiredActiveRef.current &&
        !sentinelRef.current
      ) {
        void enable();
      }
    };

    document.addEventListener('visibilitychange', reacquireIfDesired);
    window.addEventListener('focus', reacquireIfDesired);
    window.addEventListener('pointerdown', reacquireIfDesired, { passive: true });
    window.addEventListener('keydown', reacquireIfDesired, { passive: true });

    return () => {
      document.removeEventListener('visibilitychange', reacquireIfDesired);
      window.removeEventListener('focus', reacquireIfDesired);
      window.removeEventListener('pointerdown', reacquireIfDesired);
      window.removeEventListener('keydown', reacquireIfDesired);
    };
  }, [enable]);

  useEffect(() => {
    return () => {
      stopVideoFallback();
      if (sentinelRef.current) {
        void sentinelRef.current.release().catch(() => {});
        sentinelRef.current = null;
      }
    };
  }, [stopVideoFallback]);

  return { supported, active, toggle, enable, disable };
}

export interface BatterySnapshot {
  supported: boolean;
  level: number | null;
  charging: boolean;
}

interface BatteryManagerLike extends EventTarget {
  level: number;
  charging: boolean;
}

export function useDeviceBattery(): BatterySnapshot {
  const [battery, setBattery] = useState<BatterySnapshot>({
    supported: false,
    level: null,
    charging: false,
  });

  useEffect(() => {
    const nav = navigator as unknown as { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') {
      return;
    }
    let mounted = true;
    let manager: BatteryManagerLike | null = null;
    let onChange: (() => void) | null = null;

    const sync = (m: BatteryManagerLike) => {
      if (!mounted) return;
      setBattery({
        supported: true,
        level: Math.round(m.level * 100),
        charging: m.charging,
      });
    };

    nav.getBattery()
      .then((m) => {
        if (!mounted) return;
        manager = m;
        sync(m);
        onChange = () => sync(m);
        m.addEventListener('levelchange', onChange);
        m.addEventListener('chargingchange', onChange);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      if (manager && onChange) {
        manager.removeEventListener('levelchange', onChange);
        manager.removeEventListener('chargingchange', onChange);
      }
    };
  }, []);

  return battery;
}

export function useShakeDetector(enabled: boolean, onShake: () => void) {
  const lastTriggerRef = useRef(0);
  const onShakeRef = useRef(onShake);
  onShakeRef.current = onShake;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      return;
    }

    const handleMotion = (event: DeviceMotionEvent) => {
      const acc = event.accelerationIncludingGravity;
      if (!acc) return;
      const total = Math.abs(acc.x ?? 0) + Math.abs(acc.y ?? 0) + Math.abs(acc.z ?? 0);
      const now = Date.now();
      if (total > 28 && now - lastTriggerRef.current > 2200) {
        lastTriggerRef.current = now;
        onShakeRef.current();
      }
    };

    window.addEventListener('devicemotion', handleMotion);
    return () => window.removeEventListener('devicemotion', handleMotion);
  }, [enabled]);
}

export function useGeolocation() {
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        });
      },
      () => {
        // Permission denied or unavailable; gracefully stay null
      },
      { maximumAge: 600000, timeout: 6000 },
    );
  }, []);

  return coords;
}
