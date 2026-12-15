import { useAuthSession } from '@/store/auth-session';
import { useSharedLocation } from '@/services/location';
import { recoverTrip } from '@/services/operations';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDispatch } from 'react-redux';
import { AppState, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { clearTrip, setTrip } from '@/store/trip-session';
import { API_URL } from '@/services/api';

type Assignment = {
  id: string;
  route_id: string;
  bus_id: string;
  route_name: string;
  registration_number: string;
  direction: 'outbound' | 'return';
  capacity: number;
};

type Trip = {
  id: string;
  driver_id: string;
  route_name: string;
  direction: string;
  capacity: number;
  passenger_count: number | null;
  occupancy_version: number;
};

export default function DriverDashboard() {
  const { session, signOut, invalidate } = useAuthSession();
  const dispatch = useDispatch();
  const token = session?.token;
  const driverId = session?.user.id;
  const api = API_URL;

  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [selected, setSelected] = useState('');
  const [trip, setCurrent] = useState<Trip | null>(null);
  const [verified, setVerified] = useState(false);
  const [message, setMessage] = useState('Checking server trip state…');
  const [submitting, setSubmitting] = useState(false);
  const sequence = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const [verifiedToken, setVerifiedToken] = useState<string | undefined>();
  const authorized = verified && verifiedToken === token;
  const [count, setCount] = useState('');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');

  const sync = useCallback(
    async (signal?: AbortSignal) => {
      if (!token || !driverId) return;
      const request = ++sequence.current;
      const controller = new AbortController();
      const abort = () => controller.abort();
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) controller.abort();
      const timeout = setTimeout(abort, 8000);
      try {
        const [current, available] = await Promise.all([
          fetch(`${api}/trips/current`, { signal: controller.signal, headers: { Authorization: `Bearer ${token}` } }),
          fetch(`${api}/assignments`, { signal: controller.signal, headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (current.status === 401 || available.status === 401) invalidate();
        if (!current.ok || !available.ok) {
          throw new Error(
            current.status === 401
              ? 'Session expired; sign in again'
              : 'Unable to verify trip; tracking paused. Retry.',
          );
        }
        const value = (await current.json()).trip as Trip | null;
        const items = (await available.json()) as Assignment[];
        recoverTrip(value, driverId);
        if (signal?.aborted || !mounted.current || request !== sequence.current) return;
        setCurrent(value);
        setAssignments(items);
        setSelected((prev) => (items.some((item) => item.id === prev) ? prev : (items[0]?.id ?? '')));
        setVerifiedToken(token);
        setVerified(true);
        if (value) {
          dispatch(setTrip(value.id));
          setCount((prev) => (prev === '' ? String(value.passenger_count ?? 0) : prev));
          setMessage((prev) =>
            prev === 'GPS update delivered' ? prev : 'Trip active. GPS tracking is running.',
          );
        } else {
          dispatch(clearTrip());
          setCount('');
          setMessage(
            items.length > 0
              ? 'Ready. Select an assignment below to start your trip.'
              : 'No assignment found. Contact transport administration.',
          );
        }
        return true;
      } catch (error) {
        if (signal?.aborted || !mounted.current || request !== sequence.current) return;
        setVerified(false);
        setCurrent(null);
        dispatch(clearTrip());
        setMessage(
          controller.signal.aborted
            ? 'Recovery timed out; tracking paused. Retry.'
            : error instanceof Error
              ? error.message
              : 'Recovery failed',
        );
      } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', abort);
      }
    },
    [api, token, driverId, dispatch, invalidate],
  );

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const load = () => {
      if (pending) return;
      pending = true;
      void sync(controller.signal).finally(() => {
        pending = false;
      });
    };
    load();
    const timer = setInterval(load, 10000);
    const listener = AppState.addEventListener('change', (state) => {
      setForeground(state === 'active');
      if (state === 'active') {
        setVerified(false);
        load();
      }
    });
    return () => {
      controller.abort();
      clearInterval(timer);
      listener.remove();
    };
  }, [sync]);

  const { position, error, retry: retryGps } = useSharedLocation(
    authorized && foreground && trip && token ? driverId : undefined,
    true,
  );
  const trackedTripId = trip?.id;

  useEffect(() => {
    if (!position || !trackedTripId || !authorized || !token) return;
    const controller = new AbortController();
    let active = true;
    const { latitude, longitude, accuracy } = position.coords;
    fetch(`${api}/trips/${trackedTripId}/location`, {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        latitude,
        longitude,
        ...(accuracy !== null && accuracy >= 0 ? { accuracyMeters: accuracy } : {}),
      }),
    })
      .then((response) => {
        if (!active) return;
        if (!response.ok) {
          setMessage('Location rejected; checking server state');
          if (response.status === 401 || response.status === 403) {
            setVerified(false);
            void sync();
          }
        } else {
          setMessage('GPS update delivered');
        }
      })
      .catch(() => {
        if (active) setMessage('Network unavailable; GPS update was not delivered');
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [position, trackedTripId, authorized, token, api, sync]);

  async function action(path: string, method: string, body?: object) {
    if (submitting) return;
    setSubmitting(true);
    try {
      const response = await fetch(`${api}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        if (response.status === 409) await sync();
        throw new Error(typeof result.message === 'string' ? result.message : 'Request rejected');
      }
      if (!mounted.current) return;
      if (await sync()) setMessage('Saved');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSubmitting(false);
    }
  }

  function adjustCount(delta: number) {
    if (!trip) return;
    const base = /^\d+$/.test(count) ? Number(count) : (trip.passenger_count ?? 0);
    const next = Math.max(0, Math.min(trip.capacity, base + delta));
    setCount(String(next));
  }

  const assignment = assignments.find((item) => item.id === selected);
  const countValid = trip ? /^\d+$/.test(count) && Number(count) <= trip.capacity : false;

  return (
    <ThemedView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <SafeAreaView style={styles.safeArea}>
          <View style={styles.header}>
            <View>
              <ThemedText style={styles.eyebrow}>DRIVER CONSOLE</ThemedText>
              <ThemedText type="subtitle" style={styles.title}>
                Driver service
              </ThemedText>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => void signOut().catch(() => setMessage('Logout failed; retry'))}
              style={({ pressed }) => [styles.logoutButton, pressed && styles.pressed]}
            >
              <ThemedText style={styles.logout}>Logout</ThemedText>
            </Pressable>
          </View>

          <View style={styles.card}>
            <View style={styles.cardTopRow}>
              <View style={[styles.statusBadge, authorized ? styles.badgeVerified : styles.badgePending]}>
                <ThemedText style={authorized ? styles.badgeTextVerified : styles.badgeTextPending}>
                  {authorized ? '● Server state verified' : '○ Verifying server state'}
                </ThemedText>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => void sync()}
                style={({ pressed }) => [styles.refreshPill, pressed && styles.pressed]}
              >
                <ThemedText style={styles.refreshText}>Refresh</ThemedText>
              </Pressable>
            </View>

            {trip ? (
              <View style={styles.sectionBlock}>
                <ThemedText style={styles.label}>ACTIVE TRIP</ThemedText>
                <ThemedText style={styles.tripTitle}>{trip.route_name}</ThemedText>
                <ThemedText style={styles.muted}>
                  Direction: {trip.direction === 'return' ? 'Inbound / return' : 'Outbound'}
                </ThemedText>

                <Pressable
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => void action(`/trips/${trip.id}/end`, 'PUT')}
                  style={({ pressed }) => [
                    styles.button,
                    submitting && styles.disabledButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <ThemedText style={styles.buttonText}>
                    {submitting ? 'Updating...' : 'End trip'}
                  </ThemedText>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => void action(`/trips/${trip.id}/cancel`, 'PUT')}
                  style={({ pressed }) => [
                    styles.cancelButton,
                    submitting && styles.disabledButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <ThemedText style={styles.cancelText}>Cancel trip</ThemedText>
                </Pressable>
              </View>
            ) : (
              <View style={styles.sectionBlock}>
                <ThemedText style={styles.label}>ASSIGNED ROUTES</ThemedText>
                {assignments.length > 0 ? (
                  <View style={styles.assignmentList}>
                    {assignments.map((item) => {
                      const isSelected = selected === item.id;
                      return (
                        <Pressable
                          key={item.id}
                          accessibilityRole="button"
                          onPress={() => setSelected(item.id)}
                          style={[styles.assignmentItem, isSelected && styles.assignmentSelected]}
                        >
                          <ThemedText style={styles.assignmentTitle}>
                            {isSelected ? '● ' : '○ '}
                            {item.route_name}
                          </ThemedText>
                          <ThemedText style={styles.assignmentMeta}>
                            {item.registration_number} ·{' '}
                            {item.direction === 'return' ? 'Inbound / return' : 'Outbound'} · Cap{' '}
                            {item.capacity}
                          </ThemedText>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <View style={styles.emptyBox}>
                    <ThemedText style={styles.emptyTitle}>No assignment available</ThemedText>
                    <ThemedText style={styles.muted}>
                      Ask transport administration to assign you a bus and route from the Admin Portal, then tap Refresh.
                    </ThemedText>
                  </View>
                )}

                <Pressable
                  accessibilityRole="button"
                  disabled={!authorized || !assignment || submitting}
                  onPress={() =>
                    assignment &&
                    void action('/trips', 'POST', {
                      driverId,
                      routeId: assignment.route_id,
                      busId: assignment.bus_id,
                      direction: assignment.direction,
                    })
                  }
                  style={({ pressed }) => [
                    styles.button,
                    (!authorized || !assignment || submitting) && styles.disabledButton,
                    pressed && styles.pressed,
                  ]}
                >
                  <ThemedText style={styles.buttonText}>
                    {submitting ? 'Starting...' : 'Start selected assignment'}
                  </ThemedText>
                </Pressable>
              </View>
            )}

            <View style={styles.statusFooter}>
              <ThemedText style={styles.message}>{error ?? message}</ThemedText>
              {error ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={retryGps}
                  style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]}
                >
                  <ThemedText style={styles.retryText}>Retry GPS permission / service</ThemedText>
                </Pressable>
              ) : null}
            </View>
          </View>

          {trip ? (
            <View style={styles.card}>
              <ThemedText style={styles.label}>PASSENGER COUNT</ThemedText>
              <ThemedText style={styles.occupancy}>
                {trip.passenger_count ?? '0'} / {trip.capacity}
              </ThemedText>
              <View style={styles.stepperRow}>
                <Pressable
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => adjustCount(-1)}
                  style={({ pressed }) => [styles.stepperBtn, pressed && styles.pressed]}
                >
                  <ThemedText style={styles.stepperText}>−</ThemedText>
                </Pressable>
                <TextInput
                  accessibilityLabel="Actual passenger count"
                  keyboardType="number-pad"
                  value={count}
                  onChangeText={setCount}
                  placeholder="0"
                  placeholderTextColor="#6B7280"
                  style={styles.countInput}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => adjustCount(1)}
                  style={({ pressed }) => [styles.stepperBtn, pressed && styles.pressed]}
                >
                  <ThemedText style={styles.stepperText}>+</ThemedText>
                </Pressable>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={submitting || !countValid}
                onPress={() =>
                  void action(`/trips/${trip.id}/occupancy`, 'POST', {
                    passengerCount: Number(count),
                    expectedVersion: trip.occupancy_version,
                  })
                }
                style={({ pressed }) => [
                  styles.button,
                  (submitting || !countValid) && styles.disabledButton,
                  pressed && styles.pressed,
                ]}
              >
                <ThemedText style={styles.buttonText}>Save actual count</ThemedText>
              </Pressable>
              <ThemedText style={styles.muted}>
                Absolute count entered by driver; tap Refresh if another update happened concurrently.
              </ThemedText>
            </View>
          ) : null}
        </SafeAreaView>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0D0E12' },
  scrollContent: { flexGrow: 1, padding: 20 },
  safeArea: { flex: 1 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  eyebrow: { color: '#FF6500', fontSize: 11, fontWeight: '700', letterSpacing: 1.5 },
  title: { color: '#FFFFFF', marginTop: 2 },
  logoutButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(255, 154, 139, 0.35)',
    backgroundColor: 'rgba(184, 76, 76, 0.14)',
  },
  logout: { color: '#FF9A8B', fontSize: 13, fontWeight: '700' },
  card: {
    padding: 20,
    marginBottom: 16,
    borderRadius: 18,
    backgroundColor: '#18202C',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 10,
    marginBottom: 16,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  badgeVerified: { backgroundColor: 'rgba(16, 185, 129, 0.16)' },
  badgePending: { backgroundColor: 'rgba(255, 101, 0, 0.16)' },
  badgeTextVerified: { color: '#34D399', fontSize: 12, fontWeight: '700' },
  badgeTextPending: { color: '#FF9D5C', fontSize: 12, fontWeight: '700' },
  refreshPill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  refreshText: { color: '#E5E7EB', fontSize: 12, fontWeight: '600' },
  sectionBlock: { gap: 10 },
  label: { color: '#9B9A9D', fontSize: 11, fontWeight: '700', letterSpacing: 1.2 },
  tripTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700', marginTop: 2 },
  muted: { color: '#B9BDC7', fontSize: 13, lineHeight: 19, marginTop: 4 },
  assignmentList: { gap: 10, marginTop: 4 },
  assignmentItem: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
  },
  assignmentSelected: {
    backgroundColor: 'rgba(255, 101, 0, 0.14)',
    borderColor: '#FF6500',
  },
  assignmentTitle: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  assignmentMeta: { color: '#B9BDC7', fontSize: 12, marginTop: 4 },
  emptyBox: {
    padding: 14,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 101, 0, 0.08)',
    borderWidth: 1,
    borderColor: 'rgba(255, 101, 0, 0.25)',
  },
  emptyTitle: { color: '#FFB380', fontSize: 14, fontWeight: '700' },
  occupancy: { color: '#FFFFFF', fontSize: 36, fontWeight: '700', marginTop: 8 },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
  },
  stepperBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.09)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperText: { color: '#FFFFFF', fontSize: 22, fontWeight: '700' },
  countInput: {
    flex: 1,
    height: 48,
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    textAlign: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
    backgroundColor: 'rgba(0, 0, 0, 0.25)',
    paddingHorizontal: 12,
  },
  button: {
    marginTop: 16,
    padding: 14,
    alignItems: 'center',
    borderRadius: 12,
    backgroundColor: '#FF6500',
  },
  buttonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  disabledButton: { opacity: 0.45 },
  cancelButton: {
    marginTop: 8,
    padding: 13,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#B84C4C',
    backgroundColor: 'rgba(184, 76, 76, 0.1)',
  },
  cancelText: { color: '#FF9A8B', fontSize: 14, fontWeight: '700' },
  statusFooter: {
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
  },
  message: { color: '#B9BDC7', fontSize: 13, lineHeight: 19 },
  retryButton: {
    marginTop: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 101, 0, 0.18)',
    alignSelf: 'flex-start',
  },
  retryText: { color: '#FF9D5C', fontSize: 13, fontWeight: '700' },
  pressed: { opacity: 0.8 },
});
