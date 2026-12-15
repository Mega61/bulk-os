import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { ACTION_LOG, refreshSurfaces, scheduleMealReminders, scheduleReminders, setupNotifications } from './notify';

function pathFromUrl(url: string) {
  return '/' + url.replace(/^bulkos:\/\//, '').replace(/^\/+/, '');
}

/** Headless: notification setup, reminders, notification taps/actions, widget refresh. */
export function Surfaces() {
  const db = useSQLiteContext();
  const handled = useRef<string | null>(null);
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    (async () => {
      await setupNotifications();
      await scheduleReminders();
      await scheduleMealReminders(db);
      await refreshSurfaces(db);
    })().catch((e) => console.warn('surfaces setup failed', e));
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        refreshSurfaces(db).catch(() => {});
        scheduleMealReminders(db).catch(() => {});
      }
    });
    return () => sub.remove();
  }, [db]);

  useEffect(() => {
    if (!response) return;
    const id = `${response.notification.request.identifier}:${response.notification.date}:${response.actionIdentifier}`;
    if (handled.current === id) return;
    handled.current = id;
    const url = response.notification.request.content.data?.url as string | undefined;
    if (!url) return;
    const path = pathFromUrl(url);
    if (response.actionIdentifier === ACTION_LOG && path.startsWith('/session/')) {
      const key = path.split('/')[2];
      router.push({ pathname: '/session/[key]', params: { key, logPlanned: String(Date.now()) } });
    } else if (path !== '/') {
      router.push(path as never);
    }
  }, [response]);

  return null;
}
