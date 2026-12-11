// Reminders are scheduled ON THE PHONE as local notifications, so they fire on time
// even with no internet and no server running. We re-sync after every change.
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { api } from './api';
import { ALARM_KINDS, alarmPrefs, alarmStatus, scheduleAlarms } from './alarm';

const CHANNEL = 'jarvis-nudges';
export const isNative = () => Capacitor.isNativePlatform();

let channelReady = false;

async function ensureChannel() {
  if (channelReady || Capacitor.getPlatform() !== 'android') return;
  await LocalNotifications.createChannel({
    id: CHANNEL, name: 'Routine nudges', description: 'Jarvis reminders for your routine',
    importance: 5, visibility: 1, vibration: true,
  });
  channelReady = true;
}

export async function notificationStatus(): Promise<'granted' | 'denied' | 'prompt' | 'web'> {
  if (!isNative()) return 'web';
  const p = await LocalNotifications.checkPermissions();
  return p.display === 'granted' ? 'granted' : p.display === 'denied' ? 'denied' : 'prompt';
}

export async function requestNotifications(): Promise<boolean> {
  if (!isNative()) return false;
  const p = await LocalNotifications.requestPermissions();
  if (Capacitor.getPlatform() === 'android') {
    try {
      const exact = await LocalNotifications.checkExactNotificationSetting();
      if (exact.exact_alarm !== 'granted') await LocalNotifications.changeExactNotificationSetting();
    } catch { /* older Android: not needed */ }
  }
  return p.display === 'granted';
}

let syncing: Promise<number> | null = null;

/** Replace all scheduled nudges with the server's plan for the next 7 days. Returns count. */
export function syncNudges(): Promise<number> {
  if (!isNative()) return Promise.resolve(0);
  if (syncing) return syncing;
  syncing = (async () => {
    try {
      if ((await notificationStatus()) !== 'granted') return 0;
      await ensureChannel();
      const { nudges } = await api.plan();
      const pending = await LocalNotifications.getPending();
      if (pending.notifications.length) {
        await LocalNotifications.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
      }
      const now = Date.now();
      const upcoming = nudges.filter((n) => new Date(n.at).getTime() > now + 5000);
      // Tasks, routine blocks and learning ring like an alarm clock; the rest stay notifications.
      const ringing = alarmPrefs().on && (await alarmStatus()) !== null;
      const asAlarm = ringing ? upcoming.filter((n) => ALARM_KINDS.includes(n.kind)) : [];
      const armed = await scheduleAlarms(asAlarm.slice(0, 120).map((n) => ({ id: n.id, at: new Date(n.at).getTime(), title: n.title, body: n.body, kind: n.kind })));
      const list = upcoming
        .filter((n) => !(armed && ALARM_KINDS.includes(n.kind) && ringing))
        .slice(0, 60)
        .map((n) => ({
          id: n.id, title: n.title, body: n.body, channelId: CHANNEL,
          schedule: { at: new Date(n.at), allowWhileIdle: true },
          extra: { kind: n.kind, key: n.key },
        }));
      if (list.length) await LocalNotifications.schedule({ notifications: list });
      localStorage.setItem('jarvis.lastSync', new Date().toISOString());
      return list.length + armed;
    } finally {
      syncing = null;
    }
  })();
  return syncing;
}

export async function testNotification() {
  if (!isNative()) return false;
  await ensureChannel();
  await LocalNotifications.schedule({
    notifications: [{ id: 7, title: 'Jarvis test', body: 'This is how your reminders will look.', channelId: CHANNEL,
      schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true } }],
  });
  return true;
}

/** When a nudge is tapped, tell the app which kind it was (e.g. open the talk sheet for reviews). */
export function onNudgeTap(cb: (kind: string) => void) {
  if (!isNative()) return () => {};
  const h = LocalNotifications.addListener('localNotificationActionPerformed', (e) => {
    cb(String(e.notification.extra?.kind ?? ''));
  });
  return () => { h.then((x) => x.remove()); };
}

/** Admin: show a notification when new signups are waiting for approval. */
export async function notifyPendingUsers(count: number) {
  const prev = Number(localStorage.getItem('jarvis.pendingSeen') ?? '0');
  localStorage.setItem('jarvis.pendingSeen', String(count));
  if (count <= prev) return false;
  if (isNative() && (await notificationStatus()) === 'granted') {
    await ensureChannel();
    await LocalNotifications.schedule({
      notifications: [{ id: 99, title: 'New user waiting for approval', body: `${count} account${count > 1 ? 's are' : ' is'} waiting for review. Tap to approve.`,
        channelId: CHANNEL, schedule: { at: new Date(Date.now() + 1000), allowWhileIdle: true }, extra: { kind: 'admin_pending' } }],
    });
  }
  return true;
}
