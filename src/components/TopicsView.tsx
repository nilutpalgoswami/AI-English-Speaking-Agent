import React, { useState } from 'react';
import { ArrowRight, Mic } from 'lucide-react';
import { CONVERSATION_TOPICS, LEARNING_LEVELS } from '../data/curriculum';
import { LearningLevel } from '../types';

interface TopicsViewProps {
  currentTopic: string;
  currentLevel: LearningLevel;
  onStartTopic: (topicName: string) => void;
}

export const TopicsView: React.FC<TopicsViewProps> = ({
  currentTopic,
  currentLevel,
  onStartTopic,
}) => {
  const [filterLevel, setFilterLevel] = useState<'all' | LearningLevel>('all');

  const filtered =
    filterLevel === 'all'
      ? CONVERSATION_TOPICS
      : CONVERSATION_TOPICS.filter((t) => t.recommendedLevel === filterLevel);

  const currentMeta = LEARNING_LEVELS.find((l) => l.id === currentLevel) || LEARNING_LEVELS[0];
  const getBadge = (id: LearningLevel) =>
    LEARNING_LEVELS.find((l) => l.id === id)?.badge || id;

  return (
    <div className="space-y-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Daily Conversation Topics
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Pick any everyday or career topic to launch a natural voice conversation at your{' '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">{currentMeta.shortLabel}</span> pace.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/80 overflow-x-auto">
          <button
            type="button"
            onClick={() => setFilterLevel('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              filterLevel === 'all'
                ? 'bg-white dark:bg-[#111822] text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            All Topics
          </button>
          {LEARNING_LEVELS.map((lvl) => (
            <button
              key={lvl.id}
              type="button"
              onClick={() => setFilterLevel(lvl.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filterLevel === lvl.id
                  ? 'bg-white dark:bg-[#111822] text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lvl.badge}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((topic) => {
          const isSelected = topic.name === currentTopic;
          return (
            <article
              key={topic.id}
              className={`flex flex-col justify-between rounded-3xl p-5 bg-white dark:bg-[#111822] border transition-colors ${
                isSelected
                  ? 'border-teal-600 dark:border-teal-500 ring-1 ring-teal-500/20'
                  : 'border-slate-200/90 dark:border-slate-800/90 hover:border-teal-500/60 dark:hover:border-teal-600'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{getBadge(topic.recommendedLevel)} friendly</span>
                  {isSelected && (
                    <span className="font-semibold text-teal-700 dark:text-teal-400">Active topic</span>
                  )}
                </div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-1.5">
                  {topic.name}
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {topic.tagline}
                </p>

                <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Voice starter question
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    “{topic.starterQuestion}”
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => onStartTopic(topic.name)}
                className="mt-5 w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 dark:bg-teal-700 hover:bg-teal-700 dark:hover:bg-teal-600 text-white text-sm font-semibold transition-colors flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <Mic className="w-4 h-4" />
                  Speak on {topic.name}
                </span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
};
