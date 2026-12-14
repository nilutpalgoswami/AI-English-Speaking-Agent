import { safeApiFetch } from './apiClient';
import { PcmStreamPlayer } from './pcmWorkletPlayer';

/**
 * Audio encoding, decoding, synchronous AudioContext unlock, AudioWorklet 24kHz PCM streaming
 * (supporting Gemini Native Streaming TTS, optional ElevenLabs Flash Streaming TTS, and
 * device-native English voice fallback), plus dedicated Assamese speech playback.
 */

export function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function pcm16Base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const bytes = base64ToUint8Array(base64);
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const float32 = new Float32Array(new ArrayBuffer(sampleCount * 4));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function resampleFloat32(
  input: Float32Array,
  sourceRate: number,
  targetRate: number
): Float32Array {
  if (sourceRate === targetRate) return input;
  const ratio = sourceRate / targetRate;
  const outputLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const idx = i * ratio;
    const low = Math.floor(idx);
    const high = Math.min(low + 1, input.length - 1);
    const frac = idx - low;
    output[i] = input[low] * (1 - frac) + input[high] * frac;
  }
  return output;
}

export function pcmBase64ChunksToWavBase64(chunks: string[], sampleRate = 24000): string {
  const decoded = chunks.map(base64ToUint8Array);
  const totalDataLength = decoded.reduce((sum, arr) => sum + arr.byteLength, 0);
  const buffer = new ArrayBuffer(44 + totalDataLength);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + totalDataLength, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, totalDataLength, true);

  const outBytes = new Uint8Array(buffer);
  let offset = 44;
  for (const part of decoded) {
    outBytes.set(part, offset);
    offset += part.byteLength;
  }

  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < outBytes.length; i += chunkSize) {
    binary += String.fromCharCode(...outBytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export function pickBestRecorderOptions(): MediaRecorderOptions {
  if (typeof MediaRecorder === 'undefined') return {};
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mimeType of candidates) {
    if (MediaRecorder.isTypeSupported(mimeType)) {
      return { mimeType, audioBitsPerSecond: 24000 };
    }
  }
  return { audioBitsPerSecond: 24000 };
}

// ---------------------------------------------------------------------------
// Shared unlocked AudioContext, AudioWorklet Player & single-player guard
// ---------------------------------------------------------------------------

let sharedOutputCtx: AudioContext | null = null;
let sharedWorkletPlayer: PcmStreamPlayer | null = null;
let sharedWorkletReadyPromise: Promise<PcmStreamPlayer | null> | null = null;
let activeAudioEl: HTMLAudioElement | null = null;
let activeStreamAborts: Set<AbortController> = new Set();
let activeScheduledNodes: AudioBufferSourceNode[] = [];
let playbackGeneration = 0;

/**
 * Call synchronously inside a user tap/click gesture ("Start Speaking" / "Tap to Speak")
 * so Android Chrome, Safari, and PWA WebViews unlock audio output BEFORE async network calls.
 */
export function unlockAudioOutputContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    if (!sharedOutputCtx || sharedOutputCtx.state === 'closed') {
      sharedOutputCtx = new AudioCtx({ sampleRate: 24000 });
      sharedWorkletPlayer = null;
      sharedWorkletReadyPromise = null;
    }
    if (sharedOutputCtx.state === 'suspended') {
      void sharedOutputCtx.resume().catch(() => {});
    }

    // Play a 1-sample silent buffer synchronously to satisfy strict mobile autoplay policies
    try {
      const silent = sharedOutputCtx.createBuffer(1, 1, 24000);
      const src = sharedOutputCtx.createBufferSource();
      src.buffer = silent;
      src.connect(sharedOutputCtx.destination);
      src.start(0);
    } catch {
      // ignore unlock poke error
    }

    // Pre-initialize the AudioWorklet player early so first audio chunk renders immediately
    void getSharedPcmStreamPlayer();

    if ('speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    }

    return sharedOutputCtx;
  } catch {
    return null;
  }
}

export function getSharedOutputAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!sharedOutputCtx || sharedOutputCtx.state === 'closed') {
    return unlockAudioOutputContext();
  }
  if (sharedOutputCtx.state === 'suspended') {
    void sharedOutputCtx.resume().catch(() => {});
  }
  return sharedOutputCtx;
}

