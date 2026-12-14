import React, { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { DarkTheme, DefaultTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import NetInfo from '@react-native-community/netinfo';

import { ThemeProvider, useScreenTheme, useTheme } from './src/theme';
import { AppContext } from './src/context';
import { Logo, OfflineIllustration, PrimaryButton } from './src/components';
import { authApi, getToken } from './src/api';
import { clearSession, getSavedUser, saveSession, saveUser, upsertAccount } from './src/storage';
import { checkAndPromptOnLaunch, markOtaHealthy } from './src/update';
import UpdateProgressBanner from './src/components/UpdateProgressBanner';
import { initNotifications, registerPushToken } from './src/notifications';
import { profileOf } from './src/utils';

import SplashIntroScreen from './src/screens/SplashIntroScreen';
import LoginScreen from './src/screens/LoginScreen';
import SignupScreen from './src/screens/SignupScreen';
import OnboardingScreen from './src/screens/OnboardingScreen';
import HomeScreen from './src/screens/HomeScreen';
import LearnScreen from './src/screens/LearnScreen';
import LessonScreen from './src/screens/LessonScreen';
import PracticeScreen from './src/screens/PracticeScreen';
import MockScreen from './src/screens/MockScreen';
import LabsScreen from './src/screens/LabsScreen';
import ChatScreen from './src/screens/ChatScreen';
import ClassesScreen from './src/screens/ClassesScreen';
import ProfileScreen from './src/screens/ProfileScreen';

import * as Font from 'expo-font';
import * as FileSystem from 'expo-file-system';
import { IONICONS_FONT_B64 } from './src/assets/IoniconsFont';

// Preload Ionicons from the embedded copy so icons render even when this
// JS bundle was loaded from the OTA cache (no metro assets alongside it).
(function preloadIoniconsFont() {
  try {
    const fontPath = FileSystem.cacheDirectory + 'Ionicons.ttf';
    FileSystem.getInfoAsync(fontPath).then(async (info) => {
      if (!info.exists) await FileSystem.writeAsStringAsync(fontPath, IONICONS_FONT_B64, { encoding: FileSystem.EncodingType.Base64 });
      await Font.loadAsync({ ionicons: fontPath });
    }).catch(() => {});
  } catch (_) {}
})();

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

class AppErrorBoundary extends React.Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error) { console.warn('AppErrorBoundary', error); }
  render() {
    if (this.state.error) {
      return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, backgroundColor: '#FFFFFF' }}>
          <Text style={{ color: '#14231B', fontSize: 22, fontWeight: '700', textAlign: 'center' }}>Something went wrong</Text>
          {!!this.state.error && <Text style={{ color: '#8A3B2E', fontSize: 12, textAlign: 'center', marginTop: 12 }}>{String(this.state.error.message || this.state.error)}</Text>}
          <Text style={{ color: '#2B3D32', fontSize: 14, lineHeight: 22, textAlign: 'center', marginTop: 12 }}>Your progress is saved on this device and synced when online. Try again, or log out from Profile.</Text>
          <TouchableOpacity onPress={() => this.setState({ error: null })} style={{ backgroundColor: '#1A4230', borderRadius: 12, paddingHorizontal: 28, paddingVertical: 13, marginTop: 24 }}>
            <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

function MainTabs() {
  const { colors } = useTheme();
  const tabs = [
    { name: 'Home', label: 'Home', component: HomeScreen, icon: 'home-outline', iconActive: 'home' },
    { name: 'Learn', label: 'Learn', component: LearnScreen, icon: 'book-outline', iconActive: 'book' },
    { name: 'Practice', label: 'Practice', component: PracticeScreen, icon: 'create-outline', iconActive: 'create' },
    { name: 'Labs', label: 'Labs', component: LabsScreen, icon: 'flask-outline', iconActive: 'flask' },
    { name: 'Profile', label: 'Profile', component: ProfileScreen, icon: 'person-outline', iconActive: 'person' },
  ];
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line, height: 66, paddingBottom: 8, paddingTop: 6 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
      }}
    >
      {tabs.map((t) => (
        <Tab.Screen key={t.name} name={t.name} component={t.component} options={{
          tabBarLabel: t.label,
          tabBarIcon: ({ color, size, focused }) => <Ionicons name={focused ? t.iconActive : t.icon} size={size || 22} color={color} />,
        }} />
      ))}
    </Tab.Navigator>
  );
}

