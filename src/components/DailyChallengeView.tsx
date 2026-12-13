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

interface DailyChallengeViewProps {
  profile: UserProfile;
  onChallengeCompleted: (minutes: number, corrections: number) => Promise<void>;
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
  const [responseText, setResponseText] = useState('');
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

  const fetchChallenge = useCallback(async () => {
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
        },
        timeoutMs: 25000,
      });
      if (!data.promptQuestion) {
        throw new Error('Could not load today’s challenge.');
      }
      setChallenge(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load daily challenge.');
    } finally {
      setLoading(false);
    }
  }, [profile.level, today]);

  useEffect(() => {
    void fetchChallenge();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [fetchChallenge]);

  const evaluateResponse = async (opts: { audioBlob?: Blob; mimeType?: string; text?: string }) => {
    if (!challenge) return;
    setEvaluating(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        action: 'evaluate',
        level: profile.level,
        promptQuestion: challenge.promptQuestion,
      };
      if (opts.audioBlob) {
        body.audioBase64 = await blobToBase64(opts.audioBlob);
        body.mimeType = opts.mimeType || 'audio/webm';
      }
      if (opts.text) {
        body.userResponse = opts.text;
      }

      const data = await safeApiFetch<DailyChallengeEvaluation>('/api/practice/challenge', {
        method: 'POST',
        body,
        timeoutMs: 30000,
      });
      if (typeof data.fluencyScore !== 'number') {
        throw new Error('Could not evaluate your response.');
      }
      setEvaluation(data);
      await onChallengeCompleted(Math.max(1, Math.ceil(recordSeconds / 60)), data.grammarNotes.length);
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
          setError('Recording was too short—speak for at least a few seconds.');
          return;
        }
        await evaluateResponse({ audioBlob: blob, mimeType });
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission is needed to record, or you can write your answer below.');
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
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Daily English Challenge
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {today} · {levelMeta.shortLabel} ·{' '}
            {isDoneToday ? 'Completed today' : 'Build your speaking streak'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchChallenge()}
          disabled={loading}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          New Prompt
        </button>
      </div>

      {loading ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 flex items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          Preparing today’s speaking challenge...
        </div>
      ) : challenge ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>Goal: ~{challenge.targetSeconds}s spoken answer</span>
              {isDoneToday && (
                <span className="flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-4 h-4" />
                  Completed
                </span>
              )}
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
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
              Helpful phrases you can weave in
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {challenge.helpfulPhrases.map((phrase, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2 text-xs text-slate-700 dark:text-slate-300"
                >
                  “{phrase}”
                </div>
              ))}
            </div>
          </div>

          {/* Record Voice or Type Answer */}
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-5 items-center">
            <div className="md:col-span-5 flex flex-col items-center justify-center rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 p-5 gap-3">
              <button
                type="button"
                disabled={evaluating}
                onClick={() => void handleToggleRecord()}
                className={`h-16 w-16 rounded-full flex items-center justify-center text-white shadow-lg transition-transform active:scale-95 ${
                  isRecording
                    ? 'bg-rose-600 shadow-rose-600/30'
                    : 'bg-indigo-600 hover:bg-indigo-700 shadow-indigo-600/25'
                }`}
                aria-label={isRecording ? 'Stop recording challenge answer' : 'Record challenge answer'}
              >
                {evaluating ? (
                  <Loader2 className="w-7 h-7 animate-spin" />
                ) : isRecording ? (
                  <Square className="w-6 h-6 fill-current" />
                ) : (
                  <Mic className="w-7 h-7" />
                )}
              </button>
              <div className="text-center">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {evaluating
                    ? 'Evaluating your answer...'
                    : isRecording
                      ? `Recording · ${recordSeconds}s (Tap to finish)`
                      : 'Record your spoken answer'}
                </p>
                <button
                  type="button"
                  onClick={() => onDiscussInRoom(challenge.promptQuestion)}
                  className="mt-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  Or practice this live in Speaking Room
                </button>
              </div>
            </div>

            <div className="md:col-span-7 space-y-2.5">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Or write your response (English, Assamese, or Anglo-Assamese)
              </label>
              <textarea
                rows={4}
                value={responseText}
                onChange={(e) => setResponseText(e.target.value)}
                placeholder="Share your thoughts here and get instant fluency feedback..."
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={evaluating || responseText.trim().length < 5}
                  onClick={() => void evaluateResponse({ text: responseText.trim() })}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium disabled:opacity-45 transition-colors"
                >
                  Submit &amp; Get Feedback
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {error && (
        <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      {evaluation && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Challenge Feedback
              </p>
              <p className="text-sm text-slate-700 dark:text-slate-200 mt-1">
                {evaluation.clarityNote}
              </p>
            </div>
            <div className="text-right">
              <span className="text-3xl font-bold font-mono-num text-indigo-600 dark:text-indigo-400">
                {evaluation.fluencyScore}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 block">Fluency / 100</span>
            </div>
          </div>

          <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/35 border border-indigo-200/70 dark:border-indigo-900/60 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-indigo-800 dark:text-indigo-300">
                Natural Polished Version
              </p>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => void handleListenImproved(0.8, 'slow')}
                  disabled={speakingImproved !== null}
                  className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:underline flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {speakingImproved === 'slow' ? 'Playing...' : 'Slow (0.8x)'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleListenImproved(1.0, 'normal')}
                  disabled={speakingImproved !== null}
                  className="text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:underline flex items-center gap-1"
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
