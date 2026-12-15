import { useAuthSession } from '@/store/auth-session';
import 'leaflet/dist/leaflet.css';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Map as LeafletMap } from 'leaflet';
import { useLiveTrips } from '@/services/live-trips';
import { gpsState } from '@/services/operations';
import { useSharedLocation } from '@/services/location';

import { ThemedText } from '@/components/themed-text';

const uiuLocation: [number, number] = [23.7979, 90.4497];

type LeafletModule = typeof import('leaflet');
type ReactLeafletModule = typeof import('react-leaflet');

export function LiveShuttleMap({ routeId, isDriver = false }: { routeId: string; isDriver?: boolean }) {
  const { session } = useAuthSession();
  const [mapModules, setMapModules] = useState<{
    leaflet: LeafletModule;
    reactLeaflet: ReactLeafletModule;
  } | null>(null);
  const mapInstanceRef = useRef<LeafletMap | null>(null);
  const hasCentered = useRef(false);

  const { position: fix, error: locationError, retry: retryGps } = useSharedLocation(
    session?.token ? session.user.id : undefined,
    isDriver,
  );
  const { trips, connected, error: liveError, now } = useLiveTrips(!isDriver ? routeId : '');

  const userCoords = useMemo<[number, number] | null>(
    () => (fix ? [fix.coords.latitude, fix.coords.longitude] : null),
    [fix],
  );

  useEffect(() => {
    let active = true;
    Promise.all([import('leaflet'), import('react-leaflet')]).then(([leaflet, reactLeaflet]) => {
      if (active) {
        setMapModules({ leaflet: leaflet.default, reactLeaflet });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (userCoords && mapInstanceRef.current && !hasCentered.current) {
      hasCentered.current = true;
      mapInstanceRef.current.setView(userCoords, 16);
    }
  }, [userCoords, mapModules]);

  const liveTrips = useMemo(
    () => trips.filter((trip) => trip.route_id === routeId && gpsState(trip, true, now) === 'live'),
    [trips, routeId, now],
  );

  const badgeStatus = isDriver
    ? userCoords
      ? 'GPS Live'
      : locationError
        ? 'GPS Issue'
        : 'Locating'
    : !routeId
      ? 'Select Route'
      : !connected
        ? 'Disconnected'
        : liveError
          ? 'Snapshot error'
          : liveTrips.length
            ? 'Live'
            : trips.length
              ? 'GPS stale'
              : 'No active shuttle';

  const statusText =
    locationError ??
    (userCoords
      ? `Your location: ${userCoords[0].toFixed(5)}, ${userCoords[1].toFixed(5)}`
      : 'Waiting for browser GPS permission / signal...');

  const mapContent = mapModules ? (
    <MapContent
      leaflet={mapModules.leaflet}
      reactLeaflet={mapModules.reactLeaflet}
      routeId={routeId}
      isDriver={isDriver}
      userCoords={userCoords}
      liveTrips={liveTrips}
      connected={connected}
      now={now}
      onMapReady={(map) => {
        mapInstanceRef.current = map;
        if (userCoords && !hasCentered.current) {
          hasCentered.current = true;
          map.setView(userCoords, 16);
        }
      }}
    />
  ) : (
    <View style={styles.loading}>
      <ThemedText style={styles.description}>Loading live map...</ThemedText>
    </View>
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.mapHeader}>
        <View style={styles.headerCopy}>
          <ThemedText style={styles.title}>
            {isDriver ? 'Your live location' : 'Live shuttle location'}
          </ThemedText>
          <ThemedText style={styles.description}>{statusText}</ThemedText>
        </View>
        <View style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <ThemedText style={styles.liveText}>{badgeStatus}</ThemedText>
        </View>
      </View>

      <View style={styles.map}>
        {mapContent}

        <View style={styles.controlsBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Show my live location"
            onPress={() => {
              if (userCoords && mapInstanceRef.current) {
                hasCentered.current = true;
                mapInstanceRef.current.setView(userCoords, 16);
              } else {
                retryGps();
              }
            }}
            style={({ pressed }) => [styles.controlButton, pressed && styles.pressed]}
          >
            <ThemedText style={styles.controlButtonText}>📍 My Location</ThemedText>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Center on UIU campus"
            onPress={() => {
              mapInstanceRef.current?.setView(uiuLocation, 15);
            }}
            style={({ pressed }) => [styles.controlButton, pressed && styles.pressed]}
          >
            <ThemedText style={styles.controlButtonText}>🎓 UIU Campus</ThemedText>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function MapInstanceBinder({
  reactLeaflet,
  onReady,
}: {
  reactLeaflet: ReactLeafletModule;
  onReady: (map: LeafletMap) => void;
}) {
  const map = reactLeaflet.useMap();
  useEffect(() => {
    onReady(map);
  }, [map, onReady]);
  return null;
}

function MapContent({
  leaflet,
  reactLeaflet,
  routeId,
  isDriver,
  userCoords,
  liveTrips,
  connected,
  now,
  onMapReady,
}: {
  leaflet: LeafletModule;
  reactLeaflet: ReactLeafletModule;
  routeId: string;
  isDriver: boolean;
  userCoords: [number, number] | null;
  liveTrips: ReturnType<typeof useLiveTrips>['trips'];
  connected: boolean;
  now: number;
  onMapReady: (map: LeafletMap) => void;
}) {
  const { MapContainer, Marker, Popup, TileLayer } = reactLeaflet;

  const shuttleIcon = useMemo(
    () =>
      leaflet.divIcon({
        className: 'uiu-shuttle-marker',
        html: '<span style="font-size:22px;">🏫</span>',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      }),
    [leaflet],
  );

  const driverIcon = useMemo(
    () =>
      leaflet.divIcon({
        className: 'uiu-driver-marker',
        html: '<span style="display:block;width:16px;height:16px;border:3px solid #FFFFFF;border-radius:50%;background:#20C978;box-shadow:0 0 0 5px rgba(32,201,120,0.3),0 2px 8px rgba(0,0,0,0.45);"></span>',
        iconSize: [22, 22],
        iconAnchor: [11, 11],
      }),
    [leaflet],
  );

  const userIcon = useMemo(
    () =>
      leaflet.divIcon({
        className: 'uiu-user-marker',
        html: '<span style="display:block;width:18px;height:18px;border:4px solid #FFFFFF;border-radius:50%;background:#FF6500;box-shadow:0 0 0 5px rgba(255,101,0,0.35),0 2px 8px rgba(0,0,0,0.45);"></span>',
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      }),
    [leaflet],
  );

  return (
    <MapContainer center={uiuLocation} zoom={15} scrollWheelZoom={false} style={styles.leafletMap}>
      <MapInstanceBinder reactLeaflet={reactLeaflet} onReady={onMapReady} />
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Marker position={uiuLocation} icon={shuttleIcon}>
        <Popup>UIU Campus (Madani Ave)</Popup>
      </Marker>
      {!isDriver &&
        routeId &&
        liveTrips.map((trip) => (
          <Marker key={trip.id} position={[Number(trip.latitude), Number(trip.longitude)]} icon={driverIcon}>
            <Popup>
              {gpsState(trip, connected, now)} · Shuttle · {trip.route_name} ·{' '}
              {trip.direction === 'return' ? 'Inbound / return' : (trip.direction ?? 'Direction pending')}
            </Popup>
          </Marker>
        ))}
      {userCoords ? (
        <Marker position={userCoords} icon={userIcon}>
          <Popup>{isDriver ? 'Your live driver location' : 'Your live location'}</Popup>
        </Marker>
      ) : null}
    </MapContainer>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    overflow: 'hidden',
    borderRadius: 20,
    backgroundColor: '#18202C',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  mapHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    padding: 16,
  },
  headerCopy: {
    flex: 1,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
  },
  description: {
    color: '#B9BDC7',
    fontSize: 12,
    marginTop: 4,
  },
  liveBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: '#173A2D',
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#38D98B',
  },
  liveText: {
    color: '#38D98B',
    fontSize: 11,
    fontWeight: '700',
  },
  map: {
    height: 360,
    position: 'relative',
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#18202C',
  },
  leafletMap: {
    width: '100%',
    height: '100%',
  },
  controlsBar: {
    position: 'absolute',
    zIndex: 1000,
    bottom: 14,
    right: 14,
    flexDirection: 'row',
    gap: 8,
  },
  controlButton: {
    backgroundColor: 'rgba(15, 20, 32, 0.92)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  controlButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.75,
  },
});
