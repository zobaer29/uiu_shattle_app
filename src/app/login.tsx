import { dashboardFor, useAuthSession } from '@/store/auth-session';
import { Image } from 'expo-image';
import { Redirect, router, useCanGoBack } from 'expo-router';
import React from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Navbar } from '@/components/navbar';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { API_URL } from '@/services/api';

const UIU_EMAIL_REGEX = /^[^\s@]+@(?:[a-z0-9-]+\.)*uiu\.ac\.bd$/i;

export default function LoginScreen() {
  const { session, signIn: saveSession } = useAuthSession();
  const canGoBack = useCanGoBack();
  const [mode, setMode] = React.useState<'signin' | 'signup'>('signin');
  const [username, setUsername] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [universityId, setUniversityId] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  async function signIn() {
    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const result = (await response.json()) as {
        access_token?: string;
        user?: { id: string; role: string };
        message?: string | string[];
      };
      if (!response.ok) {
        const msg = Array.isArray(result.message) ? result.message.join(', ') : result.message;
        throw new Error(msg ?? 'Invalid username or password');
      }
      if (!result.user || !result.access_token) throw new Error('Invalid login response');

      await saveSession(result.access_token, result.user);
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  async function signUp() {
    const trimmedName = fullName.trim();
    const normalizedEmail = email.trim().toLowerCase();
    if (trimmedName.length < 2) {
      setError('Please enter your full name');
      return;
    }
    if (!UIU_EMAIL_REGEX.test(normalizedEmail)) {
      setError('Please use your UIU email address ending with uiu.ac.bd');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const response = await fetch(`${API_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: trimmedName,
          email: normalizedEmail,
          ...(universityId.trim() ? { universityId: universityId.trim() } : {}),
          password,
        }),
      });
      const result = (await response.json()) as {
        access_token?: string;
        user?: { id: string; role: string };
        message?: string | string[];
      };
      if (!response.ok) {
        const msg = Array.isArray(result.message) ? result.message.join(', ') : result.message;
        throw new Error(msg ?? 'Unable to create student account');
      }
      if (!result.user || !result.access_token) throw new Error('Invalid registration response');

      await saveSession(result.access_token, result.user);
    } catch (signupError) {
      setError(signupError instanceof Error ? signupError.message : 'Unable to sign up');
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: 'signin' | 'signup') {
    setMode(next);
    setError('');
  }

  if (session) return <Redirect href={dashboardFor(session)} />;

  return (
    <ThemedView style={styles.container}>
      <Image
        accessibilityLabel="UIU campus shuttle at night"
        contentFit="cover"
        source={require('@/assets/images/logo/hero.png')}
        style={styles.backgroundImage}
      />
      <View pointerEvents="none" style={styles.backgroundOverlay} />
      <SafeAreaView style={styles.safeArea}>
        <Navbar />
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.formPanel}>
            <View style={styles.form}>
              <View style={styles.modeSwitch}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => switchMode('signin')}
                  style={[styles.modeTab, mode === 'signin' && styles.modeTabActive]}
                >
                  <ThemedText style={[styles.modeText, mode === 'signin' && styles.modeTextActive]}>
                    Sign in
                  </ThemedText>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => switchMode('signup')}
                  style={[styles.modeTab, mode === 'signup' && styles.modeTabActive]}
                >
                  <ThemedText style={[styles.modeText, mode === 'signup' && styles.modeTextActive]}>
                    Student Sign Up
                  </ThemedText>
                </Pressable>
              </View>

              <ThemedText type="subtitle" style={styles.title}>
                {mode === 'signin' ? 'Welcome to UIU Shuttle' : 'Create Student Account'}
              </ThemedText>
              <ThemedText style={styles.subtitle}>
                {mode === 'signin'
                  ? 'Sign in with your UIU email or ID.'
                  : 'Register using your official @...uiu.ac.bd email.'}
              </ThemedText>

              {mode === 'signin' ? (
                <TextInput
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder="UIU email or ID"
                  placeholderTextColor="#8D929D"
                  value={username}
                  onChangeText={setUsername}
                  style={styles.input}
                />
              ) : (
                <>
                  <TextInput
                    placeholder="Full name"
                    placeholderTextColor="#8D929D"
                    value={fullName}
                    onChangeText={setFullName}
                    style={styles.input}
                  />
                  <TextInput
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="email-address"
                    placeholder="UIU email (e.g. name@bscse.uiu.ac.bd)"
                    placeholderTextColor="#8D929D"
                    value={email}
                    onChangeText={setEmail}
                    style={styles.input}
                  />
                  <TextInput
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="Student ID (optional, e.g. 0112230184)"
                    placeholderTextColor="#8D929D"
                    value={universityId}
                    onChangeText={setUniversityId}
                    style={styles.input}
                  />
                </>
              )}

              <TextInput
                autoCapitalize="none"
                placeholder={mode === 'signin' ? 'Password' : 'Password (min 8 characters)'}
                placeholderTextColor="#8D929D"
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                style={styles.input}
              />

              {error ? <ThemedText style={styles.error}>{error}</ThemedText> : null}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={mode === 'signin' ? 'Sign in' : 'Create student account'}
                disabled={loading}
                onPress={mode === 'signin' ? signIn : signUp}
                style={({ pressed }) => [
                  styles.submitButton,
                  pressed && styles.pressed,
                ]}
              >
                <ThemedText style={styles.submitText}>
                  {loading
                    ? mode === 'signin'
                      ? 'Signing in...'
                      : 'Creating account...'
                    : mode === 'signin'
                      ? 'Sign in'
                      : 'Sign up'}
                </ThemedText>
              </Pressable>

              <Pressable
                onPress={() => (canGoBack ? router.back() : router.replace('/'))}
                style={styles.backButton}
              >
                <ThemedText type="linkPrimary">Back to home</ThemedText>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0E12',
  },
  backgroundImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  backgroundOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(5, 8, 18, 0.58)',
  },
  safeArea: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Spacing.four,
  },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: Spacing.five,
  },
  form: {
    width: '100%',
    maxWidth: 420,
  },
  formPanel: {
    width: '100%',
    maxWidth: 500,
    padding: Spacing.four,
    borderRadius: 24,
    backgroundColor: 'rgba(13, 14, 18, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
  },
  modeSwitch: {
    flexDirection: 'row',
    padding: 4,
    borderRadius: 12,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginBottom: Spacing.three,
  },
  modeTab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 9,
    borderRadius: 9,
  },
  modeTabActive: {
    backgroundColor: '#FF6500',
  },
  modeText: {
    color: '#B9BDC7',
    fontSize: 13,
    fontWeight: '600',
  },
  modeTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  title: {
    textAlign: 'center',
    color: '#FFFFFF',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: Spacing.one,
    marginBottom: Spacing.two,
    color: '#D5D7DD',
  },
  input: {
    marginTop: Spacing.two,
    borderWidth: 1,
    borderColor: '#4A4D56',
    borderRadius: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    color: '#FFFFFF',
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  error: {
    marginTop: Spacing.two,
    color: '#FF9A8B',
  },
  submitButton: {
    alignItems: 'center',
    backgroundColor: '#FF6500',
    borderRadius: 10,
    marginTop: Spacing.four,
    paddingVertical: Spacing.three,
  },
  submitText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  backButton: {
    alignItems: 'center',
    marginTop: Spacing.three,
  },
  pressed: {
    opacity: 0.75,
  },
});
