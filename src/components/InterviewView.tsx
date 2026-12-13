import React, { useState } from 'react';
import { ArrowRight, Briefcase, Mic } from 'lucide-react';
import { INTERVIEW_TRACKS } from '../data/curriculum';

interface InterviewViewProps {
  onStartInterviewRoom: (role: string, starterQuestion: string) => void;
}

export const InterviewView: React.FC<InterviewViewProps> = ({ onStartInterviewRoom }) => {
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div className="space-y-6 pb-8">
      {/* Studio Banner */}
      <section className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
        {!imgFailed ? (
          <img
            src="/src/assets/images/speaking_studio_banner_1797128833782.jpg"
            alt="SpeakUp AI interview vocal coaching studio"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-52 sm:h-64 object-cover"
          />
        ) : (
          <div className="w-full h-52 sm:h-64 bg-gradient-to-br from-indigo-950 via-slate-900 to-violet-950" />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent flex flex-col justify-end p-6 sm:p-8">
          <p className="text-xs font-medium text-indigo-300">Professional Speaking Studio</p>
          <h1 className="text-2xl sm:text-3xl font-bold text-white mt-1">
            Interview Practice
          </h1>
          <p className="text-sm text-slate-200 mt-1.5 max-w-2xl leading-relaxed">
            Rehearse live job, university, and client interviews with SpeakUp AI. Receive realistic follow-up questions and polished STAR-method feedback.
          </p>
        </div>
      </section>

      {/* Interview Tracks */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {INTERVIEW_TRACKS.map((track) => (
          <article
            key={track.id}
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between gap-5"
          >
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400">
                <Briefcase className="w-4 h-4" />
                <span className="text-xs font-semibold">Live Mock Interview</span>
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">{track.role}</h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                  {track.summary}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Sample questions you will practice
                </p>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {track.starterQuestions.map((q, i) => (
                    <li key={i} className="leading-relaxed">
                      0{i + 1}. {q}
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onStartInterviewRoom(track.role, track.starterQuestions[0])}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold flex items-center justify-between transition-colors"
            >
              <span className="flex items-center gap-2">
                <Mic className="w-4 h-4" />
                Start {track.role}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </article>
        ))}
      </div>
    </div>
  );
};
