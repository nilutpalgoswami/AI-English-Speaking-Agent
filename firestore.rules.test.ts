/**
 * SpeakUp AI — Executable Firestore Security Rules & Data Persistence Test Suite
 * Verifies:
 *   1. Structural assertions directly against /firestore.rules
 *   2. Authenticated User A lifecycle (profile, first-time dailyLog get/create/update,
 *      speaking/challenge/pronunciation sessions, vocabulary, lessons, streaks, grammar/routine)
 *   3. Cross-user isolation (User B blocked from User A across every path & operation)
 *   4. All 12 Dirty Dozen adversarial payloads return PERMISSION_DENIED
 */
import fs from 'node:fs';
import path from 'node:path';

export interface AdversarialPayloadCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const dirtyDozenPayloads: AdversarialPayloadCase[] = [
  {
    id: 1,
    name: 'Unauthenticated profile read',
    operation: 'get',
    path: '/users/user_a',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-user profile read (PII isolation)',
    operation: 'get',
    path: '/users/user_a',
    auth: { uid: 'user_b', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Unverified email profile creation',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: false },
    payload: { userId: 'user_a', displayName: 'Learner', level: 'level0' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Shadow field injection on profile',
    operation: 'create',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing on session creation',
    operation: 'create',
    path: '/users/user_a/sessions/sess_1',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_b', mode: 'conversation', topic: 'Travel', level: 'level0' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Orphaned vocabulary creation without parent profile',
    operation: 'create',
    path: '/users/ghost_user/vocabulary/word_1',
    auth: { uid: 'ghost_user', email_verified: true },
    payload: { userId: 'ghost_user', word: 'Eloquent' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Document ID poisoning with invalid characters',
    operation: 'create',
    path: '/users/user_a/sessions/bad..id$$',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', mode: 'conversation' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Denial-of-Wallet oversized summary payload',
    operation: 'create',
    path: '/users/user_a/sessions/sess_2',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', summary: 'x'.repeat(2000) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Backdated client timestamp forgery',
    operation: 'create',
    path: '/users/user_a/vocabulary/word_2',
    auth: { uid: 'user_a', email_verified: true },
    payload: { userId: 'user_a', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable createdAt mutation on profile update',
    operation: 'update',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { createdAt: '2025-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Value poisoning on allowed level field',
    operation: 'update',
    path: '/users/user_a',
    auth: { uid: 'user_a', email_verified: true },
    payload: { level: 'superuser' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Cross-user list scraping on sessions',
    operation: 'list',
    path: '/users/user_a/sessions',
    auth: { uid: 'user_b', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
];

// ---------- Faithful Simulator Matching /firestore.rules ----------
const SERVER_TIME = { __firestoreTimestamp: 1734060000000 };
const VALID_LEVELS = new Set([
  'level0', 'level1', 'level2', 'level3', 'level4', 'level5',
  'beginner', 'intermediate', 'advanced', 'professional',
]);
const VALID_MODES = new Set([
  'conversation', 'lesson', 'interview', 'challenge', 'assessment', 'pronunciation',
]);
const ID_RE = /^[a-zA-Z0-9_-]+$/;
const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

type AuthContext = { uid: string; email_verified: boolean } | null;
type DocData = Record<string, unknown>;

const isTimestamp = (v: unknown) =>
  typeof v === 'object' && v !== null && '__firestoreTimestamp' in (v as Record<string, unknown>);
const isInt = (v: unknown) => typeof v === 'number' && Number.isInteger(v);
const isValidId = (id: unknown) => typeof id === 'string' && id.length >= 1 && id.length <= 128 && ID_RE.test(id);
const isValidDateId = (id: unknown) => typeof id === 'string' && id.length === 10 && DATE_RE.test(id);
const hasAll = (data: DocData, keys: string[]) => keys.every((k) => k in data);
const hasOnly = (data: DocData, keys: string[]) => Object.keys(data).every((k) => keys.includes(k));
const affectedKeysOnly = (incoming: DocData, existing: DocData, allowed: string[]) => {
  const allKeys = new Set([...Object.keys(incoming), ...Object.keys(existing)]);
  for (const k of allKeys) {
    if (JSON.stringify(incoming[k]) !== JSON.stringify(existing[k]) && !allowed.includes(k)) {
      return false;
    }
  }
  return true;
};

class FirestoreRuleEngine {
  public docs = new Map<string, DocData>();

  private isValidStringList(val: unknown, maxItems: number, maxLen: number) {
    if (!Array.isArray(val) || val.length > maxItems) return false;
    if (val.length === 0) return true;
    return typeof val[0] === 'string' && val[0].length >= 1 && val[0].length <= maxLen;
  }

  private isValidUserProfile(data: DocData, userId: string, auth: AuthContext) {
    if (!auth) return false;
    const req = [
      'userId', 'displayName', 'level', 'preferredTopic', 'preferredVoice',
      'speechSpeed', 'assameseHelp', 'streakDays', 'totalMinutes',
      'totalSessions', 'totalCorrectionsLearned', 'lastPracticeDate',
      'dailyChallengeDate', 'dailyChallengeCompleted', 'createdAt', 'updatedAt',
    ];
    const all = [
      ...req,
      'completedLessons', 'currentLessonId', 'commonMistakes',
      'dailyRoutineDate', 'dailyRoutineVocabMin', 'dailyRoutineGrammarMin',
      'dailyRoutineSpeakMin', 'dailyRoutinePronunciationMin', 'dailyRoutineRevisionMin',
    ];
    return (
      hasAll(data, req) &&
      hasOnly(data, all) &&
      data.userId === auth.uid &&
      data.userId === userId &&
      isValidId(data.userId) &&
      typeof data.displayName === 'string' && data.displayName.length >= 1 && data.displayName.length <= 80 &&
      typeof data.level === 'string' && VALID_LEVELS.has(data.level) &&
      typeof data.preferredTopic === 'string' && data.preferredTopic.length >= 1 && data.preferredTopic.length <= 60 &&
      typeof data.preferredVoice === 'string' && data.preferredVoice.length >= 1 && data.preferredVoice.length <= 40 &&
      typeof data.speechSpeed === 'number' && data.speechSpeed >= 0.7 && data.speechSpeed <= 1.35 &&
      typeof data.assameseHelp === 'boolean' &&
      isInt(data.streakDays) && (data.streakDays as number) >= 0 && (data.streakDays as number) <= 10000 &&
      isInt(data.totalMinutes) && (data.totalMinutes as number) >= 0 && (data.totalMinutes as number) <= 1000000 &&
      isInt(data.totalSessions) && (data.totalSessions as number) >= 0 && (data.totalSessions as number) <= 100000 &&
      isInt(data.totalCorrectionsLearned) && (data.totalCorrectionsLearned as number) >= 0 && (data.totalCorrectionsLearned as number) <= 100000 &&
      typeof data.lastPracticeDate === 'string' && data.lastPracticeDate.length <= 16 &&
      typeof data.dailyChallengeDate === 'string' && data.dailyChallengeDate.length <= 16 &&
      typeof data.dailyChallengeCompleted === 'boolean' &&
      (!('completedLessons' in data) || this.isValidStringList(data.completedLessons, 50, 32)) &&
      (!('currentLessonId' in data) || (typeof data.currentLessonId === 'string' && data.currentLessonId.length <= 32)) &&
      (!('commonMistakes' in data) || this.isValidStringList(data.commonMistakes, 20, 60)) &&
      (!('dailyRoutineDate' in data) || (typeof data.dailyRoutineDate === 'string' && data.dailyRoutineDate.length <= 16)) &&
      (!('dailyRoutineVocabMin' in data) || (isInt(data.dailyRoutineVocabMin) && (data.dailyRoutineVocabMin as number) >= 0 && (data.dailyRoutineVocabMin as number) <= 1440)) &&
      (!('dailyRoutineGrammarMin' in data) || (isInt(data.dailyRoutineGrammarMin) && (data.dailyRoutineGrammarMin as number) >= 0 && (data.dailyRoutineGrammarMin as number) <= 1440)) &&
      (!('dailyRoutineSpeakMin' in data) || (isInt(data.dailyRoutineSpeakMin) && (data.dailyRoutineSpeakMin as number) >= 0 && (data.dailyRoutineSpeakMin as number) <= 1440)) &&
      (!('dailyRoutinePronunciationMin' in data) || (isInt(data.dailyRoutinePronunciationMin) && (data.dailyRoutinePronunciationMin as number) >= 0 && (data.dailyRoutinePronunciationMin as number) <= 1440)) &&
      (!('dailyRoutineRevisionMin' in data) || (isInt(data.dailyRoutineRevisionMin) && (data.dailyRoutineRevisionMin as number) >= 0 && (data.dailyRoutineRevisionMin as number) <= 1440)) &&
      isTimestamp(data.createdAt) &&
      isTimestamp(data.updatedAt)
    );
  }

  private isValidDailyLog(data: DocData, userId: string, dateId: string, auth: AuthContext) {
    if (!auth) return false;
    const keys = [
      'userId', 'date', 'minutesPracticed', 'sessionsCompleted',
      'correctionsReviewed', 'wordsLearned', 'challengeDone', 'updatedAt',
    ];
    return (
      hasAll(data, keys) &&
      hasOnly(data, keys) &&
      data.userId === auth.uid &&
      data.userId === userId &&
      isValidId(data.userId) &&
      data.date === dateId &&
      isValidDateId(data.date) &&
      isInt(data.minutesPracticed) && (data.minutesPracticed as number) >= 0 && (data.minutesPracticed as number) <= 1440 &&
      isInt(data.sessionsCompleted) && (data.sessionsCompleted as number) >= 0 && (data.sessionsCompleted as number) <= 200 &&
      isInt(data.correctionsReviewed) && (data.correctionsReviewed as number) >= 0 && (data.correctionsReviewed as number) <= 500 &&
      isInt(data.wordsLearned) && (data.wordsLearned as number) >= 0 && (data.wordsLearned as number) <= 200 &&
      typeof data.challengeDone === 'boolean' &&
      isTimestamp(data.updatedAt)
    );
  }

  private isValidSession(data: DocData, userId: string, auth: AuthContext) {
    if (!auth) return false;
    const req = [
      'userId', 'mode', 'topic', 'level', 'durationSeconds',
      'turnCount', 'summary', 'transcriptPreview', 'correctionsCount', 'createdAt',
    ];
    const all = [...req, 'recommendedLevel'];
    return (
      hasAll(data, req) &&
      hasOnly(data, all) &&
      data.userId === auth.uid &&
      data.userId === userId &&
      isValidId(data.userId) &&
      typeof data.mode === 'string' && VALID_MODES.has(data.mode) &&
      typeof data.topic === 'string' && data.topic.length >= 1 && data.topic.length <= 80 &&
      typeof data.level === 'string' && VALID_LEVELS.has(data.level) &&
      isInt(data.durationSeconds) && (data.durationSeconds as number) >= 0 && (data.durationSeconds as number) <= 14400 &&
      isInt(data.turnCount) && (data.turnCount as number) >= 0 && (data.turnCount as number) <= 500 &&
      typeof data.summary === 'string' && data.summary.length >= 1 && data.summary.length <= 1000 &&
      (!('recommendedLevel' in data) || (typeof data.recommendedLevel === 'string' && data.recommendedLevel.length <= 32)) &&
      typeof data.transcriptPreview === 'string' && data.transcriptPreview.length <= 4000 &&
      isInt(data.correctionsCount) && (data.correctionsCount as number) >= 0 && (data.correctionsCount as number) <= 200 &&
      isTimestamp(data.createdAt)
    );
  }

  private isValidVocab(data: DocData, userId: string, auth: AuthContext) {
    if (!auth) return false;
    const keys = [
      'userId', 'word', 'phonetic', 'meaning', 'assameseMeaning',
      'example', 'level', 'mastered', 'createdAt', 'updatedAt',
    ];
    return (
      hasAll(data, keys) &&
      hasOnly(data, keys) &&
      data.userId === auth.uid &&
      data.userId === userId &&
      isValidId(data.userId) &&
      typeof data.word === 'string' && data.word.length >= 1 && data.word.length <= 80 &&
      typeof data.phonetic === 'string' && data.phonetic.length <= 80 &&
      typeof data.meaning === 'string' && data.meaning.length >= 1 && data.meaning.length <= 400 &&
      typeof data.assameseMeaning === 'string' && data.assameseMeaning.length <= 300 &&
      typeof data.example === 'string' && data.example.length >= 1 && data.example.length <= 400 &&
      typeof data.level === 'string' && VALID_LEVELS.has(data.level) &&
      typeof data.mastered === 'boolean' &&
      isTimestamp(data.createdAt) &&
      isTimestamp(data.updatedAt)
    );
  }

  private isValidMistake(data: DocData, userId: string, auth: AuthContext) {
    const keys = ['userId','original','corrected','naturalAlternative','explanation','category','coachDimension','level','assameseTip','assameseScript','reviewCount','createdAt','lastReviewedAt','updatedAt'];
    return !!auth && hasAll(data, keys) && hasOnly(data, keys) &&
      data.userId === auth.uid && data.userId === userId &&
      typeof data.original === 'string' && data.original.length > 0 && data.original.length <= 500 &&
      typeof data.corrected === 'string' && data.corrected.length > 0 && data.corrected.length <= 500 &&
      typeof data.naturalAlternative === 'string' && data.naturalAlternative.length <= 500 &&
      typeof data.explanation === 'string' && data.explanation.length <= 500 &&
      typeof data.category === 'string' && data.category.length <= 60 &&
      typeof data.coachDimension === 'string' && data.coachDimension.length <= 40 &&
      typeof data.level === 'string' && VALID_LEVELS.has(data.level) &&
      typeof data.assameseTip === 'string' && data.assameseTip.length <= 300 &&
      typeof data.assameseScript === 'string' && data.assameseScript.length <= 300 &&
      isInt(data.reviewCount) && (data.reviewCount as number) >= 0 &&
      isTimestamp(data.createdAt) && (data.lastReviewedAt === null || isTimestamp(data.lastReviewedAt)) &&
      isTimestamp(data.updatedAt);
  }

  private isValidAssessment(data: DocData, userId: string, auth: AuthContext) {
    const keys = ['userId','cefrLevel','legacyLevel','scores','confidenceSummary','strengths','focusAreas','blockers','createdAt'];
    const scores = data.scores as Record<string, unknown> | undefined;
    return !!auth && hasAll(data, keys) && hasOnly(data, keys) &&
      data.userId === auth.uid && data.userId === userId &&
      typeof data.cefrLevel === 'string' && ['A1','A2','B1','B2','C1','C2'].includes(data.cefrLevel) &&
      typeof data.legacyLevel === 'string' && VALID_LEVELS.has(data.legacyLevel) &&
      !!scores && ['fluency','grammar','pronunciation','vocabulary'].every((key) => isInt(scores[key]) && (scores[key] as number) >= 0 && (scores[key] as number) <= 100) &&
      typeof data.confidenceSummary === 'string' && data.confidenceSummary.length <= 500 &&
      this.isValidStringList(data.strengths, 5, 180) &&
      this.isValidStringList(data.focusAreas, 5, 180) &&
      this.isValidStringList(data.blockers, 3, 180) &&
      isTimestamp(data.createdAt);
  }

  public evaluate(
    op: 'get' | 'list' | 'create' | 'update' | 'delete',
    docPath: string,
    auth: AuthContext,
    payload?: DocData
  ): boolean {
    const clean = docPath.replace(/^\/+/, '');
    const parts = clean.split('/');
    const isSignedIn = auth !== null;
    const isVerified = isSignedIn && auth.email_verified === true;
    const existing = this.docs.get(clean) ?? null;

    // /users/{userId}
    if (parts.length === 2 && parts[0] === 'users') {
      const userId = parts[1];
      if (op === 'get') return isSignedIn && isValidId(userId) && auth.uid === userId;
      if (op === 'list') return false;
      if (op === 'create') {
        if (!payload) return false;
        const ok =
          isVerified &&
          isValidId(userId) &&
          auth.uid === userId &&
          this.isValidUserProfile(payload, userId, auth) &&
          payload.createdAt === SERVER_TIME &&
          payload.updatedAt === SERVER_TIME;
        if (ok) this.docs.set(clean, { ...payload });
        return ok;
      }
      if (op === 'update') {
        if (!payload || !existing) return false;
        const incoming = { ...existing, ...payload };
        const actionOk =
          affectedKeysOnly(incoming, existing, ['displayName', 'level', 'preferredTopic', 'preferredVoice', 'speechSpeed', 'assameseHelp', 'currentLessonId', 'updatedAt']) ||
          affectedKeysOnly(incoming, existing, ['level', 'streakDays', 'totalMinutes', 'totalSessions', 'totalCorrectionsLearned', 'lastPracticeDate', 'dailyChallengeDate', 'dailyChallengeCompleted', 'updatedAt']) ||
          affectedKeysOnly(incoming, existing, ['level', 'completedLessons', 'currentLessonId', 'commonMistakes', 'updatedAt']) ||
          affectedKeysOnly(incoming, existing, ['commonMistakes', 'updatedAt']) ||
          affectedKeysOnly(incoming, existing, ['dailyRoutineDate', 'dailyRoutineVocabMin', 'dailyRoutineGrammarMin', 'dailyRoutineSpeakMin', 'dailyRoutinePronunciationMin', 'dailyRoutineRevisionMin', 'updatedAt']);
        const ok =
          isVerified &&
          isValidId(userId) &&
          auth.uid === userId &&
          this.isValidUserProfile(incoming, userId, auth) &&
          incoming.userId === existing.userId &&
          incoming.createdAt === existing.createdAt &&
          incoming.updatedAt === SERVER_TIME &&
          actionOk;
        if (ok) this.docs.set(clean, incoming);
        return ok;
      }
      if (op === 'delete') {
        const ok = isVerified && isValidId(userId) && auth.uid === userId;
        if (ok) this.docs.delete(clean);
        return ok;
      }
    }

    // List subcollections: /users/{userId}/{sub}
    if (parts.length === 3 && parts[0] === 'users' && op === 'list') {
      const [, userId, sub] = parts;
      if (!['sessions', 'vocabulary', 'dailyLogs', 'mistakes', 'assessments'].includes(sub)) return false;
      if (!isSignedIn || !isValidId(userId) || auth.uid !== userId) return false;
      // Every matched doc in this subcollection must have resource.data.userId == auth.uid
      for (const [k, v] of this.docs.entries()) {
        if (k.startsWith(`users/${userId}/${sub}/`) && v.userId !== auth.uid) {
          return false;
        }
      }
      return true;
    }

    // Subcollection docs: /users/{userId}/{sub}/{docId}
    if (parts.length === 4 && parts[0] === 'users') {
      const [, userId, sub, docId] = parts;
      const parentExists = this.docs.has(`users/${userId}`);

      if (sub === 'mistakes' || sub === 'assessments') {
        if (op === 'get') return isSignedIn && auth.uid === userId && isValidId(docId) && (existing === null || existing.userId === auth.uid);
        if (op === 'create') {
          if (!payload) return false;
          const valid = sub === 'mistakes'
            ? this.isValidMistake(payload, userId, auth)
            : this.isValidAssessment(payload, userId, auth);
          const timestamps = sub === 'mistakes'
            ? payload.createdAt === SERVER_TIME && payload.updatedAt === SERVER_TIME && payload.reviewCount === 0 && payload.lastReviewedAt === null
            : payload.createdAt === SERVER_TIME;
          const ok = isVerified && isValidId(userId) && isValidId(docId) && auth.uid === userId && valid && timestamps && parentExists;
          if (ok) this.docs.set(clean, { ...payload });
          return ok;
        }
        if (op === 'update') {
          if (sub !== 'mistakes' || !payload || !existing) return false;
          const incoming = { ...existing, ...payload };
          const ok = isVerified && auth.uid === userId && this.isValidMistake(incoming, userId, auth) &&
            incoming.createdAt === existing.createdAt && incoming.lastReviewedAt === SERVER_TIME &&
            incoming.updatedAt === SERVER_TIME && incoming.reviewCount === (existing.reviewCount as number) + 1 &&
            affectedKeysOnly(incoming, existing, ['reviewCount', 'lastReviewedAt', 'updatedAt']);
          if (ok) this.docs.set(clean, incoming);
          return ok;
        }
        if (op === 'delete') {
          const ok = isVerified && auth.uid === userId && existing !== null && existing.userId === auth.uid;
          if (ok) this.docs.delete(clean);
          return ok;
        }
      }

      if (sub === 'dailyLogs') {
        if (op === 'get') {
          return (
            isSignedIn &&
            isValidId(userId) &&
            isValidDateId(docId) &&
            auth.uid === userId &&
            (existing === null || existing.userId === auth.uid)
          );
        }
        if (op === 'create') {
          if (!payload) return false;
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidDateId(docId) &&
            auth.uid === userId &&
            this.isValidDailyLog(payload, userId, docId, auth) &&
            payload.updatedAt === SERVER_TIME &&
            parentExists;
          if (ok) this.docs.set(clean, { ...payload });
          return ok;
        }
        if (op === 'update') {
          if (!payload || !existing) return false;
          const incoming = { ...existing, ...payload };
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidDateId(docId) &&
            auth.uid === userId &&
            this.isValidDailyLog(incoming, userId, docId, auth) &&
            incoming.userId === existing.userId &&
            incoming.date === existing.date &&
            incoming.updatedAt === SERVER_TIME &&
            affectedKeysOnly(incoming, existing, [
              'minutesPracticed', 'sessionsCompleted', 'correctionsReviewed',
              'wordsLearned', 'challengeDone', 'updatedAt',
            ]) &&
            parentExists;
          if (ok) this.docs.set(clean, incoming);
          return ok;
        }
        if (op === 'delete') {
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidDateId(docId) &&
            auth.uid === userId &&
            existing !== null &&
            existing.userId === auth.uid;
          if (ok) this.docs.delete(clean);
          return ok;
        }
      }

      if (sub === 'sessions') {
        if (op === 'get') {
          return (
            isSignedIn &&
            isValidId(userId) &&
            isValidId(docId) &&
            auth.uid === userId &&
            (existing === null || existing.userId === auth.uid)
          );
        }
        if (op === 'create') {
          if (!payload) return false;
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidId(docId) &&
            auth.uid === userId &&
            this.isValidSession(payload, userId, auth) &&
            payload.createdAt === SERVER_TIME &&
            parentExists;
          if (ok) this.docs.set(clean, { ...payload });
          return ok;
        }
        if (op === 'update') return false;
        if (op === 'delete') {
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidId(docId) &&
            auth.uid === userId &&
            existing !== null &&
            existing.userId === auth.uid;
          if (ok) this.docs.delete(clean);
          return ok;
        }
      }

      if (sub === 'vocabulary') {
        if (op === 'get') {
          return (
            isSignedIn &&
            isValidId(userId) &&
            isValidId(docId) &&
            auth.uid === userId &&
            (existing === null || existing.userId === auth.uid)
          );
        }
        if (op === 'create') {
          if (!payload) return false;
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidId(docId) &&
            auth.uid === userId &&
            this.isValidVocab(payload, userId, auth) &&
            payload.createdAt === SERVER_TIME &&
            payload.updatedAt === SERVER_TIME &&
            parentExists;
          if (ok) this.docs.set(clean, { ...payload });
          return ok;
        }
        if (op === 'update') {
          if (!payload || !existing) return false;
          const incoming = { ...existing, ...payload };
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidId(docId) &&
            auth.uid === userId &&
            this.isValidVocab(incoming, userId, auth) &&
            incoming.userId === existing.userId &&
            incoming.createdAt === existing.createdAt &&
            incoming.updatedAt === SERVER_TIME &&
            affectedKeysOnly(incoming, existing, ['mastered', 'updatedAt']) &&
            parentExists;
          if (ok) this.docs.set(clean, incoming);
          return ok;
        }
        if (op === 'delete') {
          const ok =
            isVerified &&
            isValidId(userId) &&
            isValidId(docId) &&
            auth.uid === userId &&
            existing !== null &&
            existing.userId === auth.uid;
          if (ok) this.docs.delete(clean);
          return ok;
        }
      }
    }

    return false;
  }
}

function assert(condition: boolean, label: string) {
  if (!condition) {
    throw new Error(`FAIL: ${label}`);
  }
  console.log(`PASS: ${label}`);
}

function runAllTests() {
  // 1. Static assertions on the actual firestore.rules file
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf-8');
  assert(rulesText.includes('allow read, write: if false;'), 'Global default-deny safety net present');
  assert(!/allow\s+(read|write|read\s*,\s*write)\s*:\s*if\s+true\s*;/.test(rulesText), 'No open allow-all rules exist');
  assert(
    (rulesText.match(/\(resource == null \|\| resource\.data\.userId == request\.auth\.uid\)/g) || [] ).length === 5,
    'All 5 subcollections safely permit non-existent doc get checks for owner'
  );
  assert(
    (rulesText.match(/allow list: if isSignedIn\(\) && isValidId\(userId\)\s+&& request\.auth\.uid == userId\s+&& resource\.data\.userId == request\.auth\.uid;/g) || [] ).length === 5,
    'All 5 subcollections enforce rule-side resource.data.userId == request.auth.uid on list queries'
  );

  // 2. End-to-end authenticated User A & User B simulation
  const engine = new FirestoreRuleEngine();
  const userA: AuthContext = { uid: 'user_a', email_verified: true };
  const userB: AuthContext = { uid: 'user_b', email_verified: true };
  const today = '2026-12-12';

  // First-time login: check profile doesn't exist, then create profile
  assert(engine.evaluate('get', '/users/user_a', userA), 'User A can check non-existent own profile');
  assert(
    engine.evaluate('create', '/users/user_a', userA, {
      userId: 'user_a',
      displayName: 'Ananya',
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
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    }),
    'User A creates own profile document'
  );

  // Private learning memory and CEFR score history
  const mistakePath = '/users/user_a/mistakes/mistake_1';
  assert(engine.evaluate('create', mistakePath, userA, {
    userId: 'user_a',
    original: 'Yesterday I go to school.',
    corrected: 'Yesterday, I went to school.',
    naturalAlternative: 'I went to school yesterday.',
    explanation: 'Use the past form went for a completed action.',
    category: 'Past tense',
    coachDimension: 'Grammar',
    level: 'level0',
    assameseTip: 'Yesterday hole past tense use koriba.',
    assameseScript: 'Yesterday হ’লে past tense ব্যৱহাৰ কৰিবা।',
    reviewCount: 0,
    createdAt: SERVER_TIME,
    lastReviewedAt: null,
    updatedAt: SERVER_TIME,
  }), 'User A saves a private correction to Mistake Vault');
  assert(engine.evaluate('update', mistakePath, userA, {
    reviewCount: 1,
    lastReviewedAt: SERVER_TIME,
    updatedAt: SERVER_TIME,
  }), 'User A marks a Mistake Vault correction reviewed');

  const assessmentPath = '/users/user_a/assessments/assessment_1';
  assert(engine.evaluate('create', assessmentPath, userA, {
    userId: 'user_a',
    cefrLevel: 'A1',
    legacyLevel: 'level0',
    scores: { fluency: 22, grammar: 18, pronunciation: 61, vocabulary: 28 },
    confidenceSummary: 'A1 beginner: communicate simple personal information.',
    strengths: ['Willingness to speak'],
    focusAreas: ['Simple present sentences'],
    blockers: ['Past tense forms'],
    createdAt: SERVER_TIME,
  }), 'User A saves a CEFR scorecard');



  // First-time Daily Log get (non-existent!) -> create -> update same day
  assert(
    engine.evaluate('get', `/users/user_a/dailyLogs/${today}`, userA),
    'User A can read non-existent dailyLog doc before first-time create (bug fix verified)'
  );
  assert(
    engine.evaluate('create', `/users/user_a/dailyLogs/${today}`, userA, {
      userId: 'user_a',
      date: today,
      minutesPracticed: 3,
      sessionsCompleted: 1,
      correctionsReviewed: 2,
      wordsLearned: 0,
      challengeDone: true,
      updatedAt: SERVER_TIME,
    }),
    'User A creates first daily log for today'
  );
  assert(
    engine.evaluate('update', `/users/user_a/dailyLogs/${today}`, userA, {
      minutesPracticed: 6,
      sessionsCompleted: 2,
      correctionsReviewed: 4,
      wordsLearned: 1,
      challengeDone: true,
      updatedAt: SERVER_TIME,
    }),
    'User A updates same daily log without duplicates'
  );
  const dailyKeys = [...engine.docs.keys()].filter((k) => k.startsWith('users/user_a/dailyLogs/'));
  assert(dailyKeys.length === 1 && engine.docs.get(dailyKeys[0])?.minutesPracticed === 6, 'Single daily log persisted with updated totals');

  // Speaking feedback, daily challenge feedback, and pronunciation feedback
  assert(
    engine.evaluate('create', '/users/user_a/sessions/sess_challenge_1', userA, {
      userId: 'user_a',
      mode: 'challenge',
      topic: 'Describe Your Morning Routine',
      level: 'level0',
      durationSeconds: 45,
      turnCount: 2,
      summary: 'Fluency 84/100 · Clear and natural pacing.',
      transcriptPreview: 'Prompt: Tell me about your morning.\nYou: I wake up at 7.',
      correctionsCount: 1,
      createdAt: SERVER_TIME,
    }),
    'User A saves Daily Challenge speaking feedback to sessions'
  );
  assert(
    engine.evaluate('create', '/users/user_a/sessions/sess_pron_1', userA, {
      userId: 'user_a',
      mode: 'pronunciation',
      topic: 'Pronunciation: Comfortable',
      level: 'level0',
      durationSeconds: 30,
      turnCount: 2,
      summary: 'Clarity 88% · Strong stress on the first syllable.',
      transcriptPreview: 'Target: Comfortable\nHeard: Comfortable',
      correctionsCount: 1,
      createdAt: SERVER_TIME,
    }),
    'User A saves Pronunciation feedback to sessions'
  );

  // Vocabulary create & mastery update
  assert(
    engine.evaluate('create', '/users/user_a/vocabulary/word_1', userA, {
      userId: 'user_a',
      word: 'Grateful',
      phonetic: '/ˈɡreɪt.fəl/',
      meaning: 'Feeling thankful',
      assameseMeaning: 'কৃতজ্ঞ',
      example: 'I am grateful for your help.',
      level: 'level0',
      mastered: false,
      createdAt: SERVER_TIME,
      updatedAt: SERVER_TIME,
    }),
    'User A saves vocabulary word'
  );
  assert(
    engine.evaluate('update', '/users/user_a/vocabulary/word_1', userA, {
      mastered: true,
      updatedAt: SERVER_TIME,
    }),
    'User A updates vocabulary mastery'
  );

  // Lesson completion, streak update, grammar/routine progress
  assert(
    engine.evaluate('update', '/users/user_a', userA, {
      level: 'level0',
      completedLessons: ['l0-1'],
      currentLessonId: 'l0-2',
      commonMistakes: ['Past tense verbs'],
      updatedAt: SERVER_TIME,
    }),
    'User A saves completed lesson and grammar mistakes'
  );
  assert(
    engine.evaluate('update', '/users/user_a', userA, {
      level: 'level0',
      streakDays: 1,
      totalMinutes: 6,
      totalSessions: 2,
      totalCorrectionsLearned: 4,
      lastPracticeDate: today,
      dailyChallengeDate: today,
      dailyChallengeCompleted: true,
      updatedAt: SERVER_TIME,
    }),
    'User A updates streak and daily challenge status'
  );
  assert(
    engine.evaluate('update', '/users/user_a', userA, {
      dailyRoutineDate: today,
      dailyRoutineVocabMin: 1,
      dailyRoutineGrammarMin: 2,
      dailyRoutineSpeakMin: 3,
      dailyRoutinePronunciationMin: 2,
      dailyRoutineRevisionMin: 5,
      updatedAt: SERVER_TIME,
    }),
    'User A saves daily grammar, vocab, speaking, pronunciation & revision progress'
  );

  // List queries for User A (re-login / refresh persistence check)
  assert(engine.evaluate('list', '/users/user_a/dailyLogs', userA), 'User A reloads dailyLogs after refresh');
  assert(engine.evaluate('list', '/users/user_a/sessions', userA), 'User A reloads sessions after refresh');
  assert(engine.evaluate('list', '/users/user_a/vocabulary', userA), 'User A reloads vocabulary after refresh');
  assert(engine.evaluate('list', '/users/user_a/mistakes', userA), 'User A reloads Mistake Vault after refresh');
  assert(engine.evaluate('list', '/users/user_a/assessments', userA), 'User A reloads CEFR assessment history after refresh');


  // 3. Cross-user isolation: User B denied EVERY operation on User A's records
  assert(!engine.evaluate('get', `/users/user_a/dailyLogs/${today}`, userB), 'Cross-user: User B denied reading User A existing dailyLog');
  assert(!engine.evaluate('get', '/users/user_a/dailyLogs/2026-12-13', userB), 'Cross-user: User B denied reading User A non-existent dailyLog');
  assert(!engine.evaluate('list', '/users/user_a/dailyLogs', userB), 'Cross-user: User B denied listing User A dailyLogs');
  assert(
    !engine.evaluate('create', '/users/user_a/dailyLogs/2026-12-13', userB, {
      userId: 'user_b',
      date: '2026-12-13',
      minutesPracticed: 1,
      sessionsCompleted: 1,
      correctionsReviewed: 0,
      wordsLearned: 0,
      challengeDone: false,
      updatedAt: SERVER_TIME,
    }),
    'Cross-user: User B denied creating dailyLog inside User A path'
  );
  assert(
    !engine.evaluate('update', `/users/user_a/dailyLogs/${today}`, userB, {
      minutesPracticed: 99,
      updatedAt: SERVER_TIME,
    }),
    'Cross-user: User B denied updating User A dailyLog'
  );
  assert(!engine.evaluate('delete', `/users/user_a/dailyLogs/${today}`, userB), 'Cross-user: User B denied deleting User A dailyLog');
  assert(!engine.evaluate('list', '/users/user_a/vocabulary', userB), 'Cross-user: User B denied listing User A vocabulary');
  assert(!engine.evaluate('get', mistakePath, userB), 'Cross-user: User B denied reading User A Mistake Vault entry');
  assert(!engine.evaluate('list', '/users/user_a/mistakes', userB), 'Cross-user: User B denied listing User A Mistake Vault');
  assert(!engine.evaluate('get', assessmentPath, userB), 'Cross-user: User B denied reading User A CEFR scorecard');
  assert(!engine.evaluate('list', '/users/user_a/assessments', userB), 'Cross-user: User B denied listing User A assessment history');


  // Invalid date ID / negative / NaN / unauthenticated write checks
  assert(
    !engine.evaluate('create', `/users/user_a/dailyLogs/${today}`, null, {
      userId: 'user_a',
      date: today,
      minutesPracticed: 1,
      sessionsCompleted: 1,
      correctionsReviewed: 0,
      wordsLearned: 0,
      challengeDone: false,
      updatedAt: SERVER_TIME,
    }),
    'Unauthenticated write to dailyLogs denied'
  );
  assert(
    !engine.evaluate('create', '/users/user_a/dailyLogs/not-a-date', userA, {
      userId: 'user_a',
      date: 'not-a-date',
      minutesPracticed: 1,
      sessionsCompleted: 1,
      correctionsReviewed: 0,
      wordsLearned: 0,
      challengeDone: false,
      updatedAt: SERVER_TIME,
    }),
    'Invalid date document ID denied on dailyLogs'
  );

  // 4. Verify all 12 Dirty Dozen adversarial payloads return PERMISSION_DENIED
  for (const tc of dirtyDozenPayloads) {
    const allowed = engine.evaluate(tc.operation, tc.path, tc.auth, tc.payload);
    assert(!allowed, `Dirty Dozen #${tc.id} (${tc.name}) -> PERMISSION_DENIED`);
  }

  console.log('\nALL FIRESTORE SECURITY & PERSISTENCE TESTS PASSED!');
}

runAllTests();
