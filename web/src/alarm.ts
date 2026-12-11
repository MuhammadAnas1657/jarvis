// Alarm-clock style reminders (Android). Native side: android/.../JarvisAlarmPlugin.java.
// Task, routine and learning reminders ring full screen with the alarm sound until Stop or Snooze.
import { Capacitor, registerPlugin } from '@capacitor/core';

type Alarm = { id: number; at: number; title: string; body: string; kind: string };
interface JarvisAlarmPlugin {
  schedule(o: { alarms: Alarm[]; snoozeMinutes: number }): Promise<{ count: number }>;
  cancelAll(): Promise<void>;
  test(o: { seconds: number }): Promise<void>;
  status(): Promise<{ fullScreen: boolean; exact: boolean; armed: number }>;
  openFullScreenSettings(): Promise<void>;
}

const JarvisAlarm = registerPlugin<JarvisAlarmPlugin>('JarvisAlarm');
export const alarmsSupported = () => Capacitor.getPlatform() === 'android';

/** Which reminders ring like an alarm (the rest stay quiet notifications). */
export const ALARM_KINDS = ['task_due', 'block_start', 'learning'];

const PREF = 'jarvis.alarm';
export type AlarmPrefs = { on: boolean; snooze: number };
export function alarmPrefs(): AlarmPrefs {
  try { return { on: true, snooze: 10, ...JSON.parse(localStorage.getItem(PREF) ?? '{}') }; } catch { return { on: true, snooze: 10 }; }
}
export function setAlarmPrefs(p: AlarmPrefs) { localStorage.setItem(PREF, JSON.stringify(p)); }

export async function scheduleAlarms(alarms: Alarm[]) {
  if (!alarmsSupported()) return 0;
  const p = alarmPrefs();
  try { return (await JarvisAlarm.schedule({ alarms: p.on ? alarms : [], snoozeMinutes: p.snooze })).count; }
  catch { return 0; } // an APK built before alarms existed: fall back to notifications
}
export const testAlarm = () => JarvisAlarm.test({ seconds: 5 });
export async function alarmStatus() {
  if (!alarmsSupported()) return null;
  try { return await JarvisAlarm.status(); } catch { return null; }
}
export const openFullScreenSettings = () => JarvisAlarm.openFullScreenSettings();
