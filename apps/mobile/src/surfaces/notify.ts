import * as Notifications from 'expo-notifications';
import { AndroidImportance, AndroidNotificationVisibility } from 'expo-notifications';
import type { SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

import { SESSIONS, WEEKDAY_SESSION } from '@/domain/program';

import { snapshot } from './next';
import TodayWidget from './TodayWidget';

export const ACTION_LOG = 'log-planned';
export const ACTION_OPEN = 'open';
const WORKOUT_ID = 'workout-live';
const REST_ID = 'rest-end';

const TRAIN_TIME = { hour: 18, minute: 30 };
const WEIGH_TIME = { hour: 6, minute: 45 };

export async function setupNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => ({
      // Inside the app the rest bar already shows the timer; don't double up.
      shouldShowBanner: n.request.identifier !== REST_ID && n.request.identifier !== WORKOUT_ID,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('workout', {
      name: 'Workout in progress',
      importance: AndroidImportance.LOW,
      lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync('rest', {
      name: 'Rest timer',
      importance: AndroidImportance.HIGH,
      vibrationPattern: [0, 300, 150, 300],
      lockscreenVisibility: AndroidNotificationVisibility.PUBLIC,
    });
    await Notifications.setNotificationChannelAsync('reminders', {
      name: 'Reminders',
      importance: AndroidImportance.DEFAULT,
    });
  }
  await Notifications.setNotificationCategoryAsync('workout', [
    { identifier: ACTION_LOG, buttonTitle: '✓ Log as planned', options: { opensAppToForeground: true } },
    { identifier: ACTION_OPEN, buttonTitle: 'Open', options: { opensAppToForeground: true } },
  ]);
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) await Notifications.requestPermissionsAsync();
}

/** Training-day reminders + morning weigh-in. Idempotent: replaces previous schedules. */
export async function scheduleReminders() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  for (const n of scheduled) {
    if (n.identifier.startsWith('train-') || n.identifier === 'weigh-in') {
      await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  }
  for (let day = 0; day < 7; day++) {
    const key = WEEKDAY_SESSION[day];
    if (!key) continue;
    await Notifications.scheduleNotificationAsync({
      identifier: `train-${day}`,
      content: {
        title: `${SESSIONS[key].name} today 💪`,
        body: 'Tap to start: your sets and loads are ready.',
        data: { url: `bulkos://session/${key}` },
        ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}),
      },
      // expo weekday: 1 = Sunday … 7 = Saturday
      trigger: { type: Notifications.SchedulableTriggerInputTypes.WEEKLY, weekday: day + 1, ...TRAIN_TIME },
    });
  }
  await Notifications.scheduleNotificationAsync({
    identifier: 'weigh-in',
    content: {
      title: 'Weigh in ⚖️',
      body: 'Bathroom first, then the scale with openScale open.',
      ...(Platform.OS === 'android' ? { channelId: 'reminders' } : {}),
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, ...WEIGH_TIME },
  });
}

/** Buzz when the rest is over, even with the phone locked. */
export async function scheduleRestEnd(seconds: number, nextLabel: string) {
  await Notifications.cancelScheduledNotificationAsync(REST_ID);
  await Notifications.scheduleNotificationAsync({
    identifier: REST_ID,
    content: {
      title: 'Rest over: next set',
      body: nextLabel,
      ...(Platform.OS === 'android' ? { channelId: 'rest' } : {}),
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.max(1, seconds) },
  });
}

export async function cancelRestEnd() {
  await Notifications.cancelScheduledNotificationAsync(REST_ID);
  await Notifications.dismissNotificationAsync(REST_ID);
}

/** Refresh the widget and the ongoing workout notification from the current state. */
export async function refreshSurfaces(db: SQLiteDatabase) {
  const s = await snapshot(db);
  try {
    TodayWidget.updateSnapshot(s);
  } catch (e) {
    console.warn('widget update failed', e);
  }
  if (s.active) {
    await Notifications.scheduleNotificationAsync({
      identifier: WORKOUT_ID,
      content: {
        title: s.title,
        body: `${s.line1}\n${s.line2}`,
        categoryIdentifier: 'workout',
        sticky: true,
        autoDismiss: false,
        data: { url: s.url },
        ...(Platform.OS === 'android' ? { channelId: 'workout' } : {}),
      },
      trigger: null,
    });
  } else {
    await Notifications.dismissNotificationAsync(WORKOUT_ID);
  }
}