export async function getSharedPcmStreamPlayer(): Promise<PcmStreamPlayer | null> {
  const ctx = getSharedOutputAudioContext();
  if (!ctx) return null;

  if (sharedWorkletPlayer) return sharedWorkletPlayer;
  if (!sharedWorkletReadyPromise) {
    sharedWorkletReadyPromise = (async () => {
      const player = new PcmStreamPlayer(ctx);
      await player.init();
      sharedWorkletPlayer = player;
      return player;
    })().catch(() => {
      sharedWorkletReadyPromise = null;
      return null;
    });
  }
  return sharedWorkletReadyPromise;
}

export function getExistingPcmStreamPlayer(): PcmStreamPlayer | null {
  return sharedWorkletPlayer;
}

export function getPlaybackGeneration(): number {
  return playbackGeneration;
}

export function stopActiveAudioPlayback(): void {
  playbackGeneration += 1;

  for (const ctrl of activeStreamAborts) {
    try {
      ctrl.abort();
    } catch {
      // ignore
    }
  }
  activeStreamAborts.clear();

  if (sharedWorkletPlayer) {
    sharedWorkletPlayer.clear();
  }

  for (const node of activeScheduledNodes) {
    try {
      node.onended = null;
      node.stop();
      node.disconnect();
    } catch {
      // ignore already ended
    }
  }
  activeScheduledNodes = [];

  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.src = '';
    activeAudioEl = null;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export async function playBase64Audio(
  base64: string,
  mimeType = 'audio/wav',
  playbackRate = 1
): Promise<void> {
  stopActiveAudioPlayback();
  const gen = playbackGeneration;
  const clampedRate = Math.min(1.25, Math.max(0.85, playbackRate));

  const ctx = getSharedOutputAudioContext();
  if (ctx) {
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const bytes = base64ToUint8Array(base64);
      const copy = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(copy).set(bytes);
      const decoded = await ctx.decodeAudioData(copy);
      if (gen !== playbackGeneration) return;

      await new Promise<void>((resolve) => {
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.playbackRate.value = clampedRate;
        src.connect(ctx.destination);
        activeScheduledNodes.push(src);

        // Safety watchdog prevents hang if Android suspends context mid-playback
        const maxMs = Math.max(2500, (decoded.duration / clampedRate) * 1000 + 2000);
        const timer = window.setTimeout(() => {
          activeScheduledNodes = activeScheduledNodes.filter((n) => n !== src);
          resolve();
        }, maxMs);

        src.onended = () => {
          window.clearTimeout(timer);
          activeScheduledNodes = activeScheduledNodes.filter((n) => n !== src);
          resolve();
        };
        src.start(0);
      });
      return;
    } catch {
      // Fall through to HTMLAudioElement
    }
  }

  if (gen !== playbackGeneration) return;
  return new Promise((resolve, reject) => {
    const audio = new Audio(`data:${mimeType};base64,${base64}`);
    audio.playbackRate = clampedRate;
    activeAudioEl = audio;
    audio.onended = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      resolve();
    };
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      reject(new Error('Audio playback failed in browser.'));
    };
    audio.play().catch((err) => {
      if (activeAudioEl === audio) activeAudioEl = null;
      reject(err);
    });
  });
}

// ---------------------------------------------------------------------------
// Device-Native English Voice (fast local option + resilient fallback)
// ---------------------------------------------------------------------------

export function getBestEnglishBrowserVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (!englishVoices.length) return null;

  const score = (v: SpeechSynthesisVoice): number => {
    let s = 0;
    const name = v.name.toLowerCase();
    const lang = v.lang.toLowerCase();
    if (name.includes('natural') || name.includes('google') || name.includes('neural')) s += 40;
    if (lang === 'en-in') s += 20;
    else if (lang === 'en-gb' || lang === 'en-us') s += 15;
    if (v.localService) s += 8;
    return s;
  };

  return [...englishVoices].sort((a, b) => score(b) - score(a))[0] || null;
}

export function hasDeviceEnglishVoice(): boolean {
  return Boolean(getBestEnglishBrowserVoice());
}

