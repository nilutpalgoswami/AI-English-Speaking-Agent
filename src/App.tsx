import React, { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertTriangle,
  AudioLines,
  BookOpen,
  Briefcase,
  BookMarked,
  CheckCircle2,
  Compass,
  Flame,
  GraduationCap,
  History,
  Loader2,
  LogOut,
  Map,
  Mic,
  Moon,
  SpellCheck,
  Sun,
  TrendingUp,
  Target,
  UserRound,
} from 'lucide-react';
import {
  auth,
  consumeGoogleRedirectResult,
  ParsedAuthError,
  parseFirebaseAuthError,
  signInWithGoogle,
  signInWithGoogleRedirect,
  signOutUser,
} from './firebase';
import {
  getNextRecommendedLesson,
  LEARNING_LEVELS,
  LESSON_CURRICULUM,
} from './data/curriculum';
import {
  addRoutineMinutes,
  completeLessonRecord,
  createDefaultProfile,
  deleteSpeakingSession,
  deleteVocabularyWord,
  loadDailyLogs,
  loadSpeakingSessions,
  loadMistakeVault,
  loadAssessmentHistory,
  saveAssessmentRecord,
  saveMistakeRecord,
  markMistakeReviewed,
  deleteMistakeRecord,
  loadUserProfile,
  loadVocabulary,
  recordCommonMistake,
  recordPracticeStats,
  saveSpeakingSession,
  saveVocabularyWord,
  toggleVocabularyMastered,
  updateProfilePreferences,
} from './services/storageService';
import {
  AppSection,
  AssessmentHistoryItem,
  DailyProgressRecord,
  LearningLevel,
  LevelAssessmentResult,
  MistakeVaultItem,
  LessonUnit,
  SessionMode,
  SpeakingSessionRecord,
  SuggestedVocab,
  TranscriptMessage,
  UserProfile,
  VocabularyItem,
} from './types';
import { safeApiFetch } from './utils/apiClient';
import { SignInScreen } from './components/SignInScreen';
import { SpeakingRoom } from './components/SpeakingRoom';
import { LearningPathView } from './components/LearningPathView';
import { TodaysLessonView } from './components/TodaysLessonView';
import { TopicsView } from './components/TopicsView';
import {
  DailyChallengeFeedbackSummary,
  DailyChallengeView,
} from './components/DailyChallengeView';
import { VocabularyView } from './components/VocabularyView';
import { GrammarPracticeView } from './components/GrammarPracticeView';
import {
  PronunciationFeedbackSummary,
  PronunciationView,
} from './components/PronunciationView';
import { InterviewView } from './components/InterviewView';
import { ProgressHistoryView } from './components/ProgressHistoryView';
import { LevelAssessmentModal } from './components/LevelAssessmentModal';
import { MistakeVaultView } from './components/MistakeVaultView';
import { RoleplayMissionsView, RoleplayMission } from './components/RoleplayMissionsView';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';

function formatCloudSaveError(err: unknown, actionLabel: string): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.toLowerCase().includes('permission')) {
    return `Could not save ${actionLabel} (database permissions error). Please refresh or sign in again.`;
  }
  if (raw.toLowerCase().includes('offline') || raw.toLowerCase().includes('network')) {
    return `Could not save ${actionLabel} while offline. Please check your connection and try again.`;
  }
  return `Could not save ${actionLabel}. Please try again.`;
}

