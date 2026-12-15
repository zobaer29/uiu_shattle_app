import { useAuthSession } from '@/store/auth-session';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { io } from 'socket.io-client';
import { API_URL } from '@/services/api';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';

export interface ScheduleItem {
  id: string;
  route_id: string;
  route_name?: string;
  direction: 'outbound' | 'return';
  departure_time: string;
  is_active?: boolean;
}

interface ScheduleModalProps {
  visible: boolean;
  onClose: () => void;
}

export function ScheduleModal({ visible, onClose }: ScheduleModalProps) {
  const { session } = useAuthSession();
  const token = session?.token;
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDirection, setSelectedDirection] = useState<'all' | 'outbound' | 'return'>('all');
  const [selectedRoute, setSelectedRoute] = useState<string>('all');
  const [liveNotification, setLiveNotification] = useState<string | null>(null);

  const api = API_URL;

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch(`${api}/schedules?limit=200`);
      const items = response.ok ? ((await response.json()) as ScheduleItem[]) : [];
      setSchedules(Array.isArray(items) ? items : []);
    } catch {
      // Keep existing state if fetch fails
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (!visible) return;
    const timer = setTimeout(() => {
      void loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [visible, loadData]);

  useEffect(() => {
    if (!visible || !token) return;

    const socket = io(`${api}/shuttle-stream`, {
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 5,
    });

    socket.on('schedule:updated', () => {
      fetch(`${api}/schedules?limit=200`)
        .then((r) => (r.ok ? r.json() : []))
        .then((items) => {
          setSchedules(Array.isArray(items) ? items : []);
          setLiveNotification('Departure times refreshed');
          setTimeout(() => setLiveNotification(null), 4000);
        })
        .catch(() => undefined);
    });

    return () => {
      socket.disconnect();
    };
  }, [api, visible, token]);

  const uniqueRoutes = useMemo(() => {
    const map = new Map<string, string>();
    schedules.forEach((s) => {
      if (s.route_id) {
        map.set(s.route_id, s.route_name || `Route ${s.route_id.substring(0, 4)}`);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [schedules]);

  const filteredSchedules = useMemo(() => {
    return schedules.filter((item) => {
      const matchDir = selectedDirection === 'all' || item.direction === selectedDirection;
      const matchRoute = selectedRoute === 'all' || item.route_id === selectedRoute;
      return matchDir && matchRoute;
    });
  }, [schedules, selectedDirection, selectedRoute]);

  return (
    <Modal
      animationType="slide"
      transparent={true}
      visible={visible}
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={styles.modalContainer}>
          <View style={styles.header}>
            <View style={styles.headerTitleGroup}>
              <View style={styles.headerBadge}>
                <ThemedText style={styles.headerBadgeText}>SHUTTLE TIMETABLE</ThemedText>
              </View>
              <ThemedText style={styles.title}>Time Schedule</ThemedText>
              <ThemedText style={styles.subtitle}>Live departures configured by admin</ThemedText>
            </View>

            <View style={styles.headerActions}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Refresh schedules"
                onPress={loadData}
                style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed]}
              >
                <ThemedText style={styles.refreshButtonText}>⟳</ThemedText>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close schedule modal"
                onPress={onClose}
                style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
              >
                <ThemedText style={styles.closeButtonText}>✕</ThemedText>
              </Pressable>
            </View>
          </View>

          {liveNotification ? (
            <View style={styles.notificationBanner}>
              <ThemedText style={styles.notificationDot}>●</ThemedText>
              <ThemedText style={styles.notificationText}>{liveNotification}</ThemedText>
            </View>
          ) : null}

          <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            <View style={styles.filterSection}>
              <ThemedText style={styles.sectionLabel}>DIRECTION</ThemedText>
              <View style={styles.segmentContainer}>
                {(['all', 'outbound', 'return'] as const).map((dir) => {
                  const isActive = selectedDirection === dir;
                  const label =
                    dir === 'all'
                      ? 'All Trips'
                      : dir === 'outbound'
                        ? 'To UIU'
                        : 'Return';
                  return (
                    <Pressable
                      key={dir}
                      accessibilityRole="button"
                      onPress={() => setSelectedDirection(dir)}
                      style={[styles.segmentTab, isActive && styles.segmentTabActive]}
                    >
                      <ThemedText
                        style={[
                          styles.segmentTabText,
                          isActive && styles.segmentTabTextActive,
                        ]}
                      >
                        {label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {uniqueRoutes.length > 0 ? (
              <View style={styles.routeFilterSection}>
                <ThemedText style={styles.sectionLabel}>ROUTES</ThemedText>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.routeScroll}>
                  <Pressable
                    onPress={() => setSelectedRoute('all')}
                    style={[
                      styles.routePill,
                      selectedRoute === 'all' && styles.routePillActive,
                    ]}
                  >
                    <ThemedText
                      style={[
                        styles.routePillText,
                        selectedRoute === 'all' && styles.routePillTextActive,
                      ]}
                    >
                      All Routes ({schedules.length})
                    </ThemedText>
                  </Pressable>
                  {uniqueRoutes.map((r) => (
                    <Pressable
                      key={r.id}
                      onPress={() => setSelectedRoute(r.id)}
                      style={[
                        styles.routePill,
                        selectedRoute === r.id && styles.routePillActive,
                      ]}
                    >
                      <ThemedText
                        style={[
                          styles.routePillText,
                          selectedRoute === r.id && styles.routePillTextActive,
                        ]}
                      >
                        {r.name}
                      </ThemedText>
                    </Pressable>
                  ))}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.departuresSection}>
              <View style={styles.departuresHeaderRow}>
                <ThemedText style={styles.sectionLabel}>SCHEDULED DEPARTURES</ThemedText>
                <ThemedText style={styles.departuresCount}>
                  {filteredSchedules.length} departures
                </ThemedText>
              </View>

              {loading ? (
                <View style={styles.loadingContainer}>
                  <ActivityIndicator size="small" color="#FF6500" />
                  <ThemedText style={styles.loadingText}>Loading timetable...</ThemedText>
                </View>
              ) : filteredSchedules.length === 0 ? (
                <View style={styles.emptyContainer}>
                  <ThemedText style={styles.emptyIcon}>🕒</ThemedText>
                  <ThemedText style={styles.emptyTitle}>No scheduled departures yet</ThemedText>
                  <ThemedText style={styles.emptySubtitle}>
                    Departures published by transport administration will appear here.
                  </ThemedText>
                </View>
              ) : (
                filteredSchedules.map((item) => {
                  const isOutbound = item.direction === 'outbound';
                  const hour = Number(item.departure_time.substring(0, 2));
                  const min = item.departure_time.substring(3, 5);
                  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
                  return (
                    <View key={item.id} style={styles.departureCard}>
                      <View style={styles.timeBadge}>
                        <ThemedText style={styles.timeBadgeText}>
                          {String(displayHour).padStart(2, '0')}:{min}
                        </ThemedText>
                        <ThemedText style={styles.timeBadgePeriod}>
                          {hour >= 12 ? 'PM' : 'AM'}
                        </ThemedText>
                      </View>

                      <View style={styles.departureInfo}>
                        <ThemedText style={styles.departureRouteName}>
                          {item.route_name || 'UIU Dedicated Route'}
                        </ThemedText>
                        <View style={styles.departureMetaRow}>
                          <View
                            style={[
                              styles.directionBadge,
                              isOutbound ? styles.outboundBadge : styles.returnBadge,
                            ]}
                          >
                            <ThemedText
                              style={[
                                styles.directionBadgeText,
                                isOutbound ? styles.outboundText : styles.returnText,
                              ]}
                            >
                              {isOutbound ? '↗ To UIU Campus' : '↙ Return'}
                            </ThemedText>
                          </View>
                        </View>
                      </View>
                    </View>
                  );
                })
              )}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 8, 15, 0.85)',
    justifyContent: 'flex-end',
  },
  modalContainer: {
    maxHeight: '90%',
    backgroundColor: '#0F131D',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
    paddingBottom: Spacing.two,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.08)',
  },
  headerTitleGroup: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(255, 101, 0, 0.18)',
    marginBottom: 4,
  },
  headerBadgeText: {
    color: '#FF8A45',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '800',
  },
  subtitle: {
    color: '#9CA3AF',
    fontSize: 13,
    marginTop: 2,
  },
  refreshButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshButtonText: {
    color: '#D1D5DB',
    fontSize: 16,
    fontWeight: '700',
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeButtonText: {
    color: '#D1D5DB',
    fontSize: 15,
    fontWeight: '700',
  },
  notificationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(16, 185, 129, 0.3)',
    paddingHorizontal: Spacing.four,
    paddingVertical: 8,
    gap: 8,
  },
  notificationDot: {
    color: '#10B981',
    fontSize: 10,
  },
  notificationText: {
    color: '#6EE7B7',
    fontSize: 12,
    fontWeight: '600',
  },
  scrollContent: {
    padding: Spacing.four,
    paddingBottom: Spacing.six,
  },
  filterSection: {
    marginBottom: Spacing.three,
  },
  sectionLabel: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 1,
    marginBottom: 8,
  },
  segmentContainer: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  segmentTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  segmentTabActive: {
    backgroundColor: '#FF6500',
  },
  segmentTabText: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '600',
  },
  segmentTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  routeFilterSection: {
    marginBottom: Spacing.three,
  },
  routeScroll: {
    flexDirection: 'row',
  },
  routePill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginRight: 8,
  },
  routePillActive: {
    backgroundColor: 'rgba(255, 101, 0, 0.2)',
    borderColor: '#FF6500',
  },
  routePillText: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '600',
  },
  routePillTextActive: {
    color: '#FF8A45',
    fontWeight: '700',
  },
  departuresSection: {
    marginBottom: Spacing.three,
  },
  departuresHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  departuresCount: {
    color: '#6B7280',
    fontSize: 11,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
    gap: 8,
  },
  loadingText: {
    color: '#9CA3AF',
    fontSize: 13,
  },
  emptyContainer: {
    padding: Spacing.five,
    borderRadius: 16,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
  },
  emptyIcon: {
    fontSize: 28,
    marginBottom: 8,
  },
  emptyTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  emptySubtitle: {
    color: '#9CA3AF',
    fontSize: 12,
    textAlign: 'center',
    marginTop: 4,
  },
  departureCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(25, 30, 44, 0.7)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
    padding: 12,
    marginBottom: 8,
  },
  timeBadge: {
    width: 66,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 12,
    paddingVertical: 8,
    marginRight: 12,
  },
  timeBadgeText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  timeBadgePeriod: {
    color: '#FF8A45',
    fontSize: 10,
    fontWeight: '800',
  },
  departureInfo: {
    flex: 1,
  },
  departureRouteName: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  departureMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    gap: 8,
  },
  directionBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  outboundBadge: {
    backgroundColor: 'rgba(56, 217, 139, 0.15)',
  },
  outboundText: {
    color: '#38D98B',
    fontSize: 10,
    fontWeight: '700',
  },
  returnBadge: {
    backgroundColor: 'rgba(251, 146, 60, 0.15)',
  },
  returnText: {
    color: '#FB923C',
    fontSize: 10,
    fontWeight: '700',
  },
  directionBadgeText: {},
  pressed: {
    opacity: 0.75,
  },
});
