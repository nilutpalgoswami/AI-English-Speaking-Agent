import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Loader2,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  CONVERSATION_TOPICS,
  LEARNING_LEVELS,
  STARTER_VOCABULARY,
} from '../data/curriculum';
import { SuggestedVocab, UserProfile, VocabularyItem } from '../types';
import { safeApiFetch } from '../utils/apiClient';
import { speakTextWithTTS } from '../utils/audioUtils';

interface VocabularyViewProps {
  profile: UserProfile;
  savedWords: VocabularyItem[];
  onSaveWord: (vocab: SuggestedVocab) => Promise<void>;
  onToggleMastered: (wordId: string, mastered: boolean) => Promise<void>;
  onDeleteWord: (wordId: string) => Promise<void>;
}

export const VocabularyView: React.FC<VocabularyViewProps> = ({
  profile,
  savedWords,
  onSaveWord,
  onToggleMastered,
  onDeleteWord,
}) => {
  const [selectedTopic, setSelectedTopic] = useState(profile.preferredTopic || 'Daily Life');
  const [generatedWords, setGeneratedWords] = useState<SuggestedVocab[]>(
    STARTER_VOCABULARY[profile.level] || STARTER_VOCABULARY.level0
  );
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'learning' | 'mastered'>('all');
  const [playingWord, setPlayingWord] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setGeneratedWords(STARTER_VOCABULARY[profile.level] || STARTER_VOCABULARY.level0);
  }, [profile.level]);

  const savedLookup = new Set(savedWords.map((w) => w.word.toLowerCase()));
  const levelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];

  const handleGenerate = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await safeApiFetch<{ words?: SuggestedVocab[] }>('/api/practice/vocabulary', {
        method: 'POST',
        body: { level: profile.level, topic: selectedTopic },
        timeoutMs: 25000,
      });
      if (!data.words?.length) {
        throw new Error('Could not generate vocabulary right now.');
      }
      setGeneratedWords(data.words);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load words.');
    } finally {
      setLoading(false);
    }
  };

  const handleSpeak = async (key: string, text: string, speed: number) => {
    setPlayingWord(key);
    setError(null);
    try {
      await speakTextWithTTS(text, {
        voiceName: profile.preferredVoice,
        level: profile.level,
        speechSpeed: speed,
        language: 'english',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not play audio right now.');
    } finally {
      setPlayingWord(null);
    }
  };

  const filteredSaved = savedWords.filter((w) => {
    if (filter === 'mastered') return w.mastered;
    if (filter === 'learning') return !w.mastered;
    return true;
  });

  return (
    <div className="space-y-8 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Vocabulary Builder
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Learn high-value spoken words with Slow/Normal pronunciation and Assamese meanings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedTopic}
            onChange={(e) => setSelectedTopic(e.target.value)}
            aria-label="Vocabulary topic"
            className="min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-800 dark:text-slate-100"
          >
            {CONVERSATION_TOPICS.map((t) => (
              <option key={t.id} value={t.name}>
                {t.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void handleGenerate()}
            disabled={loading}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Generate Words
          </button>
        </div>
      </div>

      {error && (
        <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}

      {/* Discover Section */}
      <section className="space-y-3">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Recommended for {levelMeta.shortLabel} · {selectedTopic}
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {generatedWords.map((item) => {
            const alreadySaved = savedLookup.has(item.word.toLowerCase());
            return (
              <div
                key={item.word}
                className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                        {item.word}
                      </h3>
                      <p className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                        {item.phonetic}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleSpeak(`gen_slow_${item.word}`, `${item.word}. ${item.example}`, 0.8)}
                        aria-label={`Hear slow pronunciation of ${item.word}`}
                        className="min-h-[36px] px-2.5 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:border-indigo-400 transition-colors"
                      >
                        0.8x
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSpeak(`gen_${item.word}`, `${item.word}. ${item.example}`, 1.0)}
                        aria-label={`Hear normal pronunciation of ${item.word}`}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors"
                      >
                        <Volume2 className={`w-4 h-4 ${playingWord === `gen_${item.word}` ? 'animate-pulse' : ''}`} />
                      </button>
                    </div>
                  </div>

                  <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                    {item.meaning}
                  </p>
                  {profile.assameseHelp && item.assameseMeaning && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Assamese: {item.assameseMeaning}
                    </p>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-100 dark:border-slate-800 leading-relaxed">
                    “{item.example}”
                  </p>
                </div>

                <button
                  type="button"
                  disabled={alreadySaved}
                  onClick={() => void onSaveWord(item)}
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:border-indigo-400 text-xs font-semibold text-slate-800 dark:text-slate-200 disabled:opacity-60 flex items-center justify-center gap-1.5 transition-colors"
                >
                  {alreadySaved ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      In Your Deck
                    </>
                  ) : (
                    <>
                      <BookmarkPlus className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                      Save to My Vocabulary
                    </>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Personal Saved Vocabulary Deck */}
      <section className="space-y-4 pt-4 border-t border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              My Saved Vocabulary
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {savedWords.length} saved · {savedWords.filter((w) => w.mastered).length} mastered
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80">
            {(['all', 'learning', 'mastered'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors ${
                  filter === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
        </div>

        {filteredSaved.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Save words from the recommendations above or from live conversations to build your personal deck.
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            {filteredSaved.map((w) => (
              <div
                key={w.id}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                      {w.word}
                    </h3>
                    <span className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                      {w.phonetic}
                    </span>
                    <span className="text-xs text-slate-400">·</span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 capitalize">
                      {w.mastered ? 'Mastered' : 'Learning'}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{w.meaning}</p>
                  {profile.assameseHelp && w.assameseMeaning && (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Assamese: {w.assameseMeaning}
                    </p>
                  )}
                  <p className="text-xs text-slate-500 dark:text-slate-400">“{w.example}”</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleSpeak(`slow_${w.id}`, `${w.word}. ${w.example}`, 0.8)}
                    className="min-h-[40px] px-2.5 flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-indigo-600 transition-colors"
                    aria-label={`Play ${w.word} slowly`}
                  >
                    0.8x
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSpeak(w.id, `${w.word}. ${w.example}`, 1.0)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-indigo-600 transition-colors"
                    aria-label={`Play ${w.word}`}
                  >
                    <Volume2 className={`w-4 h-4 ${playingWord === w.id ? 'animate-pulse text-indigo-600' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onToggleMastered(w.id, !w.mastered)}
                    className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap ${
                      w.mastered
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-indigo-50 dark:hover:bg-indigo-950/50'
                    }`}
                  >
                    {w.mastered ? 'Mastered' : 'Mark Mastered'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteWord(w.id)}
                    aria-label={`Delete ${w.word}`}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
