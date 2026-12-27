export interface Me {
  id: number;
  username: string;
  displayName: string | null;
  role: 'admin' | 'manager' | 'viewer';
  mustSetupMfa?: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const headers: Record<string, string> = { 'X-Managarr': '1' };
  if (init.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch('/api/v1' + path, {
    method: init.method ?? 'GET',
    credentials: 'same-origin',
    headers,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (res.status === 401) window.dispatchEvent(new Event('managarr:unauth'));
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || 'HTTP ' + res.status);
  // Nach Änderungen (z. B. Genehmigen) die Zähler der Navigation sofort neu holen
  if (init.method && init.method !== 'GET') window.dispatchEvent(new Event('managarr:changed'));
  return data as T;
}
