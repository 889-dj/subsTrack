import '../src/global.css';
import 'react-native-gesture-handler';
import React, { useEffect } from 'react';
import { useColorScheme, View } from 'react-native';
import { Slot, useSegments } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useFonts, Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from '@expo-google-fonts/geist';
import { GeistMono_400Regular, GeistMono_500Medium } from '@expo-google-fonts/geist-mono';
import { PanelUIProvider } from 'panelui-native';
import { setupMockApi } from '@/src/api/mock';
import { AuthProvider } from '@/src/hooks/useAuth';
import { usePushNotifications } from '@/src/hooks/usePushNotifications';
import { ThemeProvider, useTheme } from '@/src/hooks/useTheme';
import { palettes } from '@/src/theme';
import { initTelemetry, trackScreen } from '@/src/lib/telemetry';

initTelemetry();

/** Route segment → stable screen name. Keyed by the route *pattern*, so record ids never appear. */
const SCREEN_NAMES: Record<string, string> = {
  login: 'login',
  index: 'overview',
  calendar: 'calendar',
  subscriptions: 'subscriptions',
  insights: 'insights',
  add: 'add_subscription',
  '[id]': 'subscription_detail',
  account: 'account',
};

function useScreenTracking(): void {
  const segments = useSegments();
  const last = segments.filter((segment) => !segment.startsWith('(')).pop();
  const name = last ? (SCREEN_NAMES[last] ?? last) : undefined;
  useEffect(() => {
    if (name) trackScreen(name);
  }, [name]);
}

setupMockApi();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1 },
  },
});

export default function RootLayout() {
  const systemScheme = useColorScheme();
  const [fontsLoaded, fontError] = useFonts({
    Geist_400Regular,
    Geist_500Medium,
    Geist_600SemiBold,
    GeistMono_400Regular,
    GeistMono_500Medium,
  });

  const ready = fontsLoaded || fontError !== null;

  // Holding on paper until the fonts resolve avoids a frame of system-font
  // text — the whole layout is set on mono figures, so a fallback reflows
  // every amount in the app. The stored theme preference hasn't loaded yet
  // at this point, so this guesses from the OS setting only.
  if (!ready) {
    const guess = systemScheme === 'dark' ? palettes.dark : palettes.light;
    return <View style={{ flex: 1, backgroundColor: guess.paper }} />;
  }

  return (
    <SafeAreaProvider>
      <PanelUIProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <AppShell />
            </AuthProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </PanelUIProvider>
    </SafeAreaProvider>
  );
}

function AppShell() {
  const { resolvedMode } = useTheme();
  usePushNotifications();
  useScreenTracking();
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style={resolvedMode === 'dark' ? 'light' : 'dark'} />
      <Slot />
    </GestureHandlerRootView>
  );
}
