/**
 * Audio encoding, decoding, and playback utilities for Gemini Live API (16kHz in / 24kHz out PCM)
 * and Gemini TTS WAV playback.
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

/**
 * Wraps raw 24kHz mono 16-bit LE PCM chunks from Gemini Live API into a playable WAV base64 string
 * so users can reliably replay any AI voice response.
 */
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
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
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
}

export function playBase64Audio(
  base64: string,
  mimeType = 'audio/wav',
  playbackRate = 1
): Promise<void> {
  stopActiveAudioPlayback();
  return new Promise((resolve, reject) => {
    const audio = new Audio(`data:${mimeType};base64,${base64}`);
    audio.playbackRate = Math.min(1.3, Math.max(0.75, playbackRate));
    activeAudioEl = audio;
    audio.onended = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      resolve();
    };
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      reject(new Error('Audio playback failed'));
    };
    audio.play().catch((err) => {
      if (activeAudioEl === audio) activeAudioEl = null;
      reject(err);
    });
  });
}

export async function speakTextWithTTS(
  text: string,
  options: { voiceName?: string; level?: string; speechSpeed?: number } = {}
): Promise<{ audioBase64: string; mimeType: string }> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      voiceName: options.voiceName || 'Zephyr',
      level: options.level || 'intermediate',
      speechSpeed: options.speechSpeed || 1,
    }),
  });
  const data = (await res.json()) as { audioBase64?: string; mimeType?: string; error?: string };
  if (!res.ok || !data.audioBase64) {
    throw new Error(data.error || 'Could not generate AI voice.');
  }
  await playBase64Audio(data.audioBase64, data.mimeType || 'audio/wav', options.speechSpeed || 1);
  return { audioBase64: data.audioBase64, mimeType: data.mimeType || 'audio/wav' };
}
