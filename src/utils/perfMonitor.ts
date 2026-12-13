/**
 * Development-only voice latency instrumentation.
 * Completely silent no-op in production builds (never renders telemetry in UI).
 */

export interface VoiceTurnPerfRecord {
  id: string;
  engine: 'live' | 'single-pass-stream' | 'single-pass-device' | 'text-stream';
  startedAt: number;
  micDurationMs?: number;
  audioBytes?: number;
  audioEncodeMs?: number;
  networkRttMs?: number;
  serverGeminiMs?: number;
  firstAudioChunkMs?: number;
  firstAudioPlayMs?: number;
  totalTurnMs?: number;
  wsSetupMs?: number;
  note?: string;
}

const MAX_RECORDS = 50;
const records: VoiceTurnPerfRecord[] = [];

declare global {
  interface Window {
    __LINGUORA_PERF__?: {
      records: VoiceTurnPerfRecord[];
      latest: () => VoiceTurnPerfRecord | undefined;
      summary: () => Record<string, number | string>;
    };
  }
}

export function createTurnPerfTracker(
  engine: VoiceTurnPerfRecord['engine']
): {
  mark: (patch: Partial<VoiceTurnPerfRecord>) => void;
  finish: (extra?: Partial<VoiceTurnPerfRecord>) => VoiceTurnPerfRecord | null;
} {
  if (!import.meta.env.DEV) {
    return {
      mark: () => {},
      finish: () => null,
    };
  }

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

      if (typeof window !== 'undefined') {
        window.__LINGUORA_PERF__ = {
          records,
          latest: () => records[records.length - 1],
          summary: () => {
            const valid = records.filter((r) => typeof r.firstAudioPlayMs === 'number');
            const avgFirstAudio =
              valid.length > 0
                ? Math.round(valid.reduce((s, r) => s + (r.firstAudioPlayMs || 0), 0) / valid.length)
                : 0;
            return {
              turnsTracked: records.length,
              avgFirstAudioPlayMs: avgFirstAudio,
              lastEngine: record.engine,
            };
          },
        };
      }

      console.info('[SpeakUp Perf]', {
        engine: record.engine,
        micDurationMs: record.micDurationMs,
        audioKB: record.audioBytes ? Number((record.audioBytes / 1024).toFixed(1)) : undefined,
        audioEncodeMs: record.audioEncodeMs,
        networkRttMs: record.networkRttMs,
        serverGeminiMs: record.serverGeminiMs,
        firstAudioChunkMs: record.firstAudioChunkMs,
        firstAudioPlayMs: record.firstAudioPlayMs,
        totalTurnMs: record.totalTurnMs,
        wsSetupMs: record.wsSetupMs,
        note: record.note,
      });

      return record;
    },
  };
}