function OfflineOverlay({ onContinue, onRetry }) {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.offline, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
      <OfflineIllustration size={190} />
      <Text style={[styles.offlineTitle, { color: colors.text }]}>You are offline</Text>
      <Text style={[styles.offlineBody, { color: colors.muted }]}>
        No internet right now — no problem. Continue with your downloaded packs, lessons and saved progress. AI chat and sync resume when you reconnect.
      </Text>
      <PrimaryButton title="Continue offline" onPress={onContinue} style={{ alignSelf: 'stretch', marginTop: 18 }} />
      <TouchableOpacity onPress={onRetry} style={{ padding: 14 }}><Text style={{ color: colors.primary, fontWeight: '700' }}>Check connection again</Text></TouchableOpacity>
    </SafeAreaView>
  );
}

function needsOnboarding(user) {
  if (!user) return true;
  const p = profileOf(user);
  return !p.courseId && !p.university;
}

function AppShell() {
  const { colors, styles, isDark } = useScreenTheme(makeStyles);
  const [user, setUser] = useState(null);
  const [token, setTokenState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [online, setOnline] = useState(true);
  const [offlineDismissed, setOfflineDismissed] = useState(false);
  const checkedUpdate = useRef(false);

  const logout = useCallback(async () => {
    await clearSession();
    setTokenState(null); setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const res = await authApi.me();
      const fresh = (res && (res.user || res.data?.user || res)) || null;
      const u = fresh && (fresh.email || fresh.id || fresh.name) ? fresh : null;
      if (u) { setUser(u); await saveUser(u); return u; }
      return null;
    } catch (e) {
      if (e && e.status === 401) await logout();
      return null;
    }
  }, [logout]);

  const login = useCallback(async (newToken, newUser) => {
    await saveSession(newToken, newUser);
    await upsertAccount(newUser, newToken).catch(() => {});
    setTokenState(newToken); setUser(newUser);
    // Refresh from /api/me so onboarding/profile gating uses server truth.
    try {
      const res = await authApi.me();
      const fresh = res && (res.user || res);
      if (fresh && (fresh.email || fresh.id)) { setUser(fresh); await saveUser(fresh); }
    } catch (_) {}
    authApi.presence().catch(() => {});
    registerPushToken().catch(() => {});
  }, []);

  // Boot: cached session first (offline-friendly), then best-effort refresh.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedToken, savedUser] = await Promise.all([getToken(), getSavedUser()]);
        if (active && savedToken) {
          setTokenState(savedToken);
          if (savedUser) setUser(savedUser);
          // Refresh in background; failures (offline) keep the cached user.
          authApi.me().then(async (res) => {
            const fresh = res && (res.user || res);
            if (active && fresh && (fresh.email || fresh.id)) { setUser(fresh); await saveUser(fresh); }
          }).catch((e) => { if (e && e.status === 401) logout(); });
        }
      } catch (_) {}
      initNotifications().catch(() => {});
      if (active) setLoading(false);
    })();
    return () => { active = false; };
  }, [logout]);

  // NetInfo: online state + offline overlay gating.
  useEffect(() => {
    let active = true;
    NetInfo.fetch().then((s) => { if (active) setOnline(s.isConnected !== false && s.isInternetReachable !== false); }).catch(() => {});
    const unsub = NetInfo.addEventListener((s) => {
      const on = s.isConnected !== false && s.isInternetReachable !== false;
      setOnline(on);
      if (on) setOfflineDismissed(false);
    });
    return () => { active = false; unsub && unsub(); };
  }, []);

  // Presence + update check on launch / foreground.
  useEffect(() => {
    if (!user) return undefined;
    if (online && !checkedUpdate.current) {
      checkedUpdate.current = true;
      markOtaHealthy().catch(() => {});
      checkAndPromptOnLaunch().catch(() => {});
    }
    authApi.presence().catch(() => {});
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') {
        authApi.presence().catch(() => {});
        NetInfo.fetch().catch(() => {});
      }
    });
    return () => sub && sub.remove && sub.remove();
  }, [user, online]);

  const baseTheme = isDark ? DarkTheme : DefaultTheme;
  const navTheme = {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      primary: colors.primary, background: colors.bg, card: colors.surface,
      text: colors.text, border: colors.line, notification: colors.amber,
    },
  };

  const authValue = { user, token, login, logout, refreshUser, setUser, online, isOffline: !online };

  if (loading) {
    return (
      <SafeAreaView style={[styles.loading, { backgroundColor: colors.bg }]} edges={['top', 'bottom']}>
        <Logo size={104} />
        <Text style={[styles.loadingTitle, { color: colors.primary }]}>SciencePrep</Text>
        <ActivityIndicator color={colors.primary} style={{ marginTop: 14 }} />
        <StatusBar style={isDark ? 'light' : 'dark'} backgroundColor={colors.bg} />
      </SafeAreaView>
    );
  }

  const showOfflineOverlay = !!user && !online && !offlineDismissed;
  const retryConnection = () => { NetInfo.fetch().catch(() => {}); };

  return (
    <AppContext.Provider value={authValue}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top', 'bottom']}>
        <UpdateProgressBanner />
        <AppErrorBoundary onReset={logout}>
          <NavigationContainer theme={navTheme} linking={{ prefixes: ['scienceprep://'] }}>
            {!user ? (
              <Stack.Navigator screenOptions={{ headerShown: false }}>
                <Stack.Screen name="SplashIntro">{(props) => <SplashIntroScreen {...props} onDone={() => props.navigation.replace('Login')} />}</Stack.Screen>
                <Stack.Screen name="Login" component={LoginScreen} />
                <Stack.Screen name="Signup" component={SignupScreen} />
              </Stack.Navigator>
            ) : needsOnboarding(user) ? (
              <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName="Onboarding">
                <Stack.Screen name="Onboarding" component={OnboardingScreen} />
                <Stack.Screen name="Main" component={MainTabs} />
                <Stack.Screen name="Lesson" component={LessonScreen} />
                <Stack.Screen name="Mock" component={MockScreen} />
                <Stack.Screen name="Chat" component={ChatScreen} />
                <Stack.Screen name="Classes" component={ClassesScreen} />
              </Stack.Navigator>
            ) : (
              <Stack.Navigator screenOptions={{ headerShown: false }}>
                <Stack.Screen name="Main" component={MainTabs} />
                <Stack.Screen name="Lesson" component={LessonScreen} />
                <Stack.Screen name="Mock" component={MockScreen} />
                <Stack.Screen name="Chat" component={ChatScreen} />
                <Stack.Screen name="Classes" component={ClassesScreen} />
                <Stack.Screen name="Onboarding" component={OnboardingScreen} />
              </Stack.Navigator>
            )}
          </NavigationContainer>
        </AppErrorBoundary>
        {showOfflineOverlay && <View style={styles.overlay}><OfflineOverlay onContinue={() => setOfflineDismissed(true)} onRetry={retryConnection} /></View>}
        <StatusBar style={isDark ? 'light' : 'dark'} backgroundColor={colors.bg} />
      </SafeAreaView>
    </AppContext.Provider>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <AppShell />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  loadingTitle: { fontSize: 22, fontWeight: '800' },
  offline: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  offlineTitle: { fontSize: 24, fontWeight: '800', marginTop: 14, textAlign: 'center' },
  offlineBody: { fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 10 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 50 },
});
const makeStyles = () => styles;
