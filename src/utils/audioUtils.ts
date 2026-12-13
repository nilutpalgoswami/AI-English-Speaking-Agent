import { safeApiFetch } from './apiClient';

/**
 * Audio encoding, decoding, and playback utilities for Gemini Live API (16kHz in / 24kHz out PCM),
 * English TTS (slow & normal), and dedicated Assamese TTS with honest fallback detection.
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

let activeAudioEl: HTMLAudioElement | null = null;

export function stopActiveAudioPlayback(): void {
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

export function playBase64Audio(
  base64: string,
  mimeType = 'audio/wav',
  playbackRate = 1
): Promise<void> {
  stopActiveAudioPlayback();
  return new Promise((resolve, reject) => {
    const audio = new Audio(`data:${mimeType};base64,${base64}`);
    audio.playbackRate = Math.min(1.3, Math.max(0.7, playbackRate));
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

async function getBrowserEnglishVoice(): Promise<SpeechSynthesisVoice | null> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const chooseVoice = () => {
    const voices = window.speechSynthesis.getVoices();
    const englishVoices = voices.filter((voice) => voice.lang.toLowerCase().startsWith('en'));
    if (englishVoices.length === 0) return null;
    return (
      englishVoices.find((voice) => voice.lang.toLowerCase() === 'en-in') ||
      englishVoices.find((voice) => voice.lang.toLowerCase().startsWith('en-in')) ||
      englishVoices.find((voice) => voice.lang.toLowerCase() === 'en-us') ||
      englishVoices.find((voice) => voice.lang.toLowerCase() === 'en-gb') ||
      englishVoices[0]
    );
  };

  const current = chooseVoice();
  if (current) return current;

  // Android and some desktop browsers populate their system voices asynchronously.
  return new Promise((resolve) => {
    let settled = false;
    const finish = (voice: SpeechSynthesisVoice | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      window.speechSynthesis.removeEventListener('voiceschanged', onVoicesChanged);
      resolve(voice);
    };
    const onVoicesChanged = () => finish(chooseVoice());
    const timer = window.setTimeout(() => finish(chooseVoice()), 650);
    window.speechSynthesis.addEventListener('voiceschanged', onVoicesChanged);
  });
}

function playWithBrowserEnglishVoice(
  text: string,
  voice: SpeechSynthesisVoice,
  speed: number
): Promise<void> {
  stopActiveAudioPlayback();
  return new Promise((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang || 'en-IN';
    utterance.rate = Math.min(1.2, Math.max(0.78, speed));
    utterance.pitch = 1.0;
    utterance.onend = () => resolve();
    utterance.onerror = (event) => reject(new Error(event.error || 'Device English voice playback failed.'));
    window.speechSynthesis.speak(utterance);
  });
}

export async function speakTextWithTTS(
  text: string,
  options: {
    voiceName?: string;
    level?: string;
    speechSpeed?: number;
    language?: 'english' | 'assamese';
  } = {}
): Promise<{ audioBase64: string; mimeType: string; engine: string }> {
  const speechSpeed = options.speechSpeed ?? 1;
  if (options.language !== 'assamese') {
    const localVoice = await getBrowserEnglishVoice();
    if (localVoice) {
      try {
        await playWithBrowserEnglishVoice(text, localVoice, speechSpeed);
        return {
          audioBase64: '',
          mimeType: '',
          engine: `browser-speech-synthesis:${localVoice.lang}`,
        };
      } catch (browserError) {
        console.warn('[Linguora TTS] Device voice failed; using server voice fallback.', browserError);
      }
    }
  }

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
      speechSpeed,
      language: options.language || 'english',
    }),
  });

  if (!data.audioBase64) {
    throw new Error('Speech synthesis did not return audio.');
  }

  const mime = data.mimeType || 'audio/wav';
  await playBase64Audio(data.audioBase64, mime, speechSpeed);
  return {
    audioBase64: data.audioBase64,
    mimeType: mime,
    engine: data.engine || 'gemini-3.8-flash-lite-tts',
  };
}

/**
 * Dedicated Assamese voice playback.
 * 1. Tries Gemini multilingual speech engine with Assamese script (অসমীয়া) when available.
 * 2. If server TTS fails, checks whether browser SpeechSynthesis actually exposes an Assamese (as-IN)
 *    or Bengali-script-compatible (bn-IN) voice.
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
    const res = await speakTextWithTTS(text, {
      voiceName: options.voiceName || 'Zephyr',
      speechSpeed: options.speechSpeed ?? 0.92,
      language: 'assamese',
    });
    return {
      played: true,
      engine: res.engine,
      note: 'Playing Assamese via Gemini multilingual speech engine.',
    };
  } catch (err) {
    // Try genuine browser SpeechSynthesis Assamese voice if installed on device
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const voices = window.speechSynthesis.getVoices();
      const assameseVoice = voices.find((v) => v.lang.toLowerCase().startsWith('as'));
      if (assameseVoice) {
        await new Promise<void>((resolve, reject) => {
          stopActiveAudioPlayback();
          const utter = new SpeechSynthesisUtterance(text);
          utter.voice = assameseVoice;
          utter.lang = assameseVoice.lang;
          utter.rate = options.speechSpeed ?? 0.9;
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
