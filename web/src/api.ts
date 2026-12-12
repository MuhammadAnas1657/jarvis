// API client. A session token (from login) and the server address live on the device.

const KEY_SERVER = 'jarvis.server';
const KEY_SESSION = 'jarvis.session';
const DEFAULT_SERVER = ((import.meta.env.VITE_DEFAULT_SERVER as string | undefined) ?? '').replace(/\/+$/, '');

export const conn = {
  get server() {
    return (localStorage.getItem(KEY_SERVER) ?? DEFAULT_SERVER).replace(/\/+$/, '');
  },
  get token() {
    return localStorage.getItem(KEY_SESSION) ?? '';
  },
  setServer(server: string) {
    localStorage.setItem(KEY_SERVER, server.trim().replace(/\/+$/, ''));
  },
  setToken(token: string) {
    localStorage.setItem(KEY_SESSION, token);
  },
  logout() {
    localStorage.removeItem(KEY_SESSION);
  },
  get loggedIn() {
    return !!this.token;
  },
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized: (() => void) | null = null;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };

async function request<T>(path: string, init: RequestInit = {}, authed = true): Promise<T> {
  const headers = new Headers(init.headers);
  if (authed && conn.token) headers.set('Authorization', `Bearer ${conn.token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(`${conn.server}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, 'Can\'t reach the server. Check your internet connection.');
  }
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const j = await res.json();
      msg = typeof j.detail === 'string' ? j.detail : msg;
    } catch { /* not json */ }
    if (res.status === 401 && authed && onUnauthorized) onUnauthorized();
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

const json = (body: unknown) => JSON.stringify(body);

// ---------- types
export type Place = 'anywhere' | 'home' | 'office';
export type Block = { id: string; day: string; title: string; start: string; end: string; category: string; place?: Place; done?: boolean; here?: HereTask[] };
export type HereTask = { id: string; title: string; place: Place; deadline: string | null; duration_minutes: number };
export type Task = {
  id: string; title: string; due: string | null; deadline: string | null; duration_minutes: number;
  priority: 'normal' | 'high'; place: Place; card_id: string | null; notes: string;
  status: 'planned' | 'done' | 'cancelled';
};
export type WorkStep = {
  card: string; card_id: string; kind: CardKind; place?: Place; step: string; step_id: string;
  minutes: number; done: boolean; day: string | null;
};
export type Slot = { start: string; end: string; minutes: number };
export type Proposal = { id: string; kind: string; summary: string; args: Record<string, unknown>; status: string };
export type Day = {
  date: string; weekday: string; now: string; blocks: Block[]; tasks: Task[]; done_tasks: Task[];
  free_slots: Slot[]; proposals: Proposal[]; inbox: Task[]; overdue: Task[];
  learning: { card: string; card_id: string; step: string; step_id: string } | null; audit_done: boolean;
  learning_done: { card: string; card_id: string; step: string; step_id: string }[];
  work: WorkStep[];
  work_overdue: { card: string; card_id: string; kind: CardKind; step: string; step_id: string; minutes: number; day: string }[];
  backlog: { id: string; title: string; kind: CardKind; notes: string; steps: number }[];
};
export type Nudge = { id: number; key: string; kind: string; title: string; body: string; at: string };
export type AgentReply = {
  reply: string; proposals: Proposal[]; transcript?: string; offline?: boolean;
  actions?: { tool: string; result: unknown }[];
};
export type Fact = { id: string; text: string; at: string };
export type ThemeName = 'sage' | 'jarvis' | 'ultron' | 'cyber' | 'techy' | 'daylight';
export type Settings = {
  morning_plan: string; block_lead_minutes: number; task_lead_minutes: number; midday_checkin: string;
  nightly_review: string; weekly_review_day: string; weekly_review_time: string; nudges_enabled: boolean;
  theme: ThemeName; wake_time: string; sleep_time: string; learning_minutes: number; learning_time: string;
  learning_days: string[];
  task_preview_time: string; chase_time: string; backlog_time: string; backlog_nudge: boolean;
};
export type Profile = {
  id: string; name: string; settings: Settings; facts: Fact[]; onboarded?: boolean; streak: number;
  journal: { id: string; date: string; text: string }[]; week: { done: number; total: number; percent: number };
};
export type User = { id: string; email: string; name: string; status: string; role: 'user' | 'admin'; created_at?: string; has_groq_key: boolean; reason?: string };
export type Me = { user: User; onboarded: boolean; name: string; settings: Settings; llm: boolean };
export type Message = { id: string; role: 'user' | 'assistant'; content: string; at: string };
export type AuditItem = { kind: 'block' | 'task' | 'learning'; id: string; title: string; time: string | null; status: string | null; overdue?: boolean; card?: string };
export type AuditStatus = 'done' | 'partial' | 'missed' | 'tomorrow';
export type AuditSaved = { date: string; score: number; counts: Record<AuditStatus, number>; learned: string; tomorrow_top: string; mood: number | null; items: { kind: string; id: string; title: string; status: AuditStatus }[] };
export type AuditDay = { date: string; weekday: string; items: AuditItem[]; saved: AuditSaved | null; streak: number };
export type CardKind = 'learning' | 'project';
export type Step = { id: string; title: string; minutes: number; day: string | null; mine?: boolean; done: boolean; done_at?: string | null };
export type CardPlan = { minutes_per_day: number; days: string[] };
export type Card = {
  id: string; kind: CardKind; title: string; notes: string; level: 'beginner' | 'intermediate' | 'advanced';
  status: 'active' | 'paused' | 'done'; scheduled: boolean; deadline: string | null; place: Place; plan: CardPlan;
  order: number; reason: string; steps: Step[];
  progress: { done: number; total: number; percent: number; minutes_left: number; last_day: string | null };
};
export type Suggestion = { steps: { title: string; minutes: number; mine: boolean }[]; by: string; note: string };
export type ScheduleResult = { card: Card; days: number; squeezed?: boolean; minutes_per_day?: number; last_day?: string | null; late?: boolean };
export type NewCard = {
  title: string; notes?: string; level?: string; steps?: (string | { title: string; minutes: number; mine: boolean })[];
  kind?: CardKind; scheduled?: boolean;
  deadline?: string | null; place?: Place; plan?: Partial<CardPlan>; auto_roadmap?: boolean;
};
export type LearningState = { cards: Card[]; week: { steps_done: number; target_minutes: number; days_per_week: number; minutes_per_day: number }; backlog: string[]; next: { card_id: string; step_id: string } | null };
export type OnboardingIn = {
  name: string; occupation: string; city: string; wake_time: string; sleep_time: string;
  blocks: { days: string[]; title: string; start: string; end: string; category: string; place?: Place }[];
  goals: string[]; learning: string[]; learning_minutes: number; learning_time: string; theme: ThemeName;
};

