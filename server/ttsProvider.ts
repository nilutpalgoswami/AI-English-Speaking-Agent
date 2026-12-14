import { GEMINI_MODELS, getTtsAi, hasValidApiKey } from './geminiService.js';

export type TtsProviderId = 'gemini' | 'elevenlabs';

export interface TtsStreamChunk {
  data: string;
  sampleRate: number;
  provider: string;
}

export interface TtsStreamParams {
  text: string;
  voiceName: string;
  level: string;
  speechSpeed: number;
  language: 'english' | 'assamese';
  requestedProvider?: TtsProviderId;
  signal?: AbortSignal;
}

// Strict allowlist for ElevenLabs voice IDs (alphanumeric, 10-40 chars) — prevents path traversal/injection
const ELEVENLABS_VOICE_ID_REGEX = /^[A-Za-z0-9]{10,40}$/;
// Default ElevenLabs natural conversational voice ("Rachel")
const DEFAULT_ELEVENLABS_VOICE_ID = '21m00Tcm4TlvDq8ikWAM';
const DEFAULT_ELEVENLABS_MODEL_ID = 'eleven_flash_v2_5';
const ALLOWED_ELEVENLABS_MODELS = new Set([
  'eleven_flash_v2_5',
  'eleven_turbo_v2_5',
  'eleven_multilingual_v2',
]);

function getElevenLabsApiKey(): string {
  const raw = (process.env.ELEVENLABS_API_KEY || '').trim().replace(/^["']|["']$/g, '').trim();
  if (
    !raw ||
    raw === 'MY_ELEVENLABS_API_KEY' ||
    raw === 'YOUR_ELEVENLABS_API_KEY' ||
    raw.length < 12
  ) {
    return '';
  }
  return raw;
}

function getElevenLabsVoiceId(): string {
  const candidate = (process.env.ELEVENLABS_VOICE_ID || '').trim().replace(/^["']|["']$/g, '');
  return ELEVENLABS_VOICE_ID_REGEX.test(candidate) ? candidate : DEFAULT_ELEVENLABS_VOICE_ID;
}

function getElevenLabsModelId(): string {
  const candidate = (process.env.ELEVENLABS_MODEL_ID || '').trim().replace(/^["']|["']$/g, '');
  return ALLOWED_ELEVENLABS_MODELS.has(candidate) ? candidate : DEFAULT_ELEVENLABS_MODEL_ID;
}

export function hasElevenLabsKey(): boolean {
  return getElevenLabsApiKey().length >= 12;
}

export function getTtsProviderCapabilities(): {
  gemini: boolean;
  elevenlabs: boolean;
  defaultProvider: TtsProviderId;
} {
  const gemini = hasValidApiKey();
  const elevenlabs = hasElevenLabsKey();
  return {
    gemini,
    elevenlabs,
    defaultProvider: elevenlabs ? 'elevenlabs' : 'gemini',
  };
}

/**
 * Natural human cadence prompt for Gemini TTS.
 * Crucially separates language simplicity from speaking speed so 1.0x always sounds
 * natural, lively, and human rather than dragged or robotic.
 */
export function buildGeminiTtsStyle(params: {
  language: 'english' | 'assamese';
  level: string;
  speechSpeed: number;
}): string {
  if (params.language === 'assamese') {
    return 'Warm, friendly Assamese friend and English coach speaking natural Assamese clearly at an everyday conversational pace';
  }
  if (params.speechSpeed <= 0.88) {
    return 'Warm, clear, relaxed English speaking partner articulating every word cleanly with natural human rhythm';
  }
  if (params.speechSpeed >= 1.15 || params.level === 'level5') {
    return 'Warm, energetic, fluent English speaking partner with lively natural phrasing and crisp conversational pace';
  }
  return 'Warm, friendly, natural real-life English speaking partner with expressive human intonation and natural everyday conversational rhythm';
}

async function* streamElevenLabsPcm24k(
  text: string,
  externalSignal?: AbortSignal,
  speechSpeed = 1
): AsyncGenerator<TtsStreamChunk> {
  const apiKey = getElevenLabsApiKey();
  if (!apiKey) {
    throw new Error('ELEVENLABS_NOT_CONFIGURED');
  }

  const voiceId = getElevenLabsVoiceId();
  const modelId = getElevenLabsModelId();
  // Hardcoded trusted ElevenLabs API host — never dynamic from user input
  const endpoint = `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream?output_format=pcm_24000&optimize_streaming_latency=3`;

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), 30_000);
  const onExternalAbort = () => timeoutController.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/octet-stream',
      },
      body: JSON.stringify({
        text,
        model_id: modelId,
        voice_settings: {
          stability: 0.42,
          similarity_boost: 0.78,
          speed: Math.min(1.2, Math.max(0.85, speechSpeed)),
          style: 0.1,
          use_speaker_boost: false,
        },
      }),
      signal: timeoutController.signal,
    });

    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => '');
      throw new Error(`ElevenLabs HTTP ${response.status}: ${detail.slice(0, 160)}`);
    }

    const reader = response.body.getReader();
    let pendingOddByte: Uint8Array | null = null;
    // Target ~120ms PCM chunks at 24kHz 16-bit mono (~5760 bytes) for rapid audible start
    const TARGET_CHUNK_BYTES = 5760;
    let accumulator = Buffer.alloc(0);

    try {
      while (true) {
        if (timeoutController.signal.aborted) break;
        const { value, done } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        let rawChunk: Buffer;
        if (pendingOddByte) {
          rawChunk = Buffer.concat([Buffer.from(pendingOddByte), Buffer.from(value)]);
          pendingOddByte = null;
        } else {
          rawChunk = Buffer.from(value);
        }

        // Preserve 16-bit PCM sample alignment across arbitrary network chunk boundaries
        if (rawChunk.byteLength % 2 === 1) {
          pendingOddByte = rawChunk.subarray(rawChunk.byteLength - 1);
          rawChunk = rawChunk.subarray(0, rawChunk.byteLength - 1);
        }

        if (rawChunk.byteLength === 0) continue;
        accumulator = Buffer.concat([accumulator, rawChunk]);

        while (accumulator.byteLength >= TARGET_CHUNK_BYTES) {
          const slice = accumulator.subarray(0, TARGET_CHUNK_BYTES);
          accumulator = accumulator.subarray(TARGET_CHUNK_BYTES);
          yield {
            data: slice.toString('base64'),
            sampleRate: 24000,
            provider: `elevenlabs:${modelId}`,
          };
        }
      }

      if (accumulator.byteLength >= 2) {
        const evenLen = accumulator.byteLength - (accumulator.byteLength % 2);
        yield {
          data: accumulator.subarray(0, evenLen).toString('base64'),
          sampleRate: 24000,
          provider: `elevenlabs:${modelId}`,
        };
      }
    } finally {
      reader.releaseLock();
    }
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function* streamGeminiPcm24k(params: TtsStreamParams): AsyncGenerator<TtsStreamChunk> {
  const style = buildGeminiTtsStyle({
    language: params.language,
    level: params.level,
    speechSpeed: params.speechSpeed,
  });

  const stream = await getTtsAi().models.generateContentStream({
    model: GEMINI_MODELS.tts,
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: params.text,
            speechMetadata: { style },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: params.voiceName },
        },
      },
    },
  });

  for await (const chunk of stream) {
    if (params.signal?.aborted) break;
    const parts = chunk.candidates?.[0]?.content?.parts ?? [];
    for (const part of parts) {
      const data = part.inlineData?.data;
      if (!data) continue;
      yield {
        data,
        sampleRate: 24000,
        provider: GEMINI_MODELS.tts,
      };
    }
  }
}

