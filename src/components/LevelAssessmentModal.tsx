import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, Square, Volume2, X } from 'lucide-react';
import { LEARNING_LEVELS } from '../data/curriculum';
import { LearningLevel, LevelAssessmentResult, normalizeLevel } from '../types';
import { safeApiFetch } from '../utils/apiClient';
import { blobToBase64 } from '../utils/audioUtils';

interface LevelAssessmentModalProps {
  isOpen: boolean;
  currentLevel: LearningLevel;
  onClose: () => void;
  onApplyLevel: (level: LearningLevel, result: LevelAssessmentResult) => void;
}

type AssessmentStage = {
  title: string;
  description: string;
  prompt: string;
  target: string;
  maxSeconds: number;
};

type RecordedStage = {
  prompt: string;
  audioBlob: Blob;
  mimeType: string;
};

const STAGES: AssessmentStage[] = [
  {
    title: 'Warm-up & fluency',
    description: 'Introduce yourself naturally. Assamese or Anglo-Assamese is welcome if you need it.',
    prompt: 'Tell me your name, what you do or study, what you enjoy, and why you want to improve your English.',
    target: 'Speak for about 20–30 seconds.',
    maxSeconds: 45,
  },
  {
    title: 'Read aloud',
    description: 'Read the passage clearly. Focus on clear sounds, word endings, rhythm and natural pauses.',
    prompt: 'Thirty thoughtful students gathered near the railway station. They shared fresh ideas, asked questions, and thanked their teacher. A little practice every day can make speaking clearer and more confident.',
    target: 'Read the full passage aloud.',
    maxSeconds: 45,
  },
  {
    title: 'Listening & quick reply',
    description: 'Listen to the short situation, then answer naturally in English. You may ask for the prompt to be repeated.',
    prompt: 'You are in a small shop. The shopkeeper says: “Hello! We have two sizes. What are you looking for, and would you like to try it?” Reply as if you are speaking to the shopkeeper.',
    target: 'Answer in 1–3 natural sentences.',
    maxSeconds: 40,
  },
  {
    title: 'Opinion & extended speaking',
    description: 'Share your thoughts. Give a reason and an example if you can.',
    prompt: 'Do you think students should learn practical skills at school? Explain your opinion and give one example.',
    target: 'Speak for 30–60 seconds.',
    maxSeconds: 60,
  },
];

