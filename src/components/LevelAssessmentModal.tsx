import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, Square, X } from 'lucide-react';
import { LEARNING_LEVELS } from '../data/curriculum';
import { LearningLevel, LevelAssessmentResult, normalizeLevel } from '../types';
import { safeApiFetch } from '../utils/apiClient';
import { blobToBase64 } from '../utils/audioUtils';

interface LevelAssessmentModalProps {
  isOpen: boolean;
  currentLevel: LearningLevel;
  onClose: () => void;
  onApplyLevel: (level: LearningLevel) => void;
}

export const LevelAssessmentModal: React.FC<LevelAssessmentModalProps> = ({
  isOpen,
  currentLevel,
  onClose,
  onApplyLevel,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LevelAssessmentResult | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  if (!isOpen) return null;

  const stopStream = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const runVoiceAssessment = async (audioBlob: Blob, mimeType: string) => {
    setIsAnalyzing(true);
    setError(null);
    try {
      const audioBase64 = await blobToBase64(audioBlob);
      const data = await safeApiFetch<LevelAssessmentResult>('/api/assess-level', {
        method: 'POST',
        body: { audioBase64, mimeType },
        timeoutMs: 30000,
      });
      if (!data.recommendedLevel) {
        throw new Error('Could not evaluate your speaking sample.');
      }
      setResult({
        ...data,
        recommendedLevel: normalizeLevel(data.recommendedLevel),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assessment failed. Please try again.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    setResult(null);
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
        stopStream();
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          setError('Recording was too short. Try speaking for 5 to 15 seconds.');
          return;
        }
        await runVoiceAssessment(blob, mimeType);
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission is required to assess your spoken English level. Allow mic access and try again.');
    }
  };

  const stopRecording = () => {
    setIsRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const currentMeta = LEARNING_LEVELS.find((l) => l.id === currentLevel) || LEARNING_LEVELS[0];
  const recommendedMeta = LEARNING_LEVELS.find((l) => l.id === result?.recommendedLevel);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="assessment-modal-title"
    >
      <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#111822] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="assessment-modal-title" className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Voice Level Assessment
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Current level: {currentMeta.label}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopStream();
              onClose();
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close assessment"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {!result ? (
            <>
              <div className="space-y-2">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Speak for 5–20 seconds to introduce yourself
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Say your name, what you do, and why you want to improve your English. Pure Assamese or Anglo-Assamese is completely welcome — if you are starting from zero, Linguora AI will place you at Level 0.
                </p>
              </div>

              <div className="flex flex-col items-center gap-3 py-7 px-4 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-center">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={isRecording ? stopRecording : startRecording}
                  className={`h-20 w-20 rounded-full flex items-center justify-center transition-transform active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700 ${
                    isRecording
                      ? 'bg-rose-600 text-white shadow-lg'
                      : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white shadow-lg'
                  }`}
                  aria-label={isRecording ? 'Stop recording' : 'Record voice sample'}
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-8 h-8 animate-spin" />
                  ) : isRecording ? (
                    <Square className="w-7 h-7 fill-current" />
                  ) : (
                    <Mic className="w-8 h-8" />
                  )}
                </button>
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {isAnalyzing
                    ? 'Listening and evaluating your level (Level 0–5)...'
                    : isRecording
                      ? `Recording · ${recordSeconds}s — tap Stop when finished`
                      : 'Tap the microphone to start speaking'}
                </span>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/60 p-4">
                <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                  Recommended Starting Level
                </p>
                <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {recommendedMeta?.label || result.recommendedLevel}
                </h3>
                {result.heardTranscript && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 italic">
                    Heard: “{result.heardTranscript}”
                  </p>
                )}
                <p className="text-sm text-slate-700 dark:text-slate-300 mt-1.5 leading-relaxed">
                  {result.confidenceSummary}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    What you did well
                  </p>
                  <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-400">
                    {result.strengths.map((s, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Next focus areas
                  </p>
                  <ul className="space-y-1 text-sm text-slate-600 dark:text-slate-400">
                    {result.focusAreas.map((f, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="text-teal-700 dark:text-teal-400 font-semibold">·</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {result.sampleCorrection?.improved && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50 dark:bg-slate-900/50 space-y-1">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Natural English phrasing
                  </p>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    “{result.sampleCorrection.improved}”
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {result.sampleCorrection.why}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setResult(null)}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Record Again
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyLevel(result.recommendedLevel);
                    onClose();
                  }}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  Set Level to {recommendedMeta?.badge || result.recommendedLevel}
                </button>
              </div>
            </div>
          )}

          {error && (
            <p className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-xl px-3.5 py-2.5">
              {error}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
