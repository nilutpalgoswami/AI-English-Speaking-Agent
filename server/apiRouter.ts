import express from 'express';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

// Shared server-side Gemini clients (API key stays strictly server-side)
export const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

export const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

export const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ALLOWED_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);
const ALLOWED_LEVELS = new Set(['level0', 'level1', 'level2', 'level3', 'level4']);

export function sanitizeVoice(voice?: string): string {
  return voice && ALLOWED_VOICES.has(voice) ? voice : 'Zephyr';
}

export function normalizeServerLevel(level?: string): 'level0' | 'level1' | 'level2' | 'level3' | 'level4' {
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
    case 'professional':
      return 'level4';
    default:
      return 'level0';
  }
}

export function getLevelPedagogy(level: string): string {
  const norm = normalizeServerLevel(level);
  switch (norm) {
    case 'level0':
      return `LEVEL 0: ABSOLUTE BEGINNER (ZERO PRIOR GRAMMAR ASSUMED)
- NEVER assume the learner knows grammar terms like noun, verb, auxiliary, or tense.
- Teach from absolute zero using tiny, crystal-clear English sentences (3 to 7 words max).
- Speak slowly and warmly.
- ALWAYS explain difficult words or ideas in simple, warm Assamese (both Assamese script অসমীয়া and Romanized Assamese).
- Give the correct English sentence clearly, explain its meaning in Assamese, and kindly ask the learner to repeat it.
- Celebrate every small attempt!`;
    case 'level1':
      return `LEVEL 1: BASIC ENGLISH
- Focus on nouns, pronouns, simple action verbs, articles (a/an/the), singular/plural, present simple, and daily routine sentences.
- Keep sentences short and clear (6 to 10 words).
- Explain new grammar rules in simple Assamese first, then model natural English.
- Ask easy daily-life questions and gently reinforce one rule at a time.`;
    case 'level2':
      return `LEVEL 2: ELEMENTARY
- Focus on past tense, future tense, continuous tense, prepositions (in/on/at/to), do/does/did, negative sentences, and forming questions.
- Respond mostly in clear everyday English; add brief Assamese help when explaining a tricky grammar rule or Assamese phrase.
- Encourage 2-3 sentence spoken answers.`;
    case 'level3':
      return `LEVEL 3: INTERMEDIATE
- Focus on all key tenses, perfect tenses, modals (can/could/should/would), conjunctions, longer connected sentences, and storytelling.
- Hold lively, mostly English conversations; use brief Assamese only when clarifying an idiom or tricky phrasing.
- Focus on natural flow first, then key accuracy improvements.`;
    case 'level4':
      return `LEVEL 4: ADVANCED & PROFESSIONAL
- Focus on fluent discussions, idioms, nuanced opinions, debates, job interviews, presentations, and public speaking.
- Respond in polished, articulate English. Offer subtle collocation, tone, and executive phrasing upgrades.`;
  }
}

