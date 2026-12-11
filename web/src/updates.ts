// Update checks. The server reports the newest Android build (GitHub Release) and the deployed
// web version. Updating never touches personal data: routine, tasks, audits and learning live on
// the server, and an APK signed with the same key installs over the old app keeping its storage
// (login session, theme, reminders).
import { Browser } from '@capacitor/browser';
import { api } from './api';
import { isNative } from './notify';

export const APP_BUILD = Number(import.meta.env.VITE_APP_BUILD ?? 0) || 0;
export const WEB_VERSION: string = __WEB_VERSION__;

export type Update =
  | { kind: 'android'; build: number; name: string; notes: string; url: string; size: number | null }
  | { kind: 'web'; version: string };

const SNOOZE_KEY = 'jarvis.updateSnooze';

export async function checkForUpdate(ignoreSnooze = false): Promise<Update | null> {
  const info = await api.appInfo();
  if (isNative()) {
    const a = info.android;
    if (!a || !a.build || a.build <= APP_BUILD) return null;
    if (!ignoreSnooze && localStorage.getItem(SNOOZE_KEY) === `a${a.build}`) return null;
    return { kind: 'android', build: a.build, name: a.name, notes: a.notes, url: a.apk_url, size: a.size };
  }
  if (info.web_version && WEB_VERSION && info.web_version !== WEB_VERSION) {
    if (!ignoreSnooze && localStorage.getItem(SNOOZE_KEY) === `w${info.web_version}`) return null;
    return { kind: 'web', version: info.web_version };
  }
  return null;
}

export function snooze(u: Update) {
  localStorage.setItem(SNOOZE_KEY, u.kind === 'android' ? `a${u.build}` : `w${u.version}`);
}

export async function applyUpdate(u: Update) {
  if (u.kind === 'web') { window.location.reload(); return; }
  // Opens the APK in the browser; Android downloads it and asks to install it over this app.
  await Browser.open({ url: u.url });
}

export function currentVersionLabel() {
  if (isNative()) return APP_BUILD ? `Android build ${APP_BUILD}` : 'Android (development build)';
  return WEB_VERSION ? `Web ${WEB_VERSION}` : 'Web (development)';
}
