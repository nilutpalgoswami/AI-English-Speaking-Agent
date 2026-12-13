import {
  GenerateContentParameters,
  GenerateContentResponse,
  GoogleGenAI,
  ThinkingLevel,
} from '@google/genai';

export const GEMINI_MODELS = {
  text: 'gemini-4-hydrogen',
  textFallback: 'gemini-3.5-flash-lite',
  live: 'gemini-4-live',
  transcribe: 'gemini-3.5-transcribe',
  tts: 'gemini-3.8-flash-lite-tts',
} as const;

export interface ClassifiedApiError {
  status: number;
  code: string;
  message: string;
}

export class GeminiServiceError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 502, code = 'AI_REQUEST_FAILED') {
    super(message);
    this.name = 'GeminiServiceError';
    this.status = status;
    this.code = code;
  }
}

// Lazily resolve and cache Gemini SDK clients so environment variables injected at
// runtime (Node, Cloud Run, or Vercel Serverless) are always read cleanly.
let cachedKey = '';
let cachedAi: GoogleGenAI | null = null;
let cachedLiveAi: GoogleGenAI | null = null;
let cachedTtsAi: GoogleGenAI | null = null;

// Remember when the primary free-tier text model hits a daily quota (429 RESOURCE_EXHAUSTED)
// so follow-up requests route straight to gemini-3.5-flash-lite without failing first.
let primaryQuotaCooldownUntil = 0;

export function getServerApiKey(): string {
  const raw = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  const unquoted = raw.replace(/^["']|["']$/g, '').trim();
  if (
    !unquoted ||
    unquoted === 'MY_GEMINI_API_KEY' ||
    unquoted === 'YOUR_GEMINI_API_KEY' ||
    unquoted.length <= 10
  ) {
    return '';
  }
  return unquoted;
}

export function hasValidApiKey(): boolean {
  return getServerApiKey().length > 10;
}

export function getMissingApiKeyMessage(runtime: 'node' | 'vercel'): string {
  return runtime === 'vercel'
    ? 'Administrator setup required: GEMINI_API_KEY is not configured in Vercel Environment Variables. Add GEMINI_API_KEY under Project Settings -> Environment Variables (Production & Preview) and redeploy.'
    : 'Administrator setup required: GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY to your server environment and restart.';
}

function ensureClients(): { ai: GoogleGenAI; liveAi: GoogleGenAI; ttsAi: GoogleGenAI } {
  const key = getServerApiKey();
  if (!key) {
    throw new GeminiServiceError('MISSING_API_KEY', 503, 'MISSING_API_KEY');
  }

  if (!cachedAi || !cachedLiveAi || !cachedTtsAi || cachedKey !== key) {
    cachedKey = key;
    primaryQuotaCooldownUntil = 0;
    const headers = { 'User-Agent': 'aistudio-build' };

    cachedAi = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers },
    });
    cachedLiveAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers },
    });
    cachedTtsAi = new GoogleGenAI({
      apiKey: key,
      apiVersion: 'v1beta',
      httpOptions: { headers },
    });
  }

  return { ai: cachedAi, liveAi: cachedLiveAi, ttsAi: cachedTtsAi };
}

export function getAi(): GoogleGenAI {
  return ensureClients().ai;
}

export function getLiveAi(): GoogleGenAI {
  return ensureClients().liveAi;
}

export function getTtsAi(): GoogleGenAI {
  return ensureClients().ttsAi;
}

function isQuotaOrAvailabilityError(err: unknown): { retryable: boolean; isDailyQuota: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  const isQuota =
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    lower.includes('quota') ||
    lower.includes('rate limit');
  const isDailyQuota =
    isQuota && (lower.includes('per day') || lower.includes('perday') || lower.includes('free_tier'));
  const isUnavailable =
    raw.includes('503') ||
    raw.includes('UNAVAILABLE') ||
    raw.includes('404') ||
    raw.includes('NOT_FOUND');

  return { retryable: isQuota || isUnavailable, isDailyQuota };
}

