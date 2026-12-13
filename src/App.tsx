import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AudioLines,
  BookOpen,
  Briefcase,
  CheckCircle2,
  Compass,
  Flame,
  GraduationCap,
  History,
  LogIn,
  LogOut,
  Mic,
  Moon,
  SpellCheck,
  Sun,
  TrendingUp,
} from 'lucide-react';
import { auth, signInWithGoogle, signOutUser } from './firebase';
import {
  createDefaultProfile,
  deleteSpeakingSession,
  deleteVocabularyWord,
  loadDailyLogs,
  loadSpeakingSessions,
  loadUserProfile,
  loadVocabulary,
  recordPracticeStats,
  saveSpeakingSession,
  saveVocabularyWord,
  toggleVocabularyMastered,
  updateProfilePreferences,
} from './services/storageService';
import {
  AppSection,
  DailyProgressRecord,
  LearningLevel,
  SessionMode,
  SpeakingSessionRecord,
  SuggestedVocab,
  TranscriptMessage,
  UserProfile,
  VocabularyItem,
} from './types';
import { SpeakingRoom } from './components/SpeakingRoom';
import { TopicsView } from './components/TopicsView';
import { DailyChallengeView } from './components/DailyChallengeView';
import { VocabularyView } from './components/VocabularyView';
import { GrammarPracticeView } from './components/GrammarPracticeView';
import { PronunciationView } from './components/PronunciationView';
import { InterviewView } from './components/InterviewView';
import { ProgressHistoryView } from './components/ProgressHistoryView';
import { LevelAssessmentModal } from './components/LevelAssessmentModal';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

