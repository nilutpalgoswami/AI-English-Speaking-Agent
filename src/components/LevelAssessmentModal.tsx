import React, { useRef, useState } from 'react';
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
  const [sampleText, setSampleText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LevelAssessmentResult | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  if (!isOpen) return null;

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  const startRecording = async () => {
    setError(null);
    setResult(null);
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
        await runAssessment({ audioBlob: blob, mimeType });
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setError('Microphone permission is needed to record your speaking sample, or you can type below.');
    }
  };

  const stopRecording = () => {
    setIsRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
  };

  const runAssessment = async (opts: { audioBlob?: Blob; mimeType?: string; text?: string }) => {
    setIsAnalyzing(true);
    setError(null);
    try {
      const payload: Record<string, string> = {};
      if (opts.audioBlob) {
        payload.audioBase64 = await blobToBase64(opts.audioBlob);
        payload.mimeType = opts.mimeType || 'audio/webm';
      }
      if (opts.text) {
        payload.sampleText = opts.text;
      }

      const data = await safeApiFetch<LevelAssessmentResult>('/api/assess-level', {
        method: 'POST',
        body: payload,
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

  const handleTextAssess = () => {
    if (sampleText.trim().length < 4) {
      setError('Please speak or type at least one short sentence (Assamese or English is fine).');
      return;
    }
    void runAssessment({ text: sampleText.trim() });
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
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="assessment-modal-title" className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Speaking Level Assessment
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
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            aria-label="Close assessment"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {!result ? (
            <>
              <div className="space-y-2">
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Introduce yourself in 1–3 sentences
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Tell SpeakUp AI your name, what you do, and why you want to learn English. Pure Assamese or Anglo-Assamese is completely fine—if you are starting from zero, we will place you at Level 0.
                </p>
              </div>

              <div className="flex flex-col items-center gap-3 py-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/60">
                <button
                  type="button"
                  disabled={isAnalyzing}
                  onClick={isRecording ? stopRecording : startRecording}
                  className={`h-16 w-16 rounded-full flex items-center justify-center transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 ${
                    isRecording
                      ? 'bg-rose-600 text-white shadow-lg shadow-rose-600/30 scale-105'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-600/25'
                  }`}
                  aria-label={isRecording ? 'Stop recording' : 'Record voice sample'}
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-7 h-7 animate-spin" />
                  ) : isRecording ? (
                    <Square className="w-6 h-6 fill-current" />
                  ) : (
                    <Mic className="w-7 h-7" />
                  )}
                </button>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                  {isAnalyzing
                    ? 'Evaluating your speaking level...'
                    : isRecording
                      ? 'Listening... tap to stop and evaluate'
                      : 'Tap to record a short voice sample'}
                </span>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Or type how you naturally speak
                </label>
                <textarea
                  rows={3}
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  placeholder="Example: Moi English najanu, kintu moi zero pora xikibo bisaru."
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={isAnalyzing || !sampleText.trim()}
                    onClick={handleTextAssess}
                    className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-indigo-600 text-white text-sm font-medium hover:bg-slate-800 dark:hover:bg-indigo-500 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    Evaluate Sample
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800/60 p-4">
                <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  Recommended Starting Level
                </p>
                <h3 className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                  {recommendedMeta?.label || result.recommendedLevel}
                </h3>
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
                        <span className="text-indigo-600 dark:text-indigo-400 font-semibold">·</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {result.sampleCorrection?.improved && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50 dark:bg-slate-800/40 space-y-1">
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
                  className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Try Again
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApplyLevel(result.recommendedLevel);
                    onClose();
                  }}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium transition-colors whitespace-nowrap"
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