/**
 * Modular streaming PCM (24kHz, 16-bit LE) TTS router.
 * - Uses ElevenLabs Flash v2.5 when explicitly selected AND configured on the server
 *   (with seamless automatic failover to Gemini Streaming TTS if ElevenLabs fails).
 * - Defaults to Gemini Streaming TTS (`gemini-3.8-flash-lite-tts`), so the app works
 *   at full production quality with zero extra paid API keys required.
 */
export async function* streamPcmAudioChunks(
  params: TtsStreamParams
): AsyncGenerator<TtsStreamChunk> {
  const useElevenLabs =
    params.requestedProvider === 'elevenlabs' &&
    params.language !== 'assamese' &&
    hasElevenLabsKey();

  if (useElevenLabs) {
    let emittedAny = false;
    try {
      for await (const chunk of streamElevenLabsPcm24k(params.text, params.signal, params.speechSpeed)) {
        emittedAny = true;
        yield chunk;
      }
      if (emittedAny) {
        return;
      }
    } catch (err) {
      if (params.signal?.aborted) return;
      console.warn(
        '[Linguora TTS] ElevenLabs stream unavailable, falling back to Gemini Streaming TTS:',
        err instanceof Error ? err.message : String(err)
      );
      if (emittedAny) {
        return;
      }
    }
  }

  for await (const chunk of streamGeminiPcm24k(params)) {
    yield chunk;
  }
}
