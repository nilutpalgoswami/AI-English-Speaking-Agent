import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  RefreshCw,
  Square,
  Volume2,
} from 'lucide-react';
import { LEARNING_LEVELS } from '../data/curriculum';
import {
  DailyChallengeData,
  DailyChallengeEvaluation,
  UserProfile,
} from '../types';
import { getTodayDateString } from '../services/storageService';
import { safeApiFetch } from '../utils/apiClient';
import { blobToBase64, speakTextWithTTS } from '../utils/audioUtils';

export interface DailyChallengeFeedbackSummary {
  title: string;
  promptQuestion: string;
  durationSeconds: number;
  heardTranscript: string;
  improvedVersion: string;
  fluencyScore: number;
  clarityNote: string;
  nextTip: string;
}

interface DailyChallengeViewProps {
  profile: UserProfile;
  onChallengeCompleted: (
    minutes: number,
    corrections: number,
    feedback?: DailyChallengeFeedbackSummary
  ) => Promise<void>;
  onDiscussInRoom: (prompt: string) => void;
}

export const DailyChallengeView: React.FC<DailyChallengeViewProps> = ({
  profile,
  onChallengeCompleted,
  onDiscussInRoom,
}) => {
  const [challenge, setChallenge] = useState<DailyChallengeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<DailyChallengeEvaluation | null>(null);
  const [speakingImproved, setSpeakingImproved] = useState<'slow' | 'normal' | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const today = getTodayDateString();
  const isDoneToday = profile.dailyChallengeCompleted && profile.dailyChallengeDate === today;
  const levelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];

  const previousTitleRef = useRef<string | undefined>(undefined);

  const fetchChallenge = useCallback(async (forceFresh = false) => {
    setLoading(true);
    setError(null);
    setEvaluation(null);
    try {
      const data = await safeApiFetch<DailyChallengeData>('/api/practice/challenge', {
        method: 'POST',
        body: {
          action: 'generate',
          level: profile.level,
          date: today,
          ...(forceFresh && previousTitleRef.current
            ? {
                previousTitle: previousTitleRef.current,
                variationNonce: String(Date.now()),
              }
            : {}),
        },
        timeoutMs: 25000,
      });
      if (!data.promptQuestion || !data.title) {
        throw new Error('Could not load today’s challenge. Please tap Retry.');
      }
      previousTitleRef.current = data.title;
      setChallenge(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load daily challenge.');
    } finally {
      setLoading(false);
    }
  }, [profile.level, today]);

  useEffect(() => {
    void fetchChallenge(false);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [fetchChallenge]);

  const evaluateVoiceResponse = async (audioBlob: Blob, mimeType: string) => {
    if (!challenge) return;
    setEvaluating(true);
    setError(null);
    try {
      const audioBase64 = await blobToBase64(audioBlob);
      const data = await safeApiFetch<DailyChallengeEvaluation>('/api/practice/challenge', {
        method: 'POST',
        body: {
          action: 'evaluate',
          level: profile.level,
          promptQuestion: challenge.promptQuestion,
          audioBase64,
          mimeType,
        },
        timeoutMs: 30000,
      });
      if (typeof data.fluencyScore !== 'number') {
        throw new Error('Could not evaluate your spoken response.');
      }
      setEvaluation(data);
      await onChallengeCompleted(
        Math.max(1, Math.ceil(recordSeconds / 60)),
        data.grammarNotes.length,
        {
          title: challenge.title,
          promptQuestion: challenge.promptQuestion,
          durationSeconds: Math.max(5, recordSeconds),
          heardTranscript: data.heardTranscript || '',
          improvedVersion: data.improvedVersion || '',
          fluencyScore: data.fluencyScore,
          clarityNote: data.clarityNote || '',
          nextTip: data.nextTip || '',
        }
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation failed.');
    } finally {
      setEvaluating(false);
    }
  };

  const handleToggleRecord = async () => {
    if (isRecording) {
      setIsRecording(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      return;
    }

    setError(null);
    setEvaluation(null);
    setRecordSeconds(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 500) {
          setError('Recording was too short — speak aloud for at least a few seconds.');
          return;
        }
        await evaluateVoiceResponse(blob, mimeType);
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission is required for the Daily Speaking Challenge. Allow mic access and try again.');
    }
  };

  const handleListenImproved = async (speed: number, mode: 'slow' | 'normal') => {
    if (!evaluation?.improvedVersion || speakingImproved) return;
    setSpeakingImproved(mode);
    try {
      await speakTextWithTTS(evaluation.improvedVersion, {
        voiceName: profile.preferredVoice,
        level: profile.level,
        speechSpeed: speed,
        language: 'english',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not play voice right now.');
    } finally {
      setSpeakingImproved(null);
    }
  };

  return (
    <div className="space-y-6 pb-8 max-w-4xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Daily Speaking Challenge
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {today} · {levelMeta.shortLabel} ·{' '}
            {isDoneToday ? 'Completed today' : 'Build your speaking streak aloud'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchChallenge(true)}
          disabled={loading}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111822] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          New Prompt
        </button>
      </div>

      {loading ? (
        <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-10 flex items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin text-teal-700 dark:text-teal-400" />
          Preparing today’s speaking challenge...
        </div>
      ) : challenge ? (
        <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Goal: ~{challenge.targetSeconds}s spoken answer</span>
              {isDoneToday && (
                <span className="flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Completed
                </span>
              )}
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {challenge.title}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              {challenge.scenario}
            </p>
            <p className="text-base font-medium text-slate-900 dark:text-slate-100 pt-2">
              “{challenge.promptQuestion}”
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Helpful spoken phrases you can use
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {challenge.helpfulPhrases.map((phrase, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-300"
                >
                  “{phrase}”
                </div>
              ))}
            </div>
          </div>

          {/* 100% Voice-Only Challenge Recording Studio */}
          <div className="pt-5 border-t border-slate-200/90 dark:border-slate-800 flex flex-col items-center justify-center rounded-2xl bg-slate-50 dark:bg-slate-900/60 border p-6 sm:p-8 gap-4 text-center">
            <button
              type="button"
              disabled={evaluating}
              onClick={() => void handleToggleRecord()}
              className={`h-20 w-20 rounded-full flex items-center justify-center text-white shadow-lg transition-transform active:scale-95 ${
                isRecording
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
              }`}
              aria-label={isRecording ? 'Stop recording challenge answer' : 'Record challenge answer'}
            >
              {evaluating ? (
                <Loader2 className="w-8 h-8 animate-spin" />
              ) : isRecording ? (
                <Square className="w-7 h-7 fill-current" />
              ) : (
                <Mic className="w-8 h-8" />
              )}
            </button>

            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {evaluating
                  ? 'Analyzing your spoken answer...'
                  : isRecording
                    ? `Recording · ${recordSeconds}s / ${challenge.targetSeconds}s goal (Tap Stop when done)`
                    : 'Tap the microphone and speak your answer aloud'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                English, Assamese, or Anglo-Assamese are all welcome.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onDiscussInRoom(challenge.promptQuestion)}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-teal-700 dark:text-teal-400 hover:border-teal-500 transition-colors"
            >
              Or practice this live in the Speaking Room
            </button>
          </div>
        </div>
      ) : null}

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-sm text-rose-700 dark:text-rose-300 leading-relaxed">
            {error}
          </p>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchChallenge(true)}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Retry
          </button>
        </div>
      )}

      {evaluation && (
        <section className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200/90 dark:border-slate-800">
            <div className="space-y-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Spoken Challenge Feedback
              </p>
              {evaluation.heardTranscript && (
                <p className="text-xs text-slate-500 dark:text-slate-400 italic">
                  Heard: “{evaluation.heardTranscript}”
                </p>
              )}
              <p className="text-sm text-slate-700 dark:text-slate-200">
                {evaluation.clarityNote}
              </p>
            </div>
            <div className="text-right shrink-0">
              <span className="text-3xl font-bold font-mono-num text-teal-700 dark:text-teal-400">
                {evaluation.fluencyScore}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Fluency / 100</span>
            </div>
          </div>

          <div className="rounded-2xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-900/60 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                Natural Polished Version
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleListenImproved(0.8, 'slow')}
                  disabled={speakingImproved !== null}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {speakingImproved === 'slow' ? 'Playing...' : 'Slow (0.8x)'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleListenImproved(1.0, 'normal')}
                  disabled={speakingImproved !== null}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {speakingImproved === 'normal' ? 'Playing...' : 'Normal'}
                </button>
              </div>
            </div>
            <p className="text-sm font-medium text-slate-900 dark:text-white leading-relaxed">
              “{evaluation.improvedVersion}”
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Strengths
              </p>
              <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
                {evaluation.strengths.map((s, i) => (
                  <li key={i}>· {s}</li>
                ))}
              </ul>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Grammar &amp; Phrasing Notes
              </p>
              <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
                {evaluation.grammarNotes.map((g, i) => (
                  <li key={i}>· {g}</li>
                ))}
              </ul>
            </div>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
            Next tip: <span className="font-medium text-slate-800 dark:text-slate-200">{evaluation.nextTip}</span>
          </p>
        </section>
      )}
    </div>
  );
};
