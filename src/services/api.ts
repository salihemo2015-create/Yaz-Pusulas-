let inMemoryToken: string | null = null;
let refreshPromise: Promise<boolean> | null = null;

export function setInMemoryAuthToken(token: string | null) {
  inMemoryToken = token;
}

export class ApiError extends Error {
  status: number;
  data: unknown;

  constructor(message: string, status: number, data?: unknown) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

async function tryRefreshSession(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const resp = await fetch('/api/auth/refresh', {
        method: 'POST',
        headers: { 'X-Requested-With': 'Yazipusulasi-Client' },
        credentials: 'include',
      });
      if (!resp.ok) {
        inMemoryToken = null;
        return false;
      }
      const data = (await resp.json()) as { token?: string };
      if (data.token) {
        inMemoryToken = data.token;
      }
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest<T>(url: string, options: RequestInit = {}, _retried = false): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set('X-Requested-With', 'Yazipusulasi-Client');

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
    });
  } catch {
    throw new ApiError('Sunucuya bağlanılamadı. İnternet bağlantınızı kontrol edin; yerel taslağınız korunuyor.', 0);
  }

  if (
    response.status === 401 &&
    !_retried &&
    !url.startsWith('/api/auth/login') &&
    !url.startsWith('/api/auth/register') &&
    !url.startsWith('/api/auth/refresh') &&
    !url.startsWith('/api/auth/bootstrap-teacher')
  ) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiRequest<T>(url, options, true);
    }
  }

  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    const json = (await response.json()) as { error?: string } & T;
    if (!response.ok) {
      throw new ApiError(json.error || `İstek başarısız oldu (${response.status}).`, response.status, json);
    }
    return json;
  }

  if (!response.ok) {
    throw new ApiError(`Sunucu hatası (${response.status}).`, response.status);
  }

  return undefined as T;
}
