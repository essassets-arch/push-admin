export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly requestId?: string;

  constructor(statusCode: number, code: string, message: string, requestId?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.requestId = requestId;
  }
}

function readCookie(name: string): string {
  if (typeof document === 'undefined') return '';
  const pairs = document.cookie.split(';');
  for (const part of pairs) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return '';
}

let inflightRefresh: Promise<boolean> | null = null;

async function attemptSessionRefresh(): Promise<boolean> {
  if (!inflightRefresh) {
    inflightRefresh = (async () => {
      try {
        const res = await fetch('/api/v1/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        inflightRefresh = null;
      }
    })();
  }
  return inflightRefresh;
}

export interface ApiFetchOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  skipAuthRetry?: boolean;
}

export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.headers || {}),
  };

  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(method)) {
    const csrf = readCookie('ess_push_csrf');
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }

  const normalizedPath = path.startsWith('/api/v1')
    ? path
    : `/api/v1${path.startsWith('/') ? path : `/${path}`}`;

  const res = await fetch(normalizedPath, {
    method,
    credentials: 'include',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });

  if (
    res.status === 401 &&
    !options.skipAuthRetry &&
    !normalizedPath.startsWith('/api/v1/auth/login') &&
    !normalizedPath.startsWith('/api/v1/auth/refresh')
  ) {
    const refreshed = await attemptSessionRefresh();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, skipAuthRetry: true });
    }
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : await res.text().catch(() => null);

  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const message =
      typeof errObj.message === 'string' && errObj.message.trim()
        ? errObj.message
        : `Request could not be completed (${res.status}).`;
    const code = typeof errObj.code === 'string' ? errObj.code : 'REQUEST_FAILED';
    const requestId = typeof errObj.requestId === 'string' ? errObj.requestId : undefined;
    throw new ApiError(res.status, code, message, requestId);
  }

  return data as T;
}

export interface UploadedImageResponse {
  url: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  recommendSmaller: boolean;
}

export async function apiUploadNotificationImage(
  file: File,
  skipAuthRetry = false,
): Promise<UploadedImageResponse> {
  const headers: Record<string, string> = {
    'Content-Type': file.type || 'application/octet-stream',
  };
  const csrf = readCookie('ess_push_csrf');
  if (csrf) {
    headers['X-CSRF-Token'] = csrf;
  }

  const res = await fetch('/api/v1/media/notification-images', {
    method: 'POST',
    credentials: 'include',
    headers,
    body: file,
  });

  if (res.status === 401 && !skipAuthRetry) {
    const refreshed = await attemptSessionRefresh();
    if (refreshed) {
      return apiUploadNotificationImage(file, true);
    }
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : await res.text().catch(() => null);

  if (!res.ok) {
    const errObj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const message =
      typeof errObj.message === 'string' && errObj.message.trim()
        ? errObj.message
        : `Image upload failed (${res.status}).`;
    const code = typeof errObj.code === 'string' ? errObj.code : 'UPLOAD_FAILED';
    const requestId = typeof errObj.requestId === 'string' ? errObj.requestId : undefined;
    throw new ApiError(res.status, code, message, requestId);
  }

  return data as UploadedImageResponse;
}

export async function apiDownloadFile(
  path: string,
  fallbackFilename: string,
  skipAuthRetry = false,
): Promise<string> {
  const normalizedPath = path.startsWith('/api/v1')
    ? path
    : `/api/v1${path.startsWith('/') ? path : `/${path}`}`;

  const res = await fetch(normalizedPath, {
    method: 'GET',
    credentials: 'include',
  });

  if (res.status === 401 && !skipAuthRetry) {
    const refreshed = await attemptSessionRefresh();
    if (refreshed) {
      return apiDownloadFile(path, fallbackFilename, true);
    }
    if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/login')) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
    }
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new ApiError(res.status, 'EXPORT_FAILED', text || `Export failed (${res.status}).`);
  }

  const disposition = res.headers.get('content-disposition') || '';
  const match = disposition.match(/filename="?([^"]+)"?/i);
  const filename = match?.[1] || fallbackFilename;

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}
