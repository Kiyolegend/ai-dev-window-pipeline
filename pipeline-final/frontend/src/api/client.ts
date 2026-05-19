const BASE = '/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    ...init,
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json();
}

export const api = {
  getRuns: () => request<Run[]>('/runs'),
  createRun: (data: { name: string; description: string }) =>
    request<Run>('/runs', { method: 'POST', body: JSON.stringify(data) }),
  getRun: (id: number) => request<RunDetail>(`/runs/${id}`),
  deleteRun: (id: number) => request<void>(`/runs/${id}`, { method: 'DELETE' }),
  getRunFiles: (id: number) => request<StageFile[]>(`/runs/${id}/files`),
  getMemory: (runId: number) => request<MemoryEntry[]>(`/runs/${runId}/memory`),
  searchMemory: (runId: number, q: string) =>
    request<MemoryEntry[]>(`/runs/${runId}/memory/search?q=${encodeURIComponent(q)}`),
  getAnalytics: (runId: number) => request<Analytics>(`/runs/${runId}/analytics`),
  getSettings: () => request<Record<string, string>>('/settings'),
  saveSettings: (data: Record<string, string | number>) =>
    request<void>('/settings', { method: 'PUT', body: JSON.stringify(data) }),
  getChat: (runId?: number) =>
    request<ChatMessage[]>(`/chat${runId ? `?runId=${runId}` : ''}`),
  clearChat: (runId?: number) =>
    request<void>(`/chat${runId ? `?runId=${runId}` : ''}`, { method: 'DELETE' }),
};

export interface Run {
  id: number; name: string; description: string; status: string; createdAt: string;
}
export interface Stage {
  id: number; runId: number; name: string; status: string; output: string | null;
  tokenCount: number; contextSources: string[] | null;
  retrievalStats: { retrieved: number; semantic: number; recency: number; stagePriority: number } | null;
  startedAt: string | null; completedAt: string | null;
}
export interface RunDetail extends Run { stages: Stage[]; }
export interface StageFile {
  id: number; stageId: number; runId: number; filePath: string; content: string; language: string | null;
}
export interface MemoryEntry {
  id: number; artifactType: string; stageName: string | null; filePath: string | null;
  content: string; score?: number; tokenCount: number; createdAt: string;
}
export interface Analytics {
  stages: Array<{
    stageName: string; retrievedCount: number; promptTokens: number;
    truncationSaved: number; retrievalMs: number; hitRate: number;
  }>;
  totals: { totalRetrieved: number; totalTokens: number; totalSaved: number; totalMs: number };
}
export interface ChatMessage { id: number; role: string; content: string; createdAt: string; }
