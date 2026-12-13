import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flame,
  History,
  Mic,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { LEARNING_LEVELS } from '../data/curriculum';
import { DailyProgressRecord, SpeakingSessionRecord, UserProfile } from '../types';

interface ProgressHistoryViewProps {
  activeTab: 'progress' | 'history';
  onTabChange: (tab: 'progress' | 'history') => void;
  profile: UserProfile;
  sessions: SpeakingSessionRecord[];
  dailyLogs: DailyProgressRecord[];
  savedVocabCount: number;
  masteredVocabCount: number;
  onOpenAssessment: () => void;
  onStartSpeaking: () => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
}

export const ProgressHistoryView: React.FC<ProgressHistoryViewProps> = ({
  activeTab,
  onTabChange,
  profile,
  sessions,
  dailyLogs,
  savedVocabCount,
  masteredVocabCount,
  onOpenAssessment,
  onStartSpeaking,
  onDeleteSession,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Build 7-day rolling window chart data
  const last7Days = useMemo(() => {
    const map = new Map(dailyLogs.map((l) => [l.date, l]));
    const days: { date: string; label: string; minutes: number; sessions: number }[] = [];
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date();
      d.setDate(d.getDate() - offset);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const iso = `${y}-${m}-${day}`;
      const log = map.get(iso);
      days.push({
        date: iso,
        label: d.toLocaleDateString(undefined, { weekday: 'short' }),
        minutes: log?.minutesPracticed || 0,
        sessions: log?.sessionsCompleted || 0,
      });
    }
    return days;
  }, [dailyLogs]);

  const maxMinutes = Math.max(10, ...last7Days.map((d) => d.minutes));
  const levelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[1];

  const formatDuration = (sec: number) => {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  };

  return (
    <div className="space-y-6 pb-8 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {activeTab === 'progress' ? 'Daily Progress' : 'Learning History'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {activeTab === 'progress'
              ? 'Track your speaking consistency, fluency milestones, and vocabulary growth.'
              : 'Review your past speaking conversations, session summaries, and transcripts.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onTabChange('progress')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'progress'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            Daily Progress
          </button>
          <button
            type="button"
            onClick={() => onTabChange('history')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Learning History
          </button>
        </div>
      </div>

      {activeTab === 'progress' ? (
        <div className="space-y-6">
          {/* 4-column KPI strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Streak</p>
              <p className="mt-2 text-3xl font-bold font-mono-num text-slate-900 dark:text-white flex items-baseline gap-1.5">
                {profile.streakDays}
                <span className="text-xs font-sans font-normal text-slate-500">days</span>
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Speaking Time</p>
              <p className="mt-2 text-3xl font-bold font-mono-num text-slate-900 dark:text-white flex items-baseline gap-1.5">
                {profile.totalMinutes}
                <span className="text-xs font-sans font-normal text-slate-500">min</span>
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Corrections Learned</p>
              <p className="mt-2 text-3xl font-bold font-mono-num text-indigo-600 dark:text-indigo-400">
                {profile.totalCorrectionsLearned}
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Vocabulary Deck</p>
              <p className="mt-2 text-3xl font-bold font-mono-num text-slate-900 dark:text-white flex items-baseline gap-1.5">
                {savedVocabCount}
                <span className="text-xs font-sans font-normal text-slate-500">
                  ({masteredVocabCount} mastered)
                </span>
              </p>
            </div>
          </div>

          {/* 7-Day Speaking Activity Bar Chart */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Last 7 Days Speaking Minutes
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Aim for 10 minutes of natural speaking each day
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-600 dark:text-indigo-400">
                <Flame className="w-4 h-4" />
                <span>{profile.totalSessions} total sessions</span>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-2 sm:gap-4 items-end h-40 pt-4">
              {last7Days.map((day) => {
                const pct = Math.max(8, Math.round((day.minutes / maxMinutes) * 100));
                return (
                  <div key={day.date} className="flex flex-col items-center gap-2 h-full justify-end">
                    <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                      {day.minutes}m
                    </span>
                    <div className="w-full max-w-[36px] flex-1 flex items-end">
                      <div
                        style={{ height: `${pct}%` }}
                        className={`w-full rounded-t-lg transition-all ${
                          day.minutes > 0
                            ? 'bg-gradient-to-t from-indigo-600 to-violet-500'
                            : 'bg-slate-200 dark:bg-slate-800'
                        }`}
                      />
                    </div>
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      {day.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Current Level Card */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-medium text-indigo-600 dark:text-indigo-400">
                Current Learning Track
              </p>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {levelMeta.label} Level
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
                {levelMeta.description}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenAssessment}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Re-Assess Level
              </button>
              <button
                type="button"
                onClick={onStartSpeaking}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Mic className="w-4 h-4" />
                Practice Now
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {sessions.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
              <p className="text-base font-semibold text-slate-900 dark:text-white">
                No completed sessions yet
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Start a voice conversation in the AI Speaking Room and press End Conversation when finished—SpeakUp AI will save a summary and transcript here.
              </p>
              <button
                type="button"
                onClick={onStartSpeaking}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <Mic className="w-4 h-4" />
                Start First Conversation
              </button>
            </div>
          ) : (
            sessions.map((s) => {
              const isOpen = expandedId === s.id;
              return (
                <article
                  key={s.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="capitalize font-medium text-indigo-600 dark:text-indigo-400">
                          {s.mode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{s.level}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{formatDuration(s.durationSeconds)}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono-num">{s.turnCount} turns</span>
                        {s.correctionsCount > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{s.correctionsCount} corrections</span>
                          </>
                        )}
                      </div>
                      <h2 className="text-base font-bold text-slate-900 dark:text-white">
                        {s.topic}
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                        {s.summary}
                      </p>
                      <p className="text-xs text-slate-400 dark:text-slate-500">
                        {new Date(s.createdAtMs).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {s.transcriptPreview && (
                        <button
                          type="button"
                          onClick={() => setExpandedId(isOpen ? null : s.id)}
                          aria-expanded={isOpen}
                          className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1 transition-colors"
                        >
                          Transcript
                          {isOpen ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onDeleteSession(s.id)}
                        aria-label="Delete session"
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {isOpen && s.transcriptPreview && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-600 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-800/40 rounded-xl p-4 max-h-64 overflow-y-auto">
                        {s.transcriptPreview}
                      </pre>
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
