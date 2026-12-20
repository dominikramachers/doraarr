export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export interface RequestOpts {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
}

/** In Fehlermeldungen kommt nie die Query vor (SABnzbd gibt den Schlüssel dort mit). */
function safeUrl(u: URL): string {
  return u.origin + u.pathname;
}

export async function requestJson(url: string, opts: RequestOpts = {}): Promise<{ data: any; ms: number; status: number }> {
  const u = new URL(url);
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(u, {
      method: opts.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...opts.headers,
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 15000),
    });
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    const reason = err.name === 'TimeoutError' ? 'Zeitüberschreitung' : (err.cause?.code ?? err.message);
    throw new HttpError(0, `${safeUrl(u)}: ${reason}`);
  }
  const ms = Date.now() - started;
  const text = await res.text();
  if (!res.ok) {
    let detail = '';
    try {
      const j = JSON.parse(text) as { message?: string; error?: string };
      detail = String(j.message ?? j.error ?? '').slice(0, 200);
    } catch {
      /* kein JSON */
    }
    throw new HttpError(res.status, `${safeUrl(u)}: HTTP ${res.status}${detail ? ' ' + detail : ''}`);
  }
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }
  return { data, ms, status: res.status };
}