export function speakWithDeviceEnglishVoice(
  text: string,
  options: {
    speechSpeed?: number;
    onPlaybackStart?: () => void;
    keepGeneration?: boolean;
  } = {}
): Promise<{ engine: string }> {
  const cleaned = text.trim();
  if (!cleaned) return Promise.resolve({ engine: 'none' });
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return Promise.reject(new Error('Device speech synthesis is not supported in this browser.'));
  }

  if (!options.keepGeneration) {
    stopActiveAudioPlayback();
  }
  const gen = playbackGeneration;

  return new Promise((resolve, reject) => {
    const utter = new SpeechSynthesisUtterance(cleaned);
    const voice = getBestEnglishBrowserVoice();
    if (voice) {
      utter.voice = voice;
      utter.lang = voice.lang;
    } else {
      utter.lang = 'en-US';
    }
    utter.rate = Math.min(1.25, Math.max(0.85, options.speechSpeed ?? 1));
    utter.pitch = 1;

    let started = false;
    let settled = false;
    const finish = (engine: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(watchdog);
      resolve({ engine });
    };

    // Guard against Chrome SpeechSynthesis occasionally stalling without firing onend
    const approxDurationMs = Math.max(4500, Math.min(25_000, cleaned.length * 95 + 3500));
    const watchdog = window.setTimeout(() => {
      finish('device-timeout-recovered');
    }, approxDurationMs);

    utter.onstart = () => {
      if (gen !== playbackGeneration) return;
      started = true;
      options.onPlaybackStart?.();
    };
    utter.onend = () => {
      finish(voice ? `device-${voice.lang}` : 'device-speech');
    };
    utter.onerror = (ev) => {
      window.clearTimeout(watchdog);
      if (gen !== playbackGeneration || ev.error === 'canceled' || ev.error === 'interrupted') {
        finish('cancelled');
        return;
      }
      if (!settled) {
        settled = true;
        reject(new Error(`Device voice error: ${ev.error}`));
      }
    };

    window.setTimeout(() => {
      if (!started && !settled && gen === playbackGeneration) {
        started = true;
        options.onPlaybackStart?.();
      }
    }, 180);

    window.speechSynthesis.speak(utter);
  });
}

// ---------------------------------------------------------------------------
// Streaming PCM TTS via AudioWorklet Ring Buffer (Gemini OR ElevenLabs)
// ---------------------------------------------------------------------------

export interface StreamingTtsResult {
  audioBase64: string;
  mimeType: string;
  engine: string;
  firstChunkMs?: number;
  firstPlayMs?: number;
}

/**
 * Fetches /api/tts/stream (which streams 24kHz 16-bit LE PCM from Gemini OR optional ElevenLabs)
 * and pipes chunks directly into a PcmStreamPlayer (AudioWorklet ring buffer).
 * Returns chunks pushed without clearing the ring buffer when `appendToPlayer` is provided
 * (enabling gapless multi-sentence streaming!).
 */
