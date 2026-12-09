import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold } from '@expo-google-fonts/poppins';
import { AppDataProvider } from "./contexts/AppDataContext";
import { AccessibilitySettingsProvider, useAccessibilitySettings } from "./contexts/AccessibilitySettingsContext";
import useSession from "./hooks/useSession";
import AppNavigator from "./navigation/AppNavigator";
import LoadingScreen from "./components/LoadingScreen";
import DialogHost from "./components/dialogs/DialogHost";

function Root() {
  const { session, setSession, restoring } = useSession();
  const [fontsLoaded, fontError] = useFonts({ Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold });
  const { ready: accessibilityReady } = useAccessibilitySettings();
  return restoring || accessibilityReady === false || (!fontsLoaded && !fontError) ? <LoadingScreen /> : (
    <>
      <AppDataProvider key={session?.user?.id || 'public'} session={session}>
        <AppNavigator session={session} setSession={setSession} />
      </AppDataProvider>
      <DialogHost />
    </>
  );
}

export default function App() {
  return <SafeAreaProvider>
    <AccessibilitySettingsProvider>
      <Root />
    </AccessibilitySettingsProvider>
  </SafeAreaProvider>;
}