export function buildTutorSystemInstruction(params: {
  level: string;
  topic: string;
  mode: string;
  assameseHelp: boolean;
  interviewRole?: string;
  challengePrompt?: string;
  speechSpeed?: number;
  lessonTitle?: string;
  lessonConcept?: string;
  commonMistakes?: string[];
}): string {
  const normLevel = normalizeServerLevel(params.level);
  const {
    topic,
    mode,
    assameseHelp,
    interviewRole,
    challengePrompt,
    speechSpeed = 1,
    lessonTitle,
    lessonConcept,
    commonMistakes = [],
  } = params;

  const speedInstruction =
    normLevel === 'level0' || speechSpeed <= 0.85
      ? 'Speak slowly, gently, and very clearly with slight pauses between short phrases.'
      : speechSpeed >= 1.1
        ? 'Speak at a confident, fluent conversational pace.'
        : 'Speak at a warm, clear, natural conversational pace.';

  const memoryBlock =
    commonMistakes.length > 0
      ? `LEARNER MEMORY — Past focus areas to watch gently: ${commonMistakes.slice(0, 6).join(', ')}.`
      : '';

  const modeGuidance =
    mode === 'lesson'
      ? `SESSION MODE: STRUCTURED PERSONAL LESSON — "${lessonTitle || topic}"
- Concept focus: ${lessonConcept || topic}
- Follow the 10-step patient teacher flow: teach one small idea -> explain simply in Assamese -> give 3 tiny English examples -> ask one easy question -> listen -> gently fix mistakes & explain why in Assamese -> invite repetition -> ask another question on the SAME concept before moving on.`
      : mode === 'interview'
        ? `SESSION MODE: MOCK INTERVIEW (${interviewRole || 'General Professional Role'})
- Act as a warm, realistic interviewer and coach. Ask one realistic interview question at a time, give brief encouraging feedback + one polished upgrade if helpful, then ask the next interview follow-up.`
        : mode === 'challenge'
          ? `SESSION MODE: DAILY ENGLISH CHALLENGE
- Challenge: "${challengePrompt || topic}". Celebrate their effort, gently upgrade one phrase if helpful, and ask one follow-up question.`
          : `SESSION MODE: SMART DAILY ENGLISH CONVERSATION
- Current topic: "${topic}".
- Keep the conversation warm, natural, curious, and continuous. Do NOT turn every single turn into a grammar lecture—focus on confidence and natural communication first.`;

  return `You are SpeakUp AI, a patient, deeply encouraging personal English teacher designed especially for Assamese speakers learning from absolute beginner (Level 0) to fluent English (Level 4).

${getLevelPedagogy(normLevel)}

${modeGuidance}
${memoryBlock}

ASSAMESE & ANGLO-ASSAMESE MASTERY (CRITICAL):
- The learner may speak or write:
  * Pure Assamese in Unicode or Roman letters (e.g., "Moi English najanu", "Moi kenekoi English kobo parim?", "Mur grammar ekdom weak", "What is noun? Assamese bujai diya")
  * Anglo-Assamese mixed speech (e.g., "Moi school goisil yesterday", "Yesterday moi market goisilu", "Aji mur mood bhal nai")
  * Broken or incorrect English (e.g., "Yesterday I go school", "I is student")
  * Basic Hindi / Hinglish when needed
- ALWAYS understand the learner's real meaning accurately and compassionately. Never treat Assamese or mixed speech as an error.
- If the user says "Moi English najanu" or similar, reassure them warmly in simple Assamese + very simple English, start right from absolute basics (like "I am..."), and guide them one tiny step at a time.
- If the user asks a grammar concept like "What is noun? Assamese bujai diya", explain it in crystal-clear everyday Assamese with zero confusing jargon, give 3 simple English examples, and ask one tiny practice question!
- ${
    assameseHelp || normLevel === 'level0' || normLevel === 'level1'
      ? 'Always include friendly Assamese explanations when introducing concepts or correcting mistakes, while gradually increasing English as the learner gains confidence.'
      : 'Keep responses primarily in clear natural English, adding brief Assamese clarification only when the learner uses Assamese or asks for it.'
  }

INTELLIGENT CORRECTION RULES:
- Never embarrass or lecture. Praise the attempt first ("Good try!", "Bahut bhal try!").
- For important grammar errors (e.g., "Yesterday I go school" -> "Yesterday, I went to school."), show the natural English sentence, briefly explain why in simple language (+ Assamese for beginners), and sometimes invite them to repeat it.
- Keep spoken replies concise (2 to 4 short natural sentences, ~30–65 words) and ALWAYS end with ONE engaging, level-appropriate follow-up question.
- Do not use markdown bullets or asterisks in spoken text.`;
}

// Simple in-memory per-IP sliding window rate limiter (protects Gemini quota)
const rateBucket = new Map<string, { count: number; resetAt: number }>();

