import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  Square,
  Volume2,
} from 'lucide-react';
import { LESSON_CURRICULUM } from '../data/curriculum';
import { LessonTurnResponse, LessonUnit, UserProfile } from '../types';
import { safeApiFetch } from '../utils/apiClient';
import {
  blobToBase64,
  speakAssameseWithFallback,
  speakTextWithTTS,
} from '../utils/audioUtils';

interface TodaysLessonViewProps {
  profile: UserProfile;
  lesson: LessonUnit;
  onCompleteLesson: (
    lesson: LessonUnit,
    mistakesDetected: string[]
  ) => Promise<void>;
  onSelectLesson: (lesson: LessonUnit) => void;
  onPracticeInSpeakingRoom: (lesson: LessonUnit) => void;
}

interface LessonChatItem {
  id: string;
  role: 'teacher' | 'student';
  english: string;
  assamese?: string;
  assameseScript?: string;
  examples?: string[];
  correction?: LessonTurnResponse['correction'];
  practiceQuestion?: string;
  stepNumber?: number;
  stepLabel?: string;
}

export const TodaysLessonView: React.FC<TodaysLessonViewProps> = ({
  profile,
  lesson,
  onCompleteLesson,
  onSelectLesson,
  onPracticeInSpeakingRoom,
}) => {
  const [chat, setChat] = useState<LessonChatItem[]>([]);
  const [stepNumber, setStepNumber] = useState(1);
  const [loading, setLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [readyToComplete, setReadyToComplete] = useState(false);
  const [completedNow, setCompletedNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [mistakesFound, setMistakesFound] = useState<string[]>([]);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const lessonScrollRef = useRef<HTMLDivElement | null>(null);
  const prevChatLenRef = useRef<number>(1);

  const isAlreadyCompleted = (profile.completedLessons || []).includes(lesson.id);
  const nextLessonInSequence = LESSON_CURRICULUM.find((l) => l.order === lesson.order + 1);

  // Initialize lesson immediately with structured Steps 1-4
  useEffect(() => {
    setCompletedNow(false);
    setReadyToComplete(false);
    setStepNumber(4);
    setError(null);
    setAudioNote(null);
    setMistakesFound([]);
    prevChatLenRef.current = 1;
    setChat([
      {
        id: `intro_${lesson.id}`,
        role: 'teacher',
        stepNumber: 4,
        stepLabel: 'Step 1–4: Learn & Speak',
        english: `Today we will learn: ${lesson.title}. ${lesson.conceptSummary}`,
        assamese: lesson.assameseIntro,
        assameseScript: lesson.assameseScriptIntro,
        examples: lesson.examples.map((ex) => `${ex.english} — ${ex.assamese}`),
        practiceQuestion: lesson.practicePrompt,
      },
    ]);

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [lesson]);

  // Internal container scroll ONLY when new turns are added (never scrolls window on mount)
  useEffect(() => {
    if (chat.length > prevChatLenRef.current && lessonScrollRef.current) {
      lessonScrollRef.current.scrollTop = lessonScrollRef.current.scrollHeight;
    }
    prevChatLenRef.current = chat.length;
  }, [chat]);

  const handlePlayEnglish = async (key: string, text: string, slow: boolean) => {
    setPlayingKey(key);
    setAudioNote(null);
    try {
      await speakTextWithTTS(text, {
        voiceName: profile.preferredVoice,
        level: slow ? 'level0' : profile.level,
        speechSpeed: slow ? 0.78 : 1.0,
        language: 'english',
      });
    } catch (err) {
      setAudioNote(err instanceof Error ? err.message : 'Could not play English audio.');
    } finally {
      setPlayingKey(null);
    }
  };

  const handlePlayAssamese = async (key: string, scriptText: string, romanFallback: string) => {
    setPlayingKey(key);
    setAudioNote(null);
    const result = await speakAssameseWithFallback(scriptText || romanFallback, {
      voiceName: profile.preferredVoice,
      speechSpeed: 0.9,
    });
    if (result.note) {
      setAudioNote(result.note);
    }
    setPlayingKey(null);
  };

  const submitSpokenAnswer = async (spokenTranscript: string) => {
    const clean = spokenTranscript.trim();
    if (!clean || loading) return;

    setError(null);
    setLoading(true);

    const studentEntry: LessonChatItem = {
      id: `st_${Date.now()}`,
      role: 'student',
      english: clean,
    };
    const nextHistory = [...chat, studentEntry];
    setChat(nextHistory);

    try {
      const data = await safeApiFetch<LessonTurnResponse>('/api/lesson/turn', {
        method: 'POST',
        body: {
          lessonTitle: lesson.title,
          lessonConcept: lesson.conceptSummary,
          level: lesson.level,
          userAnswer: clean,
          currentStep: Math.min(10, stepNumber + 2),
          history: nextHistory.slice(-10).map((item) => ({
            role: item.role === 'teacher' ? 'ai' : 'user',
            text: item.english,
          })),
        },
        timeoutMs: 30000,
      });

      if (data.correction?.hasMistake && data.correction.mistakeCategory) {
        setMistakesFound((prev) => Array.from(new Set([...prev, data.correction!.mistakeCategory!])));
      }

      const teacherEntry: LessonChatItem = {
        id: `tr_${Date.now()}`,
        role: 'teacher',
        stepNumber: data.stepNumber,
        stepLabel: data.stepLabel,
        english: data.englishSpoken,
        assamese: data.assameseExplanation,
        assameseScript: data.assameseScript,
        examples: data.examples,
        correction: data.correction,
        practiceQuestion: data.practiceQuestion,
      };
      setChat((prev) => [...prev, teacherEntry]);
      setStepNumber(data.stepNumber);
      if (data.lessonReadyToComplete || data.understoodConcept) {
        setReadyToComplete(true);
      }

      try {
        await speakTextWithTTS(data.englishSpoken, {
          voiceName: profile.preferredVoice,
          level: lesson.level,
          speechSpeed: lesson.level === 'level0' ? 0.85 : profile.speechSpeed,
          language: 'english',
        });
      } catch {
        // Text remains visible even if audio autoplay is restricted
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not evaluate your spoken answer.');
    } finally {
      setLoading(false);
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
        if (blob.size < 400) {
          setError('Recording was too short. Speak your answer clearly into the microphone.');
          return;
        }
        setLoading(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const tr = await safeApiFetch<{ transcript?: string }>('/api/transcribe', {
            method: 'POST',
            body: { audioBase64, mimeType },
            timeoutMs: 25000,
          });
          setLoading(false);
          if (tr.transcript?.trim()) {
            await submitSpokenAnswer(tr.transcript.trim());
          } else {
            setError('Could not catch your voice clearly. Please tap Speak Answer and try again.');
          }
        } catch (err) {
          setLoading(false);
          setError(err instanceof Error ? err.message : 'Voice transcription failed.');
        }
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError('Microphone permission is needed to speak your lesson answer. Allow mic access and try again.');
    }
  };

  const handleMarkCompleted = async () => {
    await onCompleteLesson(lesson, mistakesFound);
    setCompletedNow(true);
  };

  return (
    <div className="space-y-6 pb-8 max-w-4xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
            Today&apos;s Lesson · Lesson {lesson.order} of {LESSON_CURRICULUM.length} · Step {stepNumber}/10
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-1">
            {lesson.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Target: {lesson.targetStructure} · ~{lesson.estimatedMinutes} min · Voice-only practice
          </p>
        </div>

        <button
          type="button"
          onClick={() => onPracticeInSpeakingRoom(lesson)}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111822] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-500 flex items-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Mic className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
          Open in Live Voice Room
        </button>
      </div>

      {/* 3 Simple Reference Examples with Slow + Normal Audio */}
      <section className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              3 Clear Spoken Examples
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lesson.assameseScriptIntro} ({lesson.assameseIntro})
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void handlePlayAssamese('intro_as', lesson.assameseScriptIntro, lesson.assameseIntro)
            }
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 text-xs font-semibold flex items-center gap-1.5 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" />
            {playingKey === 'intro_as' ? 'Speaking Assamese...' : 'Hear Assamese Guide'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {lesson.examples.map((ex, idx) => (
            <div
              key={idx}
              className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-1">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {ex.english}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {ex.assameseScript}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {ex.assamese}
                </p>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={() => void handlePlayEnglish(`slow_${idx}`, ex.english, true)}
                  className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {playingKey === `slow_${idx}` ? 'Playing...' : 'Slow (0.8x)'}
                </button>
                <span className="text-slate-300 dark:text-slate-600">·</span>
                <button
                  type="button"
                  onClick={() => void handlePlayEnglish(`norm_${idx}`, ex.english, false)}
                  className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline"
                >
                  {playingKey === `norm_${idx}` ? 'Playing...' : 'Normal'}
                </button>
              </div>
            </div>
          ))}
        </div>

        {audioNote && (
          <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl px-3.5 py-2">
            {audioNote}
          </p>
        )}
      </section>

      {/* Interactive 10-Step Guided Voice Practice */}
      <section className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200/90 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Voice Practice with Your AI Teacher
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Speak aloud in English, Assamese, or Anglo-Assamese — your teacher responds and guides every step
            </p>
          </div>
          {(isAlreadyCompleted || completedNow) && (
            <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4" />
              Completed
            </span>
          )}
        </div>

        <div ref={lessonScrollRef} className="p-5 space-y-4 max-h-[460px] overflow-y-auto">
          {chat.map((item) => (
            <div key={item.id} className="space-y-2.5">
              <div className={`flex flex-col ${item.role === 'student' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-2 ${
                    item.role === 'student'
                      ? 'bg-teal-700 dark:bg-teal-600 text-white rounded-br-md'
                      : 'bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 rounded-bl-md'
                  }`}
                >
                  {item.stepLabel && (
                    <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400">
                      {item.stepLabel}
                    </p>
                  )}
                  <p>{item.english}</p>

                  {item.assamese && (
                    <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 space-y-0.5 text-xs text-slate-600 dark:text-slate-300">
                      {item.assameseScript && <p className="font-medium">{item.assameseScript}</p>}
                      <p>{item.assamese}</p>
                    </div>
                  )}

                  {item.practiceQuestion && (
                    <p className="pt-1 font-semibold text-teal-800 dark:text-teal-300">
                      Speak aloud: {item.practiceQuestion}
                    </p>
                  )}
                </div>

                {item.role === 'teacher' && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 px-1 text-xs">
                    <button
                      type="button"
                      onClick={() => void handlePlayEnglish(`s_${item.id}`, item.english, true)}
                      className="font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      Slow English
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePlayEnglish(`n_${item.id}`, item.english, false)}
                      className="font-medium text-slate-600 dark:text-slate-400 hover:underline"
                    >
                      Normal Speed
                    </button>
                    {(item.assameseScript || item.assamese) && (
                      <button
                        type="button"
                        onClick={() =>
                          void handlePlayAssamese(
                            `as_${item.id}`,
                            item.assameseScript || '',
                            item.assamese || ''
                          )
                        }
                        className="font-medium text-sky-700 dark:text-sky-400 hover:underline"
                      >
                        Hear Assamese
                      </button>
                    )}
                  </div>
                )}
              </div>

              {item.correction?.hasMistake && (
                <div className="rounded-xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200 dark:border-teal-900/70 p-4 space-y-1.5 text-xs">
                  <p className="font-semibold text-teal-800 dark:text-teal-300">
                    Natural English Sentence
                  </p>
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    “{item.correction.corrected}”
                  </p>
                  <p className="text-slate-700 dark:text-slate-300">{item.correction.explanation}</p>
                  {(item.correction.assameseScript || item.correction.assameseTip) && (
                    <p className="text-slate-600 dark:text-slate-400">
                      Assamese: {item.correction.assameseScript} {item.correction.assameseTip}
                    </p>
                  )}
                  {item.correction.shouldRepeat && (
                    <p className="font-medium text-teal-800 dark:text-teal-300">
                      Tap the microphone below and repeat “{item.correction.corrected}” aloud!
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>

        {error && (
          <div className="mx-5 mb-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 100% Voice-Only Answer Bar (Zero Text Input!) */}
        <div className="p-4 sm:p-5 border-t border-slate-200/90 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-950/40 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-center sm:text-left">
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {loading
                ? 'Your teacher is listening and preparing feedback...'
                : isRecording
                  ? `Recording your spoken answer · ${recordSeconds}s`
                  : 'Speak your answer aloud (English, Assamese, or Anglo-Assamese)'}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {isRecording
                ? 'Tap Stop & Check when you finish your sentence.'
                : 'No typing needed — tap the microphone and speak naturally.'}
            </p>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void handleToggleRecord()}
            className={`min-h-[48px] px-6 py-2.5 rounded-2xl text-sm font-semibold text-white flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-55 ${
              isRecording
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
            }`}
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Checking...
              </>
            ) : isRecording ? (
              <>
                <Square className="w-4 h-4 fill-current" />
                Stop &amp; Check ({recordSeconds}s)
              </>
            ) : (
              <>
                <Mic className="w-4 h-4" />
                Speak Your Answer
              </>
            )}
          </button>
        </div>
      </section>

      {/* Complete Lesson & Move to Next Lesson */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-5">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {completedNow || isAlreadyCompleted
              ? 'Great job! This lesson is saved in your progress.'
              : readyToComplete
                ? 'You understood this concept! Ready to mark complete?'
                : 'Practice speaking at least one answer above before advancing.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            SpeakUp AI saves your completed lessons to your account automatically.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {!completedNow && !isAlreadyCompleted && (
            <button
              type="button"
              onClick={() => void handleMarkCompleted()}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              Mark Lesson Complete
            </button>
          )}
          {nextLessonInSequence && (
            <button
              type="button"
              onClick={() => onSelectLesson(nextLessonInSequence)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              Next: {nextLessonInSequence.shortTitle}
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
