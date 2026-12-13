import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Mic,
  Send,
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
  const [answerInput, setAnswerInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [readyToComplete, setReadyToComplete] = useState(false);
  const [completedNow, setCompletedNow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const [playingKey, setPlayingKey] = useState<string | null>(null);
  const [mistakesFound, setMistakesFound] = useState<string[]>([]);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const isAlreadyCompleted = (profile.completedLessons || []).includes(lesson.id);
  const nextLessonInSequence = LESSON_CURRICULUM.find((l) => l.order === lesson.order + 1);

  // Initialize lesson immediately with structured Steps 1-4 (zero wait!)
  useEffect(() => {
    setCompletedNow(false);
    setReadyToComplete(false);
    setStepNumber(4);
    setError(null);
    setAudioNote(null);
    setMistakesFound([]);
    setChat([
      {
        id: `intro_${lesson.id}`,
        role: 'teacher',
        stepNumber: 4,
        stepLabel: 'Step 1–4: Learn & Try',
        english: `Today we will learn: ${lesson.title}. ${lesson.conceptSummary}`,
        assamese: lesson.assameseIntro,
        assameseScript: lesson.assameseScriptIntro,
        examples: lesson.examples.map((ex) => `${ex.english} — ${ex.assamese}`),
        practiceQuestion: lesson.practicePrompt,
      },
    ]);

    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [lesson]);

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

  const submitStudentAnswer = async (spokenOrTyped: string) => {
    const clean = spokenOrTyped.trim();
    if (!clean || loading) return;

    setError(null);
    setAnswerInput('');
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          lessonTitle: lesson.title,
          lessonConcept: lesson.conceptSummary,
          level: lesson.level,
          userAnswer: clean,
          currentStep: Math.min(10, stepNumber + 2),
          history: nextHistory.slice(-10).map((item) => ({
            role: item.role === 'teacher' ? 'ai' : 'user',
            text: item.english,
          })),
        }),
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

      // Speak the teacher's English response aloud automatically at beginner-friendly speed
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
      setError(err instanceof Error ? err.message : 'Could not evaluate your answer.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleRecord = async () => {
    if (isRecording) {
      setIsRecording(false);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
      return;
    }

    setError(null);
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
          setError('Recording was too short. Try speaking your answer clearly.');
          return;
        }
        setLoading(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const tr = await safeApiFetch<{ transcript?: string }>('/api/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType }),
          });
          setLoading(false);
          if (tr.transcript?.trim()) {
            await submitStudentAnswer(tr.transcript.trim());
          } else {
            setError('Could not catch your voice clearly. Please speak again or type below.');
          }
        } catch (err) {
          setLoading(false);
          setError(err instanceof Error ? err.message : 'Voice transcription failed.');
        }
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setError('Microphone permission is needed to speak your answer, or you can type below.');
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
          <p className="text-xs font-semibold text-indigo-600 dark:text-indigo-400">
            Today&apos;s Lesson · Lesson {lesson.order} of {LESSON_CURRICULUM.length} · Step {stepNumber}/10
          </p>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white mt-1">
            {lesson.title}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Target: {lesson.targetStructure} · ~{lesson.estimatedMinutes} min
          </p>
        </div>

        <button
          type="button"
          onClick={() => onPracticeInSpeakingRoom(lesson)}
          className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 flex items-center gap-2 transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          <Mic className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
          Open in Live Voice Room
        </button>
      </div>

      {/* 3 Simple Reference Examples with Slow + Normal Audio */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              3 Simple Examples
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {lesson.assameseScriptIntro} ({lesson.assameseIntro})
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              void handlePlayAssamese('intro_as', lesson.assameseScriptIntro, lesson.assameseIntro)
            }
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-medium flex items-center gap-1.5 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors whitespace-nowrap"
          >
            <Volume2 className="w-3.5 h-3.5" />
            {playingKey === 'intro_as' ? 'Speaking Assamese...' : 'Hear Assamese Guide'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {lesson.examples.map((ex, idx) => (
            <div
              key={idx}
              className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col justify-between gap-3"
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
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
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

      {/* Interactive 10-Step Guided Teacher Conversation */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Interactive Practice with Your AI Teacher
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Speak or type in English, Assamese, or Anglo-Assamese — your teacher guides every step
            </p>
          </div>
          {(isAlreadyCompleted || completedNow) && (
            <span className="flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
              <CheckCircle2 className="w-4 h-4" />
              Completed
            </span>
          )}
        </div>

        <div className="p-5 space-y-4 max-h-[460px] overflow-y-auto">
          {chat.map((item) => (
            <div key={item.id} className="space-y-2.5">
              <div className={`flex flex-col ${item.role === 'student' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed space-y-2 ${
                    item.role === 'student'
                      ? 'bg-indigo-600 text-white rounded-br-md'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-md'
                  }`}
                >
                  {item.stepLabel && (
                    <p className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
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
                    <p className="pt-1 font-semibold text-indigo-700 dark:text-indigo-300">
                      Your turn: {item.practiceQuestion}
                    </p>
                  )}
                </div>

                {item.role === 'teacher' && (
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 px-1 text-xs">
                    <button
                      type="button"
                      onClick={() => void handlePlayEnglish(`s_${item.id}`, item.english, true)}
                      className="font-medium text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1"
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
                        className="font-medium text-violet-600 dark:text-violet-400 hover:underline"
                      >
                        Hear Assamese
                      </button>
                    )}
                  </div>
                )}
              </div>

              {item.correction?.hasMistake && (
                <div className="rounded-xl bg-indigo-50/75 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-900/70 p-4 space-y-1.5 text-xs">
                  <p className="font-semibold text-indigo-800 dark:text-indigo-300">
                    Correct English Sentence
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
                    <p className="font-medium text-indigo-700 dark:text-indigo-300">
                      Please try saying “{item.correction.corrected}” out loud now!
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

        {/* Speak or Type Answer Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitStudentAnswer(answerInput);
          }}
          className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center gap-2"
        >
          <button
            type="button"
            disabled={loading}
            onClick={() => void handleToggleRecord()}
            aria-label={isRecording ? 'Stop speaking' : 'Speak your answer'}
            className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-white transition-colors shrink-0 ${
              isRecording
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {isRecording ? <Square className="w-4 h-4 fill-current" /> : <Mic className="w-5 h-5" />}
          </button>

          <input
            type="text"
            value={answerInput}
            onChange={(e) => setAnswerInput(e.target.value)}
            placeholder={
              isRecording
                ? 'Listening... tap the red button when you finish speaking'
                : 'Speak with mic or type your answer (English / Assamese)...'
            }
            className="flex-1 min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />

          <button
            type="submit"
            disabled={loading || !answerInput.trim()}
            aria-label="Submit answer"
            className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white disabled:opacity-45 flex items-center justify-center transition-colors shrink-0"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
          </button>
        </form>
      </section>

      {/* Complete Lesson & Move to Next Lesson */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            {completedNow || isAlreadyCompleted
              ? 'Great job! This lesson is saved in your progress.'
              : readyToComplete
                ? 'You understood this concept! Ready to mark complete?'
                : 'Answer at least one practice question above before advancing.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            SpeakUp AI remembers your completed lessons and resumes here next time.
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
              className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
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