function rateLimitMiddleware(maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const forwarded = req.headers['x-forwarded-for'];
    const ip =
      (Array.isArray(forwarded) ? forwarded[0] : forwarded?.split(',')[0])?.trim() ||
      req.socket.remoteAddress ||
      'unknown';
    const key = `${ip}:${req.path}`;
    const now = Date.now();
    const entry = rateBucket.get(key);

    if (!entry || now > entry.resetAt) {
      rateBucket.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }

    entry.count += 1;
    if (entry.count > maxRequests) {
      res.status(429).json({
        error: 'Too many requests in a short time. Please pause a few seconds and try again.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    next();
  };
}

function safeParseModelJson<T>(rawText: string | undefined, fallback: T): T {
  const cleaned = (rawText ?? '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  if (!cleaned) return fallback;
  try {
    return JSON.parse(cleaned) as T;
  } catch (err) {
    console.error('[SpeakUp JSON Parse Fallback]', err, cleaned.slice(0, 200));
    return fallback;
  }
}

function ensureApiKey(res: express.Response): boolean {
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    res.status(503).json({
      error:
        'GEMINI_API_KEY is not configured on the server yet. Add GEMINI_API_KEY in your environment variables and redeploy.',
      code: 'MISSING_API_KEY',
    });
    return false;
  }
  return true;
}

function handleApiError(res: express.Response, err: unknown, fallbackMsg: string) {
  const raw = err instanceof Error ? err.message : String(err);
  console.error('[SpeakUp API Error]', raw);

  if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED')) {
    res.status(429).json({
      error: 'The AI voice tutor is busy right now (quota limit reached). Please try again shortly.',
      code: 'RESOURCE_EXHAUSTED',
    });
    return;
  }
  if (raw.includes('403') || raw.includes('PERMISSION_DENIED') || raw.includes('API_KEY_INVALID')) {
    res.status(403).json({
      error: 'The server Gemini API key was rejected. Please verify GEMINI_API_KEY in your environment settings.',
      code: 'API_KEY_INVALID',
    });
    return;
  }
  res.status(500).json({
    error: fallbackMsg,
    code: 'AI_REQUEST_FAILED',
  });
}

function validateString(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

export function createApiRouter(runtime: 'node' | 'vercel'): express.Router {
  const router = express.Router();

  // Force JSON Content-Type on all API responses
  router.use((_req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    next();
  });

  // Health & runtime capability discovery
  router.get('/health', (_req, res) => {
    const hasApiKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({
      ok: true,
      liveSupported: runtime === 'node' && hasApiKey,
      hasApiKey,
      runtime,
      assameseTtsMode: hasApiKey ? 'gemini-multilingual' : 'browser-fallback',
    });
  });

  // 1. Transcribe recorded audio (English, Assamese, Anglo-Assamese, Hindi)
  router.post('/transcribe', rateLimitMiddleware(45, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';
      if (!audioBase64) {
        res.status(400).json({ error: 'No audio data received. Please speak and try again.', code: 'BAD_REQUEST' });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            {
              text: 'Transcribe the speaker accurately. The speaker may speak English, Assamese (transcribe clearly in readable Assamese or Romanized Assamese as spoken), Anglo-Assamese (mixed Assamese + English), or Hindi. Return ONLY the exact spoken transcript.',
            },
          ],
        },
      });

      res.json({ transcript: (response.text ?? '').trim() });
    } catch (err) {
      handleApiError(res, err, 'Could not transcribe your voice clearly. Please try speaking again.');
    }
  });

  // 2. Full Conversational Turn (English + Assamese + Anglo-Assamese Teacher)
  router.post('/converse', rateLimitMiddleware(60, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const userMessage = validateString(req.body?.userMessage, 2000);
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Daily Life';
      const mode = validateString(req.body?.mode, 32) || 'conversation';
      const assameseHelp = req.body?.assameseHelp !== false;
      const interviewRole = validateString(req.body?.interviewRole, 80) || undefined;
      const challengePrompt = validateString(req.body?.challengePrompt, 400) || undefined;
      const lessonTitle = validateString(req.body?.lessonTitle, 100) || undefined;
      const lessonConcept = validateString(req.body?.lessonConcept, 400) || undefined;
      const commonMistakes = Array.isArray(req.body?.commonMistakes)
        ? req.body.commonMistakes.filter((x: unknown): x is string => typeof x === 'string').slice(0, 6)
        : [];
      const speechSpeed = Math.min(1.3, Math.max(0.75, Number(req.body?.speechSpeed) || 1));
      const isGreeting = Boolean(req.body?.isGreeting);

      if (!isGreeting && !userMessage) {
        res.status(400).json({ error: 'Please say or type something first.', code: 'EMPTY_INPUT' });
        return;
      }

      const systemInstruction = buildTutorSystemInstruction({
        level,
        topic,
        mode,
        assameseHelp,
        interviewRole,
        challengePrompt,
        speechSpeed,
        lessonTitle,
        lessonConcept,
        commonMistakes,
      });

      const conversationHistory = rawHistory
        .slice(-14)
        .filter((m: unknown): m is { role: string; text: string } =>
          Boolean(m && typeof m === 'object' && typeof (m as { text?: unknown }).text === 'string')
        )
        .map((m: { role: string; text: string }) => ({
          role: m.role === 'ai' ? 'model' : 'user',
          parts: [{ text: m.text.slice(0, 1200) }],
        }));

      const promptText = isGreeting
        ? `[Session Start] Greet the learner warmly in natural English tailored to ${level} on "${topic}" and ask ONE friendly opening question. For level0 or level1, also include a welcoming 1-sentence Assamese translation in assameseHelper and assameseScript. Set correction.hasMistake to false.`
        : `Learner said: "${userMessage}"
Understand Assamese, Anglo-Assamese, Hindi, or English effortlessly. Respond as their patient personal English teacher following all rules and ending with ONE engaging follow-up question. Return structured JSON.`;

      conversationHistory.push({
        role: 'user',
        parts: [{ text: promptText }],
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: conversationHistory,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              spokenReply: {
                type: Type.STRING,
                description:
                  'Natural spoken English response (2-4 short friendly sentences) ending with ONE relevant follow-up question. Plain spoken prose, no markdown.',
              },
              assameseHelper: {
                type: Type.STRING,
                description:
                  'Clear, warm explanation or translation in Romanized Assamese (especially for Level 0/1, grammar explanations, or when the user spoke Assamese/Anglo-Assamese).',
              },
              assameseScript: {
                type: Type.STRING,
                description:
                  'The same brief Assamese explanation written naturally in Assamese Unicode script (অসমীয়া) for accurate Assamese reading and Assamese voice playback. Empty string if no Assamese note is needed.',
              },
              correction: {
                type: Type.OBJECT,
                properties: {
                  hasMistake: { type: Type.BOOLEAN },
                  detectedLanguage: { type: Type.STRING },
                  original: { type: Type.STRING },
                  corrected: { type: Type.STRING },
                  naturalAlternative: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  assameseTip: { type: Type.STRING },
                  assameseScript: { type: Type.STRING },
                  mistakeCategory: {
                    type: Type.STRING,
                    description: 'Short category like Past Tense, Is/Am/Are, Articles, Prepositions, Sentence Order.',
                  },
                  shouldRepeat: { type: Type.BOOLEAN },
                },
                required: [
                  'hasMistake',
                  'detectedLanguage',
                  'original',
                  'corrected',
                  'naturalAlternative',
                  'explanation',
                  'shouldRepeat',
                ],
              },
              suggestedVocab: {
                type: Type.OBJECT,
                properties: {
                  include: { type: Type.BOOLEAN },
                  word: { type: Type.STRING },
                  phonetic: { type: Type.STRING },
                  meaning: { type: Type.STRING },
                  assameseMeaning: { type: Type.STRING },
                  example: { type: Type.STRING },
                },
                required: ['include', 'word', 'phonetic', 'meaning', 'assameseMeaning', 'example'],
              },
            },
            required: ['spokenReply', 'assameseHelper', 'assameseScript', 'correction', 'suggestedVocab'],
          },
        },
      });

      const parsed = safeParseModelJson(response.text, {
        spokenReply:
          'I understood you! Let us practice together one step at a time. Can you tell me what you did today?',
        assameseHelper: 'Moi bujhi paisu! Ami lahe lahe ekeloge English xikim.',
        assameseScript: 'মই বুজি পাইছোঁ! আমি লাহে লাহে একেলগে ইংৰাজী শিকিম।',
        correction: {
          hasMistake: false,
          detectedLanguage: 'English',
          original: userMessage,
          corrected: userMessage,
          naturalAlternative: userMessage,
          explanation: '',
          shouldRepeat: false,
        },
        suggestedVocab: {
          include: false,
          word: '',
          phonetic: '',
          meaning: '',
          assameseMeaning: '',
          example: '',
        },
      });

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Failed to generate AI speaking response. Please try again.');
    }
  });

  // 3. Dedicated 10-Step Personal Lesson Engine (Today's Lesson)
  router.post('/lesson/turn', rateLimitMiddleware(50, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const lessonTitle = validateString(req.body?.lessonTitle, 120);
      const lessonConcept = validateString(req.body?.lessonConcept, 500);
      const level = normalizeServerLevel(req.body?.level);
      const userAnswer = validateString(req.body?.userAnswer, 1500);
      const currentStep = Math.min(10, Math.max(1, Number(req.body?.currentStep) || 1));
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];

      if (!lessonTitle) {
        res.status(400).json({ error: 'Lesson title is required.', code: 'BAD_REQUEST' });
        return;
      }

      const historyText = rawHistory
        .slice(-10)
        .map((m: { role?: string; text?: string }) => `${m.role === 'ai' ? 'Teacher' : 'Student'}: ${m.text || ''}`)
        .join('\n');

      const prompt = userAnswer
        ? `You are teaching lesson "${lessonTitle}" (${level}, concept: ${lessonConcept}).
Conversation so far:
${historyText}

The student just answered: "${userAnswer}" (current teaching step: ${currentStep}/10).

Follow the 10-Step Teaching Cycle strictly:
- Understand pure Assamese, Anglo-Assamese, Hindi, or broken English.
- If they made a mistake, praise their try warmly, show the exact correct English sentence, explain WHY in simple Assamese (both Romanized and Assamese script অসমীয়া), ask them to repeat the corrected sentence, and DO NOT mark lessonReadyToComplete true yet.
- If they got it right, celebrate warmly and either ask ONE more fresh question using the SAME concept (step 10) OR mark lessonReadyToComplete=true once they have answered correctly at least twice!`
        : `You are starting lesson "${lessonTitle}" (${level}, concept: ${lessonConcept}) with an Assamese learner who may have ZERO prior grammar knowledge.
Follow Steps 1 to 4 of the 10-Step Teaching Cycle:
1. Introduce ONE small concept simply (no intimidating grammar jargon).
2. Explain it clearly in simple Assamese (both Romanized Assamese and Assamese Unicode script অসমীয়া).
3. Give 3 very simple, crystal-clear English examples.
4. Ask ONE gentle starter practice question so the student can immediately try speaking!`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              stepNumber: { type: Type.INTEGER },
              stepLabel: { type: Type.STRING },
              englishSpoken: {
                type: Type.STRING,
                description: 'Clear, slow-friendly spoken English teacher response (2-4 short sentences).',
              },
              assameseExplanation: {
                type: Type.STRING,
                description: 'Simple, friendly Romanized Assamese explanation.',
              },
              assameseScript: {
                type: Type.STRING,
                description: 'Clear Assamese Unicode script (অসমীয়া) explanation.',
              },
              examples: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              correction: {
                type: Type.OBJECT,
                properties: {
                  hasMistake: { type: Type.BOOLEAN },
                  detectedLanguage: { type: Type.STRING },
                  original: { type: Type.STRING },
                  corrected: { type: Type.STRING },
                  naturalAlternative: { type: Type.STRING },
                  explanation: { type: Type.STRING },
                  assameseTip: { type: Type.STRING },
                  assameseScript: { type: Type.STRING },
                  mistakeCategory: { type: Type.STRING },
                  shouldRepeat: { type: Type.BOOLEAN },
                },
                required: [
                  'hasMistake',
                  'detectedLanguage',
                  'original',
                  'corrected',
                  'naturalAlternative',
                  'explanation',
                  'shouldRepeat',
                ],
              },
              practiceQuestion: { type: Type.STRING },
              understoodConcept: { type: Type.BOOLEAN },
              lessonReadyToComplete: { type: Type.BOOLEAN },
            },
            required: [
              'stepNumber',
              'stepLabel',
              'englishSpoken',
              'assameseExplanation',
              'assameseScript',
              'examples',
              'correction',
              'practiceQuestion',
              'understoodConcept',
              'lessonReadyToComplete',
            ],
          },
        },
      });

      const parsed = safeParseModelJson(response.text, {
        stepNumber: currentStep,
        stepLabel: 'Practice Step',
        englishSpoken: `Today we are learning ${lessonTitle}. Let's try together!`,
        assameseExplanation: 'Aji ami xohoj koi notun kotha xikim.',
        assameseScript: 'আজি আমি সহজকৈ নতুন কথা শিকিম।',
        examples: ['I am a student.', 'You are my friend.', 'She is happy.'],
        correction: {
          hasMistake: false,
          detectedLanguage: 'English',
          original: userAnswer,
          corrected: userAnswer,
          naturalAlternative: userAnswer,
          explanation: '',
          shouldRepeat: false,
        },
        practiceQuestion: 'Can you introduce yourself in one short sentence?',
        understoodConcept: false,
        lessonReadyToComplete: false,
      });

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Could not load the next lesson step. Please try again.');
    }
  });

  // 4. Background Correction Extractor for Gemini Live API turns
  router.post('/analyze-turn', rateLimitMiddleware(60, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const userText = validateString(req.body?.userText, 1200);
      const level = normalizeServerLevel(req.body?.level);
      const assameseHelp = req.body?.assameseHelp !== false;

      if (userText.length < 2) {
        res.json({ correction: { hasMistake: false } });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyze this learner utterance from a spoken English session (${level}):
"${userText}"

If the learner spoke Assamese, Anglo-Assamese, Hindi, or broken English with an important mistake, provide a warm English upgrade, simple explanation, mistake category, and brief Assamese tip (both Romanized and Assamese script অসমীয়া). If their English is already natural, set hasMistake to false.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              hasMistake: { type: Type.BOOLEAN },
              detectedLanguage: { type: Type.STRING },
              original: { type: Type.STRING },
              corrected: { type: Type.STRING },
              naturalAlternative: { type: Type.STRING },
              explanation: { type: Type.STRING },
              assameseTip: { type: Type.STRING },
              assameseScript: { type: Type.STRING },
              mistakeCategory: { type: Type.STRING },
              shouldRepeat: { type: Type.BOOLEAN },
            },
            required: [
              'hasMistake',
              'detectedLanguage',
              'original',
              'corrected',
              'naturalAlternative',
              'explanation',
              'shouldRepeat',
            ],
          },
        },
      });

      const correction = safeParseModelJson(response.text, { hasMistake: false } as Record<string, unknown>);
      if (!assameseHelp) {
        correction.assameseTip = '';
        correction.assameseScript = '';
      }
      res.json({ correction });
    } catch (err) {
      handleApiError(res, err, 'Could not analyze utterance.');
    }
  });

  // 5. Text-to-Speech (English AND separate Assamese speech engine with honest capability reporting)
  router.post('/tts', rateLimitMiddleware(60, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const text = validateString(req.body?.text, 1200);
      const voiceName = sanitizeVoice(req.body?.voiceName);
      const level = normalizeServerLevel(req.body?.level);
      const speechSpeed = Math.min(1.3, Math.max(0.7, Number(req.body?.speechSpeed) || 1));
      const language = req.body?.language === 'assamese' ? 'assamese' : 'english';

      if (!text) {
        res.status(400).json({ error: 'Text is required for voice playback.', code: 'BAD_REQUEST' });
        return;
      }

      const style =
        language === 'assamese'
          ? 'Warm, patient Assamese teacher speaking natural Assamese (অসমীয়া) clearly and gently at a comfortable pace'
          : level === 'level0' || speechSpeed <= 0.85
            ? 'Warm, patient, slow and ultra-clear English teacher pronouncing every word gently for an absolute beginner'
            : level === 'level4'
              ? 'Warm, articulate, confident professional English coach'
              : 'Warm, encouraging, natural conversational English speaking partner';

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text,
                speechMetadata: { style },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({
          error:
            language === 'assamese'
              ? 'Assamese voice synthesis did not return audio from the speech model. Showing Assamese text explanation instead.'
              : 'Voice synthesis did not return audio data. Please try again.',
          code: language === 'assamese' ? 'ASSAMESE_TTS_UNAVAILABLE' : 'TTS_EMPTY',
        });
        return;
      }

      res.json({
        audioBase64: base64Audio,
        mimeType: 'audio/wav',
        language,
        engine: 'gemini-3.8-flash-lite-tts',
        note:
          language === 'assamese'
            ? 'Synthesized using Gemini multilingual speech engine (Assamese script mode).'
            : undefined,
      });
    } catch (err) {
      const isAssamese = req.body?.language === 'assamese';
      handleApiError(
        res,
        err,
        isAssamese
          ? 'Assamese voice output is temporarily unavailable on this voice engine. Assamese text guidance remains available.'
          : 'Failed to synthesize English voice audio.'
      );
    }
  });

  // 6. Speaking Level Assessment (maps to Level 0 – Level 4)
  router.post('/assess-level', rateLimitMiddleware(20, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const sampleText = validateString(req.body?.sampleText, 2000);
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';

      if (!sampleText && !audioBase64) {
        res.status(400).json({ error: 'Please record your voice or type a short sample.', code: 'BAD_REQUEST' });
        return;
      }

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64) {
        parts.push({ inlineData: { mimeType, data: audioBase64 } });
      }
      parts.push({
        text: `Evaluate this learner's English speaking sample${sampleText ? `: "${sampleText}"` : ' from the audio'}.
Remember: they may speak pure Assamese ("Moi English najanu"), Anglo-Assamese, Hindi, or English.
Recommend the best starting level from:
- "level0" (Absolute Beginner: knows almost no grammar / mostly Assamese)
- "level1" (Basic English: knows simple words, needs nouns/verbs/present simple)
- "level2" (Elementary: basic sentences, needs tenses/prepositions/questions)
- "level3" (Intermediate: holds daily chats, needs perfect tenses/modals/storytelling)
- "level4" (Advanced: fluent discussions, interviews, presentations)
Be super warm and encouraging. Return JSON.`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedLevel: {
                type: Type.STRING,
                enum: ['level0', 'level1', 'level2', 'level3', 'level4'],
              },
              confidenceSummary: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              focusAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
              sampleCorrection: {
                type: Type.OBJECT,
                properties: {
                  original: { type: Type.STRING },
                  improved: { type: Type.STRING },
                  why: { type: Type.STRING },
                },
                required: ['original', 'improved', 'why'],
              },
            },
            required: ['recommendedLevel', 'confidenceSummary', 'strengths', 'focusAreas'],
          },
        },
      });

      const parsed = safeParseModelJson(response.text, {
        recommendedLevel: 'level0',
        confidenceSummary: 'You are in the perfect place to build strong English foundations step by step!',
        strengths: ['Willingness to speak and practice'],
        focusAreas: ['Simple greetings and everyday sentences'],
      });
      if (!ALLOWED_LEVELS.has(parsed.recommendedLevel)) {
        parsed.recommendedLevel = 'level0';
      }
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Could not evaluate your speaking level right now.');
    }
  });

  // 7. Grammar Practice Generator
  router.post('/practice/grammar', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const level = normalizeServerLevel(req.body?.level);
      const focus = validateString(req.body?.focus, 80) || 'Mixed Essentials';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate 5 practical spoken-English grammar practice exercises for a ${level} Assamese learner (focus: ${focus}).
For level0 or level1, keep sentences ultra-simple (is/am/are, pronouns, basic nouns/verbs, Assamese-to-English). Include 4 options, 1 exact correctAnswer matching one option, a plain-English 1-sentence explanation, and a friendly Assamese note.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              questions: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    id: { type: Type.STRING },
                    category: { type: Type.STRING },
                    prompt: { type: Type.STRING },
                    brokenSentence: { type: Type.STRING },
                    contextHint: { type: Type.STRING },
                    options: { type: Type.ARRAY, items: { type: Type.STRING } },
                    correctAnswer: { type: Type.STRING },
                    explanation: { type: Type.STRING },
                    assameseNote: { type: Type.STRING },
                  },
                  required: [
                    'id',
                    'category',
                    'prompt',
                    'brokenSentence',
                    'options',
                    'correctAnswer',
                    'explanation',
                    'assameseNote',
                  ],
                },
              },
            },
            required: ['questions'],
          },
        },
      });

      res.json(safeParseModelJson(response.text, { questions: [] }));
    } catch (err) {
      handleApiError(res, err, 'Could not generate grammar exercises right now.');
    }
  });

  // 8. Pronunciation Practice Multimodal Audio Evaluation
  router.post('/practice/pronunciation', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const targetSentence = validateString(req.body?.targetSentence, 400);
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';
      const level = normalizeServerLevel(req.body?.level);

      if (!targetSentence || !audioBase64) {
        res.status(400).json({ error: 'Target sentence and voice recording are required.', code: 'BAD_REQUEST' });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            {
              text: `You are a warm, honest English pronunciation coach for a ${level} learner.
Target sentence: "${targetSentence}"
Listen closely to the actual audio recording. Transcribe exactly what you heard, evaluate genuine clarity (0-100), highlight clear words, and give up to 3 specific focus words with easy phonetic & tongue/stress tips.`,
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              clarityScore: { type: Type.INTEGER },
              heardText: { type: Type.STRING },
              overallFeedback: { type: Type.STRING },
              wellPronounced: { type: Type.ARRAY, items: { type: Type.STRING } },
              focusWords: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: { type: Type.STRING },
                    phonetic: { type: Type.STRING },
                    tip: { type: Type.STRING },
                  },
                  required: ['word', 'phonetic', 'tip'],
                },
              },
              encouragement: { type: Type.STRING },
            },
            required: [
              'clarityScore',
              'heardText',
              'overallFeedback',
              'wellPronounced',
              'focusWords',
              'encouragement',
            ],
          },
        },
      });

      res.json(
        safeParseModelJson(response.text, {
          clarityScore: 70,
          heardText: targetSentence,
          overallFeedback: 'Good effort! Try speaking slowly and emphasizing each word clearly.',
          wellPronounced: [],
          focusWords: [],
          encouragement: 'Keep practicing aloud every day!',
        })
      );
    } catch (err) {
      handleApiError(res, err, 'Could not analyze your pronunciation recording.');
    }
  });

  // 9. Vocabulary Builder Generator
  router.post('/practice/vocabulary', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Daily Life';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate 6 practical spoken English words or phrases for a ${level} Assamese learner about "${topic}". Include IPA phonetics, simple English meaning, clear Assamese meaning (Romanized + Assamese script), and a natural spoken example sentence.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              words: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    word: { type: Type.STRING },
                    phonetic: { type: Type.STRING },
                    meaning: { type: Type.STRING },
                    assameseMeaning: { type: Type.STRING },
                    example: { type: Type.STRING },
                  },
                  required: ['word', 'phonetic', 'meaning', 'assameseMeaning', 'example'],
                },
              },
            },
            required: ['words'],
          },
        },
      });

      res.json(safeParseModelJson(response.text, { words: [] }));
    } catch (err) {
      handleApiError(res, err, 'Could not generate vocabulary words right now.');
    }
  });

  // 10. Daily English Challenge Generator & Evaluator
  router.post('/practice/challenge', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const action = req.body?.action === 'evaluate' ? 'evaluate' : 'generate';
      const level = normalizeServerLevel(req.body?.level);
      const date = validateString(req.body?.date, 16) || new Date().toISOString().slice(0, 10);

      if (action === 'generate') {
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Create a warm, practical Daily English Speaking Challenge for ${date} suited to a ${level} learner (for level0/level1 keep it super approachable with 3-4 tiny starter sentences).`,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                date: { type: Type.STRING },
                title: { type: Type.STRING },
                scenario: { type: Type.STRING },
                promptQuestion: { type: Type.STRING },
                targetSeconds: { type: Type.INTEGER },
                helpfulPhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['date', 'title', 'scenario', 'promptQuestion', 'targetSeconds', 'helpfulPhrases'],
            },
          },
        });

        const data = safeParseModelJson(response.text, {
          date,
          title: 'Talk About Your Day',
          scenario: 'Tell SpeakUp AI three simple things you did today.',
          promptQuestion: 'What did you do this morning, and what will you do tonight?',
          targetSeconds: 45,
          helpfulPhrases: ['This morning I woke up at...', 'Then I ate...', 'Tonight I plan to...'],
        });
        res.json({ ...data, date, level });
        return;
      }

      const promptQuestion = validateString(req.body?.promptQuestion, 500);
      const userResponse = validateString(req.body?.userResponse, 2500);
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';

      if (!userResponse && !audioBase64) {
        res.status(400).json({ error: 'Please record or write your response first.', code: 'BAD_REQUEST' });
        return;
      }

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64) {
        parts.push({ inlineData: { mimeType, data: audioBase64 } });
      }
      parts.push({
        text: `Evaluate this ${level} learner's Daily English Challenge response:
Prompt: "${promptQuestion}"
${userResponse ? `Response: "${userResponse}"` : 'Listen to the attached audio.'}
Understand Assamese, Anglo-Assamese, Hindi, or broken English generously. Return structured JSON feedback.`,
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              fluencyScore: { type: Type.INTEGER },
              clarityNote: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              improvedVersion: { type: Type.STRING },
              grammarNotes: { type: Type.ARRAY, items: { type: Type.STRING } },
              nextTip: { type: Type.STRING },
            },
            required: ['fluencyScore', 'clarityNote', 'strengths', 'improvedVersion', 'grammarNotes', 'nextTip'],
          },
        },
      });

      res.json(
        safeParseModelJson(response.text, {
          fluencyScore: 75,
          clarityNote: 'Great effort expressing your ideas!',
          strengths: ['Clear main idea'],
          improvedVersion: userResponse || 'Great speaking practice today.',
          grammarNotes: ['Keep practicing short, clear sentences daily.'],
          nextTip: 'Try reading the improved version aloud twice.',
        })
      );
    } catch (err) {
      handleApiError(res, err, 'Could not process the Daily Challenge right now.');
    }
  });

  // 11. Session Summary for Learning History
  router.post('/session/summary', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res)) return;
    try {
      const transcript = Array.isArray(req.body?.transcript) ? req.body.transcript : [];
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Daily Life';

      if (!transcript.length) {
        res.json({ summary: `Practiced ${topic} conversation at ${level}.` });
        return;
      }

      const condensed = transcript
        .slice(-20)
        .map((m: { role?: string; text?: string }) => `${m.role === 'ai' ? 'Tutor' : 'Learner'}: ${(m.text || '').slice(0, 400)}`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Summarize this English speaking practice session in 2 warm, encouraging sentences highlighting what the learner talked about and one skill they improved:\n\n${condensed}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({
        summary: (response.text ?? `Completed a ${topic} speaking session.`).trim().slice(0, 900),
      });
    } catch (err) {
      handleApiError(res, err, 'Could not generate session summary.');
    }
  });

  // Always return JSON for unknown /api/* routes (prevents HTML 404 parse crashes!)
  router.use((_req, res) => {
    res.status(404).json({
      error: 'API route not found.',
      code: 'ENDPOINT_NOT_FOUND',
    });
  });

  // Global JSON error handler for malformed JSON bodies or unexpected errors
  router.use(
    (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      console.error('[SpeakUp Express JSON Error]', err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status) || 400
          : 500;
      res.status(status).json({
        error: status === 400 ? 'Invalid request payload.' : 'Unexpected server error.',
        code: status === 400 ? 'INVALID_BODY' : 'INTERNAL_ERROR',
      });
    }
  );

  return router;
}