export async function streamSentenceIntoPcmPlayer(
  text: string,
  player: PcmStreamPlayer,
  generation: number,
  options: {
    voiceName?: string;
    level?: string;
    speechSpeed?: number;
    language?: 'english' | 'assamese';
    provider?: 'gemini' | 'elevenlabs';
    signal?: AbortSignal;
    onFirstChunk?: (firstChunkMs: number, provider: string) => void;
  } = {}
): Promise<{ pcmChunks: string[]; engine: string; firstChunkMs?: number }> {
  const controller = new AbortController();
  activeStreamAborts.add(controller);
  const onExternalAbort = () => controller.abort();
  if (options.signal) {
    if (options.signal.aborted) {
      controller.abort();
    } else {
      options.signal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const t0 = performance.now();

  try {
    const res = await fetch('/api/tts/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        text: text.trim(),
        voiceName: options.voiceName || 'Zephyr',
        level: options.level || 'level0',
        speechSpeed: Math.min(1.25, Math.max(0.85, options.speechSpeed ?? 1)),
        language: options.language || 'english',
        provider: options.provider || 'gemini',
      }),
    });

    if (!res.ok || !res.body) {
      throw new Error(`Streaming TTS HTTP ${res.status}`);
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('ndjson')) {
      throw new Error(`Unexpected streaming TTS content type: ${contentType}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let lineBuffer = '';
    let firstChunkMs: number | undefined;
    let engine = 'gemini-3.8-flash-lite-tts-stream';
    const pcmChunks: string[] = [];
    let streamError: string | null = null;

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (generation !== playbackGeneration) {
        await reader.cancel().catch(() => {});
        return { pcmChunks: [], engine: 'cancelled' };
      }

      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split('\n');
      lineBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        let evt: {
          type?: string;
          data?: string;
          sampleRate?: number;
          provider?: string;
          message?: string;
        };
        try {
          evt = JSON.parse(line);
        } catch {
          continue;
        }
        if (evt.type === 'chunk' && evt.data) {
          if (evt.provider) engine = evt.provider;
          if (firstChunkMs === undefined) {
            firstChunkMs = Math.round(performance.now() - t0);
            options.onFirstChunk?.(firstChunkMs, engine);
          }
          pcmChunks.push(evt.data);
          const float32 = pcm16Base64ToFloat32(evt.data);
          player.pushFloat32(float32, evt.sampleRate || 24000);
        } else if (evt.type === 'error') {
          streamError = evt.message || 'Streaming TTS failed';
        }
      }
    }

    if (pcmChunks.length === 0) {
      throw new Error(streamError || 'Streaming TTS returned no audio chunks.');
    }

    return { pcmChunks, engine, firstChunkMs };
  } finally {
    activeStreamAborts.delete(controller);
    if (options.signal) {
      options.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Streams 24kHz PCM audio chunks from /api/tts/stream through the AudioWorklet ring buffer
 * with stuck-state watchdog and automatic fallback to unary /api/tts or device English voice.
 */
export async function playStreamingTTS(
  text: string,
  options: {
    voiceName?: string;
    level?: string;
    speechSpeed?: number;
    language?: 'english' | 'assamese';
    provider?: 'gemini' | 'elevenlabs';
    onPlaybackStart?: (firstChunkMs: number) => void;
    onEnergy?: (rms: number) => void;
    allowDeviceFallback?: boolean;
  } = {}
): Promise<StreamingTtsResult> {
  const cleaned = text.trim();
  if (!cleaned) {
    return { audioBase64: '', mimeType: 'audio/wav', engine: 'none' };
  }

  stopActiveAudioPlayback();
  const gen = playbackGeneration;
  const t0 = performance.now();
  const clampedSpeed = Math.min(1.25, Math.max(0.85, options.speechSpeed ?? 1));
  const language = options.language || 'english';

  try {
    const player = await getSharedPcmStreamPlayer();
    if (!player) {
      throw new Error('AudioContext unavailable for streaming playback.');
    }
    if (gen !== playbackGeneration) {
      return { audioBase64: '', mimeType: 'audio/wav', engine: 'cancelled' };
    }

    player.clear();
    player.setRate(options.provider === 'elevenlabs' ? 1 : clampedSpeed);

    let firstPlayMs: number | undefined;
    let firstChunkMs: number | undefined;
    let drainedResolve: (() => void) | null = null;
    const drainedPromise = new Promise<void>((resolve) => {
      drainedResolve = resolve;
    });

    player.setCallbacks({
      onPlaybackStarted: () => {
        if (gen !== playbackGeneration) return;
        firstPlayMs = Math.round(performance.now() - t0);
        options.onPlaybackStart?.(firstChunkMs ?? firstPlayMs);
      },
      onEnergy: (rms) => {
        if (gen !== playbackGeneration) return;
        options.onEnergy?.(rms);
      },
      onDrained: () => {
        drainedResolve?.();
      },
    });

    const result = await streamSentenceIntoPcmPlayer(cleaned, player, gen, {
      voiceName: options.voiceName,
      level: options.level,
      speechSpeed: clampedSpeed,
      language,
      provider: options.provider,
      onFirstChunk: (ms) => {
        firstChunkMs = ms;
      },
    });

    if (gen !== playbackGeneration) {
      return { audioBase64: '', mimeType: 'audio/wav', engine: 'cancelled' };
    }

    player.markStreamEnded();
    await drainedPromise;
    options.onEnergy?.(0);

    const wavBase64 = pcmBase64ChunksToWavBase64(result.pcmChunks, 24000);
    return {
      audioBase64: wavBase64,
      mimeType: 'audio/wav',
      engine: result.engine,
      firstChunkMs,
      firstPlayMs,
    };
  } catch (streamErr) {
    if (gen !== playbackGeneration || (streamErr instanceof DOMException && streamErr.name === 'AbortError')) {
      return { audioBase64: '', mimeType: 'audio/wav', engine: 'cancelled' };
    }

    // Fallback 1: Unary /api/tts
    try {
      const unary = await speakTextWithTTS(cleaned, {
        voiceName: options.voiceName,
        level: options.level,
        speechSpeed: clampedSpeed,
        language,
        onPlaybackStart: () => {
          options.onPlaybackStart?.(Math.round(performance.now() - t0));
        },
      });
      return {
        ...unary,
        firstChunkMs: Math.round(performance.now() - t0),
        firstPlayMs: Math.round(performance.now() - t0),
      };
    } catch (unaryErr) {
      // Fallback 2: Fast device-native English voice so AI never fails silently
      if (language === 'english' && options.allowDeviceFallback !== false && hasDeviceEnglishVoice()) {
        const local = await speakWithDeviceEnglishVoice(cleaned, {
          speechSpeed: clampedSpeed,
          onPlaybackStart: () => options.onPlaybackStart?.(Math.round(performance.now() - t0)),
        });
        return {
          audioBase64: '',
          mimeType: 'audio/wav',
          engine: local.engine,
          firstPlayMs: Math.round(performance.now() - t0),
        };
      }
      throw unaryErr;
    }
  }
}

export async function speakTextWithTTS(
  text: string,
  options: {
    voiceName?: string;
    level?: string;
    speechSpeed?: number;
    language?: 'english' | 'assamese';
    onPlaybackStart?: () => void;
  } = {}
): Promise<{ audioBase64: string; mimeType: string; engine: string }> {
  const data = await safeApiFetch<{
    audioBase64?: string;
    mimeType?: string;
    engine?: string;
  }>('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      voiceName: options.voiceName || 'Zephyr',
      level: options.level || 'level0',
      speechSpeed: options.speechSpeed || 1,
      language: options.language || 'english',
    }),
  });

  if (!data.audioBase64) {
    throw new Error('Speech synthesis did not return audio.');
  }

  const mime = data.mimeType || 'audio/wav';
  options.onPlaybackStart?.();
  await playBase64Audio(data.audioBase64, mime, options.speechSpeed || 1);
  return {
    audioBase64: data.audioBase64,
    mimeType: mime,
    engine: data.engine || 'gemini-3.8-flash-lite-tts',
  };
}

/**
 * Dedicated Assamese voice playback.
 * 1. Tries Gemini multilingual speech engine with Assamese script (অসমীয়া) when available.
 * 2. If server TTS fails, checks whether browser SpeechSynthesis exposes an Assamese (as-IN) voice.
 * 3. Never fakes Assamese audio — clearly reports any limitation while keeping Assamese text visible.
 */
export async function speakAssameseWithFallback(
  assameseScriptOrText: string,
  options: { voiceName?: string; speechSpeed?: number } = {}
): Promise<{ played: boolean; engine: string; note?: string }> {
  const text = assameseScriptOrText.trim();
  if (!text) {
    return { played: false, engine: 'none', note: 'No Assamese text available to speak.' };
  }

  try {
    const res = await playStreamingTTS(text, {
      voiceName: options.voiceName || 'Zephyr',
      speechSpeed: options.speechSpeed ?? 0.95,
      language: 'assamese',
      provider: 'gemini',
      allowDeviceFallback: false,
    });
    return {
      played: true,
      engine: res.engine,
      note: 'Playing Assamese via Gemini multilingual speech engine.',
    };
  } catch (err) {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const voices = window.speechSynthesis.getVoices();
      const assameseVoice = voices.find((v) => v.lang.toLowerCase().startsWith('as'));
      if (assameseVoice) {
        await new Promise<void>((resolve, reject) => {
          stopActiveAudioPlayback();
          const utter = new SpeechSynthesisUtterance(text);
          utter.voice = assameseVoice;
          utter.lang = assameseVoice.lang;
          utter.rate = options.speechSpeed ?? 0.95;
          utter.onend = () => resolve();
          utter.onerror = () => reject(new Error('Browser Assamese speech failed'));
          window.speechSynthesis.speak(utter);
        });
        return {
          played: true,
          engine: `browser-${assameseVoice.lang}`,
          note: `Playing Assamese using device voice (${assameseVoice.name}).`,
        };
      }
    }

    const reason = err instanceof Error ? err.message : 'Assamese voice synthesis unavailable.';
    return {
      played: false,
      engine: 'unavailable',
      note: `${reason} Your device does not have a local Assamese (as-IN) voice installed—please read the Assamese explanation shown on screen.`,
    };
  }
}
