import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';

import { AnimatedSplashOverlay } from '@/components/animated-icon';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { AuthSessionProvider, useAuthSession } from '@/store/auth-session';
import { AppStoreProvider } from '@/store/provider';

SplashScreen.preventAutoHideAsync();

function SessionStack() {
  const { session, ready } = useAuthSession();
  if (!ready) return null;
  return <Stack screenOptions={{ headerShown: false }}>
    <Stack.Screen name="index" />
    <Stack.Screen name="login" />
    <Stack.Protected guard={session?.user.role === 'student'}>
      <Stack.Screen name="student/dashboard" />
    </Stack.Protected>
    <Stack.Protected guard={session?.user.role === 'driver'}>
      <Stack.Screen name="driver/dashboard" />
    </Stack.Protected>
  </Stack>;
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <AppStoreProvider>
      <AuthSessionProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <AnimatedSplashOverlay />
        <SessionStack />
      </ThemeProvider>
    </AuthSessionProvider>
    </AppStoreProvider>
  );
}
