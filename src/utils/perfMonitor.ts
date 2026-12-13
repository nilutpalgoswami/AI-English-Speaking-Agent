/**
 * Lightweight real-time voice performance & reliability monitor.
 * Tracks actual measured timings, interruptions, reconnections, and failures
 * without exposing raw telemetry clutter in production UI.
 */

export interface VoiceTurnPerfRecord {
  id: string;
  engine: 'live' | 'stream-sentence-tts' | 'single-pass-stream' | 'single-pass-device' | 'text-stream';
  ttsProvider?: 'gemini-live' | 'gemini-stream' | 'elevenlabs' | 'device-fast';
  startedAt: number;
  micDurationMs?: number;
  audioBytes?: number;
  audioEncodeMs?: number;
  networkRttMs?: number;
  serverGeminiMs?: number;
  firstTextTokenMs?: number;
  firstAudioChunkMs?: number;
  firstAudioPlayMs?: number;
  totalTurnMs?: number;
  wsSetupMs?: number;
  note?: string;
}

export interface SessionReliabilityCounters {
  interruptions: number;
  failedSessions: number;
  wsReconnections: number;
  watchdogRecoveries: number;
}

const MAX_RECORDS = 60;
const records: VoiceTurnPerfRecord[] = [];
const counters: SessionReliabilityCounters = {
  interruptions: 0,
  failedSessions: 0,
  wsReconnections: 0,
  watchdogRecoveries: 0,
};

declare global {
  interface Window {
    __LINGUORA_PERF__?: {
      records: VoiceTurnPerfRecord[];
      counters: SessionReliabilityCounters;
      latest: () => VoiceTurnPerfRecord | undefined;
      summary: () => Record<string, number | string>;
    };
  }
}

function publishToWindow() {
  if (typeof window === 'undefined') return;
  window.__LINGUORA_PERF__ = {
    records,
    counters,
    latest: () => records[records.length - 1],
    summary: () => {
      const validPlay = records.filter((r) => typeof r.firstAudioPlayMs === 'number');
      const validGemini = records.filter((r) => typeof r.serverGeminiMs === 'number');
      const avgFirstAudioPlayMs =
        validPlay.length > 0
          ? Math.round(validPlay.reduce((s, r) => s + (r.firstAudioPlayMs || 0), 0) / validPlay.length)
          : 0;
      const avgGeminiMs =
        validGemini.length > 0
          ? Math.round(validGemini.reduce((s, r) => s + (r.serverGeminiMs || 0), 0) / validGemini.length)
          : 0;
      return {
        turnsTracked: records.length,
        avgFirstAudioPlayMs,
        avgGeminiMs,
        interruptions: counters.interruptions,
        wsReconnections: counters.wsReconnections,
        failedSessions: counters.failedSessions,
        watchdogRecoveries: counters.watchdogRecoveries,
        lastEngine: records[records.length - 1]?.engine || 'none',
      };
    },
  };
}

export function recordPerfEvent(
  event: keyof SessionReliabilityCounters
): void {
  counters[event] += 1;
  publishToWindow();
  if (import.meta.env.DEV) {
    console.info(`[Linguora Perf Event] ${event}:`, counters[event]);
  }
}

export function createTurnPerfTracker(
  engine: VoiceTurnPerfRecord['engine']
): {
  mark: (patch: Partial<VoiceTurnPerfRecord>) => void;
  finish: (extra?: Partial<VoiceTurnPerfRecord>) => VoiceTurnPerfRecord;
} {
  const record: VoiceTurnPerfRecord = {
    id: `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    engine,
    startedAt: performance.now(),
  };

  return {
    mark(patch) {
      Object.assign(record, patch);
    },
    finish(extra) {
      if (extra) Object.assign(record, extra);
      record.totalTurnMs = Math.round(performance.now() - record.startedAt);
      records.push(record);
      if (records.length > MAX_RECORDS) records.shift();
      publishToWindow();

      if (import.meta.env.DEV) {
        console.info('[Linguora Perf]', {
          engine: record.engine,
          ttsProvider: record.ttsProvider,
          micDurationMs: record.micDurationMs,
          audioKB: record.audioBytes ? Number((record.audioBytes / 1024).toFixed(1)) : undefined,
          audioEncodeMs: record.audioEncodeMs,
          networkRttMs: record.networkRttMs,
          serverGeminiMs: record.serverGeminiMs,
          firstTextTokenMs: record.firstTextTokenMs,
          firstAudioChunkMs: record.firstAudioChunkMs,
          firstAudioPlayMs: record.firstAudioPlayMs,
          totalTurnMs: record.totalTurnMs,
          wsSetupMs: record.wsSetupMs,
          note: record.note,
        });
      }

      return record;
    },
  };
}
