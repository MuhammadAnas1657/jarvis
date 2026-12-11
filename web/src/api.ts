// Tiny API client. Server URL + token live on the device (set on first launch).

const KEY_SERVER = 'jarvis.server';
const KEY_TOKEN = 'jarvis.token';

export const conn = {
  get server() {
    return (localStorage.getItem(KEY_SERVER) ?? '').replace(/\/+$/, '');
  },
  get token() {
    return localStorage.getItem(KEY_TOKEN) ?? '';
  },
  save(server: string, token: string) {
    localStorage.setItem(KEY_SERVER, server.trim().replace(/\/+$/, ''));
    localStorage.setItem(KEY_TOKEN, token.trim());
  },
  clear() {
    localStorage.removeItem(KEY_TOKEN);
  },
  get ready() {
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

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${conn.token}`);
  if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  let res: Response;
  try {
    res = await fetch(`${conn.server}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, 'Server tak nahi pohanch saka. Internet check karein.');
  }
  if (!res.ok) {
    let msg = `Error ${res.status}`;
    try {
      const j = await res.json();
      msg = typeof j.detail === 'string' ? j.detail : msg;
    } catch { /* not json */ }
    throw new ApiError(res.status, msg);
  }
  return res.json() as Promise<T>;
}

const json = (body: unknown) => JSON.stringify(body);

// ---------- types
export type Block = { id: string; day: string; title: string; start: string; end: string; category: string; done?: boolean };
export type Task = { id: string; title: string; due: string | null; duration_minutes: number; priority: 'normal' | 'high'; notes: string; status: 'planned' | 'done' | 'cancelled' };
export type Slot = { start: string; end: string; minutes: number };
export type Proposal = { id: string; kind: string; summary: string; args: Record<string, unknown>; status: string };
export type Day = {
  date: string; weekday: string; now: string; blocks: Block[]; tasks: Task[]; done_tasks: Task[];
  free_slots: Slot[]; proposals: Proposal[]; inbox: Task[]; overdue: Task[];
};
export type Nudge = { id: number; key: string; kind: string; title: string; body: string; at: string };
export type AgentReply = {
  reply: string; proposals: Proposal[]; transcript?: string; offline?: boolean;
  actions?: { tool: string; result: unknown }[];
};
export type Fact = { id: string; text: string; at: string };
export type Profile = {
  id: string; name: string; settings: Settings; facts: Fact[];
  journal: { id: string; date: string; text: string }[]; week: { done: number; total: number; percent: number };
};
export type Settings = {
  morning_plan: string; block_lead_minutes: number; task_lead_minutes: number; midday_checkin: string;
  nightly_review: string; weekly_review_day: string; weekly_review_time: string; nudges_enabled: boolean;
};
export type Message = { id: string; role: 'user' | 'assistant'; content: string; at: string };

// ---------- endpoints
export const api = {
  health: (server: string) => fetch(`${server.replace(/\/+$/, '')}/api/health`).then((r) => r.json()),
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
  clearMessages: () => request('/api/messages', { method: 'DELETE' }),
  confirm: (id: string) => request(`/api/proposals/${id}/confirm`, { method: 'POST' }),
  reject: (id: string) => request(`/api/proposals/${id}/reject`, { method: 'POST' }),
  addTask: (title: string, when: string) => request<Task>('/api/tasks', { method: 'POST', body: json({ title, when: when || null }) }),
  patchTask: (id: string, patch: Partial<{ status: string; when: string; title: string }>) =>
    request<Task>(`/api/tasks/${id}`, { method: 'PATCH', body: json(patch) }),
  routine: () => request<{ routine: Block[]; days: string[] }>('/api/routine'),
  addBlock: (b: Omit<Block, 'id' | 'done'>) => request<Block>('/api/routine', { method: 'POST', body: json(b) }),
  patchBlock: (id: string, b: Partial<Block>) => request<Block>(`/api/routine/${id}`, { method: 'PATCH', body: json(b) }),
  deleteBlock: (id: string) => request(`/api/routine/${id}`, { method: 'DELETE' }),
  blockDone: (id: string, date: string, done: boolean) =>
    request(`/api/routine/${id}/done`, { method: 'POST', body: json({ date, done }) }),
  profile: () => request<Profile>('/api/profile'),
  saveSettings: (name: string | null, settings: Partial<Settings>) =>
    request<Profile>('/api/profile', { method: 'PATCH', body: json({ name, settings }) }),
  deleteFact: (id: string) => request(`/api/profile/facts/${id}`, { method: 'DELETE' }),
};
