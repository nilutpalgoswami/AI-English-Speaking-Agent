import React from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  Flame,
  Play,
} from 'lucide-react';
import {
  DAILY_ROUTINE_BLOCKS,
  getNextRecommendedLesson,
  LEARNING_LEVELS,
  LESSON_CURRICULUM,
} from '../data/curriculum';
import { AppSection, LearningLevel, LessonUnit, UserProfile } from '../types';
import { getTodayDateString } from '../services/storageService';

interface LearningPathViewProps {
  profile: UserProfile;
  onSelectLevel: (level: LearningLevel) => void;
  onStartLesson: (lesson: LessonUnit) => void;
  onNavigateSection: (section: AppSection) => void;
  onOpenAssessment: () => void;
}

export const LearningPathView: React.FC<LearningPathViewProps> = ({
  profile,
  onSelectLevel,
  onStartLesson,
  onNavigateSection,
  onOpenAssessment,
}) => {
  const completedSet = new Set(profile.completedLessons || []);
  const nextLesson = getNextRecommendedLesson(profile.completedLessons || [], profile.level);
  const currentLevelMeta =
    LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];

  const today = getTodayDateString();
  const routineIsToday = profile.dailyRoutineDate === today;
  const routineMinutesMap: Record<string, number> = {
    vocab: routineIsToday ? profile.dailyRoutineVocabMin : 0,
    grammar: routineIsToday ? profile.dailyRoutineGrammarMin : 0,
    conversation: routineIsToday ? profile.dailyRoutineSpeakMin : 0,
    pronunciation: routineIsToday ? profile.dailyRoutinePronunciationMin : 0,
    revision: routineIsToday ? profile.dailyRoutineRevisionMin : 0,
  };

  const totalRoutineMinutes = Object.values(routineMinutesMap).reduce((a, b) => a + b, 0);

  return (
    <div className="space-y-8 pb-8 max-w-5xl">
      {/* Header + Current English Level + Resume Learning Hero */}
      <section className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-6 sm:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-teal-700 dark:text-teal-400">
              My Learning Path · {currentLevelMeta.label}
            </p>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              From Zero Grammar to Fluent English
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              {currentLevelMeta.description}
            </p>
            {profile.assameseHelp && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Assamese guide: {currentLevelMeta.assameseDesc}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={onOpenAssessment}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-teal-500/60 transition-colors whitespace-nowrap self-start"
          >
            Voice Level Check
          </button>
        </div>

        {/* Resume Learning Action Card */}
        <div className="rounded-2xl bg-teal-50/75 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-900/70 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-teal-800 dark:text-teal-300">
              Next Recommended Lesson · Lesson {nextLesson.order} of {LESSON_CURRICULUM.length}
            </p>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {nextLesson.title}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
              {nextLesson.conceptSummary}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onStartLesson(nextLesson)}
            className="min-h-[46px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            <Play className="w-4 h-4 fill-current" />
            Resume Learning
          </button>
        </div>
      </section>

      {/* Daily Personal English Practice (30-min structured routine) */}
      <section className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800/90 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Daily Personal English Routine
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              30 minutes a day across 5 balanced habits — tap any block to practice by voice
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-teal-400">
            <Flame className="w-4 h-4" />
            <span className="font-mono-num">{totalRoutineMinutes} / 30 min today</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {DAILY_ROUTINE_BLOCKS.map((block) => {
            const doneMin = routineMinutesMap[block.id] || 0;
            const complete = doneMin >= block.targetMinutes;
            const pct = Math.min(100, Math.round((doneMin / block.targetMinutes) * 100));
            return (
              <button
                key={block.id}
                type="button"
                onClick={() => onNavigateSection(block.section)}
                className="text-left rounded-2xl border border-slate-200/90 dark:border-slate-800 hover:border-teal-500 dark:hover:border-teal-500 bg-slate-50/70 dark:bg-slate-900/40 p-4 flex flex-col justify-between gap-3 transition-colors"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono-num text-slate-500 dark:text-slate-400">
                      {doneMin}/{block.targetMinutes}m
                    </span>
                    {complete && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    )}
                  </div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                    {block.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                    {block.description}
                  </p>
                </div>

                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    style={{ width: `${pct}%` }}
                    className={`h-full rounded-full transition-all ${
                      complete ? 'bg-emerald-500' : 'bg-teal-600'
                    }`}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Level 0 to Level 5 Sequential Curriculum */}
      <section className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Structured Curriculum (Level 0 → Level 5)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {completedSet.size} of {LESSON_CURRICULUM.length} lessons completed · Step-by-step progression from absolute beginner to fluent professional
            </p>
          </div>
        </div>

        <div className="space-y-6">
          {LEARNING_LEVELS.map((lvl) => {
            const lessons = LESSON_CURRICULUM.filter((l) => l.level === lvl.id);
            const completedInLevel = lessons.filter((l) => completedSet.has(l.id)).length;
            const isActiveLevel = profile.level === lvl.id;

            return (
              <div
                key={lvl.id}
                className={`rounded-3xl bg-white dark:bg-[#111822] border overflow-hidden ${
                  isActiveLevel
                    ? 'border-teal-600/80 dark:border-teal-500/70'
                    : 'border-slate-200/90 dark:border-slate-800/90'
                }`}
              >
                <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-900/40">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        {lvl.badge}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        {completedInLevel}/{lessons.length} completed
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white mt-0.5">
                      {lvl.label.replace(/^Level \d:\s*/, '')}
                    </h3>
                  </div>

                  {!isActiveLevel ? (
                    <button
                      type="button"
                      onClick={() => onSelectLevel(lvl.id)}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111822] text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-teal-500 transition-colors whitespace-nowrap"
                    >
                      Set as Active Level
                    </button>
                  ) : (
                    <span className="text-xs font-semibold text-teal-700 dark:text-teal-400">
                      Current Level
                    </span>
                  )}
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {lessons.map((lesson) => {
                    const isDone = completedSet.has(lesson.id);
                    const isNext = lesson.id === nextLesson.id;
                    return (
                      <div
                        key={lesson.id}
                        className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-900/40 transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          {isDone ? (
                            <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                          ) : (
                            <Circle
                              className={`w-5 h-5 shrink-0 mt-0.5 ${
                                isNext
                                  ? 'text-teal-600 dark:text-teal-400'
                                  : 'text-slate-300 dark:text-slate-600'
                              }`}
                            />
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              {lesson.order < 10 ? `0${lesson.order}` : lesson.order}. {lesson.title}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                              {lesson.conceptSummary}
                            </p>
                            {profile.assameseHelp && (
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                                {lesson.assameseScriptIntro}
                              </p>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onStartLesson(lesson)}
                          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                            isNext
                              ? 'bg-teal-700 hover:bg-teal-800 text-white'
                              : 'border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111822] text-slate-700 dark:text-slate-200 hover:border-teal-500'
                          }`}
                        >
                          <BookOpen className="w-3.5 h-3.5" />
                          {isDone ? 'Review Lesson' : isNext ? 'Start Today’s Lesson' : 'Practice'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
