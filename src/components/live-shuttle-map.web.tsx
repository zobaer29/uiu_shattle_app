import { useAuthSession } from '@/store/auth-session';
import 'leaflet/dist/leaflet.css';

import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLiveTrips } from '@/services/live-trips';
import {gpsState} from '@/services/operations';
import {useSharedLocation} from '@/services/location';

import { ThemedText } from '@/components/themed-text';

const uiuLocation: [number, number] = [23.7979, 90.4497];


type LeafletModule = typeof import('leaflet');
type ReactLeafletModule = typeof import('react-leaflet');

export function LiveShuttleMap({ routeId }: { routeId: string }) {
  const [mapModules, setMapModules] = useState<{
    leaflet: LeafletModule;
    reactLeaflet: ReactLeafletModule;
  } | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([import('leaflet'), import('react-leaflet')]).then(
      ([leaflet, reactLeaflet]) => {
        if (active) {
          setMapModules({ leaflet: leaflet.default, reactLeaflet });
        }
      },
    );

    return () => {
      active = false;
    };
  }, []);

  const mapContent = mapModules ? (
    <MapContent leaflet={mapModules.leaflet} reactLeaflet={mapModules.reactLeaflet} routeId={routeId} />
  ) : (
    <View style={styles.loading}>
      <ThemedText style={styles.description}>Loading live map...</ThemedText>
    </View>
  );

  return (
    <View style={styles.wrapper}>
      <View style={styles.mapHeader}>
        <View>
          <ThemedText style={styles.title}>Live shuttle location</ThemedText>
          <ThemedText style={styles.description}>Driver locations update while trips are active.</ThemedText>
        </View>
        <View style={styles.liveBadge}>
          <View style={styles.liveDot} />
          <ThemedText style={styles.liveText}>GPS STATUS BELOW</ThemedText>
        </View>
      </View>
      <View style={styles.map}>{mapContent}</View>
    </View>
  );
}

function MapContent({
  leaflet,
  reactLeaflet,
  routeId,
}: {
  leaflet: LeafletModule;
  reactLeaflet: ReactLeafletModule;
  routeId: string;
}) {
  const { MapContainer, Marker, Popup, TileLayer } = reactLeaflet;
  const shuttleIcon = leaflet.divIcon({
    className: 'uiu-shuttle-marker',
    html: '<span>🚌</span>',
    iconSize: [42, 42],
    iconAnchor: [21, 21],
  });

  return (
    <MapContainer center={uiuLocation} zoom={15} scrollWheelZoom={false} style={styles.leafletMap}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Marker position={uiuLocation} icon={shuttleIcon}>
        <Popup>UIU campus</Popup>
      </Marker>
      <ActiveShuttles leaflet={leaflet} reactLeaflet={reactLeaflet} routeId={routeId} />
      <LocationLayer leaflet={leaflet} reactLeaflet={reactLeaflet} />
    </MapContainer>
  );
}

function ActiveShuttles({
  leaflet,
  reactLeaflet,
  routeId,
}: {
  leaflet: LeafletModule;
  reactLeaflet: ReactLeafletModule;
  routeId: string;
}) {
  const { Marker, Popup } = reactLeaflet;
  const {trips,connected,error,now}=useLiveTrips(routeId);
  const driverIcon = leaflet.divIcon({
    className: 'uiu-driver-marker',
    html: '<span style="display:block;width:16px;height:16px;border:3px solid #FFFFFF;border-radius:50%;background:#20C978;box-shadow:0 0 0 5px rgba(32,201,120,0.3),0 2px 8px rgba(0,0,0,0.45);"></span>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });

  return (
    <>
      <View style={styles.locationControl}><ThemedText>{!connected?'Disconnected':error??(trips.length?trips.map(trip=>gpsState(trip,connected,now)).join(', '):'GPS unavailable')}</ThemedText></View>
      {trips.filter((trip) => trip.route_id === routeId && gpsState(trip,true,now)==='live').map((trip) => (
        <Marker key={trip.id} position={[Number(trip.latitude), Number(trip.longitude)]} icon={driverIcon}>
          <Popup>{gpsState(trip,connected,now)} · Shuttle · {trip.route_name} · {trip.direction==='return'?'Inbound / return':trip.direction??'Direction pending'}</Popup>
        </Marker>
      ))}
    </>
  );
}

function LocationLayer({
  leaflet,
  reactLeaflet,
}: {
  leaflet: LeafletModule;
  reactLeaflet: ReactLeafletModule;
}) {
  const { Marker, Popup, useMap } = reactLeaflet;
  const map = useMap();
  const {session}=useAuthSession();
  const {position:fix,error,retry:retryGps}=useSharedLocation(session?.user.id);
  const hasCentered=useRef(false);
  const position:[number,number]|null=fix?[fix.coords.latitude,fix.coords.longitude]:null;
  const message=error??(fix?'Your location is updating':'Waiting for GPS');
  const userIcon = leaflet.divIcon({
    className: 'uiu-user-marker',
    html: '<span style="display:block;width:18px;height:18px;border:4px solid #FFFFFF;border-radius:50%;background:#FF6500;box-shadow:0 0 0 4px rgba(255,101,0,0.35),0 2px 8px rgba(0,0,0,0.45);"></span>',
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });

  return (
    <>
      <View style={styles.locationControl}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Show my live location"
          onPress={() => {if(position){map.setView(position,16);hasCentered.current=true;}else retryGps();}}
          style={({ pressed }) => [styles.locationButton, pressed && styles.pressed]}>
          <ThemedText style={styles.locationButtonText}>
            My location
          </ThemedText>
        </Pressable>
        <ThemedText style={styles.locationMessage}>{message}</ThemedText>
      </View>
      {position && (
        <Marker position={position} icon={userIcon}>
          <Popup>Your live location</Popup>
        </Marker>
      )}
    </>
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
    padding: 16,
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
    height: 340,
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
  locationControl: {
    position: 'absolute',
    zIndex: 1000,
    top: 12,
    right: 12,
    width: 190,
    padding: 8,
    borderRadius: 12,
    backgroundColor: 'rgba(13, 14, 18, 0.9)',
  },
  locationButton: {
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: '#FF6500',
  },
  locationButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  locationMessage: {
    color: '#D5D7DD',
    fontSize: 10,
    lineHeight: 14,
    marginTop: 6,
  },
  pressed: {
    opacity: 0.75,
  },
});
