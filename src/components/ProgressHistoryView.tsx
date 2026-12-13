import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  AudioLines,
  BookMarked,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Flame,
  GraduationCap,
  History,
  Mic,
  Play,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  getNextRecommendedLesson,
  LEARNING_LEVELS,
  LESSON_CURRICULUM,
} from '../data/curriculum';
import {
  AppSection,
  AssessmentHistoryItem,
  DailyProgressRecord,
  LessonUnit,
  SpeakingSessionRecord,
  UserProfile,
} from '../types';
import { getTodayDateString } from '../services/storageService';

interface ProgressHistoryViewProps {
  activeTab: 'progress' | 'history';
  onTabChange: (tab: 'progress' | 'history') => void;
  profile: UserProfile;
  sessions: SpeakingSessionRecord[];
  dailyLogs: DailyProgressRecord[];
  savedVocabCount: number;
  masteredVocabCount: number;
  mistakeVaultCount: number;
  assessmentHistory: AssessmentHistoryItem[];
  onOpenMistakeVault: () => void;
  onOpenAssessment: () => void;
  onStartSpeaking: () => void;
  onResumeLesson: (lesson: LessonUnit) => void;
  onOpenLearningPath: () => void;
  onNavigateSection: (section: AppSection) => void;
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
  mistakeVaultCount,
  assessmentHistory,
  onOpenMistakeVault,
  onOpenAssessment,
  onStartSpeaking,
  onResumeLesson,
  onOpenLearningPath,
  onNavigateSection,
  onDeleteSession,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(null);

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
  const levelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];
  const nextLesson = getNextRecommendedLesson(profile.completedLessons || [], profile.level);
  const completedCount = (profile.completedLessons || []).length;
  const totalLessons = LESSON_CURRICULUM.length;
  const lessonPct = Math.round((completedCount / Math.max(1, totalLessons)) * 100);

  const today = getTodayDateString();
  const isRoutineToday = profile.dailyRoutineDate === today;
  const pronunciationMinToday = isRoutineToday ? profile.dailyRoutinePronunciationMin : 0;
  const grammarMinToday = isRoutineToday ? profile.dailyRoutineGrammarMin : 0;
  const pronunciationSessionsCount = sessions.filter((s) => s.mode === 'pronunciation').length;

  const formatDuration = (sec: number) => {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  };

  const getLevelBadge = (levelId: string) =>
    LEARNING_LEVELS.find((l) => l.id === levelId)?.badge || levelId;

  return (
    <div className="space-y-6 pb-8 max-w-5xl">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {activeTab === 'progress' ? 'Learning Dashboard' : 'Speaking Sessions History'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            {activeTab === 'progress'
              ? 'Real-time progress synced to your personal account — lessons, grammar, vocabulary, pronunciation, and speaking streaks.'
              : 'Review your past voice conversations, summaries, and spoken transcripts.'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/80 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => onTabChange('progress')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'progress'
                ? 'bg-white dark:bg-[#111822] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            Dashboard
          </button>
          <button
            type="button"
            onClick={() => onTabChange('history')}
            className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              activeTab === 'history'
                ? 'bg-white dark:bg-[#111822] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            Speaking Sessions
          </button>
        </div>
      </div>

      {activeTab === 'progress' ? (
        <div className="space-y-6">
          {/* Recommended Next Lesson / Today's Lesson Card */}
          <div className="rounded-3xl bg-teal-50/75 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-900/60 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">
                Recommended Next Lesson · {levelMeta.shortLabel}
              </p>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                Lesson {nextLesson.order}: {nextLesson.title}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                {nextLesson.conceptSummary}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenLearningPath}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-teal-300/80 dark:border-teal-800 bg-white dark:bg-[#111822] text-xs font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-900 flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <BookOpen className="w-4 h-4" />
                My Learning Path
              </button>
              <button
                type="button"
                onClick={() => onResumeLesson(nextLesson)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-current" />
                Start Today&apos;s Lesson
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111822] p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-xl bg-amber-50 dark:bg-amber-950/40 flex items-center justify-center text-amber-700 dark:text-amber-300"><BookMarked className="h-5 w-5" /></div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white">Personal Mistake Vault</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Corrections collected from your own speaking sessions.</p>
                </div>
              </div>
              <div className="flex items-end justify-between gap-3">
                <p className="text-2xl font-bold text-slate-900 dark:text-white">{mistakeVaultCount}<span className="ml-1 text-xs font-medium text-slate-500">saved corrections</span></p>
                <button type="button" onClick={onOpenMistakeVault} className="min-h-[40px] rounded-xl bg-teal-700 hover:bg-teal-800 px-3.5 text-xs font-semibold text-white">Review mistakes</button>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111822] p-5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white">CEFR level history</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Your saved speaking assessments (A1–C2).</p>
                </div>
                <button type="button" onClick={onOpenAssessment} className="min-h-[36px] rounded-xl border border-slate-200 dark:border-slate-700 px-3 text-xs font-semibold text-teal-700 dark:text-teal-300">Retake test</button>
              </div>
              {assessmentHistory.length === 0 ? (
                <p className="rounded-xl bg-slate-50 dark:bg-slate-900/70 p-3 text-xs text-slate-500 dark:text-slate-400">Complete the four-stage speaking assessment to start your CEFR score history.</p>
              ) : (
                <div className="space-y-2">
                  {assessmentHistory.slice(0, 3).map((assessment) => (
                    <div key={assessment.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-900/70 px-3 py-2.5">
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="h-9 min-w-9 rounded-lg bg-teal-700 text-white flex items-center justify-center text-sm font-bold">{assessment.cefrLevel}</span>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{assessment.confidenceSummary}</p>
                          <p className="text-[10px] text-slate-500">{new Date(assessment.createdAtMs).toLocaleDateString()}</p>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] text-slate-500">F {assessment.scores.fluency} · G {assessment.scores.grammar}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* 5-metric KPI grid */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Daily Streak</p>
              <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-teal-700 dark:text-teal-400 flex items-baseline gap-1.5">
                {profile.streakDays}
                <span className="text-xs font-sans font-normal text-slate-500">days</span>
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Completed Lessons</p>
              <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 dark:text-white flex items-baseline gap-1">
                {completedCount}
                <span className="text-xs font-sans font-normal text-slate-500">/ {totalLessons}</span>
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Speaking Sessions</p>
              <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 dark:text-white flex items-baseline gap-1.5">
                {profile.totalSessions}
                <span className="text-xs font-sans font-normal text-slate-500">({profile.totalMinutes}m)</span>
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Grammar Progress</p>
              <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 dark:text-white flex items-baseline gap-1.5">
                {profile.totalCorrectionsLearned}
                <span className="text-xs font-sans font-normal text-slate-500">fixes</span>
              </p>
            </div>
            <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-5 col-span-2 lg:col-span-1">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Vocabulary Progress</p>
              <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-slate-900 dark:text-white flex items-baseline gap-1.5">
                {savedVocabCount}
                <span className="text-xs font-sans font-normal text-slate-500">
                  ({masteredVocabCount} mastered)
                </span>
              </p>
            </div>
          </div>

          {/* Core Skill Areas Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={onOpenLearningPath}
              className="text-left rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 hover:border-teal-500 p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
                  <BookOpen className="w-4 h-4" />
                  <span className="text-xs font-mono-num font-semibold">{lessonPct}%</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">My Learning Path</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {completedCount} of {totalLessons} Level 0–5 lessons done
                </p>
              </div>
              <div className="space-y-2">
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div style={{ width: `${lessonPct}%` }} className="h-full rounded-full bg-teal-600" />
                </div>
                <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1">
                  Open roadmap <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('grammar')}
              className="text-left rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 hover:border-teal-500 p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
                  <GraduationCap className="w-4 h-4" />
                  <span className="text-xs font-mono-num font-semibold">{grammarMinToday}m today</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Grammar Progress</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {profile.totalCorrectionsLearned} spoken grammar rules practiced
                </p>
              </div>
              <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1">
                Practice grammar <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('vocabulary')}
              className="text-left rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 hover:border-teal-500 p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
                  <BookMarked className="w-4 h-4" />
                  <span className="text-xs font-mono-num font-semibold">{masteredVocabCount}/{savedVocabCount}</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Vocabulary Progress</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Saved spoken words with Assamese meanings
                </p>
              </div>
              <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1">
                Review deck <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigateSection('pronunciation')}
              className="text-left rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 hover:border-teal-500 p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-teal-700 dark:text-teal-400">
                  <AudioLines className="w-4 h-4" />
                  <span className="text-xs font-mono-num font-semibold">{pronunciationMinToday}m today</span>
                </div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Pronunciation Practice</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {pronunciationSessionsCount} vocal clarity sessions logged
                </p>
              </div>
              <span className="text-xs font-semibold text-teal-700 dark:text-teal-400 inline-flex items-center gap-1">
                Train clarity <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>

          {/* 7-Day Speaking Activity Bar Chart */}
          <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-6 space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Last 7 Days Speaking Minutes
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Consistent 10–30 minute daily voice sessions build natural fluency
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400">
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
                            ? 'bg-gradient-to-t from-teal-700 to-teal-500'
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

          {/* Common Grammar Mistakes & Revision Memory */}
          <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Common Mistakes &amp; Personal Revision Memory
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  SpeakUp AI remembers recurring speaking mistakes and weaves them gently into your future conversations.
                </p>
              </div>
              <button
                type="button"
                onClick={onStartSpeaking}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Mic className="w-3.5 h-3.5" />
                Practice Speaking
              </button>
            </div>

            {profile.commonMistakes && profile.commonMistakes.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {profile.commonMistakes.map((mistake, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 px-4 py-3 text-sm text-slate-700 dark:text-slate-200"
                  >
                    {mistake}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No recurring mistakes logged yet. Complete a speaking session or lesson and SpeakUp AI will record focus areas here automatically.
              </p>
            )}
          </div>

          {/* Current Level Card */}
          <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                Current English Level
              </p>
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {levelMeta.label}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 max-w-xl">
                {levelMeta.description}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenAssessment}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Re-Assess by Voice
              </button>
              <button
                type="button"
                onClick={onStartSpeaking}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
              >
                <Mic className="w-4 h-4" />
                Speak Now
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {sessions.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-10 text-center space-y-3">
              <p className="text-base font-semibold text-slate-900 dark:text-white">
                No completed speaking sessions yet
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Start a voice conversation in the AI Speaking Room and press End &amp; Save when finished — SpeakUp AI will save a summary and transcript here.
              </p>
              <button
                type="button"
                onClick={onStartSpeaking}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
              >
                <Mic className="w-4 h-4" />
                Start First Voice Session
              </button>
            </div>
          ) : (
            sessions.map((s) => {
              const isOpen = expandedId === s.id;
              return (
                <article
                  key={s.id}
                  className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                        <span className="capitalize font-semibold text-teal-700 dark:text-teal-400">
                          {s.mode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{getLevelBadge(s.level)}</span>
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
                      <pre className="whitespace-pre-wrap font-sans text-xs text-slate-600 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-900/50 rounded-xl p-4 max-h-64 overflow-y-auto">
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
