export type LearningLevel = 'beginner' | 'intermediate' | 'advanced' | 'professional';

export type SessionMode = 'conversation' | 'interview' | 'challenge' | 'assessment' | 'pronunciation';

export type AppSection =
  | 'speak'
  | 'topics'
  | 'challenge'
  | 'vocabulary'
  | 'grammar'
  | 'pronunciation'
  | 'interview'
  | 'progress'
  | 'history';

export type VoiceStatus = 'idle' | 'connecting' | 'listening' | 'thinking' | 'speaking' | 'error';

export type ConversationEngineMode = 'live' | 'guided';

export interface EnglishCorrection {
  hasMistake: boolean;
  detectedLanguage: string;
  original: string;
  corrected: string;
  naturalAlternative: string;
  explanation: string;
  assameseTip?: string;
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
  suggestedVocab?: SuggestedVocab;
  audioBase64?: string;
  audioMimeType?: string;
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

export interface DailyProgressRecord {
  date: string;
  minutesPracticed: number;
  sessionsCompleted: number;
  correctionsReviewed: number;
  wordsLearned: number;
  challengeDone: boolean;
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
  clarityNote: string;
  strengths: string[];
  improvedVersion: string;
  grammarNotes: string[];
  nextTip: string;
}

export interface LevelAssessmentResult {
  recommendedLevel: LearningLevel;
  confidenceSummary: string;
  strengths: string[];
  focusAreas: string[];
  sampleCorrection?: {
    original: string;
    improved: string;
    why: string;
  };
}
