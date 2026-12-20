export interface Me {
  id: number;
  username: string;
  displayName: string | null;
  role: 'admin' | 'manager' | 'viewer';
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch('/api/v1' + path, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Doraarr': '1' },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.status === 401) window.dispatchEvent(new Event('doraarr:unauth'));
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || 'HTTP ' + res.status);
  return data as T;
}