function adaptConfigForLiteModel(
  config: GenerateContentParameters['config']
): GenerateContentParameters['config'] {
  if (!config) return config;
  const next = { ...config };
  // gemini-3.5-flash-lite defaults to ThinkingLevel.MINIMAL; remove ThinkingLevel.LOW/XHIGH if set
  if (next.thinkingConfig) {
    next.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return next;
}

function adaptConfigForPrimaryModel(
  config: GenerateContentParameters['config']
): GenerateContentParameters['config'] {
  if (!config) return config;
  const next = { ...config };
  // gemini-4-hydrogen does not support ThinkingLevel.MINIMAL; promote to LOW
  if (next.thinkingConfig?.thinkingLevel === ThinkingLevel.MINIMAL) {
    next.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }
  return next;
}

let liteQuotaCooldownUntil = 0;

/**
 * Low-latency text/multimodal call optimized for real-time voice turns:
 * uses gemini-3.5-flash-lite (ThinkingLevel.MINIMAL, ~1-1.5s) first,
 * failing over cleanly to gemini-4-hydrogen (ThinkingLevel.LOW) if needed.
 * Never fabricates fake data; propagates real errors cleanly if both models fail.
 */
export async function generateFastTextContent(
  params: Omit<GenerateContentParameters, 'model'>
): Promise<GenerateContentResponse> {
  const ai = getAi();
  const now = Date.now();
  const skipLite = now < liteQuotaCooldownUntil;

  if (!skipLite) {
    try {
      return await ai.models.generateContent({
        ...params,
        model: GEMINI_MODELS.textFallback,
        config: adaptConfigForLiteModel(params.config),
      });
    } catch (liteErr) {
      const { retryable, isDailyQuota } = isQuotaOrAvailabilityError(liteErr);
      if (!retryable) {
        throw liteErr;
      }
      liteQuotaCooldownUntil = Date.now() + (isDailyQuota ? 15 * 60_000 : 30_000);
      console.warn(
        `[SpeakUp Gemini] ${GEMINI_MODELS.textFallback} quota/availability limit reached — failing over to ${GEMINI_MODELS.text}.`
      );
    }
  }

  return await ai.models.generateContent({
    ...params,
    model: GEMINI_MODELS.text,
    config: adaptConfigForPrimaryModel(params.config),
  });
}

/**
 * Streaming low-latency text/multimodal call for sentence-by-sentence conversational voice:
 * streams tokens from gemini-3.5-flash-lite (ThinkingLevel.MINIMAL) with automatic failover
 * to gemini-4-hydrogen (ThinkingLevel.LOW) if quota/availability limits are hit.
 */
export async function generateFastTextStream(
  params: Omit<GenerateContentParameters, 'model'>
): Promise<AsyncGenerator<GenerateContentResponse>> {
  const ai = getAi();
  const now = Date.now();
  const skipLite = now < liteQuotaCooldownUntil;

  if (!skipLite) {
    try {
      return await ai.models.generateContentStream({
        ...params,
        model: GEMINI_MODELS.textFallback,
        config: adaptConfigForLiteModel(params.config),
      });
    } catch (liteErr) {
      const { retryable, isDailyQuota } = isQuotaOrAvailabilityError(liteErr);
      if (!retryable) {
        throw liteErr;
      }
      liteQuotaCooldownUntil = Date.now() + (isDailyQuota ? 15 * 60_000 : 30_000);
      console.warn(
        `[Linguora Gemini Stream] ${GEMINI_MODELS.textFallback} quota/availability limit reached — failing over to ${GEMINI_MODELS.text}.`
      );
    }
  }

  return await ai.models.generateContentStream({
    ...params,
    model: GEMINI_MODELS.text,
    config: adaptConfigForPrimaryModel(params.config),
  });
}

/**
 * Calls Gemini text/multimodal generateContent with automatic quota failover:
 * gemini-4-hydrogen -> gemini-3.5-flash-lite.
 * Never fabricates fake data; propagates real errors cleanly if both models fail.
 */
export async function generateTextContent(
  params: Omit<GenerateContentParameters, 'model'>
): Promise<GenerateContentResponse> {
  const ai = getAi();
  const now = Date.now();
  const skipPrimary = now < primaryQuotaCooldownUntil;

  if (!skipPrimary) {
    try {
      return await ai.models.generateContent({
        ...params,
        model: GEMINI_MODELS.text,
        config: adaptConfigForPrimaryModel(params.config),
      });
    } catch (primaryErr) {
      const { retryable, isDailyQuota } = isQuotaOrAvailabilityError(primaryErr);
      if (!retryable) {
        throw primaryErr;
      }
      // Cool down primary for 15 minutes on daily quota exhaustion, or 30 seconds on brief bursts
      primaryQuotaCooldownUntil = Date.now() + (isDailyQuota ? 15 * 60_000 : 30_000);
      console.warn(
        `[SpeakUp Gemini] ${GEMINI_MODELS.text} quota/availability limit reached — switching to ${GEMINI_MODELS.textFallback}.`
      );
    }
  }

  return await ai.models.generateContent({
    ...params,
    model: GEMINI_MODELS.textFallback,
    config: adaptConfigForLiteModel(params.config),
  });
}

/**
 * Strictly parses a JSON payload returned by Gemini.
 * Throws a GeminiServiceError instead of silently returning fake data.
 */
export function parseStrictModelJson<T>(rawText: string | undefined, contextLabel: string): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    throw new GeminiServiceError(
      `The AI returned an empty response for ${contextLabel}. Please tap Retry.`,
      502,
      'INVALID_AI_RESPONSE'
    );
  }

  try {
    return JSON.parse(cleaned) as T;
  } catch (err) {
    console.error(`[SpeakUp Gemini JSON Parse Error: ${contextLabel}]`, err, cleaned.slice(0, 200));
    throw new GeminiServiceError(
      `The AI returned an unreadable response for ${contextLabel}. Please tap Retry.`,
      502,
      'INVALID_AI_RESPONSE'
    );
  }
}

