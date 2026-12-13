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

export interface PronunciationFeedbackSummary {
  targetText: string;
  heardText: string;
  clarityScore: number;
  overallFeedback: string;
}

interface PronunciationViewProps {
  profile: UserProfile;
  onPracticeCompleted: (feedback?: PronunciationFeedbackSummary) => Promise<void>;
}

export const PronunciationView: React.FC<PronunciationViewProps> = ({
  profile,
  onPracticeCompleted,
}) => {
  const [practiceTab, setPracticeTab] = useState<'words' | 'sentences' | 'shadowing'>('words');
  const [shadowSentence, setShadowSentence] = useState('');
  const [shadowFocus, setShadowFocus] = useState('');
  const [shadowContext, setShadowContext] = useState('');
  const [shadowAssameseTip, setShadowAssameseTip] = useState('');
  const [generatingShadowing, setGeneratingShadowing] = useState(false);
  const [selectedWordId, setSelectedWordId] = useState(PRONUNCIATION_WORDS[0].id);
  const [selectedDrillId, setSelectedDrillId] = useState(PRONUNCIATION_DRILLS[0].id);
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

  const targetText = practiceTab === 'words' ? currentWord.word : practiceTab === 'sentences' ? currentDrill.sentence : shadowSentence;
  const targetTip = practiceTab === 'words' ? currentWord.tip : practiceTab === 'sentences' ? currentDrill.tip : shadowFocus;

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const getLevelBadge = (levelId: string) =>
    LEARNING_LEVELS.find((l) => l.id === levelId)?.badge || levelId;

  const handleGenerateShadowing = async () => {
    setGeneratingShadowing(true);
    setError(null);
    setFeedback(null);
    try {
      const data = await safeApiFetch<{
        sentence: string;
        focus: string;
        context: string;
        assameseTip: string;
      }>('/api/practice/shadowing', {
        method: 'POST',
        body: { level: profile.level, topic: profile.preferredTopic || 'Everyday conversation' },
        timeoutMs: 30000,
      });
      if (!data.sentence?.trim() || !data.focus?.trim()) {
        throw new Error('The AI returned an incomplete shadowing exercise. Please try again.');
      }
      setShadowSentence(data.sentence.trim());
      setShadowFocus(data.focus.trim());
      setShadowContext(data.context || '');
      setShadowAssameseTip(data.assameseTip || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate a shadowing sentence.');
    } finally {
      setGeneratingShadowing(false);
    }
  };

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
          await onPracticeCompleted({
            targetText,
            heardText: data.heardText || '',
            clarityScore: data.clarityScore,
            overallFeedback: data.overallFeedback || '',
          });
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
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Shadowing & Pronunciation Lab
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Practise individual words, natural sentences, or AI-generated shadowing lines. Listen slowly, repeat aloud, and receive targeted feedback.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 self-start sm:self-auto overflow-x-auto">
          <button
            type="button"
            onClick={() => {
              setPracticeTab('words');
              setFeedback(null);
              setError(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              practiceTab === 'words'
                ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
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
                ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Sentence Repetition
          </button>
          <button
            type="button"
            onClick={() => {
              setPracticeTab('shadowing');
              setFeedback(null);
              setError(null);
            }}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${practiceTab === 'shadowing' ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm' : 'text-slate-600 dark:text-slate-400'}`}
          >
            AI Shadowing
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Curated Word or Sentence List (Voice-Only — Zero Typing Input) */}
        <div className="lg:col-span-5 space-y-2.5">
          {practiceTab === 'shadowing' ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111822] p-5 space-y-3">
              <div className="h-10 w-10 rounded-xl bg-teal-50 dark:bg-teal-950/50 flex items-center justify-center text-teal-700 dark:text-teal-300"><Volume2 className="h-5 w-5" /></div>
              <h3 className="font-bold text-slate-900 dark:text-white">Your next shadowing sentence</h3>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Generate a fresh sentence matched to {getLevelBadge(profile.level)} and your selected topic.</p>
              <button type="button" onClick={() => void handleGenerateShadowing()} disabled={generatingShadowing} className="min-h-[42px] w-full rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-2">
                {generatingShadowing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Volume2 className="h-4 w-4" />}
                {generatingShadowing ? 'Generating sentence…' : shadowSentence ? 'Generate another sentence' : 'Generate my shadowing sentence'}
              </button>
              {shadowContext && <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{shadowContext}</p>}
              {shadowAssameseTip && profile.assameseHelp && <p className="text-xs text-slate-500 dark:text-slate-400">{shadowAssameseTip}</p>}
            </div>
          ) : practiceTab === 'words'
            ? PRONUNCIATION_WORDS.map((item) => {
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
                        ? 'bg-teal-50/75 dark:bg-teal-950/40 border-teal-600 dark:border-teal-500'
                        : 'bg-white dark:bg-[#111822] border-slate-200/90 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700'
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
            : PRONUNCIATION_DRILLS.map((drill) => {
                const active = drill.id === selectedDrillId;
                return (
                  <button
                    key={drill.id}
                    type="button"
                    onClick={() => {
                      setSelectedDrillId(drill.id);
                      setFeedback(null);
                    }}
                    className={`w-full text-left rounded-2xl p-4 border transition-colors ${
                      active
                        ? 'bg-teal-50/75 dark:bg-teal-950/40 border-teal-600 dark:border-teal-500'
                        : 'bg-white dark:bg-[#111822] border-slate-200/90 dark:border-slate-800 hover:border-teal-400 dark:hover:border-teal-700'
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
        </div>

        {/* Right: Active Studio Card */}
        <div className="lg:col-span-7 space-y-5">
          <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                {practiceTab === 'words'
                  ? `Word Practice · ${currentWord.phonetic}`
                  : practiceTab === 'sentences' ? currentDrill.focus : shadowFocus || 'AI-generated shadowing'}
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
                Coach tip: {targetTip || 'Generate a sentence to begin shadowing.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handlePlayModel(0.8, 'slow')}
                disabled={playingMode !== null || !targetText}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Volume2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                {playingMode === 'slow' ? 'Playing Slow...' : 'Slow (0.8x)'}
              </button>

              <button
                type="button"
                onClick={() => void handlePlayModel(1.0, 'normal')}
                disabled={playingMode !== null || !targetText}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Volume2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                {playingMode === 'normal' ? 'Playing Normal...' : 'Normal (1.0x)'}
              </button>

              <button
                type="button"
                disabled={analyzing || !targetText}
                onClick={() => void handleToggleRecord()}
                className={`min-h-[44px] px-5 py-2 rounded-xl text-sm font-semibold text-white flex items-center gap-2 transition-colors whitespace-nowrap ${
                  isRecording
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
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
              Linguora AI listens directly to your recorded audio clip to transcribe what was heard and give honest articulation coaching.
            </p>

            {error && (
              <p className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                {error}
              </p>
            )}
          </div>

          {feedback && (
            <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-6 space-y-5">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200/90 dark:border-slate-800">
                <div>
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    What Linguora AI heard from your recording
                  </p>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 mt-1">
                    “{feedback.heardText}”
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-3xl font-bold font-mono-num text-teal-700 dark:text-teal-400">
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
                        className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 p-3.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {fw.word}{' '}
                            <span className="font-mono-num font-normal text-xs text-teal-700 dark:text-teal-400">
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

              <p className="text-xs font-semibold text-teal-800 dark:text-teal-300 flex items-center gap-1.5">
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
