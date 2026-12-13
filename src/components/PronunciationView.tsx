import React, { useEffect, useRef, useState } from 'react';
import { Check, Loader2, Mic, Square, Volume2 } from 'lucide-react';
import {
  LEARNING_LEVELS,
  PRONUNCIATION_DRILLS,
  PRONUNCIATION_WORDS,
} from '../data/curriculum';
import { PronunciationFeedback, UserProfile } from '../types';
import { safeApiFetch } from '../utils/apiClient';
import { blobToBase64, speakTextWithTTS } from '../utils/audioUtils';

interface PronunciationViewProps {
  profile: UserProfile;
  onPracticeCompleted: () => Promise<void>;
}

export const PronunciationView: React.FC<PronunciationViewProps> = ({
  profile,
  onPracticeCompleted,
}) => {
  const [practiceTab, setPracticeTab] = useState<'words' | 'sentences'>('words');
  const [selectedWordId, setSelectedWordId] = useState(PRONUNCIATION_WORDS[0].id);
  const [selectedDrillId, setSelectedDrillId] = useState(PRONUNCIATION_DRILLS[0].id);
  const [customSentence, setCustomSentence] = useState('');
  const [useCustom, setUseCustom] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [playingMode, setPlayingMode] = useState<'slow' | 'normal' | null>(null);
  const [feedback, setFeedback] = useState<PronunciationFeedback | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const currentWord =
    PRONUNCIATION_WORDS.find((w) => w.id === selectedWordId) || PRONUNCIATION_WORDS[0];
  const currentDrill =
    PRONUNCIATION_DRILLS.find((d) => d.id === selectedDrillId) || PRONUNCIATION_DRILLS[0];

  const targetText =
    practiceTab === 'words'
      ? currentWord.word
      : useCustom && customSentence.trim()
        ? customSentence.trim()
        : currentDrill.sentence;

  const targetTip =
    practiceTab === 'words'
      ? currentWord.tip
      : useCustom
        ? 'Speak slowly and finish each word cleanly.'
        : currentDrill.tip;

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const getLevelBadge = (levelId: string) =>
    LEARNING_LEVELS.find((l) => l.id === levelId)?.badge || levelId;

  const handlePlayModel = async (speed: number, mode: 'slow' | 'normal') => {
    if (!targetText || playingMode) return;
    setPlayingMode(mode);
    setError(null);
    try {
      await speakTextWithTTS(targetText, {
        voiceName: profile.preferredVoice,
        level: profile.level,
        speechSpeed: speed,
        language: 'english',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not play reference voice.');
    } finally {
      setPlayingMode(null);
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
    setFeedback(null);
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
          setError('Recording was too short. Try speaking clearly into the microphone.');
          return;
        }
        setAnalyzing(true);
        try {
          const audioBase64 = await blobToBase64(blob);
          const data = await safeApiFetch<PronunciationFeedback>('/api/practice/pronunciation', {
            method: 'POST',
            body: {
              targetSentence: targetText,
              audioBase64,
              mimeType,
              level: profile.level,
            },
            timeoutMs: 30000,
          });
          if (typeof data.clarityScore !== 'number') {
            throw new Error('Could not evaluate pronunciation.');
          }
          setFeedback(data);
          await onPracticeCompleted();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Pronunciation evaluation failed.');
        } finally {
          setAnalyzing(false);
        }
      };

      recorder.start();
      recorderRef.current = recorder;
      setIsRecording(true);
    } catch {
      setError('Microphone permission is required for pronunciation feedback.');
    }
  };

  return (
    <div className="space-y-6 pb-8 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Pronunciation Practice
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Hear Slow (0.8x) and Normal (1.0x) pronunciation, record your own voice, and get real AI audio analysis.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setPracticeTab('words');
              setFeedback(null);
              setError(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              practiceTab === 'words'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Word Pronunciation
          </button>
          <button
            type="button"
            onClick={() => {
              setPracticeTab('sentences');
              setFeedback(null);
              setError(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              practiceTab === 'sentences'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Sentence Repetition
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Word or Sentence List */}
        <div className="lg:col-span-5 space-y-2.5">
          {practiceTab === 'words' ? (
            PRONUNCIATION_WORDS.map((item) => {
              const active = item.id === selectedWordId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSelectedWordId(item.id);
                    setFeedback(null);
                  }}
                  className={`w-full text-left rounded-2xl p-4 border transition-colors ${
                    active
                      ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-500'
                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>{getLevelBadge(item.level)}</span>
                    <span className="font-mono-num">{item.phonetic}</span>
                  </div>
                  <p className="text-base font-bold text-slate-900 dark:text-white mt-1">
                    {item.word}
                  </p>
                  {profile.assameseHelp && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Assamese: {item.assameseMeaning}
                    </p>
                  )}
                </button>
              );
            })
          ) : (
            <>
              {PRONUNCIATION_DRILLS.map((drill) => {
                const active = !useCustom && drill.id === selectedDrillId;
                return (
                  <button
                    key={drill.id}
                    type="button"
                    onClick={() => {
                      setUseCustom(false);
                      setSelectedDrillId(drill.id);
                      setFeedback(null);
                    }}
                    className={`w-full text-left rounded-2xl p-4 border transition-colors ${
                      active
                        ? 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-500'
                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-indigo-300 dark:hover:border-indigo-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>{getLevelBadge(drill.level)}</span>
                      <span>{drill.focus}</span>
                    </div>
                    <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1.5 leading-relaxed">
                      “{drill.sentence}”
                    </p>
                  </button>
                );
              })}

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Practice your own word or sentence
                </label>
                <input
                  type="text"
                  value={customSentence}
                  onChange={(e) => {
                    setCustomSentence(e.target.value);
                    setUseCustom(Boolean(e.target.value.trim()));
                  }}
                  placeholder="Type any tricky word or sentence to practice..."
                  className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </>
          )}
        </div>

        {/* Right: Active Studio Card */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                {practiceTab === 'words'
                  ? `Word Practice · ${currentWord.phonetic}`
                  : useCustom
                    ? 'Custom Sentence'
                    : currentDrill.focus}
              </p>
              <p className="text-xl sm:text-2xl font-semibold text-slate-900 dark:text-white leading-snug">
                “{targetText}”
              </p>
              {practiceTab === 'words' && profile.assameseHelp && (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Assamese meaning: {currentWord.assameseMeaning}
                </p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                Coach tip: {targetTip}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handlePlayModel(0.8, 'slow')}
                disabled={playingMode !== null}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Volume2 className={`w-4 h-4 text-indigo-600 dark:text-indigo-400 ${playingMode === 'slow' ? 'animate-pulse' : ''}`} />
                {playingMode === 'slow' ? 'Playing Slow...' : 'Slow (0.8x)'}
              </button>

              <button
                type="button"
                onClick={() => void handlePlayModel(1.0, 'normal')}
                disabled={playingMode !== null}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Volume2 className={`w-4 h-4 text-indigo-600 dark:text-indigo-400 ${playingMode === 'normal' ? 'animate-pulse' : ''}`} />
                {playingMode === 'normal' ? 'Playing Normal...' : 'Normal (1.0x)'}
              </button>

              <button
                type="button"
                disabled={analyzing}
                onClick={() => void handleToggleRecord()}
                className={`min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold text-white flex items-center gap-2 transition-colors whitespace-nowrap ${
                  isRecording
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {analyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Analyzing Voice...
                  </>
                ) : isRecording ? (
                  <>
                    <Square className="w-4 h-4 fill-current" />
                    Stop &amp; Check Clarity
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    Record Yourself
                  </>
                )}
              </button>
            </div>

            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              SpeakUp AI listens directly to your recorded audio clip to transcribe what was heard and give practical pronunciation advice.
            </p>

            {error && (
              <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                {error}
              </p>
            )}
          </div>

          {feedback && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    What SpeakUp AI heard from your recording
                  </p>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1">
                    “{feedback.heardText}”
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-3xl font-bold font-mono-num text-indigo-600 dark:text-indigo-400">
                    {feedback.clarityScore}%
                  </span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">
                    Estimated Clarity
                  </span>
                </div>
              </div>

              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {feedback.overallFeedback}
              </p>

              {feedback.wellPronounced.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Clear &amp; confident sounds
                  </p>
                  <p className="text-sm text-slate-700 dark:text-slate-300">
                    {feedback.wellPronounced.join(' · ')}
                  </p>
                </div>
              )}

              {feedback.focusWords.length > 0 && (
                <div className="space-y-2.5">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Sounds to polish next
                  </p>
                  <div className="space-y-2">
                    {feedback.focusWords.map((fw, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {fw.word}{' '}
                            <span className="font-mono-num font-normal text-xs text-indigo-600 dark:text-indigo-400">
                              {fw.phonetic}
                            </span>
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{fw.tip}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-xs font-medium text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                {feedback.encouragement}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
