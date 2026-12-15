import Constants from 'expo-constants';
import { Platform } from 'react-native';

const productionApi = 'https://uiu-shuttle-backend.onrender.com';

function developmentHost(): string | undefined {
  const hostUri = Constants.expoConfig?.hostUri;
  if (!hostUri) return undefined;
  const host = hostUri.split(':')[0];
  return host && host !== 'localhost' && host !== '127.0.0.1' ? host : undefined;
}

function resolveApiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_BACKEND_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');

  if (process.env.NODE_ENV === 'production') return productionApi;

  // A physical device cannot reach the development computer through localhost.
  // Expo's host URI gives us the computer's LAN address for local device testing.
  const host = developmentHost();
  if (host) return `http://${host}:3001`;

  // Browsers and simulators can reach the backend through loopback.
  return Platform.OS === 'android' ? 'http://10.0.2.2:3001' : 'http://localhost:3001';
}

export const API_URL = resolveApiUrl();
