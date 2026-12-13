import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  AssessmentHistoryItem,
  CEFRLevel,
  DailyProgressRecord,
  EnglishCorrection,
  LevelAssessmentResult,
  MistakeVaultItem,
  LearningLevel,
  normalizeLevel,
  SessionMode,
  SpeakingSessionRecord,
  UserProfile,
  VocabularyItem,
} from '../types';

export type RoutineCategory = 'vocab' | 'grammar' | 'conversation' | 'pronunciation' | 'revision';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_DATE_ID_REGEX = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getYesterdayDateString(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toSafeInt(value: unknown, min: number, max: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return min;
  return Math.min(max, Math.max(min, Math.trunc(Math.round(num))));
}

function assertAuthenticatedUid(uid: string, operationType: OperationType, path: string): string {
  const currentUser = auth.currentUser;
  const activeUid = currentUser?.uid?.trim() || '';
  if (!activeUid) {
    handleFirestoreError(
      new Error('You must be signed in to access or save learning progress.'),
      operationType,
      path
    );
  }
  if (uid !== activeUid || !SAFE_ID_REGEX.test(activeUid)) {
    handleFirestoreError(
      new Error('Authenticated account mismatch. Please sign in again to save progress.'),
      operationType,
      path
    );
  }
  return activeUid;
}

export function createDefaultProfile(userId: string, displayName = 'Learner'): UserProfile {
  return {
    userId,
    displayName: displayName.slice(0, 80) || 'Learner',
    level: 'level0',
    preferredTopic: 'Daily Life',
    preferredVoice: 'Zephyr',
    speechSpeed: 0.85,
    assameseHelp: true,
    streakDays: 0,
    totalMinutes: 0,
    totalSessions: 0,
    totalCorrectionsLearned: 0,
    lastPracticeDate: '',
    dailyChallengeDate: '',
    dailyChallengeCompleted: false,
    completedLessons: [],
    currentLessonId: 'l0-1',
    commonMistakes: [],
    dailyRoutineDate: '',
    dailyRoutineVocabMin: 0,
    dailyRoutineGrammarMin: 0,
    dailyRoutineSpeakMin: 0,
    dailyRoutinePronunciationMin: 0,
    dailyRoutineRevisionMin: 0,
  };
}

function sanitizeStringArray(arr: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(arr)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function hydrateProfile(raw: Partial<UserProfile> | null, userId: string, displayName?: string | null): UserProfile {
  const base = createDefaultProfile(userId, displayName || raw?.displayName || 'Learner');
  if (!raw) return base;
  return {
    ...base,
    ...raw,
    userId,
    displayName: (raw.displayName || displayName || base.displayName).slice(0, 80) || 'Learner',
    level: normalizeLevel(raw.level),
    preferredTopic: (raw.preferredTopic || base.preferredTopic).slice(0, 60) || 'Daily Life',
    preferredVoice: (raw.preferredVoice || base.preferredVoice).slice(0, 40) || 'Zephyr',
    speechSpeed: Math.min(1.3, Math.max(0.75, Number(raw.speechSpeed) || base.speechSpeed)),
    assameseHelp: typeof raw.assameseHelp === 'boolean' ? raw.assameseHelp : true,
    streakDays: toSafeInt(raw.streakDays, 0, 10000),
    totalMinutes: toSafeInt(raw.totalMinutes, 0, 1000000),
    totalSessions: toSafeInt(raw.totalSessions, 0, 100000),
    totalCorrectionsLearned: toSafeInt(raw.totalCorrectionsLearned, 0, 100000),
    lastPracticeDate: typeof raw.lastPracticeDate === 'string' ? raw.lastPracticeDate.slice(0, 16) : '',
    dailyChallengeDate: typeof raw.dailyChallengeDate === 'string' ? raw.dailyChallengeDate.slice(0, 16) : '',
    dailyChallengeCompleted: Boolean(raw.dailyChallengeCompleted),
    completedLessons: sanitizeStringArray(raw.completedLessons, 50, 32),
    currentLessonId:
      typeof raw.currentLessonId === 'string' && raw.currentLessonId.trim()
        ? raw.currentLessonId.trim().slice(0, 32)
        : 'l0-1',
    commonMistakes: sanitizeStringArray(raw.commonMistakes, 20, 60),
    dailyRoutineDate: typeof raw.dailyRoutineDate === 'string' ? raw.dailyRoutineDate.slice(0, 16) : '',
    dailyRoutineVocabMin: toSafeInt(raw.dailyRoutineVocabMin, 0, 1440),
    dailyRoutineGrammarMin: toSafeInt(raw.dailyRoutineGrammarMin, 0, 1440),
    dailyRoutineSpeakMin: toSafeInt(raw.dailyRoutineSpeakMin, 0, 1440),
    dailyRoutinePronunciationMin: toSafeInt(raw.dailyRoutinePronunciationMin, 0, 1440),
    dailyRoutineRevisionMin: toSafeInt(raw.dailyRoutineRevisionMin, 0, 1440),
  };
}

function buildNewProfileDocument(profile: UserProfile) {
  return {
    userId: profile.userId,
    displayName: profile.displayName,
    level: profile.level,
    preferredTopic: profile.preferredTopic,
    preferredVoice: profile.preferredVoice,
    speechSpeed: profile.speechSpeed,
    assameseHelp: profile.assameseHelp,
    streakDays: toSafeInt(profile.streakDays, 0, 10000),
    totalMinutes: toSafeInt(profile.totalMinutes, 0, 1000000),
    totalSessions: toSafeInt(profile.totalSessions, 0, 100000),
    totalCorrectionsLearned: toSafeInt(profile.totalCorrectionsLearned, 0, 100000),
    lastPracticeDate: profile.lastPracticeDate.slice(0, 16),
    dailyChallengeDate: profile.dailyChallengeDate.slice(0, 16),
    dailyChallengeCompleted: Boolean(profile.dailyChallengeCompleted),
    completedLessons: sanitizeStringArray(profile.completedLessons, 50, 32),
    currentLessonId: (profile.currentLessonId || 'l0-1').slice(0, 32),
    commonMistakes: sanitizeStringArray(profile.commonMistakes, 20, 60),
    dailyRoutineDate: (profile.dailyRoutineDate || '').slice(0, 16),
    dailyRoutineVocabMin: toSafeInt(profile.dailyRoutineVocabMin, 0, 1440),
    dailyRoutineGrammarMin: toSafeInt(profile.dailyRoutineGrammarMin, 0, 1440),
    dailyRoutineSpeakMin: toSafeInt(profile.dailyRoutineSpeakMin, 0, 1440),
    dailyRoutinePronunciationMin: toSafeInt(profile.dailyRoutinePronunciationMin, 0, 1440),
    dailyRoutineRevisionMin: toSafeInt(profile.dailyRoutineRevisionMin, 0, 1440),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function toMs(value: unknown): number {
  if (value instanceof Timestamp) return value.toMillis();
  if (typeof value === 'number') return value;
  if (value && typeof value === 'object' && 'seconds' in value) {
    return Number((value as { seconds: number }).seconds) * 1000;
  }
  return Date.now();
}

/**
 * Guarantees `users/{uid}` exists before updating profile fields or creating
 * subcollection records (`dailyLogs`, `sessions`, `vocabulary`) whose security
 * rules verify `exists(/databases/$(database)/documents/users/$(userId))`.
 */
async function ensureUserProfileDoc(uid: string, fallback?: UserProfile): Promise<void> {
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return;

  const base = hydrateProfile(
    fallback || null,
    uid,
    fallback?.displayName || auth.currentUser?.displayName || 'Learner'
  );
  await setDoc(ref, buildNewProfileDocument(base));
}

// ---------- Profile (Firestore Only — Authenticated Users) ----------
export async function loadUserProfile(uid: string, displayName?: string | null): Promise<UserProfile> {
  const path = `users/${uid}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.GET, path);
  const ref = doc(db, 'users', verifiedUid);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  if (snap.exists()) {
    const data = snap.data() as Partial<UserProfile>;
    return hydrateProfile(data, verifiedUid, displayName);
  }

  const fresh = createDefaultProfile(verifiedUid, displayName || auth.currentUser?.displayName || 'Learner');
  try {
    await setDoc(ref, buildNewProfileDocument(fresh));
    return fresh;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProfilePreferences(
  uid: string,
  current: UserProfile,
  patch: Partial<
    Pick<
      UserProfile,
      'displayName' | 'level' | 'preferredTopic' | 'preferredVoice' | 'speechSpeed' | 'assameseHelp' | 'currentLessonId'
    >
  >
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.UPDATE, path);

  const next: UserProfile = {
    ...current,
    ...patch,
    userId: verifiedUid,
    displayName: (patch.displayName ?? current.displayName).slice(0, 80) || 'Learner',
    level: patch.level ? normalizeLevel(patch.level) : current.level,
    preferredTopic: (patch.preferredTopic ?? current.preferredTopic).slice(0, 60) || 'Daily Life',
    preferredVoice: (patch.preferredVoice ?? current.preferredVoice).slice(0, 40) || 'Zephyr',
    speechSpeed: Math.min(1.3, Math.max(0.75, Number(patch.speechSpeed ?? current.speechSpeed) || 0.85)),
    currentLessonId: (patch.currentLessonId ?? current.currentLessonId).slice(0, 32) || 'l0-1',
  };

  try {
    await ensureUserProfileDoc(verifiedUid, next);
    await updateDoc(doc(db, 'users', verifiedUid), {
      displayName: next.displayName,
      level: next.level,
      preferredTopic: next.preferredTopic,
      preferredVoice: next.preferredVoice,
      speechSpeed: next.speechSpeed,
      assameseHelp: next.assameseHelp,
      currentLessonId: next.currentLessonId,
      updatedAt: serverTimestamp(),
    });
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function completeLessonRecord(
  uid: string,
  current: UserProfile,
  payload: {
    lessonId: string;
    nextLessonId: string;
    nextLevel?: LearningLevel;
    mistakesDetected?: string[];
  }
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.UPDATE, path);

  const completedLessons = sanitizeStringArray(
    [...(current.completedLessons || []), payload.lessonId],
    50,
    32
  );
  const commonMistakes = sanitizeStringArray(
    [...(payload.mistakesDetected || []), ...(current.commonMistakes || [])],
    20,
    60
  );

  const nextProfile: UserProfile = {
    ...current,
    userId: verifiedUid,
    level: payload.nextLevel ? normalizeLevel(payload.nextLevel) : current.level,
    completedLessons,
    currentLessonId: payload.nextLessonId.slice(0, 32) || current.currentLessonId,
    commonMistakes,
  };

  try {
    await ensureUserProfileDoc(verifiedUid, nextProfile);
    await updateDoc(doc(db, 'users', verifiedUid), {
      level: nextProfile.level,
      completedLessons: nextProfile.completedLessons,
      currentLessonId: nextProfile.currentLessonId,
      commonMistakes: nextProfile.commonMistakes,
      updatedAt: serverTimestamp(),
    });
    return nextProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordCommonMistake(
  uid: string,
  current: UserProfile,
  mistakeCategory: string
): Promise<UserProfile> {
  const clean = mistakeCategory.trim().slice(0, 60);
  if (!clean) return current;

  const path = `users/${uid}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.UPDATE, path);

  const commonMistakes = sanitizeStringArray([clean, ...(current.commonMistakes || [])], 20, 60);
  const nextProfile: UserProfile = {
    ...current,
    userId: verifiedUid,
    commonMistakes,
  };

  try {
    await ensureUserProfileDoc(verifiedUid, nextProfile);
    await updateDoc(doc(db, 'users', verifiedUid), {
      commonMistakes: nextProfile.commonMistakes,
      updatedAt: serverTimestamp(),
    });
    return nextProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addRoutineMinutes(
  uid: string,
  current: UserProfile,
  category: RoutineCategory,
  minutes: number
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.UPDATE, path);

  const today = getTodayDateString();
  const isSameDay = current.dailyRoutineDate === today;
  const delta = toSafeInt(minutes, 1, 1440);

  const nextProfile: UserProfile = {
    ...current,
    userId: verifiedUid,
    dailyRoutineDate: today,
    dailyRoutineVocabMin: toSafeInt(
      (isSameDay ? toSafeInt(current.dailyRoutineVocabMin, 0, 1440) : 0) + (category === 'vocab' ? delta : 0),
      0,
      1440
    ),
    dailyRoutineGrammarMin: toSafeInt(
      (isSameDay ? toSafeInt(current.dailyRoutineGrammarMin, 0, 1440) : 0) + (category === 'grammar' ? delta : 0),
      0,
      1440
    ),
    dailyRoutineSpeakMin: toSafeInt(
      (isSameDay ? toSafeInt(current.dailyRoutineSpeakMin, 0, 1440) : 0) + (category === 'conversation' ? delta : 0),
      0,
      1440
    ),
    dailyRoutinePronunciationMin: toSafeInt(
      (isSameDay ? toSafeInt(current.dailyRoutinePronunciationMin, 0, 1440) : 0) +
        (category === 'pronunciation' ? delta : 0),
      0,
      1440
    ),
    dailyRoutineRevisionMin: toSafeInt(
      (isSameDay ? toSafeInt(current.dailyRoutineRevisionMin, 0, 1440) : 0) + (category === 'revision' ? delta : 0),
      0,
      1440
    ),
  };

  try {
    await ensureUserProfileDoc(verifiedUid, nextProfile);
    await updateDoc(doc(db, 'users', verifiedUid), {
      dailyRoutineDate: nextProfile.dailyRoutineDate,
      dailyRoutineVocabMin: nextProfile.dailyRoutineVocabMin,
      dailyRoutineGrammarMin: nextProfile.dailyRoutineGrammarMin,
      dailyRoutineSpeakMin: nextProfile.dailyRoutineSpeakMin,
      dailyRoutinePronunciationMin: nextProfile.dailyRoutinePronunciationMin,
      dailyRoutineRevisionMin: nextProfile.dailyRoutineRevisionMin,
      updatedAt: serverTimestamp(),
    });
    return nextProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordPracticeStats(
  uid: string,
  current: UserProfile,
  delta: {
    minutesDelta: number;
    sessionsDelta: number;
    correctionsDelta: number;
    wordsDelta?: number;
    challengeDone?: boolean;
    recommendedLevel?: LearningLevel;
  }
): Promise<{ profile: UserProfile; dailyLog: DailyProgressRecord }> {
  const today = getTodayDateString();
  if (!SAFE_DATE_ID_REGEX.test(today)) {
    handleFirestoreError(new Error(`Invalid daily log date ID: ${today}`), OperationType.WRITE, `users/${uid}/dailyLogs/${today}`);
  }

  const profilePath = `users/${uid}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.UPDATE, profilePath);
  const yesterday = getYesterdayDateString();

  const safeMinutesDelta = toSafeInt(delta.minutesDelta, 0, 1440);
  const safeSessionsDelta = toSafeInt(delta.sessionsDelta, 0, 200);
  const safeCorrectionsDelta = toSafeInt(delta.correctionsDelta, 0, 500);
  const safeWordsDelta = toSafeInt(delta.wordsDelta ?? 0, 0, 200);

  let nextStreak = toSafeInt(current.streakDays, 0, 10000);
  if (current.lastPracticeDate === today) {
    nextStreak = Math.max(1, nextStreak);
  } else if (current.lastPracticeDate === yesterday) {
    nextStreak = nextStreak + 1;
  } else {
    nextStreak = 1;
  }

  const nextProfile: UserProfile = {
    ...current,
    userId: verifiedUid,
    level: delta.recommendedLevel ? normalizeLevel(delta.recommendedLevel) : current.level,
    streakDays: toSafeInt(nextStreak, 0, 10000),
    totalMinutes: toSafeInt(toSafeInt(current.totalMinutes, 0, 1000000) + safeMinutesDelta, 0, 1000000),
    totalSessions: toSafeInt(toSafeInt(current.totalSessions, 0, 100000) + safeSessionsDelta, 0, 100000),
    totalCorrectionsLearned: toSafeInt(
      toSafeInt(current.totalCorrectionsLearned, 0, 100000) + safeCorrectionsDelta,
      0,
      100000
    ),
    lastPracticeDate: today,
    dailyChallengeDate: delta.challengeDone ? today : current.dailyChallengeDate,
    dailyChallengeCompleted: delta.challengeDone
      ? true
      : current.dailyChallengeDate === today
        ? current.dailyChallengeCompleted
        : false,
  };

  try {
    await ensureUserProfileDoc(verifiedUid, nextProfile);
    await updateDoc(doc(db, 'users', verifiedUid), {
      level: nextProfile.level,
      streakDays: nextProfile.streakDays,
      totalMinutes: nextProfile.totalMinutes,
      totalSessions: nextProfile.totalSessions,
      totalCorrectionsLearned: nextProfile.totalCorrectionsLearned,
      lastPracticeDate: nextProfile.lastPracticeDate,
      dailyChallengeDate: nextProfile.dailyChallengeDate,
      dailyChallengeCompleted: nextProfile.dailyChallengeCompleted,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }

  const dailyPath = `users/${verifiedUid}/dailyLogs/${today}`;
  let currentOp: OperationType = OperationType.GET;

  try {
    const dailyRef = doc(db, 'users', verifiedUid, 'dailyLogs', today);
    const nextLog = await runTransaction(db, async (tx) => {
      currentOp = OperationType.GET;
      const snap = await tx.get(dailyRef);

      const existing = snap.exists() ? (snap.data() as Partial<DailyProgressRecord>) : null;
      const computedLog: DailyProgressRecord = {
        date: today,
        minutesPracticed: toSafeInt(toSafeInt(existing?.minutesPracticed, 0, 1440) + safeMinutesDelta, 0, 1440),
        sessionsCompleted: toSafeInt(toSafeInt(existing?.sessionsCompleted, 0, 200) + safeSessionsDelta, 0, 200),
        correctionsReviewed: toSafeInt(
          toSafeInt(existing?.correctionsReviewed, 0, 500) + safeCorrectionsDelta,
          0,
          500
        ),
        wordsLearned: toSafeInt(toSafeInt(existing?.wordsLearned, 0, 200) + safeWordsDelta, 0, 200),
        challengeDone: Boolean(existing?.challengeDone) || Boolean(delta.challengeDone),
      };

      if (snap.exists()) {
        currentOp = OperationType.UPDATE;
        tx.update(dailyRef, {
          minutesPracticed: computedLog.minutesPracticed,
          sessionsCompleted: computedLog.sessionsCompleted,
          correctionsReviewed: computedLog.correctionsReviewed,
          wordsLearned: computedLog.wordsLearned,
          challengeDone: computedLog.challengeDone,
          updatedAt: serverTimestamp(),
        });
      } else {
        currentOp = OperationType.CREATE;
        tx.set(dailyRef, {
          userId: verifiedUid,
          date: today,
          minutesPracticed: computedLog.minutesPracticed,
          sessionsCompleted: computedLog.sessionsCompleted,
          correctionsReviewed: computedLog.correctionsReviewed,
          wordsLearned: computedLog.wordsLearned,
          challengeDone: computedLog.challengeDone,
          updatedAt: serverTimestamp(),
        });
      }

      return computedLog;
    });

    return { profile: nextProfile, dailyLog: nextLog };
  } catch (error) {
    handleFirestoreError(error, currentOp, dailyPath);
  }
}

// ---------- Sessions (Learning History) ----------
export async function loadSpeakingSessions(uid: string): Promise<SpeakingSessionRecord[]> {
  const path = `users/${uid}/sessions`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.LIST, path);
  try {
    const q = query(
      collection(db, 'users', verifiedUid, 'sessions'),
      where('userId', '==', verifiedUid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId || verifiedUid),
        mode: (data.mode as SessionMode) || 'conversation',
        topic: String(data.topic || 'Daily Life'),
        level: normalizeLevel(String(data.level || 'level0')),
        durationSeconds: toSafeInt(data.durationSeconds, 0, 14400),
        turnCount: toSafeInt(data.turnCount, 0, 500),
        summary: String(data.summary || ''),
        recommendedLevel: data.recommendedLevel ? String(data.recommendedLevel) : undefined,
        transcriptPreview: String(data.transcriptPreview || ''),
        correctionsCount: toSafeInt(data.correctionsCount, 0, 200),
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSpeakingSession(
  uid: string,
  input: Omit<SpeakingSessionRecord, 'id' | 'userId' | 'createdAtMs'>
): Promise<SpeakingSessionRecord> {
  const id = makeDocId('sess');
  const path = `users/${uid}/sessions/${id}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.CREATE, path);

  const record: SpeakingSessionRecord = {
    id,
    userId: verifiedUid,
    mode: input.mode,
    topic: input.topic.trim().slice(0, 80) || 'Daily Life',
    level: normalizeLevel(input.level),
    durationSeconds: toSafeInt(input.durationSeconds, 0, 14400),
    turnCount: toSafeInt(input.turnCount, 0, 500),
    summary: (input.summary || 'Spoken English practice session.').trim().slice(0, 1000) || 'Spoken English practice session.',
    ...(input.recommendedLevel ? { recommendedLevel: input.recommendedLevel.slice(0, 32) } : {}),
    transcriptPreview: (input.transcriptPreview || '').slice(0, 4000),
    correctionsCount: toSafeInt(input.correctionsCount, 0, 200),
    createdAtMs: Date.now(),
  };

  try {
    await ensureUserProfileDoc(verifiedUid);
    const payload: Record<string, unknown> = {
      userId: verifiedUid,
      mode: record.mode,
      topic: record.topic,
      level: record.level,
      durationSeconds: record.durationSeconds,
      turnCount: record.turnCount,
      summary: record.summary,
      transcriptPreview: record.transcriptPreview,
      correctionsCount: record.correctionsCount,
      createdAt: serverTimestamp(),
    };
    if (record.recommendedLevel) {
      payload.recommendedLevel = record.recommendedLevel;
    }
    await setDoc(doc(db, 'users', verifiedUid, 'sessions', id), payload);
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSpeakingSession(uid: string, sessionId: string): Promise<void> {
  const path = `users/${uid}/sessions/${sessionId}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.DELETE, path);
  try {
    await deleteDoc(doc(db, 'users', verifiedUid, 'sessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Vocabulary ----------
export async function loadVocabulary(uid: string): Promise<VocabularyItem[]> {
  const path = `users/${uid}/vocabulary`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.LIST, path);
  try {
    const q = query(
      collection(db, 'users', verifiedUid, 'vocabulary'),
      where('userId', '==', verifiedUid),
      orderBy('createdAt', 'desc'),
      limit(80)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId || verifiedUid),
        word: String(data.word || ''),
        phonetic: String(data.phonetic || ''),
        meaning: String(data.meaning || ''),
        assameseMeaning: String(data.assameseMeaning || ''),
        example: String(data.example || ''),
        level: normalizeLevel(String(data.level || 'level0')),
        mastered: Boolean(data.mastered),
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveVocabularyWord(
  uid: string,
  input: Omit<VocabularyItem, 'id' | 'userId' | 'createdAtMs' | 'mastered'>
): Promise<VocabularyItem> {
  const id = makeDocId('word');
  const path = `users/${uid}/vocabulary/${id}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.CREATE, path);

  const item: VocabularyItem = {
    id,
    userId: verifiedUid,
    word: input.word.trim().slice(0, 80) || 'Expression',
    phonetic: (input.phonetic || '').trim().slice(0, 80),
    meaning: input.meaning.trim().slice(0, 400) || 'Useful English expression',
    assameseMeaning: (input.assameseMeaning || '').trim().slice(0, 300),
    example: input.example.trim().slice(0, 400) || input.word.trim().slice(0, 80) || 'Example sentence.',
    level: normalizeLevel(input.level),
    mastered: false,
    createdAtMs: Date.now(),
  };

  try {
    await ensureUserProfileDoc(verifiedUid);
    await setDoc(doc(db, 'users', verifiedUid, 'vocabulary', id), {
      userId: verifiedUid,
      word: item.word,
      phonetic: item.phonetic,
      meaning: item.meaning,
      assameseMeaning: item.assameseMeaning,
      example: item.example,
      level: item.level,
      mastered: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return item;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleVocabularyMastered(
  uid: string,
  wordId: string,
  mastered: boolean
): Promise<void> {
  const path = `users/${uid}/vocabulary/${wordId}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.UPDATE, path);
  try {
    await ensureUserProfileDoc(verifiedUid);
    await updateDoc(doc(db, 'users', verifiedUid, 'vocabulary', wordId), {
      mastered: Boolean(mastered),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVocabularyWord(uid: string, wordId: string): Promise<void> {
  const path = `users/${uid}/vocabulary/${wordId}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.DELETE, path);
  try {
    await deleteDoc(doc(db, 'users', verifiedUid, 'vocabulary', wordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Daily Logs ----------
export async function loadDailyLogs(uid: string): Promise<DailyProgressRecord[]> {
  const path = `users/${uid}/dailyLogs`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.LIST, path);
  try {
    const q = query(
      collection(db, 'users', verifiedUid, 'dailyLogs'),
      where('userId', '==', verifiedUid),
      orderBy('date', 'desc'),
      limit(14)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          date: String(data.date || d.id),
          minutesPracticed: toSafeInt(data.minutesPracticed, 0, 1440),
          sessionsCompleted: toSafeInt(data.sessionsCompleted, 0, 200),
          correctionsReviewed: toSafeInt(data.correctionsReviewed, 0, 500),
          wordsLearned: toSafeInt(data.wordsLearned, 0, 200),
          challengeDone: Boolean(data.challengeDone),
        };
      })
      .reverse();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}


// ---------- Personal Mistake Vault ----------
export async function loadMistakeVault(uid: string): Promise<MistakeVaultItem[]> {
  const path = `users/${uid}/mistakes`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.LIST, path);
  try {
    const q = query(
      collection(db, 'users', verifiedUid, 'mistakes'),
      where('userId', '==', verifiedUid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((entry) => {
      const data = entry.data();
      return {
        id: entry.id,
        userId: verifiedUid,
        original: String(data.original || ''),
        corrected: String(data.corrected || ''),
        naturalAlternative: String(data.naturalAlternative || data.corrected || ''),
        explanation: String(data.explanation || ''),
        category: String(data.category || 'General'),
        coachDimension: String(data.coachDimension || 'Grammar'),
        level: normalizeLevel(String(data.level || 'level0')),
        assameseTip: String(data.assameseTip || ''),
        assameseScript: String(data.assameseScript || ''),
        reviewCount: toSafeInt(data.reviewCount, 0, 100000),
        createdAtMs: toMs(data.createdAt),
        lastReviewedAtMs: data.lastReviewedAt ? toMs(data.lastReviewedAt) : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveMistakeRecord(
  uid: string,
  correction: EnglishCorrection,
  originalText: string,
  level: LearningLevel
): Promise<MistakeVaultItem> {
  const id = makeDocId('mistake');
  const path = `users/${uid}/mistakes/${id}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.CREATE, path);
  const item: MistakeVaultItem = {
    id,
    userId: verifiedUid,
    original: (correction.original || originalText).trim().slice(0, 500),
    corrected: (correction.corrected || '').trim().slice(0, 500),
    naturalAlternative: (correction.naturalAlternative || correction.corrected || '').trim().slice(0, 500),
    explanation: (correction.explanation || '').trim().slice(0, 500),
    category: (correction.mistakeCategory || 'General').trim().slice(0, 60),
    coachDimension: (correction.coachDimension || 'Grammar').trim().slice(0, 40),
    level: normalizeLevel(level),
    assameseTip: (correction.assameseTip || '').trim().slice(0, 300),
    assameseScript: (correction.assameseScript || '').trim().slice(0, 300),
    reviewCount: 0,
    createdAtMs: Date.now(),
  };

  if (!item.original || !item.corrected) {
    throw new Error('The correction did not contain enough detail to save to your Mistake Vault.');
  }

  try {
    await ensureUserProfileDoc(verifiedUid);
    await setDoc(doc(db, 'users', verifiedUid, 'mistakes', id), {
      userId: verifiedUid,
      original: item.original,
      corrected: item.corrected,
      naturalAlternative: item.naturalAlternative,
      explanation: item.explanation,
      category: item.category,
      coachDimension: item.coachDimension,
      level: item.level,
      assameseTip: item.assameseTip,
      assameseScript: item.assameseScript,
      reviewCount: 0,
      createdAt: serverTimestamp(),
      lastReviewedAt: null,
      updatedAt: serverTimestamp(),
    });
    return item;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markMistakeReviewed(
  uid: string,
  item: MistakeVaultItem
): Promise<MistakeVaultItem> {
  const path = `users/${uid}/mistakes/${item.id}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.UPDATE, path);
  const nextCount = toSafeInt(item.reviewCount + 1, 0, 100000);
  try {
    await updateDoc(doc(db, 'users', verifiedUid, 'mistakes', item.id), {
      reviewCount: nextCount,
      lastReviewedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ...item, reviewCount: nextCount, lastReviewedAtMs: Date.now() };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMistakeRecord(uid: string, mistakeId: string): Promise<void> {
  const path = `users/${uid}/mistakes/${mistakeId}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.DELETE, path);
  try {
    await deleteDoc(doc(db, 'users', verifiedUid, 'mistakes', mistakeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- CEFR Assessment History ----------
export async function loadAssessmentHistory(uid: string): Promise<AssessmentHistoryItem[]> {
  const path = `users/${uid}/assessments`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.LIST, path);
  try {
    const q = query(
      collection(db, 'users', verifiedUid, 'assessments'),
      where('userId', '==', verifiedUid),
      orderBy('createdAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((entry) => {
      const data = entry.data();
      const scores = data.scores && typeof data.scores === 'object' ? data.scores : {};
      return {
        id: entry.id,
        userId: verifiedUid,
        cefrLevel: (['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(data.cefrLevel) ? data.cefrLevel : 'A1') as CEFRLevel,
        legacyLevel: normalizeLevel(String(data.legacyLevel || 'level0')),
        scores: {
          fluency: toSafeInt(scores.fluency, 0, 100),
          grammar: toSafeInt(scores.grammar, 0, 100),
          pronunciation: toSafeInt(scores.pronunciation, 0, 100),
          vocabulary: toSafeInt(scores.vocabulary, 0, 100),
        },
        confidenceSummary: String(data.confidenceSummary || ''),
        strengths: sanitizeStringArray(data.strengths, 5, 180),
        focusAreas: sanitizeStringArray(data.focusAreas, 5, 180),
        blockers: sanitizeStringArray(data.blockers, 3, 180),
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAssessmentRecord(
  uid: string,
  result: LevelAssessmentResult
): Promise<AssessmentHistoryItem> {
  if (!result.cefrLevel || !result.scores) {
    throw new Error('A complete CEFR scorecard is required before it can be saved.');
  }
  const id = makeDocId('assessment');
  const path = `users/${uid}/assessments/${id}`;
  const verifiedUid = assertAuthenticatedUid(uid, OperationType.CREATE, path);
  const item: AssessmentHistoryItem = {
    id,
    userId: verifiedUid,
    cefrLevel: result.cefrLevel,
    legacyLevel: normalizeLevel(result.recommendedLevel),
    scores: {
      fluency: toSafeInt(result.scores.fluency, 0, 100),
      grammar: toSafeInt(result.scores.grammar, 0, 100),
      pronunciation: toSafeInt(result.scores.pronunciation, 0, 100),
      vocabulary: toSafeInt(result.scores.vocabulary, 0, 100),
    },
    confidenceSummary: result.confidenceSummary.slice(0, 500),
    strengths: sanitizeStringArray(result.strengths, 5, 180),
    focusAreas: sanitizeStringArray(result.focusAreas, 5, 180),
    blockers: sanitizeStringArray(result.blockers || [], 3, 180),
    createdAtMs: Date.now(),
  };
  try {
    await ensureUserProfileDoc(verifiedUid);
    await setDoc(doc(db, 'users', verifiedUid, 'assessments', id), {
      userId: verifiedUid,
      cefrLevel: item.cefrLevel,
      legacyLevel: item.legacyLevel,
      scores: item.scores,
      confidenceSummary: item.confidenceSummary,
      strengths: item.strengths,
      focusAreas: item.focusAreas,
      blockers: item.blockers,
      createdAt: serverTimestamp(),
    });
    return item;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
