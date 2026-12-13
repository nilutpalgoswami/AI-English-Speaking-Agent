import React from 'react';
import {
  AlertCircle,
  AudioLines,
  BookMarked,
  GraduationCap,
  Target,
  Languages,
  Loader2,
  Mic,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { ParsedAuthError } from '../firebase';

interface SignInScreenProps {
  loading: boolean;
  authError: ParsedAuthError | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onSignIn: () => Promise<void>;
  onSignInRedirect: () => Promise<void>;
  onDismissError: () => void;
}

export const SignInScreen: React.FC<SignInScreenProps> = ({
  loading,
  authError,
  darkMode,
  onToggleTheme,
  onSignIn,
  onSignInRedirect,
  onDismissError,
}) => {
  return (
    <div className="min-h-screen bg-[#F7F9FB] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Minimal Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-teal-700 dark:bg-teal-600 flex items-center justify-center text-white shadow-sm">
            <Mic className="w-4.5 h-4.5" />
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            Linguora AI
          </span>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      {/* Main Split Editorial Layout */}
      <main className="flex-1 flex items-center justify-center px-5 sm:px-8 py-8 sm:py-12">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left: Product Value Proposition */}
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-semibold tracking-wide uppercase text-teal-700 dark:text-teal-400">
                Voice-First English Speaking Coach
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12]">
                Build real spoken English confidence — purely by speaking.
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
                Speak naturally in English, Assamese, or Anglo-Assamese. Your personal AI tutor listens to your spoken answers, guides you gently, and tracks your progress across CEFR A1 to C2.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-4 space-y-1.5">
                <AudioLines className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  100% Voice-Led
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  No typing boxes. Real two-way speaking with slow &amp; normal replay.
                </p>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-4 space-y-1.5">
                <Languages className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Assamese Smart
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Understands Assamese &amp; Anglo-Assamese with clear অসমীয়া tips.
                </p>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-4 space-y-1.5">
                <GraduationCap className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  CEFR A1 → C2
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Step-by-step path from zero grammar to fluent professional English.
                </p>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-4 space-y-1.5">
                <BookMarked className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Personal Mistake Vault
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Keep your own corrections, replay natural phrases, and revisit progress.
                </p>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-4 space-y-1.5">
                <Target className="w-5 h-5 text-teal-700 dark:text-teal-400" />
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Real Conversation Missions
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Practise everyday situations with clear speaking goals at your level.
                </p>
              </div>
            </div>
          </div>

          {/* Right: Dedicated Google Sign-In Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-6 sm:p-8 shadow-sm space-y-6">
              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                  Sign in to start speaking
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Your learning level, completed lessons, speaking streak, vocabulary deck, and recurring grammar memory sync securely with your Google account.
                </p>
              </div>

              {authError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300/90 dark:border-amber-800/80 p-4 space-y-2 text-xs"
                >
                  <div className="flex items-start gap-2.5">
                    <AlertCircle className="w-4 h-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-semibold text-amber-900 dark:text-amber-200">
                        {authError.title}{' '}
                        <span className="font-mono-num font-normal opacity-75">
                          ({authError.code})
                        </span>
                      </p>
                      <p className="text-amber-800 dark:text-amber-200/90 leading-relaxed">
                        {authError.message}
                      </p>
                      {authError.configHelp && (
                        <p className="text-amber-700 dark:text-amber-300/90 leading-relaxed">
                          Setup fix: {authError.configHelp}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-6 pt-1">
                    {authError.canTryRedirect && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => void onSignInRedirect()}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-800 hover:bg-amber-900 text-white text-xs font-medium transition-colors"
                      >
                        Use Redirect Sign-In
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onDismissError}
                      className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-amber-800 dark:text-amber-300 hover:underline"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
              )}

              <div className="space-y-3">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void onSignIn()}
                  className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold shadow-sm transition-colors flex items-center justify-center gap-3 disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Connecting to Google...
                    </>
                  ) : (
                    <>
                      <svg className="w-5 h-5 bg-white rounded-full p-0.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                        <path
                          fill="#4285F4"
                          d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.95H1.29v3.1A12 12 0 0 0 12 24z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.28 14.3a7.18 7.18 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l3.99-3.1z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.43-3.43C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l3.99 3.1C6.23 6.86 8.88 4.75 12 4.75z"
                        />
                      </svg>
                      Continue with Google
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void onSignInRedirect()}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors disabled:opacity-50"
                >
                  Having popup trouble? Sign in with page redirect
                </button>
              </div>

              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Private personal learning space. Only you can view your speaking sessions, lessons, and saved words.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
