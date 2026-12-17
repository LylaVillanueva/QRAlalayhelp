import { colors } from '../constants/theme';
import React, { useCallback, useEffect, useRef } from 'react';
import { View } from 'react-native';
import Text from "../components/AppText";
import { createNavigationContainerRef, NavigationContainer, useFocusEffect } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { roleScreens } from "./screenRegistry";
import { useAppData } from "../contexts/AppDataContext";
import { useAccessibilitySettings } from "../contexts/AccessibilitySettingsContext";
import ScreenState from "../components/ScreenState";
import StartScreen from "../screens/auth/StartScreen";
import BystanderPublicWeb from '../screens/shared/BystanderPublicWebScreen';
import PublicEmergencyHelpScreen from '../screens/shared/PublicEmergencyHelpScreen';
import { notificationPermissions } from '../services/notifications';

const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();
const linking = { prefixes: [], config: { screens: { BystanderLanding: { path: 'scan/:token', alias: ['resident/:residentId'] }, Start: '' } } };

function LiveScreen({ component: Component, session, setSession, ...props }) {
  const { loading, error, hasLoaded, refresh } = useAppData();
  const { t } = useAccessibilitySettings();
  useFocusEffect(useCallback(() => { refresh(); }, [refresh]));
  if (loading) return <ScreenState loading />;
  if (error && !hasLoaded) return <View style={{ flex: 1 }}>
    <ScreenState error={error} onRetry={refresh} />
    <Text style={{ padding: 24, textAlign: 'center', color: colors.alertInk }} accessibilityRole="button" onPress={() => setSession(null)}>{t('logOut')}</Text>
  </View>;
  return <View style={{ flex: 1 }}>
    {error && <Text style={{ padding: 12, color: colors.alertInk, backgroundColor: colors.alertSoft }} accessibilityRole="button" onPress={refresh}>{t('refreshFailedBanner')}</Text>}
    <Component {...props} session={session} setSession={setSession} />
  </View>;
}

export default function AppNavigator({ session, setSession }) {
  const screens = roleScreens[session?.user?.role];
  const pendingEventId = useRef(null);
  const openInboxForEvent = useCallback((eventId) => {
    if (typeof eventId !== 'string' || !/^[0-9a-f-]{36}$/i.test(eventId)) return;
    if (!session?.user?.id || !navigationRef.isReady()) {
      pendingEventId.current = eventId;
      return;
    }
    pendingEventId.current = null;
    navigationRef.navigate('NotificationInbox', { eventId });
  }, [session?.user?.id]);

  useEffect(() => {
    // Create the Android channel before a signed-in device registers a token.
    void notificationPermissions.initialize();
  }, []);

  useEffect(() => {
    let active = true;
    let subscription;
    import('expo-notifications').then(async (notifications) => {
      if (!active) return;
      notifications.setNotificationHandler({
        handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
      });
      subscription = notifications.addNotificationResponseReceivedListener((response) => {
        openInboxForEvent(response?.notification?.request?.content?.data?.eventId);
      });
      const response = await notifications.getLastNotificationResponseAsync().catch(() => null);
      if (active) openInboxForEvent(response?.notification?.request?.content?.data?.eventId);
    }).catch(() => { /* Push is optional until native credentials are configured. */ });
    return () => { active = false; subscription?.remove(); };
  }, [openInboxForEvent]);

  useEffect(() => {
    if (session?.user?.id && pendingEventId.current) openInboxForEvent(pendingEventId.current);
  }, [session?.user?.id, openInboxForEvent]);

  return <NavigationContainer linking={linking} ref={navigationRef} onReady={() => {
    if (session?.user?.id && pendingEventId.current) openInboxForEvent(pendingEventId.current);
  }}>
    <Stack.Navigator screenOptions={{ headerShown: false, animation: 'none' }}>
      {session && screens ? <Stack.Group navigationKey={session.user.id}>
        {Object.entries(screens).map(([name, component]) => <Stack.Screen key={name} name={name}>
          {(props) => <LiveScreen {...props} component={component} session={session} setSession={setSession} />}
        </Stack.Screen>)}
      </Stack.Group> : <Stack.Screen name="Start">
        {(props) => <StartScreen {...props} setSession={setSession} />}
      </Stack.Screen>}
      <Stack.Screen name="BystanderLanding">
        {(props) => <BystanderPublicWeb {...props} session={session} />}
      </Stack.Screen>
      <Stack.Screen name="PublicEmergencyHelp" component={PublicEmergencyHelpScreen} />
    </Stack.Navigator>
  </NavigationContainer>;
}
