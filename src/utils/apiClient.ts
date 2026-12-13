/**
 * Safe HTTP JSON client for Linguora AI.
 * Never blindly calls response.json(). Checks HTTP status and Content-Type,
 * handles HTML / plain-text error pages gracefully, and returns user-friendly errors.
 */

export class ApiClientError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 0, code = 'API_ERROR') {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export function parseSafeResponseBody<T>(
  rawText: string,
  contentType: string,
  status: number
): { ok: true; data: T } | { ok: false; error: ApiClientError } {
  const trimmed = rawText.trim();
  const looksJson =
    contentType.toLowerCase().includes('application/json') ||
    trimmed.startsWith('{') ||
    trimmed.startsWith('[');

  if (looksJson && trimmed.length > 0) {
    try {
      const parsed = JSON.parse(trimmed) as T & { error?: string; code?: string };
      if (status >= 200 && status < 300) {
        return { ok: true, data: parsed };
      }
      const rawErr = (parsed as { error?: unknown }).error;
      const extractedMsg =
        typeof rawErr === 'string' && rawErr.trim()
          ? rawErr.trim()
          : typeof rawErr === 'object' &&
              rawErr !== null &&
              'message' in rawErr &&
              typeof (rawErr as { message?: unknown }).message === 'string' &&
              (rawErr as { message: string }).message.trim()
            ? (rawErr as { message: string }).message.trim()
            : '';
      const msg = extractedMsg || friendlyStatusMessage(status);
      const extractedCode =
        typeof (parsed as { code?: unknown }).code === 'string'
          ? (parsed as { code: string }).code
          : typeof rawErr === 'object' &&
              rawErr !== null &&
              'code' in rawErr &&
              typeof (rawErr as { code?: unknown }).code === 'string'
            ? (rawErr as { code: string }).code
            : `HTTP_${status}`;
      return {
        ok: false,
        error: new ApiClientError(msg, status, extractedCode),
      };
    } catch {
      console.error('[SpeakUp API] Malformed JSON response', {
        status,
        contentType,
        snippet: trimmed.slice(0, 160),
      });
      return {
        ok: false,
        error: new ApiClientError(
          'The server sent an unreadable response. Please retry in a moment.',
          status,
          'INVALID_JSON'
        ),
      };
    }
  }

  // Non-JSON response (HTML error page, Vercel 404/502 plain text, proxy error, etc.)
  console.error('[SpeakUp API] Non-JSON server response', {
    status,
    contentType,
    snippet: trimmed.slice(0, 180),
  });

  if (status === 404) {
    return {
      ok: false,
      error: new ApiClientError(
        'The AI backend endpoint was not found on this server. Please check your deployment API routes.',
        404,
        'ENDPOINT_NOT_FOUND'
      ),
    };
  }
  if (status === 429) {
    return {
      ok: false,
      error: new ApiClientError(
        'Too many requests right now. Please wait a few seconds and try again.',
        429,
        'RATE_LIMITED'
      ),
    };
  }
  if (status >= 500) {
    return {
      ok: false,
      error: new ApiClientError(
        'The AI service is temporarily unavailable. Please try again in a few seconds.',
        status,
        'SERVER_UNAVAILABLE'
      ),
    };
  }
  if (status >= 200 && status < 300) {
    return {
      ok: false,
      error: new ApiClientError(
        'The server returned an unexpected page instead of AI data. Check that the backend API is running.',
        status,
        'UNEXPECTED_NON_JSON'
      ),
    };
  }

  return {
    ok: false,
    error: new ApiClientError(friendlyStatusMessage(status), status, `HTTP_${status}`),
  };
}

function friendlyStatusMessage(status: number): string {
  switch (status) {
    case 400:
      return 'Your request could not be processed. Please check your input and try again.';
    case 401:
    case 403:
      return 'AI service access was denied. Please check your server GEMINI_API_KEY configuration.';
    case 404:
      return 'The requested AI endpoint is not available on this host.';
    case 408:
      return 'The AI request timed out. Please try again.';
    case 413:
      return 'Your audio clip was too large. Try speaking a shorter sentence.';
    case 429:
      return 'You are speaking very fast! Please wait a few seconds before trying again.';
    default:
      return status >= 500
        ? 'The AI service encountered a temporary server error. Please try again.'
        : 'Could not reach Linguora AI. Check your internet connection and retry.';
  }
}

export type SafeFetchOptions = Omit<RequestInit, 'body'> & {
  body?: BodyInit | Record<string, unknown> | null;
  timeoutMs?: number;
};

export async function safeApiFetch<T>(
  url: string,
  options: SafeFetchOptions = {}
): Promise<T> {
  const { timeoutMs = 35000, body, headers, ...fetchOptions } = options;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const isPlainJsonObject =
    body !== null &&
    body !== undefined &&
    typeof body === 'object' &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof ArrayBuffer) &&
    !(body instanceof URLSearchParams) &&
    !ArrayBuffer.isView(body);

  const serializedBody: BodyInit | null | undefined = isPlainJsonObject
    ? JSON.stringify(body)
    : (body as BodyInit | null | undefined);

  const mergedHeaders: HeadersInit = {
    Accept: 'application/json',
    ...(isPlainJsonObject ? { 'Content-Type': 'application/json' } : {}),
    ...(headers || {}),
  };

  try {
    const res = await fetch(url, {
      ...fetchOptions,
      body: serializedBody,
      signal: controller.signal,
      headers: mergedHeaders,
    });

    const contentType = res.headers.get('content-type') || '';
    const rawText = await res.text();
    const parsed = parseSafeResponseBody<T>(rawText, contentType, res.status);
    if (!parsed.ok) {
      throw parsed.error;
    }
    return parsed.data;
  } catch (err) {
    if (err instanceof ApiClientError) {
      throw err;
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiClientError(
        'The AI took too long to respond. Please check your connection and try again.',
        408,
        'TIMEOUT'
      );
    }
    console.error('[SpeakUp API] Network failure', url, err);
    throw new ApiClientError(
      'Unable to connect to the Linguora AI server. Please check your internet connection.',
      0,
      'NETWORK_ERROR'
    );
  } finally {
    window.clearTimeout(timer);
  }
}