const PRACTICE_SECTIONS: AppSection[] = ['vocabulary', 'grammar', 'pronunciation', 'interview'];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [section, setSection] = useState<AppSection>('speak');
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  // Learner data state
  const [profile, setProfile] = useState<UserProfile>(() => createDefaultProfile());
  const [sessions, setSessions] = useState<SpeakingSessionRecord[]>([]);
  const [vocabList, setVocabList] = useState<VocabularyItem[]>([]);
  const [dailyLogs, setDailyLogs] = useState<DailyProgressRecord[]>([]);

  // Active speaking room context
  const [activeTopic, setActiveTopic] = useState('Daily Life');
  const [sessionMode, setSessionMode] = useState<SessionMode>('conversation');
  const [interviewRole, setInterviewRole] = useState<string | undefined>(undefined);
  const [challengePrompt, setChallengePrompt] = useState<string | undefined>(undefined);

  // Modals & notifications
  const [assessmentOpen, setAssessmentOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  // Theme sync
  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('speakup-theme', next ? 'dark' : 'light');
      } catch {
        // ignore
      }
      return next;
    });
  };

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load user data when auth readiness or user changes
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    const uid = user?.uid || null;

    const hydrate = async () => {
      try {
        const [loadedProfile, loadedSessions, loadedVocab, loadedDaily] = await Promise.all([
          loadUserProfile(uid, user?.displayName),
          loadSpeakingSessions(uid),
          loadVocabulary(uid),
          loadDailyLogs(uid),
        ]);
        if (cancelled) return;
        setProfile(loadedProfile);
        setActiveTopic(loadedProfile.preferredTopic || 'Daily Life');
        setSessions(loadedSessions);
        setVocabList(loadedVocab);
        setDailyLogs(loadedDaily);
      } catch (err) {
        console.error('Failed to hydrate learner profile:', err);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid, user?.displayName]);

  const uid = user?.uid || null;

  const handleSignIn = async () => {
    setAuthLoading(true);
    try {
      await signInWithGoogle();
      showToast('Signed in — progress now syncs to the cloud.');
    } catch {
      showToast('Sign-in was cancelled.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    try {
      await signOutUser();
      showToast('Signed out — local practice mode active.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleUpdatePreferences = async (
    patch: Partial<
      Pick<UserProfile, 'level' | 'preferredTopic' | 'preferredVoice' | 'speechSpeed' | 'assameseHelp'>
    >
  ) => {
    try {
      const updated = await updateProfilePreferences(uid, profile, patch);
      setProfile(updated);
    } catch (err) {
      console.error(err);
    }
  };

  const handleApplyAssessedLevel = async (level: LearningLevel) => {
    await handleUpdatePreferences({
      level,
      speechSpeed: level === 'beginner' ? 0.85 : level === 'advanced' ? 1.05 : 1.0,
    });
    showToast(`Learning level updated to ${level.charAt(0).toUpperCase() + level.slice(1)}.`);
  };

  const handleSaveWord = async (vocab: SuggestedVocab) => {
    try {
      const saved = await saveVocabularyWord(uid, {
        ...vocab,
        level: profile.level,
      });
      setVocabList((prev) => [saved, ...prev]);
      const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, profile, {
        minutesDelta: 0,
        sessionsDelta: 0,
        correctionsDelta: 0,
        wordsDelta: 1,
      });
      setProfile(nextProf);
      setDailyLogs((prev) => {
        const filtered = prev.filter((d) => d.date !== dailyLog.date);
        return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
      });
      showToast(`Saved “${saved.word}” to your vocabulary deck.`);
    } catch (err) {
      console.error(err);
    }
  };

  const handleToggleMastered = async (wordId: string, mastered: boolean) => {
    try {
      await toggleVocabularyMastered(uid, wordId, mastered);
      setVocabList((prev) => prev.map((w) => (w.id === wordId ? { ...w, mastered } : w)));
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteWord = async (wordId: string) => {
    try {
      await deleteVocabularyWord(uid, wordId);
      setVocabList((prev) => prev.filter((w) => w.id !== wordId));
    } catch (err) {
      console.error(err);
    }
  };

  const handleSessionComplete = async (payload: {
    mode: SessionMode;
    topic: string;
    level: LearningLevel;
    durationSeconds: number;
    transcript: TranscriptMessage[];
    correctionsCount: number;
  }) => {
    let summary = `Practiced ${payload.topic} at the ${payload.level} level.`;
    try {
      const res = await fetch('/api/session/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transcript: payload.transcript.map((m) => ({ role: m.role, text: m.text })),
          level: payload.level,
          topic: payload.topic,
        }),
      });
      const data = (await res.json()) as { summary?: string };
      if (res.ok && data.summary) summary = data.summary;
    } catch {
      // use fallback summary
    }

    const transcriptPreview = payload.transcript
      .map((m) => `${m.role === 'ai' ? 'SpeakUp AI' : 'You'}: ${m.text}`)
      .join('\n')
      .slice(0, 3900);

    try {
      const saved = await saveSpeakingSession(uid, {
        mode: payload.mode,
        topic: payload.topic,
        level: payload.level,
        durationSeconds: payload.durationSeconds,
        turnCount: payload.transcript.length,
        summary,
        transcriptPreview,
        correctionsCount: payload.correctionsCount,
      });
      setSessions((prev) => [saved, ...prev]);

      const minutes = Math.max(1, Math.round(payload.durationSeconds / 60));
      const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, profile, {
        minutesDelta: minutes,
        sessionsDelta: 1,
        correctionsDelta: payload.correctionsCount,
      });
      setProfile(nextProf);
      setDailyLogs((prev) => {
        const filtered = prev.filter((d) => d.date !== dailyLog.date);
        return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
      });
      showToast('Session saved to Learning History.');
    } catch (err) {
      console.error(err);
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await deleteSpeakingSession(uid, sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      console.error(err);
    }
  };

  const handleChallengeCompleted = async (minutes: number, corrections: number) => {
    const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, profile, {
      minutesDelta: minutes,
      sessionsDelta: 1,
      correctionsDelta: corrections,
      challengeDone: true,
    });
    setProfile(nextProf);
    setDailyLogs((prev) => {
      const filtered = prev.filter((d) => d.date !== dailyLog.date);
      return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
    });
    showToast('Daily Challenge completed!');
  };

  const handleMicroPracticeDone = async (corrections = 1) => {
    const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, profile, {
      minutesDelta: 2,
      sessionsDelta: 0,
      correctionsDelta: corrections,
    });
    setProfile(nextProf);
    setDailyLogs((prev) => {
      const filtered = prev.filter((d) => d.date !== dailyLog.date);
      return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
    });
  };

  const launchSpeakingTopic = (topicName: string) => {
    setActiveTopic(topicName);
    setSessionMode('conversation');
    setInterviewRole(undefined);
    setChallengePrompt(undefined);
    void handleUpdatePreferences({ preferredTopic: topicName });
    setSection('speak');
  };

  const launchInterviewRoom = (role: string, starterQuestion: string) => {
    setActiveTopic(role);
    setSessionMode('interview');
    setInterviewRole(role);
    setChallengePrompt(starterQuestion);
    setSection('speak');
  };

  const launchChallengeInRoom = (prompt: string) => {
    setActiveTopic('Daily Challenge');
    setSessionMode('challenge');
    setChallengePrompt(prompt);
    setInterviewRole(undefined);
    setSection('speak');
  };

  const desktopNavItems: { id: AppSection; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'speak', label: 'AI Speaking Room', icon: Mic },
    { id: 'challenge', label: 'Daily Challenge', icon: Flame },
    { id: 'topics', label: 'Conversation Topics', icon: Compass },
    { id: 'vocabulary', label: 'Vocabulary Builder', icon: BookOpen },
    { id: 'grammar', label: 'Grammar Practice', icon: SpellCheck },
    { id: 'pronunciation', label: 'Pronunciation', icon: AudioLines },
    { id: 'interview', label: 'Interview Practice', icon: Briefcase },
    { id: 'progress', label: 'Daily Progress', icon: TrendingUp },
    { id: 'history', label: 'Learning History', icon: History },
  ];

  const isPracticeTabActive = PRACTICE_SECTIONS.includes(section);
  const isProgressTabActive = section === 'progress' || section === 'history';

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 dark:bg-[#0B0F1A] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 lg:w-72 shrink-0 border-r border-slate-200 dark:border-slate-800/90 bg-white dark:bg-slate-950/70 sticky top-0 h-screen">
        <div className="px-6 py-5 flex items-center gap-3 border-b border-slate-200/80 dark:border-slate-800/80">
          <img
            src="/icon.svg"
            alt="SpeakUp AI"
            className="w-8 h-8 rounded-lg shrink-0"
          />
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            SpeakUp AI
          </span>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {desktopNavItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors text-left ${
                  active
                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-900 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
          <PWAInstallButton />

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              {darkMode ? 'Light' : 'Dark'}
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={authLoading}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                disabled={authLoading}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5" />
                Sync Cloud
              </button>
            )}
          </div>

          {user && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate px-1">
              Synced as {user.displayName || user.email}
            </p>
          )}
        </div>
      </aside>

      {/* Mobile Compact Sticky Top Bar (52px height) */}
      <header className="md:hidden sticky top-0 z-30 h-[52px] px-4 flex items-center justify-between bg-white/90 dark:bg-slate-950/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setSection('speak')}
          className="flex items-center gap-2 min-h-[40px] whitespace-nowrap shrink-0"
        >
          <img src="/icon.svg" alt="SpeakUp AI" className="w-7 h-7 rounded-lg" />
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
            SpeakUp AI
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => void (user ? handleSignOut() : handleSignIn())}
            disabled={authLoading}
            className="min-h-[38px] px-3 rounded-xl text-xs font-medium bg-slate-900 dark:bg-indigo-600 text-white whitespace-nowrap"
          >
            {user ? 'Sign Out' : 'Sign In'}
          </button>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-10 pt-5 sm:pt-8 pb-24 md:pb-10">
        <div className="max-w-6xl mx-auto">
          {/* Mobile Practice Lab Sub-Switcher */}
          {isPracticeTabActive && (
            <div className="md:hidden mb-5 flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 overflow-x-auto">
              {[
                { id: 'vocabulary' as AppSection, label: 'Vocabulary' },
                { id: 'grammar' as AppSection, label: 'Grammar' },
                { id: 'pronunciation' as AppSection, label: 'Pronunciation' },
                { id: 'interview' as AppSection, label: 'Interview' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`flex-1 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    section === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {section === 'speak' && (
            <SpeakingRoom
              profile={profile}
              topic={activeTopic}
              sessionMode={sessionMode}
              interviewRole={interviewRole}
              challengePrompt={challengePrompt}
              onUpdatePreferences={handleUpdatePreferences}
              onSelectTopic={(t) => {
                setActiveTopic(t);
                setSessionMode('conversation');
                setInterviewRole(undefined);
                setChallengePrompt(undefined);
              }}
              onOpenAssessment={() => setAssessmentOpen(true)}
              onSaveWord={handleSaveWord}
              onSessionComplete={handleSessionComplete}
            />
          )}

          {section === 'topics' && (
            <TopicsView
              currentTopic={activeTopic}
              currentLevel={profile.level}
              onStartTopic={launchSpeakingTopic}
            />
          )}

          {section === 'challenge' && (
            <DailyChallengeView
              profile={profile}
              onChallengeCompleted={handleChallengeCompleted}
              onDiscussInRoom={launchChallengeInRoom}
            />
          )}

          {section === 'vocabulary' && (
            <VocabularyView
              profile={profile}
              savedWords={vocabList}
              onSaveWord={handleSaveWord}
              onToggleMastered={handleToggleMastered}
              onDeleteWord={handleDeleteWord}
            />
          )}

          {section === 'grammar' && (
            <GrammarPracticeView
              profile={profile}
              onPracticeCompleted={(count) => handleMicroPracticeDone(count)}
            />
          )}

          {section === 'pronunciation' && (
            <PronunciationView
              profile={profile}
              onPracticeCompleted={() => handleMicroPracticeDone(1)}
            />
          )}

          {section === 'interview' && (
            <InterviewView onStartInterviewRoom={launchInterviewRoom} />
          )}

          {(section === 'progress' || section === 'history') && (
            <ProgressHistoryView
              activeTab={section}
              onTabChange={(tab) => setSection(tab)}
              profile={profile}
              sessions={sessions}
              dailyLogs={dailyLogs}
              savedVocabCount={vocabList.length}
              masteredVocabCount={vocabList.filter((w) => w.mastered).length}
              onOpenAssessment={() => setAssessmentOpen(true)}
              onStartSpeaking={() => setSection('speak')}
              onDeleteSession={handleDeleteSession}
            />
          )}
        </div>
      </main>

      {/* Mobile Fixed Bottom Tab Navigation (5 ergonomic thumb-zone tabs) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {[
            { id: 'speak' as const, label: 'Speak', icon: Mic, active: section === 'speak' },
            { id: 'topics' as const, label: 'Topics', icon: Compass, active: section === 'topics' },
            { id: 'challenge' as const, label: 'Challenge', icon: Flame, active: section === 'challenge' },
            {
              id: 'vocabulary' as const,
              label: 'Practice',
              icon: GraduationCap,
              active: isPracticeTabActive,
            },
            {
              id: 'progress' as const,
              label: 'Progress',
              icon: TrendingUp,
              active: isProgressTabActive,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.label}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  tab.active
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Level Assessment Modal */}
      <LevelAssessmentModal
        isOpen={assessmentOpen}
        currentLevel={profile.level}
        onClose={() => setAssessmentOpen(false)}
        onApplyLevel={(lvl) => void handleApplyAssessedLevel(lvl)}
      />

      {/* Non-intrusive Save Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-6 right-4 z-50 rounded-xl bg-slate-900 dark:bg-indigo-600 text-white px-4 py-2.5 text-xs font-medium shadow-lg flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
