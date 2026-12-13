import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  DailyProgressRecord,
  LearningLevel,
  SessionMode,
  SpeakingSessionRecord,
  UserProfile,
  VocabularyItem,
} from '../types';

const LS_PROFILE = 'speakup_profile_v1';
const LS_SESSIONS = 'speakup_sessions_v1';
const LS_VOCAB = 'speakup_vocab_v1';
const LS_DAILY = 'speakup_daily_v1';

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

export function createDefaultProfile(userId = 'guest', displayName = 'Learner'): UserProfile {
  return {
    userId,
    displayName: displayName.slice(0, 80) || 'Learner',
    level: 'intermediate',
    preferredTopic: 'Daily Life',
    preferredVoice: 'Zephyr',
    speechSpeed: 1,
    assameseHelp: true,
    streakDays: 0,
    totalMinutes: 0,
    totalSessions: 0,
    totalCorrectionsLearned: 0,
    lastPracticeDate: '',
    dailyChallengeDate: '',
    dailyChallengeCompleted: false,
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

function safeReadLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWriteLocal<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore storage quota error
  }
}

// ---------- Profile ----------
export async function loadUserProfile(uid: string | null, displayName?: string | null): Promise<UserProfile> {
  if (!uid) {
    const local = safeReadLocal<UserProfile | null>(LS_PROFILE, null);
    return local ? { ...createDefaultProfile(), ...local } : createDefaultProfile();
  }

  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data() as UserProfile;
      return { ...createDefaultProfile(uid, displayName || 'Learner'), ...data, userId: uid };
    }

    // Bootstrap profile on first sign-in (preserving local preferences if any)
    const local = safeReadLocal<UserProfile | null>(LS_PROFILE, null);
    const fresh: UserProfile = {
      ...createDefaultProfile(uid, displayName || local?.displayName || 'Learner'),
      level: local?.level || 'intermediate',
      preferredTopic: (local?.preferredTopic || 'Daily Life').slice(0, 60),
      preferredVoice: (local?.preferredVoice || 'Zephyr').slice(0, 40),
      speechSpeed: Math.min(1.3, Math.max(0.75, local?.speechSpeed || 1)),
      assameseHelp: local?.assameseHelp ?? true,
    };

    await setDoc(ref, {
      ...fresh,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return fresh;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function updateProfilePreferences(
  uid: string | null,
  current: UserProfile,
  patch: Partial<
    Pick<
      UserProfile,
      'displayName' | 'level' | 'preferredTopic' | 'preferredVoice' | 'speechSpeed' | 'assameseHelp'
    >
  >
): Promise<UserProfile> {
  const next: UserProfile = {
    ...current,
    ...patch,
    displayName: (patch.displayName ?? current.displayName).slice(0, 80) || 'Learner',
    preferredTopic: (patch.preferredTopic ?? current.preferredTopic).slice(0, 60) || 'Daily Life',
    preferredVoice: (patch.preferredVoice ?? current.preferredVoice).slice(0, 40) || 'Zephyr',
    speechSpeed: Math.min(1.3, Math.max(0.75, patch.speechSpeed ?? current.speechSpeed)),
  };

  if (!uid) {
    safeWriteLocal(LS_PROFILE, next);
    return next;
  }

  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    await updateDoc(ref, {
      displayName: next.displayName,
      level: next.level,
      preferredTopic: next.preferredTopic,
      preferredVoice: next.preferredVoice,
      speechSpeed: next.speechSpeed,
      assameseHelp: next.assameseHelp,
      updatedAt: serverTimestamp(),
    });
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordPracticeStats(
  uid: string | null,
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
  const yesterday = getYesterdayDateString();

  let nextStreak = current.streakDays;
  if (current.lastPracticeDate === today) {
    nextStreak = Math.max(1, current.streakDays);
  } else if (current.lastPracticeDate === yesterday) {
    nextStreak = current.streakDays + 1;
  } else {
    nextStreak = 1;
  }

  const nextProfile: UserProfile = {
    ...current,
    level: delta.recommendedLevel ?? current.level,
    streakDays: Math.min(10000, nextStreak),
    totalMinutes: Math.min(1000000, current.totalMinutes + Math.max(0, Math.round(delta.minutesDelta))),
    totalSessions: Math.min(100000, current.totalSessions + Math.max(0, Math.round(delta.sessionsDelta))),
    totalCorrectionsLearned: Math.min(
      100000,
      current.totalCorrectionsLearned + Math.max(0, Math.round(delta.correctionsDelta))
    ),
    lastPracticeDate: today,
    dailyChallengeDate: delta.challengeDone ? today : current.dailyChallengeDate,
    dailyChallengeCompleted: delta.challengeDone
      ? true
      : current.dailyChallengeDate === today
        ? current.dailyChallengeCompleted
        : false,
  };

  if (!uid) {
    safeWriteLocal(LS_PROFILE, nextProfile);
    const logs = safeReadLocal<Record<string, DailyProgressRecord>>(LS_DAILY, {});
    const existing = logs[today] || {
      date: today,
      minutesPracticed: 0,
      sessionsCompleted: 0,
      correctionsReviewed: 0,
      wordsLearned: 0,
      challengeDone: false,
    };
    const nextLog: DailyProgressRecord = {
      date: today,
      minutesPracticed: Math.min(1440, existing.minutesPracticed + Math.max(0, Math.round(delta.minutesDelta))),
      sessionsCompleted: Math.min(200, existing.sessionsCompleted + Math.max(0, Math.round(delta.sessionsDelta))),
      correctionsReviewed: Math.min(500, existing.correctionsReviewed + Math.max(0, Math.round(delta.correctionsDelta))),
      wordsLearned: Math.min(200, existing.wordsLearned + Math.max(0, Math.round(delta.wordsDelta || 0))),
      challengeDone: existing.challengeDone || Boolean(delta.challengeDone),
    };
    logs[today] = nextLog;
    safeWriteLocal(LS_DAILY, logs);
    return { profile: nextProfile, dailyLog: nextLog };
  }

  const profilePath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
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

  const dailyPath = `users/${uid}/dailyLogs/${today}`;
  try {
    const dailyRef = doc(db, 'users', uid, 'dailyLogs', today);
    const snap = await getDoc(dailyRef);
    const existing = snap.exists()
      ? (snap.data() as DailyProgressRecord)
      : {
          date: today,
          minutesPracticed: 0,
          sessionsCompleted: 0,
          correctionsReviewed: 0,
          wordsLearned: 0,
          challengeDone: false,
        };

    const nextLog: DailyProgressRecord = {
      date: today,
      minutesPracticed: Math.min(1440, existing.minutesPracticed + Math.max(0, Math.round(delta.minutesDelta))),
      sessionsCompleted: Math.min(200, existing.sessionsCompleted + Math.max(0, Math.round(delta.sessionsDelta))),
      correctionsReviewed: Math.min(500, existing.correctionsReviewed + Math.max(0, Math.round(delta.correctionsDelta))),
      wordsLearned: Math.min(200, existing.wordsLearned + Math.max(0, Math.round(delta.wordsDelta || 0))),
      challengeDone: existing.challengeDone || Boolean(delta.challengeDone),
    };

    if (snap.exists()) {
      await updateDoc(dailyRef, {
        minutesPracticed: nextLog.minutesPracticed,
        sessionsCompleted: nextLog.sessionsCompleted,
        correctionsReviewed: nextLog.correctionsReviewed,
        wordsLearned: nextLog.wordsLearned,
        challengeDone: nextLog.challengeDone,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(dailyRef, {
        userId: uid,
        ...nextLog,
        updatedAt: serverTimestamp(),
      });
    }

    return { profile: nextProfile, dailyLog: nextLog };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, dailyPath);
  }
}

// ---------- Sessions (Learning History) ----------
export async function loadSpeakingSessions(uid: string | null): Promise<SpeakingSessionRecord[]> {
  if (!uid) {
    return safeReadLocal<SpeakingSessionRecord[]>(LS_SESSIONS, []);
  }

  const path = `users/${uid}/sessions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'sessions'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId || uid),
        mode: (data.mode as SessionMode) || 'conversation',
        topic: String(data.topic || 'Daily Life'),
        level: (data.level as LearningLevel) || 'intermediate',
        durationSeconds: Number(data.durationSeconds || 0),
        turnCount: Number(data.turnCount || 0),
        summary: String(data.summary || ''),
        recommendedLevel: data.recommendedLevel ? String(data.recommendedLevel) : undefined,
        transcriptPreview: String(data.transcriptPreview || ''),
        correctionsCount: Number(data.correctionsCount || 0),
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSpeakingSession(
  uid: string | null,
  input: Omit<SpeakingSessionRecord, 'id' | 'userId' | 'createdAtMs'>
): Promise<SpeakingSessionRecord> {
  const id = makeDocId('sess');
  const record: SpeakingSessionRecord = {
    id,
    userId: uid || 'guest',
    mode: input.mode,
    topic: input.topic.slice(0, 80) || 'Daily Life',
    level: input.level,
    durationSeconds: Math.min(14400, Math.max(0, Math.round(input.durationSeconds))),
    turnCount: Math.min(500, Math.max(0, Math.round(input.turnCount))),
    summary: (input.summary || 'Spoken English practice session.').slice(0, 1000),
    ...(input.recommendedLevel ? { recommendedLevel: input.recommendedLevel.slice(0, 32) } : {}),
    transcriptPreview: (input.transcriptPreview || '').slice(0, 4000),
    correctionsCount: Math.min(200, Math.max(0, Math.round(input.correctionsCount))),
    createdAtMs: Date.now(),
  };

  if (!uid) {
    const existing = safeReadLocal<SpeakingSessionRecord[]>(LS_SESSIONS, []);
    safeWriteLocal(LS_SESSIONS, [record, ...existing].slice(0, 40));
    return record;
  }

  const path = `users/${uid}/sessions/${id}`;
  try {
    const payload: Record<string, unknown> = {
      userId: uid,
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
    await setDoc(doc(db, 'users', uid, 'sessions', id), payload);
    return record;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteSpeakingSession(uid: string | null, sessionId: string): Promise<void> {
  if (!uid) {
    const existing = safeReadLocal<SpeakingSessionRecord[]>(LS_SESSIONS, []);
    safeWriteLocal(
      LS_SESSIONS,
      existing.filter((s) => s.id !== sessionId)
    );
    return;
  }

  const path = `users/${uid}/sessions/${sessionId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'sessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Vocabulary ----------
export async function loadVocabulary(uid: string | null): Promise<VocabularyItem[]> {
  if (!uid) {
    return safeReadLocal<VocabularyItem[]>(LS_VOCAB, []);
  }

  const path = `users/${uid}/vocabulary`;
  try {
    const q = query(
      collection(db, 'users', uid, 'vocabulary'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(80)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        userId: String(data.userId || uid),
        word: String(data.word || ''),
        phonetic: String(data.phonetic || ''),
        meaning: String(data.meaning || ''),
        assameseMeaning: String(data.assameseMeaning || ''),
        example: String(data.example || ''),
        level: (data.level as LearningLevel) || 'intermediate',
        mastered: Boolean(data.mastered),
        createdAtMs: toMs(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveVocabularyWord(
  uid: string | null,
  input: Omit<VocabularyItem, 'id' | 'userId' | 'createdAtMs' | 'mastered'>
): Promise<VocabularyItem> {
  const id = makeDocId('word');
  const item: VocabularyItem = {
    id,
    userId: uid || 'guest',
    word: input.word.trim().slice(0, 80) || 'Expression',
    phonetic: (input.phonetic || '').trim().slice(0, 80),
    meaning: input.meaning.trim().slice(0, 400) || 'Useful English expression',
    assameseMeaning: (input.assameseMeaning || '').trim().slice(0, 300),
    example: input.example.trim().slice(0, 400) || input.word.trim().slice(0, 80),
    level: input.level,
    mastered: false,
    createdAtMs: Date.now(),
  };

  if (!uid) {
    const existing = safeReadLocal<VocabularyItem[]>(LS_VOCAB, []);
    safeWriteLocal(LS_VOCAB, [item, ...existing].slice(0, 120));
    return item;
  }

  const path = `users/${uid}/vocabulary/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'vocabulary', id), {
      userId: uid,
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
  uid: string | null,
  wordId: string,
  mastered: boolean
): Promise<void> {
  if (!uid) {
    const existing = safeReadLocal<VocabularyItem[]>(LS_VOCAB, []);
    safeWriteLocal(
      LS_VOCAB,
      existing.map((w) => (w.id === wordId ? { ...w, mastered } : w))
    );
    return;
  }

  const path = `users/${uid}/vocabulary/${wordId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'vocabulary', wordId), {
      mastered,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteVocabularyWord(uid: string | null, wordId: string): Promise<void> {
  if (!uid) {
    const existing = safeReadLocal<VocabularyItem[]>(LS_VOCAB, []);
    safeWriteLocal(
      LS_VOCAB,
      existing.filter((w) => w.id !== wordId)
    );
    return;
  }

  const path = `users/${uid}/vocabulary/${wordId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'vocabulary', wordId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Daily Logs ----------
export async function loadDailyLogs(uid: string | null): Promise<DailyProgressRecord[]> {
  if (!uid) {
    const map = safeReadLocal<Record<string, DailyProgressRecord>>(LS_DAILY, {});
    return Object.values(map).sort((a, b) => a.date.localeCompare(b.date)).slice(-14);
  }

  const path = `users/${uid}/dailyLogs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'dailyLogs'),
      where('userId', '==', uid),
      orderBy('date', 'desc'),
      limit(14)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          date: String(data.date || d.id),
          minutesPracticed: Number(data.minutesPracticed || 0),
          sessionsCompleted: Number(data.sessionsCompleted || 0),
          correctionsReviewed: Number(data.correctionsReviewed || 0),
          wordsLearned: Number(data.wordsLearned || 0),
          challengeDone: Boolean(data.challengeDone),
        };
      })
      .reverse();
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
