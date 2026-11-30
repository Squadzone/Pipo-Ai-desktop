import { useCallback, useEffect, useRef, useState } from 'react';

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

export function useWakeLock() {
  const [supported] = useState(() => typeof navigator !== 'undefined' && 'wakeLock' in navigator);
  const [active, setActive] = useState(false);
  const sentinelRef = useRef<WakeLockSentinel | null>(null);

  const enable = useCallback(async () => {
    if (!supported) return false;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      sentinelRef.current = sentinel;
      setActive(true);
      sentinel.addEventListener('release', () => {
        setActive(false);
        sentinelRef.current = null;
      });
      return true;
    } catch {
      setActive(false);
      return false;
    }
  }, [supported]);

  const disable = useCallback(async () => {
    if (sentinelRef.current) {
      try {
        await sentinelRef.current.release();
      } catch {
        // Ignore release errors
      }
      sentinelRef.current = null;
    }
    setActive(false);
  }, []);

  const toggle = useCallback(async () => {
    if (active) {
      await disable();
      return false;
    }
    return enable();
  }, [active, disable, enable]);

  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && active && !sentinelRef.current) {
        void enable();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [active, enable]);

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
