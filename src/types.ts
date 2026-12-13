export type CEFRLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export type LearningLevel =
  | 'level0'
  | 'level1'
  | 'level2'
  | 'level3'
  | 'level4'
  | 'level5';

export type LegacyOrNewLevel =
  | LearningLevel
  | 'beginner'
  | 'intermediate'
  | 'advanced'
  | 'professional';

export type SessionMode =
  | 'conversation'
  | 'lesson'
  | 'interview'
  | 'challenge'
  | 'assessment'
  | 'pronunciation';

export type AppSection =
  | 'speak'
  | 'path'
  | 'lesson'
  | 'topics'
  | 'challenge'
  | 'vocabulary'
  | 'grammar'
  | 'pronunciation'
  | 'interview'
  | 'progress'
  | 'history'
  | 'vault'
  | 'missions';

export type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error';

export type ConversationEngineMode = 'live' | 'continuous' | 'tap';

export interface EnglishCorrection {
  hasMistake: boolean;
  detectedLanguage: string;
  original: string;
  corrected: string;
  naturalAlternative: string;
  explanation: string;
  assameseTip?: string;
  assameseScript?: string;
  mistakeCategory?: string;
  coachDimension?: string;
  shouldRepeat: boolean;
}

export interface SuggestedVocab {
  word: string;
  phonetic: string;
  meaning: string;
  assameseMeaning: string;
  example: string;
}

export interface TranscriptMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  timestamp: number;
  correction?: EnglishCorrection;
  assameseHelper?: string;
  assameseScript?: string;
  suggestedVocab?: SuggestedVocab;
  audioBase64?: string;
  audioMimeType?: string;
  lessonStep?: number;
}

export interface DailyRoutineProgress {
  date: string;
  vocabMinutes: number;
  grammarMinutes: number;
  conversationMinutes: number;
  pronunciationMinutes: number;
  revisionMinutes: number;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  level: LearningLevel;
  preferredTopic: string;
  preferredVoice: string;
  speechSpeed: number;
  assameseHelp: boolean;
  streakDays: number;
  totalMinutes: number;
  totalSessions: number;
  totalCorrectionsLearned: number;
  lastPracticeDate: string;
  dailyChallengeDate: string;
  dailyChallengeCompleted: boolean;
  completedLessons: string[];
  currentLessonId: string;
  commonMistakes: string[];
  dailyRoutineDate: string;
  dailyRoutineVocabMin: number;
  dailyRoutineGrammarMin: number;
  dailyRoutineSpeakMin: number;
  dailyRoutinePronunciationMin: number;
  dailyRoutineRevisionMin: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SpeakingSessionRecord {
  id: string;
  userId: string;
  mode: SessionMode;
  topic: string;
  level: LearningLevel;
  durationSeconds: number;
  turnCount: number;
  summary: string;
  recommendedLevel?: string;
  transcriptPreview: string;
  correctionsCount: number;
  createdAtMs: number;
}

export interface VocabularyItem {
  id: string;
  userId: string;
  word: string;
  phonetic: string;
  meaning: string;
  assameseMeaning: string;
  example: string;
  level: LearningLevel;
  mastered: boolean;
  createdAtMs: number;
}

export interface MistakeVaultItem {
  id: string;
  userId: string;
  original: string;
  corrected: string;
  naturalAlternative: string;
  explanation: string;
  category: string;
  coachDimension: string;
  level: LearningLevel;
  assameseTip: string;
  assameseScript: string;
  reviewCount: number;
  createdAtMs: number;
  lastReviewedAtMs?: number;
}

export interface AssessmentHistoryItem {
  id: string;
  userId: string;
  cefrLevel: CEFRLevel;
  legacyLevel: LearningLevel;
  scores: {
    fluency: number;
    grammar: number;
    pronunciation: number;
    vocabulary: number;
  };
  confidenceSummary: string;
  strengths: string[];
  focusAreas: string[];
  blockers: string[];
  createdAtMs: number;
}

export interface DailyProgressRecord {
  date: string;
  minutesPracticed: number;
  sessionsCompleted: number;
  correctionsReviewed: number;
  wordsLearned: number;
  challengeDone: boolean;
}

export interface LessonUnit {
  id: string;
  order: number;
  level: LearningLevel;
  title: string;
  shortTitle: string;
  conceptSummary: string;
  assameseIntro: string;
  assameseScriptIntro: string;
  examples: {
    english: string;
    assamese: string;
    assameseScript: string;
  }[];
  practicePrompt: string;
  practicePromptAssamese: string;
  targetStructure: string;
  estimatedMinutes: number;
}

export interface TopicInfo {
  id: string;
  name: string;
  tagline: string;
  starterQuestion: string;
  samplePhrases: string[];
  recommendedLevel: LearningLevel;
}

export interface GrammarQuestion {
  id: string;
  category: string;
  prompt: string;
  brokenSentence: string;
  contextHint?: string;
  options: string[];
  correctAnswer: string;
  explanation: string;
  assameseNote: string;
}

export interface PronunciationFeedback {
  clarityScore: number;
  heardText: string;
  overallFeedback: string;
  wellPronounced: string[];
  focusWords: {
    word: string;
    tip: string;
    phonetic: string;
  }[];
  encouragement: string;
}

export interface DailyChallengeData {
  date: string;
  title: string;
  scenario: string;
  promptQuestion: string;
  targetSeconds: number;
  helpfulPhrases: string[];
  level: LearningLevel;
}

export interface DailyChallengeEvaluation {
  fluencyScore: number;
  heardTranscript?: string;
  clarityNote: string;
  strengths: string[];
  improvedVersion: string;
  grammarNotes: string[];
  nextTip: string;
}

export interface LevelAssessmentResult {
  recommendedLevel: LearningLevel;
  cefrLevel?: 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
  heardTranscript?: string;
  confidenceSummary: string;
  strengths: string[];
  focusAreas: string[];
  blockers?: string[];
  scores?: {
    fluency: number;
    grammar: number;
    pronunciation: number;
    vocabulary: number;
  };
  sampleCorrection?: {
    original: string;
    improved: string;
    why: string;
  };
}

export interface LessonTurnResponse {
  stepNumber: number;
  stepLabel: string;
  englishSpoken: string;
  assameseExplanation: string;
  assameseScript: string;
  examples: string[];
  correction?: EnglishCorrection;
  practiceQuestion: string;
  understoodConcept: boolean;
  lessonReadyToComplete: boolean;
}

export interface ServerHealthInfo {
  ok: boolean;
  liveSupported: boolean;
  hasApiKey: boolean;
  runtime: 'node' | 'vercel';
  assameseTtsMode: 'gemini-multilingual' | 'browser-fallback';
  adminMessage?: string;
}

export function normalizeLevel(level?: string | null): LearningLevel {
  switch (level) {
    case 'level0':
    case 'beginner':
      return 'level0';
    case 'level1':
      return 'level1';
    case 'level2':
      return 'level2';
    case 'level3':
    case 'intermediate':
      return 'level3';
    case 'level4':
    case 'advanced':
      return 'level4';
    case 'level5':
    case 'professional':
      return 'level5';
    default:
      return 'level0';
  }
}