/**
 * Parses model JSON with fallback only for non-critical conversational enrichment fields.
 */
export function parseSafeModelJson<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch (err) {
    console.error('[SpeakUp JSON Parse Fallback]', err, cleaned.slice(0, 200));
    return fallback;
  }
}

/**
 * Classifies Gemini SDK, network, quota, auth, and model errors into clean HTTP JSON responses.
 */
export function classifyGeminiError(
  err: unknown,
  fallbackMessage: string,
  runtime: 'node' | 'vercel' = 'node'
): ClassifiedApiError {
  if (err instanceof GeminiServiceError) {
    if (err.code === 'MISSING_API_KEY') {
      return {
        status: 503,
        code: 'MISSING_API_KEY',
        message: getMissingApiKeyMessage(runtime),
      };
    }
    return {
      status: err.status,
      code: err.code,
      message: err.message,
    };
  }

  const raw = err instanceof Error ? err.message : String(err);

  if (raw.includes('MISSING_API_KEY')) {
    return {
      status: 503,
      code: 'MISSING_API_KEY',
      message: getMissingApiKeyMessage(runtime),
    };
  }

  if (
    raw.includes('429') ||
    raw.includes('RESOURCE_EXHAUSTED') ||
    raw.toLowerCase().includes('quota') ||
    raw.toLowerCase().includes('rate limit')
  ) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      message:
        'Your Gemini API quota limit was reached for today. Wait a moment and retry, or switch to a billing-enabled API key in Settings > Secrets.',
    };
  }

  if (
    raw.includes('401') ||
    raw.includes('403') ||
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.toLowerCase().includes('api key not valid')
  ) {
    return {
      status: 403,
      code: 'API_KEY_INVALID',
      message:
        'The server GEMINI_API_KEY was rejected by Google AI. Please verify the key in Settings > Secrets or your environment settings.',
    };
  }

  if (
    raw.includes('404') ||
    raw.includes('NOT_FOUND') ||
    raw.toLowerCase().includes('model is not found') ||
    raw.toLowerCase().includes('not supported for generatecontent')
  ) {
    return {
      status: 503,
      code: 'MODEL_UNAVAILABLE',
      message:
        'The requested AI model is temporarily unavailable. Please try again in a moment.',
    };
  }

  if (
    raw.includes('ENOTFOUND') ||
    raw.includes('ECONNREFUSED') ||
    raw.includes('ETIMEDOUT') ||
    raw.includes('fetch failed') ||
    raw.toLowerCase().includes('network')
  ) {
    return {
      status: 502,
      code: 'UPSTREAM_NETWORK_ERROR',
      message:
        'Could not reach the Gemini AI service right now. Check your connection and retry.',
    };
  }

  return {
    status: 500,
    code: 'AI_REQUEST_FAILED',
    message: fallbackMessage,
  };
}
