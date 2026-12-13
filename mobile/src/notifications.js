// Push token registration (best-effort) + daily 19:00 local reminder (idempotent).
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { meApi } from './api';

export const REMINDER_PREF_KEY = 'scienceprep_daily_reminder_v1';
export const REMINDER_ID = 'scienceprep-daily-1900';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: false, shouldSetBadge: false }),
});

export async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  try {
    await Notifications.setNotificationChannelAsync('scienceprep-reminders', {
      name: 'Study reminders',
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#1E7A4C',
    });
  } catch (_) {}
}

export async function requestNotificationPermission() {
  try {
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === 'granted') return true;
    const asked = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    });
    return asked.status === 'granted';
  } catch (_) { return false; }
}

export async function registerPushToken() {
  try {
    if (!Constants.isDevice) return null;
    const granted = await requestNotificationPermission();
    if (!granted) return null;
    await ensureAndroidChannel();
    const projectId = (Constants.expoConfig && Constants.expoConfig.extra && Constants.expoConfig.extra.eas && Constants.expoConfig.extra.eas.projectId) || Constants.easConfig?.projectId;
    const tokenRes = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    const token = tokenRes && tokenRes.data;
    if (token) {
      try { await meApi.pushToken(token, Platform.OS); } catch (_) { /* best-effort */ }
    }
    return token || null;
  } catch (_) { return null; }
}

function secondsUntilNext19() {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 19, 0, 0, 0);
  if (target.getTime() <= now.getTime()) target.setDate(target.getDate() + 1);
  return Math.max(60, Math.round((target.getTime() - now.getTime()) / 1000));
}

// Idempotent: cancels any existing reminder with our id, then schedules today's/next 19:00.
// A calendar trigger repeats daily on Android/iOS where supported; we also persist the
// pref so Settings can re-assert it. Falls back to a one-shot interval trigger.
export async function scheduleDailyReminder() {
  try {
    const granted = await requestNotificationPermission();
    if (!granted) return false;
    await ensureAndroidChannel();
    await cancelDailyReminder(true);
    let scheduled = false;
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: REMINDER_ID,
        content: {
          title: 'SciencePrep',
          body: 'Continue where you left off — a few minutes today keeps your streak alive.',
          sound: undefined,
        },
        trigger: {
          type: (Notifications.SchedulableTriggerInputTypes && Notifications.SchedulableTriggerInputTypes.DAILY) || 'daily',
          hour: 19, minute: 0, repeats: true,
          ...(Platform.OS === 'android' ? { channelId: 'scienceprep-reminders' } : {}),
        },
      });
      scheduled = true;
    } catch (_) {
      try {
        await Notifications.scheduleNotificationAsync({
          identifier: REMINDER_ID,
          content: { title: 'SciencePrep', body: 'Continue where you left off.' },
          trigger: { seconds: secondsUntilNext19(), repeats: false },
        });
        scheduled = true;
      } catch (_) {}
    }
    if (scheduled) { try { await AsyncStorage.setItem(REMINDER_PREF_KEY, '1'); } catch (_) {} }
    return scheduled;
  } catch (_) { return false; }
}

export async function cancelDailyReminder(silent) {
  try { await Notifications.cancelScheduledNotificationAsync(REMINDER_ID); } catch (_) {}
  if (!silent) { try { await AsyncStorage.setItem(REMINDER_PREF_KEY, '0'); } catch (_) {} }
}
export async function isDailyReminderOn() {
  try { return (await AsyncStorage.getItem(REMINDER_PREF_KEY)) === '1'; } catch (_) { return false; }
}

export async function initNotifications() {
  await ensureAndroidChannel();
  // Re-assert a previously enabled daily reminder (idempotent).
  if (await isDailyReminderOn()) { try { await scheduleDailyReminder(); } catch (_) {} }
}