const PRACTICE_SECTIONS: AppSection[] = ['vocabulary', 'grammar', 'pronunciation', 'interview', 'path', 'lesson', 'vault', 'missions'];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataHydratedForUid, setDataHydratedForUid] = useState<string | null>(null);
  const assessmentPromptedUidRef = useRef<string | null>(null);
  const [section, setSection] = useState<AppSection>('speak');
  const [darkMode, setDarkMode] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  // Learner data state (strictly hydrated from Firebase Firestore for authenticated user)
  const [profile, setProfile] = useState<UserProfile>(() => createDefaultProfile('', 'Learner'));
  const profileRef = useRef<UserProfile>(profile);
  const [sessions, setSessions] = useState<SpeakingSessionRecord[]>([]);
  const [vocabList, setVocabList] = useState<VocabularyItem[]>([]);
  const [dailyLogs, setDailyLogs] = useState<DailyProgressRecord[]>([]);
  const [mistakeVault, setMistakeVault] = useState<MistakeVaultItem[]>([]);
  const [assessmentHistory, setAssessmentHistory] = useState<AssessmentHistoryItem[]>([]);

  const updateProfileState = useCallback((next: UserProfile) => {
    profileRef.current = next;
    setProfile(next);
  }, []);

  // Active speaking room & lesson context
  const [activeTopic, setActiveTopic] = useState('Daily Life');
  const [sessionMode, setSessionMode] = useState<SessionMode>('conversation');
  const [interviewRole, setInterviewRole] = useState<string | undefined>(undefined);
  const [challengePrompt, setChallengePrompt] = useState<string | undefined>(undefined);
  const [activeLesson, setActiveLesson] = useState<LessonUnit>(() => LESSON_CURRICULUM[0]);
  const [speakingRoomLesson, setSpeakingRoomLesson] = useState<LessonUnit | null>(null);

  // Modals, auth diagnostics & notifications
  const [assessmentOpen, setAssessmentOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; variant: 'success' | 'error' } | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<ParsedAuthError | null>(null);

  const showToast = useCallback((message: string, variant: 'success' | 'error' = 'success') => {
    setToast({ message, variant });
    window.setTimeout(() => {
      setToast((prev) => (prev && prev.message === message ? null : prev));
    }, variant === 'error' ? 5000 : 3500);
  }, []);

  // Prevent browser auto-restoring deep scroll position on mobile PWA open
  useEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  // Always start every section cleanly at top of screen (prevents mobile downward scroll drift)
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior });
  }, [section, user?.uid]);

  // Theme sync
  const toggleTheme = () => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      try {
        localStorage.setItem('speakup-theme', next ? 'dark' : 'light');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  };

  // Auth listener + redirect result consumption
  useEffect(() => {
    let cancelled = false;
    void consumeGoogleRedirectResult()
      .then((redirectedUser) => {
        if (!cancelled && redirectedUser) {
          showToast('Signed in with Google — welcome back!');
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setAuthError(parseFirebaseAuthError(err));
        }
      });

    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [showToast]);

  // Load authenticated user's Firestore data
  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setSessions([]);
      setVocabList([]);
      setDailyLogs([]);
      setMistakeVault([]);
      setAssessmentHistory([]);
      setDataHydratedForUid(null);
      assessmentPromptedUidRef.current = null;
      setDataLoading(false);
      return;
    }

    let cancelled = false;
    setDataLoading(true);
    setDataHydratedForUid(null);
    const uid = user.uid;

    const hydrate = async () => {
      try {
        // Ensure parent user profile document exists first before loading/writing subcollections
        const loadedProfile = await loadUserProfile(uid, user.displayName);
        if (cancelled) return;
        updateProfileState(loadedProfile);
        setActiveTopic(loadedProfile.preferredTopic || 'Daily Life');

        const [loadedSessions, loadedVocab, loadedDaily, loadedMistakes, loadedAssessments] = await Promise.all([
          loadSpeakingSessions(uid),
          loadVocabulary(uid),
          loadDailyLogs(uid),
          loadMistakeVault(uid),
          loadAssessmentHistory(uid),
        ]);
        if (cancelled) return;
        setSessions(loadedSessions);
        setVocabList(loadedVocab);
        setDailyLogs(loadedDaily);
        setMistakeVault(loadedMistakes);
        setAssessmentHistory(loadedAssessments);
        setDataHydratedForUid(uid);

        const nextLesson =
          LESSON_CURRICULUM.find((l) => l.id === loadedProfile.currentLessonId) ||
          getNextRecommendedLesson(loadedProfile.completedLessons || [], loadedProfile.level);
        setActiveLesson(nextLesson);
      } catch (err) {
        console.error('Failed to hydrate learner profile:', err);
        if (!cancelled) {
          showToast(formatCloudSaveError(err, 'your learning progress'), 'error');
        }
      } finally {
        if (!cancelled) setDataLoading(false);
      }
    };

    void hydrate();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, showToast, updateProfileState]);

  // New learners are guided through the four-stage CEFR assessment after their
  // account data has loaded successfully. Existing learners with an assessment
  // history go straight to their dashboard. The prompt is shown once per login.
  useEffect(() => {
    if (!user || dataLoading || dataHydratedForUid !== user.uid) return;
    if (assessmentHistory.length > 0) return;
    if (assessmentPromptedUidRef.current === user.uid) return;
    assessmentPromptedUidRef.current = user.uid;
    setAssessmentOpen(true);
  }, [user, dataLoading, dataHydratedForUid, assessmentHistory.length]);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
      showToast('Signed in with Google.');
    } catch (err) {
      const parsed = parseFirebaseAuthError(err);
      setAuthError(parsed);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignInRedirect = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      setAuthError(parseFirebaseAuthError(err));
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signOutUser();
      setSection('speak');
      showToast('Signed out safely.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Initial auth check loading state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F7F9FB] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100 flex flex-col items-center justify-center gap-4 px-6">
        <div className="w-12 h-12 rounded-2xl bg-teal-700 dark:bg-teal-600 flex items-center justify-center text-white shadow-sm">
          <Mic className="w-6 h-6" />
        </div>
        <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600 dark:text-slate-300">
          <Loader2 className="w-4 h-4 animate-spin text-teal-700 dark:text-teal-400" />
          <span>Opening Linguora AI...</span>
        </div>
      </div>
    );
  }

  // Protected Learning Dashboard: Google Sign-In strictly required (zero Guest Mode)
  if (!user) {
    return (
      <SignInScreen
        loading={authLoading}
        authError={authError}
        darkMode={darkMode}
        onToggleTheme={toggleTheme}
        onSignIn={handleSignIn}
        onSignInRedirect={handleSignInRedirect}
        onDismissError={() => setAuthError(null)}
      />
    );
  }

  const uid = user.uid;

  const handleUpdatePreferences = async (
    patch: Partial<
      Pick<
        UserProfile,
        'level' | 'preferredTopic' | 'preferredVoice' | 'speechSpeed' | 'assameseHelp' | 'currentLessonId'
      >
    >
  ) => {
    try {
      const updated = await updateProfilePreferences(uid, profileRef.current, patch);
      updateProfileState(updated);
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'preferences'), 'error');
    }
  };

  const handleApplyAssessedLevel = async (level: LearningLevel, assessment?: LevelAssessmentResult) => {
    const meta = LEARNING_LEVELS.find((l) => l.id === level) || LEARNING_LEVELS[0];
    const nextLesson = getNextRecommendedLesson(profileRef.current.completedLessons || [], level);
    try {
      const updated = await updateProfilePreferences(uid, profileRef.current, {
        level,
        speechSpeed: meta.defaultSpeed,
        currentLessonId: nextLesson.id,
      });
      updateProfileState(updated);
      setActiveLesson(nextLesson);
      if (assessment?.cefrLevel && assessment.scores) {
        const savedAssessment = await saveAssessmentRecord(uid, assessment);
        setAssessmentHistory((previous) => [savedAssessment, ...previous].slice(0, 20));
      }
      showToast(`Learning level updated to ${assessment?.cefrLevel || meta.shortLabel}.`);
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'learning level'), 'error');
    }
  };

  const handleRecordMistake = (mistakeCategory: string) => {
    if (!mistakeCategory.trim()) return;
    void recordCommonMistake(uid, profileRef.current, mistakeCategory)
      .then((updated) => updateProfileState(updated))
      .catch((err) => {
        console.error(err);
        showToast(formatCloudSaveError(err, 'grammar note'), 'error');
      });
  };

  const handleDeleteMistake = async (mistakeId: string) => {
    try {
      await deleteMistakeRecord(uid, mistakeId);
      setMistakeVault((previous) => previous.filter((item) => item.id !== mistakeId));
      showToast('Correction removed from your Mistake Vault.');
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'saved correction'), 'error');
      throw err;
    }
  };

  const handleMarkMistakeReviewed = async (item: MistakeVaultItem) => {
    try {
      const updated = await markMistakeReviewed(uid, item);
      setMistakeVault((previous) => previous.map((entry) => entry.id === item.id ? updated : entry));
      showToast('Review progress saved.');
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'review progress'), 'error');
      throw err;
    }
  };

  const handleSaveWord = async (vocab: SuggestedVocab) => {
    try {
      const current = profileRef.current;
      const saved = await saveVocabularyWord(uid, {
        ...vocab,
        level: current.level,
      });
      setVocabList((prev) => [saved, ...prev]);
      const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, current, {
        minutesDelta: 1,
        sessionsDelta: 0,
        correctionsDelta: 0,
        wordsDelta: 1,
      });
      const routineProf = await addRoutineMinutes(uid, nextProf, 'vocab', 1);
      updateProfileState(routineProf);
      setDailyLogs((prev) => {
        const filtered = prev.filter((d) => d.date !== dailyLog.date);
        return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
      });
      showToast(`Saved “${saved.word}” to your vocabulary deck.`);
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'vocabulary word'), 'error');
    }
  };

  const handleToggleMastered = async (wordId: string, mastered: boolean) => {
    try {
      await toggleVocabularyMastered(uid, wordId, mastered);
      setVocabList((prev) => prev.map((w) => (w.id === wordId ? { ...w, mastered } : w)));
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'vocabulary mastery'), 'error');
    }
  };

  const handleDeleteWord = async (wordId: string) => {
    try {
      await deleteVocabularyWord(uid, wordId);
      setVocabList((prev) => prev.filter((w) => w.id !== wordId));
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'vocabulary deletion'), 'error');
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
    let summary = `Practiced ${payload.topic} (${payload.level}).`;
    try {
      const data = await safeApiFetch<{ summary?: string }>('/api/session/summary', {
        method: 'POST',
        body: {
          transcript: payload.transcript.map((m) => ({ role: m.role, text: m.text })),
          level: payload.level,
          topic: payload.topic,
        },
        timeoutMs: 15000,
      });
      if (data.summary) summary = data.summary;
    } catch {
      // use fallback summary
    }

    const transcriptPreview = payload.transcript
      .map((m) => `${m.role === 'ai' ? 'Linguora AI' : 'You'}: ${m.text}`)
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

      const newCorrections = payload.transcript.filter(
        (message) => message.role === 'user' && message.correction?.hasMistake
      );
      if (newCorrections.length > 0) {
        const mistakeResults = await Promise.allSettled(
          newCorrections.map((message) =>
            saveMistakeRecord(uid, message.correction!, message.text, payload.level)
          )
        );
        const savedMistakes = mistakeResults
          .filter((item): item is PromiseFulfilledResult<MistakeVaultItem> => item.status === 'fulfilled')
          .map((item) => item.value);
        if (savedMistakes.length > 0) {
          setMistakeVault((previous) => [...savedMistakes.reverse(), ...previous].slice(0, 100));
        }
        if (savedMistakes.length !== newCorrections.length) {
          showToast('The speaking session was saved, but one or more corrections could not be added to your Mistake Vault.', 'error');
        }
      }

      const minutes = Math.max(1, Math.round(payload.durationSeconds / 60));
      const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, profileRef.current, {
        minutesDelta: minutes,
        sessionsDelta: 1,
        correctionsDelta: payload.correctionsCount,
      });
      const routineProf = await addRoutineMinutes(uid, nextProf, 'conversation', minutes);
      updateProfileState(routineProf);
      setDailyLogs((prev) => {
        const filtered = prev.filter((d) => d.date !== dailyLog.date);
        return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
      });
      showToast('Session saved to Learning History.');
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'speaking session'), 'error');
    }
  };

  const handleCompleteLesson = async (lesson: LessonUnit, mistakesDetected: string[]) => {
    const idx = LESSON_CURRICULUM.findIndex((l) => l.id === lesson.id);
    const nextLesson =
      idx >= 0 && idx + 1 < LESSON_CURRICULUM.length ? LESSON_CURRICULUM[idx + 1] : lesson;

    try {
      const updated = await completeLessonRecord(uid, profileRef.current, {
        lessonId: lesson.id,
        nextLessonId: nextLesson.id,
        nextLevel: nextLesson.level,
        mistakesDetected,
      });
      const { profile: statsProf, dailyLog } = await recordPracticeStats(uid, updated, {
        minutesDelta: lesson.estimatedMinutes,
        sessionsDelta: 1,
        correctionsDelta: Math.max(1, mistakesDetected.length),
      });
      const routineProf = await addRoutineMinutes(uid, statsProf, 'revision', lesson.estimatedMinutes);
      updateProfileState(routineProf);
      setDailyLogs((prev) => {
        const filtered = prev.filter((d) => d.date !== dailyLog.date);
        return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
      });
      showToast(`Completed Lesson ${lesson.order}: ${lesson.shortTitle}!`);
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'lesson progress'), 'error');
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await deleteSpeakingSession(uid, sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    } catch (err) {
      console.error(err);
      showToast(formatCloudSaveError(err, 'session deletion'), 'error');
    }
  };

  const handleChallengeCompleted = async (
    minutes: number,
    corrections: number,
    feedback?: DailyChallengeFeedbackSummary
  ) => {
    try {
      const current = profileRef.current;

      if (feedback) {
        const saved = await saveSpeakingSession(uid, {
          mode: 'challenge',
          topic: feedback.title || 'Daily Challenge',
          level: current.level,
          durationSeconds: feedback.durationSeconds,
          turnCount: 2,
          summary: `Fluency ${feedback.fluencyScore}/100 · ${feedback.clarityNote || feedback.nextTip}`.slice(0, 990),
          transcriptPreview: [
            `Prompt: ${feedback.promptQuestion}`,
            feedback.heardTranscript ? `You: ${feedback.heardTranscript}` : '',
            feedback.improvedVersion ? `Polished: ${feedback.improvedVersion}` : '',
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 3900),
          correctionsCount: corrections,
        });
        setSessions((prev) => [saved, ...prev]);
      }

      const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, current, {
        minutesDelta: minutes,
        sessionsDelta: 1,
        correctionsDelta: corrections,
        challengeDone: true,
      });
      const routineProf = await addRoutineMinutes(uid, nextProf, 'conversation', Math.max(2, minutes));
      updateProfileState(routineProf);
      setDailyLogs((prev) => {
        const filtered = prev.filter((d) => d.date !== dailyLog.date);
        return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
      });
      showToast('Daily Challenge & speaking feedback saved!');
    } catch (err) {
      console.error(err);
      const message = formatCloudSaveError(err, 'daily challenge progress');
      showToast(message, 'error');
      throw new Error(message);
    }
  };

  const handleMicroPracticeDone = async (
    category: 'grammar' | 'pronunciation',
    corrections = 1,
    pronunciationFeedback?: PronunciationFeedbackSummary
  ) => {
    try {
      const current = profileRef.current;

      if (category === 'pronunciation' && pronunciationFeedback) {
        const saved = await saveSpeakingSession(uid, {
          mode: 'pronunciation',
          topic: `Pronunciation: ${pronunciationFeedback.targetText}`.slice(0, 80),
          level: current.level,
          durationSeconds: 30,
          turnCount: 2,
          summary: `Clarity ${pronunciationFeedback.clarityScore}% · ${pronunciationFeedback.overallFeedback}`.slice(
            0,
            990
          ),
          transcriptPreview: [
            `Target: ${pronunciationFeedback.targetText}`,
            pronunciationFeedback.heardText ? `Heard: ${pronunciationFeedback.heardText}` : '',
          ]
            .filter(Boolean)
            .join('\n')
            .slice(0, 3900),
          correctionsCount: corrections,
        });
        setSessions((prev) => [saved, ...prev]);
      }

      const { profile: nextProf, dailyLog } = await recordPracticeStats(uid, current, {
        minutesDelta: 2,
        sessionsDelta: category === 'pronunciation' ? 1 : 0,
        correctionsDelta: corrections,
      });
      const routineProf = await addRoutineMinutes(uid, nextProf, category, 2);
      updateProfileState(routineProf);
      setDailyLogs((prev) => {
        const filtered = prev.filter((d) => d.date !== dailyLog.date);
        return [...filtered, dailyLog].sort((a, b) => a.date.localeCompare(b.date));
      });
      showToast(
        category === 'grammar' ? 'Grammar progress saved.' : 'Pronunciation feedback saved.'
      );
    } catch (err) {
      console.error(err);
      const message = formatCloudSaveError(
        err,
        category === 'grammar' ? 'grammar progress' : 'pronunciation progress'
      );
      showToast(message, 'error');
      throw new Error(message);
    }
  };

  const openLesson = (lesson: LessonUnit) => {
    setActiveLesson(lesson);
    void handleUpdatePreferences({ currentLessonId: lesson.id });
    setSection('lesson');
  };

  const launchLessonInSpeakingRoom = (lesson: LessonUnit) => {
    setSpeakingRoomLesson(lesson);
    setActiveTopic(lesson.shortTitle);
    setSessionMode('lesson');
    setInterviewRole(undefined);
    setChallengePrompt(lesson.practicePrompt);
    setSection('speak');
  };

  const launchSpeakingTopic = (topicName: string) => {
    setSpeakingRoomLesson(null);
    setActiveTopic(topicName);
    setSessionMode('conversation');
    setInterviewRole(undefined);
    setChallengePrompt(undefined);
    void handleUpdatePreferences({ preferredTopic: topicName });
    setSection('speak');
  };

  const launchInterviewRoom = (role: string, starterQuestion: string) => {
    setSpeakingRoomLesson(null);
    setActiveTopic(role);
    setSessionMode('interview');
    setInterviewRole(role);
    setChallengePrompt(starterQuestion);
    setSection('speak');
  };

  const launchChallengeInRoom = (prompt: string) => {
    setSpeakingRoomLesson(null);
    setActiveTopic('Daily Challenge');
    setSessionMode('challenge');
    setChallengePrompt(prompt);
    setInterviewRole(undefined);
    setSection('speak');
  };

  const launchRoleplayMission = (mission: RoleplayMission) => {
    setSpeakingRoomLesson(null);
    setActiveTopic(mission.title);
    setSessionMode('challenge');
    setInterviewRole(undefined);
    setChallengePrompt(
      `${mission.prompt}\nScenario: ${mission.scenario}\nYour role: ${mission.role}.\nLearner goals: ${mission.goals.join('; ')}.\nHelpful starter phrases: ${mission.starterPhrases.join('; ')}.\nKeep the roleplay interactive: ask one question at a time, let the learner do most of the talking, and give a short review after the mission.`
    );
    setSection('speak');
  };

  const desktopNavItems: {
    id: AppSection;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'speak', label: 'Speaking Room', icon: Mic },
    { id: 'path', label: 'My Learning Path', icon: Map },
    { id: 'lesson', label: "Today's Lesson", icon: GraduationCap },
    { id: 'topics', label: 'Daily Topics', icon: Compass },
    { id: 'challenge', label: 'Daily Challenge', icon: Flame },
    { id: 'missions', label: 'Roleplay Missions', icon: Target },
    { id: 'vocabulary', label: 'Vocabulary', icon: BookOpen },
    { id: 'grammar', label: 'Grammar', icon: SpellCheck },
    { id: 'pronunciation', label: 'Pronunciation', icon: AudioLines },
    { id: 'interview', label: 'Interview Practice', icon: Briefcase },
    { id: 'progress', label: 'Dashboard', icon: TrendingUp },
    { id: 'history', label: 'Speaking Sessions', icon: History },
    { id: 'vault', label: 'Mistake Vault', icon: BookMarked },
  ];

  const isPracticeTabActive = PRACTICE_SECTIONS.includes(section);
  const isProgressTabActive = section === 'progress' || section === 'history';
  const currentLevelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];
  const learnerFirstName = (user.displayName || profile.displayName || 'Learner').trim().split(/\s+/)[0];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[#F7F9FB] dark:bg-[#0B1117] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 lg:w-72 shrink-0 border-r border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#111822] sticky top-0 h-screen">
        <div className="px-6 py-5 flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-teal-700 dark:bg-teal-600 flex items-center justify-center text-white shrink-0">
              <Mic className="w-4.5 h-4.5" />
            </div>
            <div className="min-w-0">
              <span className="block font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                Linguora AI
              </span>
              <span className="block text-[11px] text-teal-700 dark:text-teal-400 font-medium truncate">
                {currentLevelMeta.badge} · {(profile.completedLessons || []).length}/{LESSON_CURRICULUM.length} lessons
              </span>
            </div>
          </div>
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
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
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

            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={authLoading}
              className="flex-1 min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>

          <div className="flex items-center gap-2 px-1 pt-0.5 min-w-0">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                className="w-5 h-5 rounded-full shrink-0"
                referrerPolicy="no-referrer"
              />
            ) : (
              <UserRound className="w-4 h-4 text-slate-400 shrink-0" />
            )}
            <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {user.displayName || user.email}
            </span>
          </div>
        </div>
      </aside>

      {/* Mobile Compact Sticky Top Bar (52px height) */}
      <header className="md:hidden sticky top-0 z-30 h-[52px] px-4 flex items-center justify-between bg-white/95 dark:bg-[#111822]/95 backdrop-blur-md border-b border-slate-200/90 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setSection('speak')}
          className="flex items-center gap-2 min-h-[44px] whitespace-nowrap shrink-0"
        >
          <div className="w-7 h-7 rounded-lg bg-teal-700 dark:bg-teal-600 flex items-center justify-center text-white">
            <Mic className="w-3.5 h-3.5" />
          </div>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
            Linguora AI
          </span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            disabled={authLoading}
            aria-label="Sign out"
            className="min-h-[40px] px-3 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap"
          >
            Sign Out
          </button>
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-10 pt-5 sm:pt-8 pb-24 md:pb-10">
        <div className="max-w-6xl mx-auto space-y-5">
          {dataLoading && (
            <div className="rounded-xl bg-white dark:bg-[#111822] border border-slate-200 dark:border-slate-800 px-4 py-2.5 text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 dark:text-teal-400" />
              <span>Syncing your learning path and sessions...</span>
            </div>
          )}

          {/* Mobile Practice & Curriculum Sub-Switcher */}
          {isPracticeTabActive && (
            <div className="md:hidden flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 overflow-x-auto">
              {[
                { id: 'path' as AppSection, label: 'Learning Path' },
                { id: 'lesson' as AppSection, label: "Today's Lesson" },
                { id: 'vocabulary' as AppSection, label: 'Vocabulary' },
                { id: 'grammar' as AppSection, label: 'Grammar' },
                { id: 'pronunciation' as AppSection, label: 'Pronunciation' },
                { id: 'interview' as AppSection, label: 'Interview' },
                { id: 'vault' as AppSection, label: 'Mistake Vault' },
                { id: 'missions' as AppSection, label: 'Roleplay Missions' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    section === tab.id
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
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
              learnerFirstName={learnerFirstName}
              mistakeMemory={mistakeVault.slice(0, 5).map((item) => `You said: ${item.original} → Better: ${item.naturalAlternative || item.corrected}`)}
              topic={activeTopic}
              sessionMode={sessionMode}
              interviewRole={interviewRole}
              challengePrompt={challengePrompt}
              activeLesson={speakingRoomLesson}
              onUpdatePreferences={handleUpdatePreferences}
              onSelectTopic={(t) => {
                setSpeakingRoomLesson(null);
                setActiveTopic(t);
                setSessionMode('conversation');
                setInterviewRole(undefined);
                setChallengePrompt(undefined);
              }}
              onOpenAssessment={() => setAssessmentOpen(true)}
              onOpenTodaysLesson={() => setSection('lesson')}
              onSaveWord={handleSaveWord}
              onRecordMistake={handleRecordMistake}
              onSessionComplete={handleSessionComplete}
            />
          )}

          {section === 'path' && (
            <LearningPathView
              profile={profile}
              onSelectLevel={(lvl) => void handleApplyAssessedLevel(lvl)}
              onStartLesson={openLesson}
              onNavigateSection={(sec) => setSection(sec)}
              onOpenAssessment={() => setAssessmentOpen(true)}
            />
          )}

          {section === 'lesson' && (
            <TodaysLessonView
              profile={profile}
              lesson={activeLesson}
              onCompleteLesson={handleCompleteLesson}
              onSelectLesson={openLesson}
              onPracticeInSpeakingRoom={launchLessonInSpeakingRoom}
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
              onPracticeCompleted={(count) => handleMicroPracticeDone('grammar', count)}
            />
          )}

          {section === 'pronunciation' && (
            <PronunciationView
              profile={profile}
              onPracticeCompleted={(fb) => handleMicroPracticeDone('pronunciation', 1, fb)}
            />
          )}

          {section === 'interview' && (
            <InterviewView onStartInterviewRoom={launchInterviewRoom} />
          )}

          {section === 'missions' && (
            <RoleplayMissionsView
              currentLevel={profile.level}
              onStartMission={launchRoleplayMission}
            />
          )}

          {section === 'vault' && (
            <MistakeVaultView
              items={mistakeVault}
              onDelete={handleDeleteMistake}
              onMarkReviewed={handleMarkMistakeReviewed}
            />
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
              mistakeVaultCount={mistakeVault.length}
              assessmentHistory={assessmentHistory}
              onOpenMistakeVault={() => setSection('vault')}
              onOpenAssessment={() => setAssessmentOpen(true)}
              onStartSpeaking={() => setSection('speak')}
              onResumeLesson={openLesson}
              onOpenLearningPath={() => setSection('path')}
              onNavigateSection={(sec) => setSection(sec)}
              onDeleteSession={handleDeleteSession}
            />
          )}
        </div>
      </main>

      {/* Mobile Fixed Bottom Tab Navigation (5 ergonomic thumb-zone tabs) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#111822]/95 backdrop-blur-md border-t border-slate-200/90 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center">
          {[
            { id: 'speak' as const, label: 'Speak', icon: Mic, active: section === 'speak' },
            { id: 'topics' as const, label: 'Topics', icon: Compass, active: section === 'topics' },
            { id: 'challenge' as const, label: 'Challenge', icon: Flame, active: section === 'challenge' },
            {
              id: 'path' as const,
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
                    ? 'text-teal-700 dark:text-teal-400 font-semibold'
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

      {/* Voice-Only Level Assessment Modal */}
      <LevelAssessmentModal
        isOpen={assessmentOpen}
        currentLevel={profile.level}
        onClose={() => setAssessmentOpen(false)}
        onApplyLevel={(lvl, result) => void handleApplyAssessedLevel(lvl, result)}
      />

      {/* Non-intrusive Save / Error Toast */}
      {toast && (
        <div
          role={toast.variant === 'error' ? 'alert' : 'status'}
          className={`fixed bottom-20 md:bottom-6 right-4 z-50 rounded-xl px-4 py-2.5 text-xs font-medium shadow-lg flex items-center gap-2 max-w-sm ${
            toast.variant === 'error'
              ? 'bg-rose-700 text-white'
              : 'bg-slate-900 dark:bg-teal-600 text-white'
          }`}
        >
          {toast.variant === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
