export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const toMin = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

export function fmt(hhmm: string) {
  const [h, m] = hhmm.split(':').map(Number);
  const hh = h % 12 || 12;
  return `${hh}:${String(m).padStart(2, '0')}`;
}
export const ampm = (hhmm: string) => (Number(hhmm.split(':')[0]) < 12 ? 'am' : 'pm');

/** ISO datetime -> "HH:MM" in Pakistan time (server always sends +05:00). */
export const isoHHMM = (iso: string) => iso.slice(11, 16);
export const isoDate = (iso: string) => iso.slice(0, 10);

export function nowPK(): { date: string; hhmm: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value ?? '00';
  const hh = g('hour') === '24' ? '00' : g('hour');
  return { date: `${g('year')}-${g('month')}-${g('day')}`, hhmm: `${hh}:${g('minute')}`, minutes: Number(hh) * 60 + Number(g('minute')) };
}

export function longDate(iso: string) {
  const d = new Date(`${iso}T12:00:00+05:00`);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Asia/Karachi' });
}

export function addDays(iso: string, n: number) {
  const d = new Date(`${iso}T12:00:00+05:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function duration(min: number) {
  const h = Math.floor(min / 60), m = min % 60;
  if (!h) return `${m} min`;
  if (!m) return h === 1 ? '1 ghanta' : `${h} ghante`;
  return `${h}h ${m}m`;
}

/** Time-of-day colour for the sky band (fajr → dopahar → shaam → raat). */
export function skyAt(min: number) {
  const stops: [number, string][] = [
    [0, '#1E2452'], [300, '#3A4A8C'], [360, '#F6C47A'], [480, '#BFD9E6'], [720, '#9CC9E0'],
    [960, '#CFE0D8'], [1050, '#F2B35E'], [1110, '#D9785A'], [1200, '#5A4C8E'], [1320, '#2A2E62'], [1440, '#1E2452'],
  ];
  for (let i = 1; i < stops.length; i++) if (min <= stops[i][0]) return [stops[i - 1][1], stops[i][1]];
  return ['#1E2452', '#1E2452'];
}

export function greeting(min: number) {
  if (min < 300) return 'Raat bohat ho gayi';
  if (min < 720) return 'Subah bakhair';
  if (min < 1020) return 'Dopahar ka waqt';
  if (min < 1200) return 'Shaam ho gayi';
  return 'Raat ka waqt';
}
