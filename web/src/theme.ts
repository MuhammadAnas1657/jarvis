import type { ThemeName } from './api';

export const THEMES: { id: ThemeName; label: string; note: string; bg: string; ink: string; accent: string; done: string }[] = [
  { id: 'jarvis', label: 'Jarvis', note: 'Navy, blue and violet, from the logo', bg: '#070A1F', ink: '#E7ECFF', accent: '#4C8DFF', done: '#3DE0FF' },
  { id: 'sage', label: 'Sage', note: 'Calm and light', bg: '#E8ECE4', ink: '#12302D', accent: '#EFA21B', done: '#2E7A57' },
  { id: 'daylight', label: 'Daylight', note: 'Clean white', bg: '#FFFFFF', ink: '#17233B', accent: '#1F6FEB', done: '#15803D' },
  { id: 'ultron', label: 'Ultron', note: 'Black and red', bg: '#0D0A0A', ink: '#F2E8E6', accent: '#E3342F', done: '#9FB7C2' },
  { id: 'cyber', label: 'Cyber', note: 'Neon pink and cyan', bg: '#110A22', ink: '#F6EBFF', accent: '#FF2BD6', done: '#22E3F5' },
  { id: 'techy', label: 'Techy', note: 'Terminal green', bg: '#0A110C', ink: '#CFF7D8', accent: '#39FF88', done: '#7CD7FF' },
];

const KEY = 'jarvis.theme';

export function applyTheme(name: ThemeName | string | undefined) {
  const t = THEMES.find((x) => x.id === name) ?? THEMES[0];
  document.documentElement.dataset.theme = t.id;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.bg);
  try { localStorage.setItem(KEY, t.id); } catch { /* private mode */ }
}

export function restoreTheme() {
  try { applyTheme(localStorage.getItem(KEY) ?? 'jarvis'); } catch { applyTheme('jarvis'); }
}
