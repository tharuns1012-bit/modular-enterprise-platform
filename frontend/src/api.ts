export type Role = 'SUPER_ADMIN' | 'ENTERPRISE' | 'SELLER' | 'BUYER';

export interface User {
  id: string;
  name: string;
  email: string;
  role: Role;
  enterpriseId: string | null;
  enterpriseName: string | null;
}

/**
 * The access token lives in memory only (never localStorage, so injected scripts can't lift it from storage).
 * A reload gets a fresh one from the httpOnly refresh cookie via refreshSession().
 */
let accessToken: string | null = null;
export const setToken = (t: string | null) => { accessToken = t; };

let onExpired = () => {};
/** AuthProvider registers what to do when the session can't be renewed (show the login page). */
export const onSessionExpired = (fn: () => void) => { onExpired = fn; };

let refreshing: Promise<User | null> | null = null;
/** Renew the access token from the refresh cookie. Parallel callers share one request. */
export function refreshSession(): Promise<User | null> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    .then(async (r) => {
      if (!r.ok) return null;
      const d = await r.json();
      accessToken = d.accessToken;
      return d.user as User;
    })
    .catch(() => null)
    .finally(() => { refreshing = null; });
  return refreshing;
}

/**
 * Small fetch wrapper: adds the JWT, parses JSON, turns API errors into readable messages.
 * On 401 it silently refreshes once and retries; if that fails the user is sent to login.
 */
export async function api<T = any>(path: string, options: { method?: string; body?: unknown } = {}, retried = false): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: options.method ?? 'GET',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(accessToken && { Authorization: `Bearer ${accessToken}` }) },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  if (res.status === 401 && !path.startsWith('/auth/') && !retried) {
    if (await refreshSession()) return api<T>(path, options, true);
    accessToken = null;
    onExpired();
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    const msg = data?.message;
    throw new ApiError(Array.isArray(msg) ? msg.join(', ') : msg ?? `Request failed (${res.status})`, res.status, retryAfter(res));
  }
  return data as T;
}

/** Error with the HTTP status, plus seconds to wait when rate limited (429). */
export class ApiError extends Error {
  status: number;
  retryAfter: number;
  constructor(message: string, status: number, retryAfter = 0) {
    super(message);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

/** The API sends Retry-After or Retry-After-<limit-name> (seconds) on 429; take the longest. */
function retryAfter(res: Response) {
  let secs = 0;
  res.headers.forEach((value, name) => {
    if (name.startsWith('retry-after')) secs = Math.max(secs, Number(value) || 0);
  });
  return secs;
}

/** Build a query string, skipping empty values. */
export const qs = (params: Record<string, string | undefined>) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  return s ? `?${s}` : '';
};

/**
 * Subscribe to a Server-Sent Events endpoint with the normal Bearer token.
 * (The browser's EventSource can't send headers, and a token in the URL would leak into logs.)
 * Reconnects with back-off, renews an expired token, and stops when `signal` aborts.
 */
export async function subscribe(path: string, onEvent: (type: string, data: any) => void, signal: AbortSignal) {
  let backoff = 1000;
  while (!signal.aborted) {
    try {
      const res = await fetch(`/api${path}`, { headers: { Accept: 'text/event-stream', ...(accessToken && { Authorization: `Bearer ${accessToken}` }) }, signal });
      if (res.status === 401) {
        if (await refreshSession()) continue; // token renewed: reconnect straight away
        onExpired();
        return;
      }
      if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
      backoff = 1000;
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        // Events are separated by a blank line; each has "event:" and "data:" lines.
        let cut: number;
        while ((cut = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          let type = 'message';
          let data = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) type = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
          }
          if (type === 'end') return; // server closed it: session logged out
          try { onEvent(type, data ? JSON.parse(data) : null); } catch { /* ignore a bad frame */ }
        }
      }
    } catch {
      if (signal.aborted) return;
    }
    // Dropped (server restart, network blip): wait, then reconnect. Max 30s between tries.
    await new Promise((r) => setTimeout(r, backoff));
    backoff = Math.min(backoff * 2, 30_000);
  }
}
