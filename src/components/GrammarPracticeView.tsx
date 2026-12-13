import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, RefreshCw, Volume2, X } from 'lucide-react';
import { LEARNING_LEVELS } from '../data/curriculum';
import { GrammarQuestion, UserProfile } from '../types';
import { safeApiFetch } from '../utils/apiClient';
import { speakAssameseWithFallback, speakTextWithTTS } from '../utils/audioUtils';

interface GrammarPracticeViewProps {
  profile: UserProfile;
  onPracticeCompleted: (correctionsLearned: number) => Promise<void>;
}

const GRAMMAR_FOCUS_AREAS = [
  'Beginner Basics (is/am/are)',
  'Nouns, Verbs & Articles',
  'Past & Future Tenses',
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
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [recordedBatch, setRecordedBatch] = useState(false);

  const levelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];

  const loadExercises = useCallback(async (selectedFocus: string) => {
    setLoading(true);
    setError(null);
    setAnswers({});
    setRecordedBatch(false);
    try {
      const data = await safeApiFetch<{ questions?: GrammarQuestion[] }>('/api/practice/grammar', {
        method: 'POST',
        body: { level: profile.level, focus: selectedFocus },
        timeoutMs: 25000,
      });
      if (!data.questions?.length) {
        throw new Error('Could not load grammar practice.');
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
      try {
        await onPracticeCompleted(Math.max(1, correctCount));
      } catch (err) {
        setRecordedBatch(false);
        setError(err instanceof Error ? err.message : 'Could not save grammar progress.');
      }
    }
  };

  const handleSpeak = async (id: string, sentence: string, speed: number) => {
    setPlayingId(id);
    setAudioNote(null);
    try {
      await speakTextWithTTS(sentence, {
        voiceName: profile.preferredVoice,
        level: profile.level,
        speechSpeed: speed,
        language: 'english',
      });
    } catch (err) {
      setAudioNote(err instanceof Error ? err.message : 'Could not play English audio.');
    } finally {
      setPlayingId(null);
    }
  };

  const handleSpeakAssamese = async (id: string, note: string) => {
    setPlayingId(id);
    setAudioNote(null);
    try {
      const res = await speakAssameseWithFallback(note, {
        voiceName: profile.preferredVoice,
        speechSpeed: 0.9,
      });
      if (res.note) setAudioNote(res.note);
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
            {levelMeta.shortLabel} · Fix real spoken-English patterns with clear audio playback and Assamese explanations.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadExercises(focus)}
          disabled={loading}
          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111822] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-500 flex items-center gap-2 transition-colors self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Fresh Drill Set
        </button>
      </div>

      {/* Focus Area Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/80 overflow-x-auto">
        {GRAMMAR_FOCUS_AREAS.map((area) => (
          <button
            key={area}
            type="button"
            onClick={() => setFocus(area)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              focus === area
                ? 'bg-white dark:bg-[#111822] text-slate-900 dark:text-white shadow-sm'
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
            Score: <strong className="font-mono-num text-teal-700 dark:text-teal-400">{scoreCount}/{answeredCount}</strong> correct
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadExercises(focus)}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Retry
          </button>
        </div>
      )}

      {audioNote && (
        <p className="rounded-xl bg-slate-100 dark:bg-slate-800/70 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
          {audioNote}
        </p>
      )}

      {loading ? (
        <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-10 flex items-center justify-center gap-3 text-sm text-slate-500 dark:text-slate-400">
          <Loader2 className="w-5 h-5 animate-spin text-teal-600" />
          Creating {levelMeta.badge} grammar drills...
        </div>
      ) : (
        <div className="space-y-4">
          {questions.map((q, index) => {
            const chosen = answers[q.id];
            const isAnswered = Boolean(chosen);
            return (
              <article
                key={q.id}
                className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-5 sm:p-6 space-y-4"
              >
                <div className="space-y-1">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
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
                      'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 hover:border-teal-500 text-slate-800 dark:text-slate-200';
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
                        className={`min-h-[46px] w-full text-left px-4 py-2.5 rounded-xl border text-sm font-medium transition-colors flex items-center justify-between gap-3 ${cls}`}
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
                  <div className="rounded-2xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/70 dark:border-teal-900/60 p-4 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-teal-800 dark:text-teal-300">
                        Why this is correct
                      </span>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleSpeak(`slow_${q.id}`, q.correctAnswer, 0.8)}
                          className="flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-300 hover:underline"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {playingId === `slow_${q.id}` ? 'Playing...' : 'Slow (0.8x)'}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSpeak(q.id, q.correctAnswer, 1.0)}
                          className="flex items-center gap-1 font-semibold text-teal-700 dark:text-teal-300 hover:underline"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {playingId === q.id ? 'Playing...' : 'Normal'}
                        </button>
                      </div>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 leading-relaxed text-sm">
                      {q.explanation}
                    </p>
                    {profile.assameseHelp && q.assameseNote && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-teal-200/60 dark:border-teal-900/60">
                        <p className="text-slate-600 dark:text-slate-300">
                          Assamese tip: {q.assameseNote}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleSpeakAssamese(`as_${q.id}`, q.assameseNote)}
                          className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline flex items-center gap-1"
                        >
                          <Volume2 className="w-3 h-3" />
                          {playingId === `as_${q.id}` ? 'Playing...' : 'Hear Assamese'}
                        </button>
                      </div>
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
