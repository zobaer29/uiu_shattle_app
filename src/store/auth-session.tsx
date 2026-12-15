import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState, useCallback, type PropsWithChildren } from 'react';
import { useDispatch } from 'react-redux';
import { clearTrip } from './trip-session';
import { AppState } from 'react-native';
import type { Href } from 'expo-router';
import { API_URL } from '@/services/api';

type Session = { token: string; user: { id: string; role: 'student' | 'driver' }; expiresAt: number };
const keys = ['uiu_shuttle_token', 'uiu_shuttle_user'];

// This only checks local session lifetime. The API verifies the JWT signature.
export function parseSession(token: string, user: unknown): Session {
  const profile = user as Session['user'];
  const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  if (!profile || !profile.id || !['student', 'driver'].includes(profile.role) ||
      payload.sub !== profile.id || payload.role !== profile.role ||
      typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp * 1000 <= Date.now()) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return { token, user: profile, expiresAt: payload.exp * 1000 };
}

export function dashboardFor(session: Session): Href {
  return session.user.role === 'driver'
    ? { pathname: '/driver/dashboard', params: { driverId: session.user.id } }
    : { pathname: '/student/dashboard', params: { studentId: session.user.id } };
}

const AuthContext = createContext<{
  session: Session | null;
  ready: boolean;
  signIn: (token: string, user: unknown) => Promise<void>;
  signOut: () => Promise<void>;
  invalidate: () => void;
} | null>(null);

export function AuthSessionProvider({ children }: PropsWithChildren) {
  const dispatch = useDispatch();
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);

  const invalidate=useCallback(()=>{
    setSession(null);dispatch(clearTrip());
    void AsyncStorage.multiRemove(keys).catch(()=>undefined);
  },[dispatch]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const values = await AsyncStorage.multiGet(keys);
        const restored = parseSession(values[0][1] ?? '', JSON.parse(values[1][1] ?? 'null'));
        if (active) setSession(restored);
      } catch {
        await AsyncStorage.multiRemove(keys).catch(() => undefined);
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!session) return;
    const expire = () => {
      if (Date.now() >= session.expiresAt) {
        setSession(null);
        dispatch(clearTrip());
        void AsyncStorage.multiRemove(keys).catch(() => undefined);
      }
    };
    const timer = setTimeout(expire, Math.min(session.expiresAt - Date.now(), 2147483647));
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') expire();
    });
    return () => { clearTimeout(timer); subscription.remove(); };
  }, [session, dispatch]);

  return <AuthContext.Provider value={{
    session, ready, invalidate,
    signIn: async (token, user) => {
      const next = parseSession(token, user);
      await AsyncStorage.multiSet([[keys[0], token], [keys[1], JSON.stringify(next.user)]]);
      dispatch(clearTrip());
      setSession(next);
    },
    signOut: async () => {
      if (session) {
        const response=await fetch(`${API_URL}/auth/logout`, {
          method:'POST',headers:{Authorization:`Bearer ${session.token}`},
        });
        if(!response.ok && response.status!==401) throw new Error('Unable to revoke session');
      }
      await AsyncStorage.multiRemove(keys);
      dispatch(clearTrip());
      setSession(null);
    },
  }}>{children}</AuthContext.Provider>;
}

export function useAuthSession() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthSessionProvider is required');
  return value;
}
