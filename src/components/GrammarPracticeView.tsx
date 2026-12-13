import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, RefreshCw, Volume2, X } from 'lucide-react';
import { GrammarQuestion, UserProfile } from '../types';
import { speakTextWithTTS } from '../utils/audioUtils';

interface GrammarPracticeViewProps {
  profile: UserProfile;
  onPracticeCompleted: (correctionsLearned: number) => Promise<void>;
}

const GRAMMAR_FOCUS_AREAS = [
  'Mixed Essentials',
  'Past & Future Tenses',
  'Prepositions & Articles',
  'Anglo-Assamese to English',
  'Natural Daily Phrasing',
];

export const GrammarPracticeView: React.FC<GrammarPracticeViewProps> = ({
  profile,
  onPracticeCompleted,
}) => {
  const [focus, setFocus] = useState(GRAMMAR_FOCUS_AREAS[0]);
  const [questions, setQuestions] = useState<GrammarQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [recordedBatch, setRecordedBatch] = useState(false);

  const loadExercises = useCallback(async (selectedFocus: string) => {
    setLoading(true);
    setError(null);
    setAnswers({});
    setRecordedBatch(false);
    try {
      const res = await fetch('/api/practice/grammar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: profile.level, focus: selectedFocus }),
      });
      const data = (await res.json()) as { questions?: GrammarQuestion[]; error?: string };
      if (!res.ok || !data.questions?.length) {
        throw new Error(data.error || 'Could not load grammar practice.');
      }
      setQuestions(data.questions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load grammar exercises.');
    } finally {
      setLoading(false);
    }
  }, [profile.level]);

  useEffect(() => {
    void loadExercises(focus);
  }, [focus, loadExercises]);

  const handleSelectOption = async (q: GrammarQuestion, opt: string) => {
    if (answers[q.id]) return;
    const next = { ...answers, [q.id]: opt };
    setAnswers(next);

    if (Object.keys(next).length === questions.length && !recordedBatch) {
      setRecordedBatch(true);
      const correctCount = questions.filter((item) => next[item.id] === item.correctAnswer).length;
      await onPracticeCompleted(Math.max(1, correctCount));
    }
  };

  const handleSpeak = async (id: string, sentence: string) => {
    setPlayingId(id);
    try {
      await speakTextWithTTS(sentence, {
        voiceName: profile.preferredVoice,
        level: profile.level,
        speechSpeed: profile.speechSpeed,
      });
    } catch {
      // ignore
    } finally {
      setPlayingId(null);
    }
  };

  const answeredCount = Object.keys(answers).length;
  const scoreCount = questions.filter((q) => answers[q.id] === q.correctAnswer).length;

  return (
    <div className="space-y-6 pb-8 max-w-4xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Grammar Practice
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Fix real spoken-English patterns and hear each natural sentence aloud.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadExercises(focus)}
          disabled={loading}
          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Fresh Drill Set
        </button>
      </div>

      {/* Focus Area Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 overflow-x-auto">
        {GRAMMAR_FOCUS_AREAS.map((area) => (
          <button
            key={area}
            type="button"
            onClick={() => setFocus(area)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              focus === area
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {area}
          </button>
        ))}
      </div>

      {answeredCount > 0 && (
        <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 px-1">
          <span>
            Progress: <strong className="font-mono-num">{answeredCount}/{questions.length}</strong> answered
          </span>
          <span>
            Score: <strong className="font-mono-num text-indigo-600 dark:text-indigo-400">{scoreCount}/{answeredCount}</strong> correct
          </span>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      {loading ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 flex items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
          Creating {profile.level} grammar drills...
        </div>
      ) : (
        <div className="space-y-4">
          {questions.map((q, index) => {
            const chosen = answers[q.id];
            const isAnswered = Boolean(chosen);
            return (
              <article
                key={q.id}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4"
              >
                <div className="space-y-1">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    0{index + 1}. {q.category}
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300">{q.prompt}</p>
                  <p className="text-base font-semibold text-slate-900 dark:text-white pt-1">
                    “{q.brokenSentence}”
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  {q.options.map((opt) => {
                    const isPicked = chosen === opt;
                    const isCorrect = opt === q.correctAnswer;
                    let cls =
                      'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:border-indigo-400 text-slate-800 dark:text-slate-200';
                    if (isAnswered) {
                      if (isCorrect) {
                        cls =
                          'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200';
                      } else if (isPicked) {
                        cls =
                          'border-rose-400 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200';
                      } else {
                        cls =
                          'border-slate-200 dark:border-slate-800 opacity-55 text-slate-600 dark:text-slate-400';
                      }
                    }

                    return (
                      <button
                        key={opt}
                        type="button"
                        disabled={isAnswered}
                        onClick={() => void handleSelectOption(q, opt)}
                        className={`min-h-[44px] w-full text-left px-4 py-2.5 rounded-xl border text-sm font-medium transition-colors flex items-center justify-between gap-3 ${cls}`}
                      >
                        <span>{opt}</span>
                        {isAnswered && isCorrect && (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                        {isAnswered && isPicked && !isCorrect && (
                          <X className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>

                {isAnswered && (
                  <div className="rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/60 p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-indigo-800 dark:text-indigo-300">
                        Why this sounds natural
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSpeak(q.id, q.correctAnswer)}
                        className="flex items-center gap-1 font-medium text-indigo-700 dark:text-indigo-300 hover:underline"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        {playingId === q.id ? 'Playing...' : 'Hear Sentence'}
                      </button>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 leading-relaxed text-sm">
                      {q.explanation}
                    </p>
                    {profile.assameseHelp && q.assameseNote && (
                      <p className="text-slate-600 dark:text-slate-400">
                        Assamese tip: {q.assameseNote}
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