export const LevelAssessmentModal: React.FC<LevelAssessmentModalProps> = ({
  isOpen,
  currentLevel,
  onClose,
  onApplyLevel,
}) => {
  const [stageIndex, setStageIndex] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<LevelAssessmentResult | null>(null);
  const [completedStages, setCompletedStages] = useState(0);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const recordedStagesRef = useRef<RecordedStage[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const stopStream = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const resetAssessment = () => {
    stopStream();
    recordedStagesRef.current = [];
    setStageIndex(0);
    setCompletedStages(0);
    setRecordSeconds(0);
    setResult(null);
    setError(null);
    setIsRecording(false);
    setIsAnalyzing(false);
  };

  const speakPrompt = () => {
    if (!('speechSynthesis' in window)) {
      setError('Audio playback is not supported in this browser. Please read the prompt on screen.');
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(STAGES[stageIndex].prompt);
    utterance.lang = 'en-IN';
    utterance.rate = 0.88;
    window.speechSynthesis.speak(utterance);
  };

  const submitAssessment = async (recordings: RecordedStage[]) => {
    setIsAnalyzing(true);
    setError(null);
    try {
      const stages = await Promise.all(recordings.map(async (stage, index) => ({
        stage: index + 1,
        prompt: stage.prompt,
        audioBase64: await blobToBase64(stage.audioBlob),
        mimeType: stage.mimeType,
      })));
      const data = await safeApiFetch<LevelAssessmentResult>('/api/assess-level', {
        method: 'POST',
        body: { stages },
        timeoutMs: 60000,
      });
      if (!data.recommendedLevel || !data.cefrLevel || !data.scores) {
        throw new Error('The assessment result was incomplete. Please record the four stages again.');
      }
      setResult({
        ...data,
        recommendedLevel: normalizeLevel(data.recommendedLevel),
        blockers: Array.isArray(data.blockers) ? data.blockers.slice(0, 3) : [],
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Assessment failed. Please check your connection and retry.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    setRecordSeconds(0);
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        throw new Error('Voice recording is not supported here. Open Linguora AI in an up-to-date browser and allow microphone access.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const preferredType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = preferredType ? new MediaRecorder(stream, { mimeType: preferredType }) : new MediaRecorder(stream);
      const mimeType = recorder.mimeType || preferredType || 'audio/webm';
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        stopStream();
        setIsRecording(false);
        setError('The microphone recording stopped unexpectedly. Please try this stage again.');
      };
      recorder.onstop = async () => {
        stopStream();
        const blob = new Blob(chunksRef.current, { type: mimeType });
        if (blob.size < 500) {
          setError('I could not hear enough speech. Please record this stage again.');
          return;
        }
        const nextRecordings = [...recordedStagesRef.current, { prompt: STAGES[stageIndex].prompt, audioBlob: blob, mimeType }];
        recordedStagesRef.current = nextRecordings;
        setCompletedStages(nextRecordings.length);
        if (nextRecordings.length === STAGES.length) {
          await submitAssessment(nextRecordings);
        } else {
          setStageIndex(nextRecordings.length);
          setRecordSeconds(0);
        }
      };

      recorderRef.current = recorder;
      recorder.start(250);
      setIsRecording(true);
      let elapsed = 0;
      timerRef.current = window.setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= STAGES[stageIndex].maxSeconds) {
          if (timerRef.current !== null) window.clearInterval(timerRef.current);
          timerRef.current = null;
          if (recorderRef.current?.state === 'recording') {
            setIsRecording(false);
            recorderRef.current.stop();
          }
        }
      }, 1000);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      setError(message || 'Microphone permission is required. Allow microphone access in your browser settings, then try again.');
      setIsRecording(false);
      stopStream();
    }
  };

  const stopRecording = () => {
    setIsRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
  };

  const currentMeta = LEARNING_LEVELS.find((level) => level.id === currentLevel) || LEARNING_LEVELS[0];
  const recommendedMeta = LEARNING_LEVELS.find((level) => level.id === result?.recommendedLevel);
  const scoreRows = result?.scores
    ? [
        ['Fluency', result.scores.fluency],
        ['Grammar', result.scores.grammar],
        ['Pronunciation', result.scores.pronunciation],
        ['Vocabulary', result.scores.vocabulary],
      ] as const
    : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4" role="dialog" aria-modal="true" aria-labelledby="assessment-modal-title">
      <div className="w-full max-w-xl rounded-3xl bg-white dark:bg-[#111822] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 id="assessment-modal-title" className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">Your English level check</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">Current learning level: {currentMeta.label}</p>
          </div>
          <button type="button" onClick={() => { stopStream(); onClose(); }} className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close assessment"><X className="w-5 h-5" /></button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          {!result ? (
            <>
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">Four short speaking stages</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Your level is based on the complete assessment, not one sentence.</p>
                </div>
                <span className="text-xs font-bold text-teal-700 dark:text-teal-300">{completedStages}/4 complete</span>
              </div>
              <div className="grid grid-cols-4 gap-2" aria-label="Assessment progress">
                {STAGES.map((stage, index) => (
                  <div key={stage.title} className={`h-1.5 rounded-full ${index < completedStages ? 'bg-teal-600' : index === stageIndex ? 'bg-teal-300 dark:bg-teal-700' : 'bg-slate-200 dark:bg-slate-700'}`} />
                ))}
              </div>

              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">Stage {stageIndex + 1} of 4</span>
                  <span className="text-xs text-slate-500">{STAGES[stageIndex].target}</span>
                </div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{STAGES[stageIndex].title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">{STAGES[stageIndex].description}</p>
                <div className="rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4">
                  <p className="text-sm leading-relaxed text-slate-800 dark:text-slate-100">{STAGES[stageIndex].prompt}</p>
                  {stageIndex === 1 || stageIndex === 2 ? (
                    <button type="button" onClick={speakPrompt} className="mt-3 inline-flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-teal-300"><Volume2 className="w-4 h-4" /> Listen to the prompt</button>
                  ) : null}
                </div>
                <div className="flex flex-col items-center gap-3 py-4">
                  <button type="button" disabled={isAnalyzing} onClick={isRecording ? stopRecording : startRecording} className={`h-20 w-20 rounded-full flex items-center justify-center transition-transform active:scale-95 ${isRecording ? 'bg-rose-600 text-white' : 'bg-teal-700 hover:bg-teal-800 text-white'}`} aria-label={isRecording ? 'Stop recording' : 'Start stage recording'}>
                    {isAnalyzing ? <Loader2 className="w-8 h-8 animate-spin" /> : isRecording ? <Square className="w-7 h-7 fill-current" /> : <Mic className="w-8 h-8" />}
                  </button>
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 text-center">
                    {isAnalyzing ? 'AI is evaluating all four stages…' : isRecording ? `Recording · ${recordSeconds}s — tap to finish` : completedStages === 3 ? 'Tap to record your final answer' : 'Tap the microphone and speak'}
                  </span>
                </div>
                {completedStages > 0 && completedStages < 4 && (
                  <button type="button" onClick={() => { setStageIndex(completedStages - 1); recordedStagesRef.current = recordedStagesRef.current.slice(0, -1); setCompletedStages(completedStages - 1); }} className="text-xs text-slate-500 underline">Redo previous stage</button>
                )}
              </section>
            </>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800/60 p-4">
                <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">Your estimated CEFR level</p>
                <div className="flex items-baseline gap-2 mt-1">
                  <h3 className="font-display text-3xl font-bold text-slate-900 dark:text-white">{result.cefrLevel}</h3>
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">{recommendedMeta?.label || result.recommendedLevel}</span>
                </div>
                {result.heardTranscript && <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 italic">Heard: “{result.heardTranscript}”</p>}
                <p className="text-sm text-slate-700 dark:text-slate-300 mt-2 leading-relaxed">{result.confidenceSummary}</p>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-3">
                <h4 className="font-semibold text-sm text-slate-900 dark:text-white">Speaking skill scorecard</h4>
                {scoreRows.map(([label, score]) => (
                  <div key={label}>
                    <div className="flex justify-between text-xs mb-1"><span className="text-slate-600 dark:text-slate-300">{label}</span><strong className="text-slate-900 dark:text-white">{score}/100</strong></div>
                    <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><div className="h-full rounded-full bg-teal-600" style={{ width: `${score}%` }} /></div>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Your strengths</p>
                  <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">{result.strengths.map((item, index) => <li key={index} className="flex items-start gap-2"><Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" /><span>{item}</span></li>)}</ul>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Your next focus areas</p>
                  <ul className="space-y-1.5 text-sm text-slate-600 dark:text-slate-400">{result.focusAreas.map((item, index) => <li key={index} className="text-slate-600 dark:text-slate-400">• {item}</li>)}</ul>
                </div>
              </div>

              {!!result.blockers?.length && <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 p-3.5"><p className="text-xs font-semibold text-amber-900 dark:text-amber-200 mb-2">Top things holding you back</p><ul className="space-y-1 text-sm text-amber-900 dark:text-amber-100">{result.blockers.map((item, index) => <li key={index}>{index + 1}. {item}</li>)}</ul></div>}

              {result.sampleCorrection?.improved && <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 bg-slate-50 dark:bg-slate-900/50 space-y-1"><p className="text-xs font-medium text-slate-500 dark:text-slate-400">A more natural way to say it</p><p className="text-sm font-medium text-slate-900 dark:text-slate-100">“{result.sampleCorrection.improved}”</p><p className="text-xs text-slate-600 dark:text-slate-400">{result.sampleCorrection.why}</p></div>}

              <div className="flex flex-wrap justify-end gap-3 pt-2">
                <button type="button" onClick={resetAssessment} className="min-h-[42px] px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800">Retake test</button>
                <button type="button" onClick={() => { onApplyLevel(result.recommendedLevel, result); onClose(); }} className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold">Start learning at {result.cefrLevel}</button>
              </div>
            </div>
          )}

          {error && <div role="alert" className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-xl px-3.5 py-2.5">{error}</div>}
        </div>
      </div>
    </div>
  );
};