// ---------- endpoints
export const api = {
  health: () => request<{ ok: boolean; auth_configured: boolean }>('/api/health', {}, false),
  appInfo: () => request<{ apk_url: string; themes: ThemeName[]; web_version: string | null;
    android: { build: number; name: string; notes: string; apk_url: string; size: number | null; published_at: string } | null }>('/api/app', {}, false),
  signup: (email: string, password: string, name: string, reason: string) =>
    request<{ user: User; token?: string; message: string }>('/api/auth/signup', { method: 'POST', body: json({ email, password, name, reason }) }, false),
  login: (email: string, password: string) =>
    request<{ token: string; user: User }>('/api/auth/login', { method: 'POST', body: json({ email, password }) }, false),
  me: () => request<Me>('/api/auth/me'),
  changePassword: (old: string, nw: string) => request<{ token: string }>('/api/auth/password', { method: 'POST', body: json({ old, new: nw }) }),
  setGroqKey: (key: string) => request('/api/auth/groq-key', { method: 'PUT', body: json({ key }) }),
  deleteGroqKey: () => request('/api/auth/groq-key', { method: 'DELETE' }),
  onboarding: (body: OnboardingIn) => request('/api/onboarding', { method: 'POST', body: json(body) }),

  adminUsers: (status?: string) => request<{ users: User[]; pending: number }>(`/api/admin/users${status ? `?status=${status}` : ''}`),
  setUserStatus: (id: string, status: string) => request<User>(`/api/admin/users/${id}/status`, { method: 'POST', body: json({ status }) }),

  today: (date?: string) => request<Day>(`/api/today${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  plan: () => request<{ nudges: Nudge[] }>('/api/plan?days=7'),
  agent: (text: string) => request<AgentReply>('/api/agent', { method: 'POST', body: json({ text }) }),
  voice: (blob: Blob) => {
    const fd = new FormData();
    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    fd.append('audio', blob, `voice.${ext}`);
    return request<AgentReply>('/api/voice', { method: 'POST', body: fd });
  },
  messages: () => request<{ messages: Message[] }>('/api/messages?limit=40'),
  confirm: (id: string) => request(`/api/proposals/${id}/confirm`, { method: 'POST' }),
  reject: (id: string) => request(`/api/proposals/${id}/reject`, { method: 'POST' }),
  addTask: (t: { title: string; when: string | null; duration_minutes: number; deadline?: string | null; priority?: string; place?: Place; card_id?: string | null; notes?: string }) =>
    request<Task>('/api/tasks', { method: 'POST', body: json(t) }),
  patchTask: (id: string, patch: Partial<{ status: string; when: string; anytime: boolean; deadline: string | null; no_deadline: boolean; title: string; duration_minutes: number; priority: string; place: Place; card_id: string | null; notes: string }>) =>
    request<Task>(`/api/tasks/${id}`, { method: 'PATCH', body: json(patch) }),
  deleteTask: (id: string) => request<{ ok: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),
  routine: () => request<{ routine: Block[]; days: string[] }>('/api/routine'),
  addBlock: (b: Omit<Block, 'id' | 'done'>) => request<Block>('/api/routine', { method: 'POST', body: json(b) }),
  patchBlock: (id: string, b: Partial<Block>) => request<Block>(`/api/routine/${id}`, { method: 'PATCH', body: json(b) }),
  deleteBlock: (id: string) => request(`/api/routine/${id}`, { method: 'DELETE' }),
  blockDone: (id: string, date: string, done: boolean) =>
    request(`/api/routine/${id}/done`, { method: 'POST', body: json({ date, done }) }),

  audit: (date?: string) => request<AuditDay>(`/api/audit${date ? `?date=${date}` : ''}`),
  submitAudit: (body: { date?: string; answers: { kind: string; id: string; status: AuditStatus }[]; learned: string; tomorrow_top: string; mood: number | null }) =>
    request<AuditSaved & { streak: number }>('/api/audit', { method: 'POST', body: json(body) }),
  audits: () => request<{ audits: AuditSaved[]; streak: number }>('/api/audits?limit=14'),

  learning: () => request<LearningState>('/api/learning'),
  suggestSteps: (body: { title: string; kind: CardKind; level?: string; notes?: string; steps?: string[] }) =>
    request<Suggestion>('/api/learning/suggest', { method: 'POST', body: json(body) }),
  addCard: (body: NewCard) => request<{ card: Card; roadmap_by: string | null; note?: string; schedule?: ScheduleResult }>('/api/learning', { method: 'POST', body: json(body) }),
  scheduleCard: (id: string, start?: string) => request<ScheduleResult>(`/api/learning/${id}/schedule`, { method: 'POST', body: json({ start: start ?? null }) }),
  patchCard: (id: string, patch: Partial<Card>) => request<Card>(`/api/learning/${id}`, { method: 'PATCH', body: json(patch) }),
  deleteCard: (id: string) => request(`/api/learning/${id}`, { method: 'DELETE' }),
  arrange: () => request<{ cards: Card[]; by: string }>('/api/learning/arrange', { method: 'POST' }),
  reorder: (ids: string[]) => request<{ cards: Card[] }>('/api/learning/reorder', { method: 'POST', body: json({ ids }) }),
  roadmap: (id: string, replace = false) => request<{ card: Card; by: string }>(`/api/learning/${id}/roadmap?replace=${replace}`, { method: 'POST' }),
  addStep: (id: string, title: string, minutes?: number) => request<Card>(`/api/learning/${id}/steps`, { method: 'POST', body: json({ title, minutes: minutes ?? null }) }),
  setStep: (id: string, sid: string, done: boolean) => request<Card>(`/api/learning/${id}/steps/${sid}`, { method: 'PATCH', body: json({ done }) }),
  patchStep: (id: string, sid: string, patch: Partial<{ title: string; minutes: number; day: string | null; done: boolean }>) =>
    request<Card>(`/api/learning/${id}/steps/${sid}`, { method: 'PATCH', body: json(patch) }),
  deleteStep: (id: string, sid: string) => request<Card>(`/api/learning/${id}/steps/${sid}`, { method: 'DELETE' }),

  profile: () => request<Profile>('/api/profile'),
  saveSettings: (name: string | null, settings: Partial<Settings>) =>
    request<Profile>('/api/profile', { method: 'PATCH', body: json({ name, settings }) }),
  deleteFact: (id: string) => request(`/api/profile/facts/${id}`, { method: 'DELETE' }),
};
