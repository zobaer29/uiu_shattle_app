import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { createLocationLease, Position } from './operations';

const leases = new Map<string, ReturnType<typeof createLocationLease>>();

function toPosition(pos: GeolocationPosition): Position {
  return {
    coords: {
      latitude: pos.coords.latitude,
      longitude: pos.coords.longitude,
      accuracy: Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null,
    },
  };
}

function createWebWatch(
  driver: boolean,
  next: (p: Position) => void,
  onError: (reason: string) => void,
) {
  let active = true;
  let watchId: number | null = null;
  let received = false;

  const formatError = (err: GeolocationPositionError) => {
    if (err.code === err.PERMISSION_DENIED) return 'Location permission denied';
    if (err.code === err.TIMEOUT) return 'GPS timed out; tap My location to retry';
    return 'GPS unavailable on this browser/device';
  };

  const handleSuccess = (pos: GeolocationPosition) => {
    if (!active) return;
    received = true;
    next(toPosition(pos));
  };

  navigator.geolocation.getCurrentPosition(
    handleSuccess,
    (err) => {
      if (!active || received) return;
      if (err.code === err.PERMISSION_DENIED) {
        onError(formatError(err));
        return;
      }
      // Desktop browsers often fail high-accuracy GPS; fall back to network/coarse location.
      navigator.geolocation.getCurrentPosition(
        handleSuccess,
        (fallbackErr) => {
          if (active && !received) onError(formatError(fallbackErr));
        },
        { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 },
      );
    },
    { enableHighAccuracy: driver, maximumAge: 15000, timeout: 8000 },
  );

  watchId = navigator.geolocation.watchPosition(
    handleSuccess,
    (err) => {
      if (!active || received) return;
      if (err.code === err.PERMISSION_DENIED) onError(formatError(err));
    },
    { enableHighAccuracy: false, maximumAge: 15000, timeout: 15000 },
  );

  return {
    remove() {
      active = false;
      if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    },
  };
}

export function useSharedLocation(identity: string | undefined, driver = false) {
  const [state, setState] = useState<{ owner: string | undefined; position: Position | null; error: string | null }>({
    owner: undefined,
    position: null,
    error: null,
  });

  useEffect(() => {
    if (!identity) return;
    const key = `${driver ? 'driver' : 'student'}:${identity}`;
    let lease = leases.get(key);
    if (!lease) {
      lease = createLocationLease({
        permission: async () => {
          if (Platform.OS === 'web') {
            if (typeof navigator === 'undefined' || !('geolocation' in navigator)) return false;
            if (navigator.permissions?.query) {
              try {
                const status = await navigator.permissions.query({ name: 'geolocation' });
                return status.state !== 'denied';
              } catch {
                return true;
              }
            }
            return true;
          }
          return (await Location.requestForegroundPermissionsAsync()).status === 'granted';
        },
        enabled: async () => {
          if (Platform.OS === 'web') return typeof navigator !== 'undefined' && 'geolocation' in navigator;
          return Location.hasServicesEnabledAsync();
        },
        watch: async (next, error) => {
          if (Platform.OS === 'web') {
            return createWebWatch(driver, next, error);
          }
          void Location.getLastKnownPositionAsync()
            .then((cached) => {
              if (cached) {
                next({
                  coords: {
                    latitude: cached.coords.latitude,
                    longitude: cached.coords.longitude,
                    accuracy: Number.isFinite(cached.coords.accuracy) ? cached.coords.accuracy : null,
                  },
                });
              }
            })
            .catch(() => undefined);
          return Location.watchPositionAsync(
            {
              accuracy: Location.Accuracy.High,
              timeInterval: driver ? 4000 : 5000,
              distanceInterval: driver ? 5 : 10,
            },
            next,
            error,
          );
        },
      });
      leases.set(key, lease);
    }
    return lease.subscribe((position, error) => setState({ owner: identity, position, error }));
  }, [identity, driver]);

  return {
    ...(state.owner === identity ? state : { position: null, error: null }),
    retry: () => {
      if (identity) leases.get(`${driver ? 'driver' : 'student'}:${identity}`)?.retry();
    },
  };
}
