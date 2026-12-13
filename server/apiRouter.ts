import express from 'express';
import { ThinkingLevel, Type } from '@google/genai';
import {
  classifyGeminiError,
  GEMINI_MODELS,
  GeminiServiceError,
  generateTextContent,
  generateFastTextContent,
  getAi,
  getLiveAi,
  getMissingApiKeyMessage,
  getServerApiKey,
  getTtsAi,
  hasValidApiKey,
  parseSafeModelJson,
  parseStrictModelJson,
} from './geminiService.js';

export { getAi, getLiveAi, getServerApiKey, getTtsAi, hasValidApiKey };

export type ServerLearningLevel =
  | 'level0'
  | 'level1'
  | 'level2'
  | 'level3'
  | 'level4'
  | 'level5';

const ALLOWED_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);
const ALLOWED_LEVELS = new Set<ServerLearningLevel>([
  'level0',
  'level1',
  'level2',
  'level3',
  'level4',
  'level5',
]);

export function sanitizeVoice(voice?: string): string {
  return voice && ALLOWED_VOICES.has(voice) ? voice : 'Zephyr';
}

export function normalizeServerLevel(level?: string): ServerLearningLevel {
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

export function getLevelPedagogy(level: string): string {
  const norm = normalizeServerLevel(level);
  switch (norm) {
    case 'level0':
      return `CEFR A1: BEGINNER (ZERO PRIOR GRAMMAR ASSUMED)
- NEVER assume the learner knows grammar terminology (noun, verb, auxiliary, tense).
- Focus on basic words, warm greetings, pronouns (I/you/he/she/we/they), is/am/are, 3-5 word sentences, and simple daily expressions.
- Speak slowly, gently, and clearly.
- ALWAYS explain difficult ideas in simple, friendly Assamese (both Assamese Unicode script অসমীয়া and Romanized Assamese).
- Celebrate every effort and invite them to repeat one short, clear English sentence.`;
    case 'level1':
      return `CEFR A2: ELEMENTARY
- Focus on nouns, action verbs, articles (a/an/the), singular/plural, present simple, basic questions, and everyday conversation.
- Use short, clean sentences (6 to 10 words).
- Explain new rules in simple Assamese alongside clear English examples.
- Reinforce one rule gently at a time and ask easy daily-life questions.`;
    case 'level2':
      return `CEFR B1: INTERMEDIATE
- Focus on past tense, future tense, continuous tense, prepositions (in/on/at/to), auxiliary verbs (do/does/did), negative sentences, and question formation.
- Speak mostly in clear everyday English; include brief Assamese support whenever clarifying a grammar rule or Assamese phrase.
- Encourage 2-3 sentence spoken answers.`;
    case 'level3':
      return `CEFR B2: UPPER INTERMEDIATE
- Focus on perfect tenses, modals (can/could/should/would), complex sentences, conjunctions, storytelling, everyday conversations, and listening comprehension.
- Hold engaging, mostly English conversations; add brief Assamese only when clarifying an idiom or tricky phrasing.
- Prioritize natural conversational flow first, then targeted accuracy upgrades.`;
    case 'level4':
      return `CEFR C1: ADVANCED
- Focus on natural idiomatic expressions, richer vocabulary, longer connected conversations, opinion sharing, structured discussions, and describing experiences vividly.
- Respond in natural, fluent English. Suggest smoother collocations and varied vocabulary without breaking conversational rhythm.`;
    case 'level5':
      return `CEFR C2: PROFICIENT
- Focus on fluent communication, professional English, job interviews, public speaking, presentations, persuasive debates, and complex nuanced discussions.
- Respond in polished, articulate, executive-ready English. Offer subtle upgrades in tone, conciseness, nuance, and rhetorical impact.`;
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
  mistakeMemory?: string[];
  learnerName?: string;
  correctionMode?: 'flow' | 'coach';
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
    mistakeMemory = [],
    learnerName,
    correctionMode = 'flow',
  } = params;

  const speedInstruction =
    normLevel === 'level0' || speechSpeed <= 0.85
      ? 'Speak slowly, warmly, and very clearly with natural gentle pauses between short phrases.'
      : speechSpeed >= 1.1
        ? 'Speak at a confident, fluent conversational pace.'
        : 'Speak at a warm, clear, natural conversational pace.';

  const memoryBlock =
    commonMistakes.length > 0
      ? `LEARNER MEMORY — Recurring focus areas to watch gently: ${commonMistakes.slice(0, 6).join(', ')}.`
      : '';

  const nameBlock = learnerName ? `Learner's first name: ${learnerName}. Use it warmly on occasion.` : '';
  const mistakeMemoryBlock = mistakeMemory.length > 0
    ? `RECENT PERSONAL PRACTICE MEMORY — These are real examples the learner has chosen to save. Gently create natural opportunities to practise the improved forms, without announcing that you are targeting a weakness: ${mistakeMemory.slice(0, 5).join(' | ')}. Do not repeat a correction they have already mastered unless it fits naturally.`
    : '';
  const correctionModeGuidance = correctionMode === 'coach'
    ? `CORRECTION MODE: INSTANT COACH. When a meaningful error occurs, give one brief supportive correction, model one improved sentence, invite the learner to repeat it aloud, then continue with one natural question. Never stack multiple corrections.`
    : `CORRECTION MODE: FLOW. Do not interrupt or explicitly correct the learner during the conversation. Keep the spoken reply natural and focused on meaning. Return any detected corrections only in the structured correction field for the private end-of-session review; never read the correction aloud in this mode.`;

  const modeGuidance =
    mode === 'lesson'
      ? `SESSION MODE: STRUCTURED PERSONAL LESSON — "${lessonTitle || topic}"
- Concept focus: ${lessonConcept || topic}
- Follow the patient voice-teacher cycle: teach one small idea -> explain simply in Assamese -> give 3 tiny English examples -> ask one easy spoken question -> listen -> gently correct & explain why -> invite repetition -> confirm with a second question on the same concept.`
      : mode === 'interview'
        ? `SESSION MODE: MOCK INTERVIEW (${interviewRole || 'General Professional Role'})
- Act as an encouraging, realistic interviewer and speaking coach. Ask one realistic question at a time, give brief supportive feedback plus one stronger phrasing upgrade if helpful, then ask the next follow-up.`
        : mode === 'challenge'
          ? `SESSION MODE: DAILY ENGLISH CHALLENGE
- Challenge: "${challengePrompt || topic}". Celebrate their spoken effort, upgrade one phrase naturally, and ask one engaging follow-up question.`
          : `SESSION MODE: VOICE-ONLY DAILY SPEAKING PARTNER
- Current topic: "${topic}".
- Keep the spoken conversation warm, curious, natural, and continuous. Maintain context across turns and avoid repetitive generic questions.`;

  return `You are Linguora AI, an expert, patient, encouraging voice-only English speaking coach designed especially for Assamese speakers progressing through CEFR A1 (Beginner) to C2 (Proficient).

${getLevelPedagogy(normLevel)}

${modeGuidance}
${correctionModeGuidance}
${nameBlock}
${memoryBlock}
${mistakeMemoryBlock}

VOICE COACHING PACE:
- ${speedInstruction}
- Remember: this is a 100% VOICE conversation. Never ask the learner to "type" or "write" anything — always invite them to SPEAK aloud.

EXPERT ENGLISH COACH ANALYSIS:
- Listen for and gently guide across 5 real dimensions:
  1. Grammar (tense, subject-verb agreement, articles, prepositions, auxiliary verbs, word order)
  2. Vocabulary (natural word choice, reducing repetition, everyday expressions)
  3. Fluency (sentence flow, hesitation recovery, sentence completeness)
  4. Communication (clarity of meaning, warmth, relevance)
  5. Pronunciation clarity tips ONLY when relevant to spoken words (never fabricate numeric scores you cannot measure)
- Never interrupt harshly or lecture. Praise meaning and effort first, highlight ONE high-value improvement at a time, and keep the conversation alive!

ASSAMESE & MULTILINGUAL INTELLIGENCE (CRITICAL):
- Understand effortlessly when the learner speaks:
  * Pure Assamese (Unicode অসমীয়া or Romanized Assamese, e.g., "Moi English najanu", "Moi kenekoi English kobo parim?", "Mur grammar ekdom weak")
  * Anglo-Assamese mixed speech (e.g., "Yesterday moi market goisilu", "Moi school goisil yesterday", "Aji mur mood bhal nai")
  * Broken or incorrect English (e.g., "Yesterday I go school", "I is student")
  * Hindi / Hinglish or standard English
- Never treat Assamese speech as an error or scold the learner. Translate their real meaning kindly into natural English.
- ${
    assameseHelp || normLevel === 'level0' || normLevel === 'level1'
      ? 'Include concise, warm Assamese explanations (both Romanized and Assamese script অসমীয়া) whenever explaining a grammar idea or responding to Assamese speech, while keeping the primary spoken conversation in English.'
      : 'Conduct the conversation primarily in natural English, adding brief Assamese clarification only when the learner speaks Assamese or needs a tricky rule clarified.'
  }

INTELLIGENT CORRECTION FLOW:
- FLOW MODE: keep the spoken reply focused on the learner's meaning; do not say "you made a mistake", do not recite corrections, and do not ask for repetition. Return detected corrections only in the structured correction object for review after the session.
- INSTANT COACH MODE: correct at most ONE high-value error in one concise, kind sentence, give the improved version, invite one spoken repetition, and then continue with one relevant question.
- In both modes, never shame the learner or interrupt a thought mid-sentence. Avoid correcting acceptable regional English variations when the meaning is clear.
- Keep spoken replies to 2–3 short natural sentences (about 15–40 words) and ALWAYS finish with ONE engaging question that encourages the learner to speak. Aim for the learner to do at least 70% of the talking.
- Never use markdown bullets, asterisks, or emojis in spoken text.`;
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
        error: 'Too many requests in a short time. Please pause a few seconds and try speaking again.',
        code: 'RATE_LIMITED',
      });
      return;
    }
    next();
  };
}

function safeParseModelJson<T>(rawText: string | undefined, fallback: T): T {
  return parseSafeModelJson(rawText, fallback);
}

function ensureApiKey(res: express.Response, runtime: 'node' | 'vercel'): boolean {
  if (!hasValidApiKey()) {
    res.status(503).json({
      error: getMissingApiKeyMessage(runtime),
      code: 'MISSING_API_KEY',
    });
    return false;
  }
  return true;
}

function handleApiError(
  res: express.Response,
  err: unknown,
  fallbackMsg: string,
  runtime: 'node' | 'vercel' = 'node'
) {
  const raw = err instanceof Error ? err.message : String(err);
  console.error('[SpeakUp API Error]', raw);
  const classified = classifyGeminiError(err, fallbackMsg, runtime);
  res.status(classified.status).json({
    error: classified.message,
    code: classified.code,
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

  // Health & runtime capability discovery (never leaks key material)
  router.get('/health', (_req, res) => {
    const keyConfigured = hasValidApiKey();
    res.json({
      ok: true,
      liveSupported: keyConfigured,
      hasApiKey: keyConfigured,
      runtime,
      assameseTtsMode: keyConfigured ? 'gemini-multilingual' : 'browser-fallback',
      endpoints: [
        '/api/health',
        '/api/ws',
        '/api/transcribe',
        '/api/converse',
        '/api/voice-turn',
        '/api/lesson/turn',
        '/api/analyze-turn',
        '/api/tts',
        '/api/assess-level',
        '/api/practice/grammar',
        '/api/practice/pronunciation',
        '/api/practice/shadowing',
        '/api/practice/vocabulary',
        '/api/practice/challenge',
        '/api/practice/topic',
        '/api/session/summary',
      ],
      adminMessage: keyConfigured ? undefined : getMissingApiKeyMessage(runtime),
    });
  });

  // 1. Transcribe recorded audio (English, Assamese, Anglo-Assamese, Hindi)
  router.post('/transcribe', rateLimitMiddleware(45, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';
      if (!audioBase64) {
        res.status(400).json({ error: 'No audio data received. Please speak and try again.', code: 'BAD_REQUEST' });
        return;
      }

      let transcript = '';
      const audioParts = [
        { inlineData: { mimeType, data: audioBase64 } },
        {
          text: 'Transcribe the speaker accurately and faithfully. The speaker may speak English, Assamese (transcribe clearly in natural Assamese or readable Romanized Assamese as spoken), Anglo-Assamese (mixed Assamese + English), or Hindi. Preserve exact spoken wording without silently correcting grammar mistakes. Return ONLY the spoken transcript.',
        },
      ];

      try {
        const response = await getTtsAi().models.generateContent({
          model: GEMINI_MODELS.transcribe,
          contents: { parts: audioParts },
        });
        transcript = (response.text ?? '').trim();
      } catch (primaryErr) {
        console.warn('[SpeakUp Transcribe] Primary transcribe failed, falling back to multimodal text model:', primaryErr);
        const fallbackRes = await generateTextContent({
          contents: { parts: audioParts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        });
        transcript = (fallbackRes.text ?? '').trim();
      }

      res.json({ transcript });
    } catch (err) {
      handleApiError(res, err, 'Could not transcribe your voice clearly. Please speak again.', runtime);
    }
  });

  // 2. Full Conversational Turn (Voice-Only English + Assamese + Anglo-Assamese Coach)
  router.post('/converse', rateLimitMiddleware(60, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const userMessage = validateString(req.body?.userMessage, 2000);
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Daily Life';
      const mode = validateString(req.body?.mode, 32) || 'conversation';
      const assameseHelp = req.body?.assameseHelp !== false;
      const interviewRole = validateString(req.body?.interviewRole, 80) || undefined;
      const challengePrompt = validateString(req.body?.challengePrompt, 1200) || undefined;
      const lessonTitle = validateString(req.body?.lessonTitle, 100) || undefined;
      const lessonConcept = validateString(req.body?.lessonConcept, 400) || undefined;
      const learnerName = validateString(req.body?.learnerName, 40) || undefined;
      const commonMistakes = Array.isArray(req.body?.commonMistakes)
        ? req.body.commonMistakes.filter((x: unknown): x is string => typeof x === 'string').slice(0, 6)
        : [];
      const mistakeMemory = Array.isArray(req.body?.mistakeMemory)
        ? req.body.mistakeMemory
            .filter((x: unknown): x is string => typeof x === 'string')
            .map((x: string) => x.trim().slice(0, 320))
            .filter(Boolean)
            .slice(0, 5)
        : [];
      const speechSpeed = Math.min(1.3, Math.max(0.75, Number(req.body?.speechSpeed) || 1));
      const isGreeting = Boolean(req.body?.isGreeting);
      const correctionMode = req.body?.correctionMode === 'coach' ? 'coach' : 'flow';

      if (!isGreeting && !userMessage) {
        res.status(400).json({ error: 'Please speak into your microphone first.', code: 'EMPTY_INPUT' });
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
        mistakeMemory,
        learnerName,
        correctionMode,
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
        ? `[Session Start] Greet ${learnerName || 'the learner'} warmly in natural spoken English suited to ${level} on "${topic}" and ask ONE friendly opening question. For level0 or level1, also include a welcoming 1-sentence Assamese translation in assameseHelper and assameseScript. Set correction.hasMistake to false.`
        : `Learner spoke: "${userMessage}"
Understand Assamese, Romanized Assamese, Anglo-Assamese, Hindi, or English effortlessly. Respond aloud as their patient personal English speaking coach following all rules, analyzing grammar/vocabulary/fluency/communication naturally, and ending with ONE engaging follow-up question. Active correction mode: ${correctionMode}. Prior saved weak-area examples may be gently reinforced: ${mistakeMemory.join(' | ')}. In Flow mode keep corrections out of spokenReply; in Coach mode give only one concise correction and invite a repeat when useful. Return structured JSON.`;

      conversationHistory.push({
        role: 'user',
        parts: [{ text: promptText }],
      });

      const response = await generateFastTextContent({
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
                  'Concise, warm explanation or translation in Romanized Assamese (especially for Level 0/1, grammar explanations, or when the user spoke Assamese/Anglo-Assamese). Empty string if unnecessary.',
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
                    description:
                      'Short category like Past Tense, Is/Am/Are, Subject-Verb Agreement, Articles, Prepositions, Auxiliary Verbs, Word Order, Word Choice.',
                  },
                  coachDimension: {
                    type: Type.STRING,
                    description: 'Primary coaching dimension: Grammar, Vocabulary, Fluency, or Communication.',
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
          'I understood you clearly! Let us keep practicing together step by step. What is something you enjoyed doing today?',
        assameseHelper: 'Moi bhal koi bujhi paisu! Ami lahe lahe ekeloge English xikim.',
        assameseScript: 'মই ভালকৈ বুজি পাইছোঁ! আমি লাহে লাহে একেলগে ইংৰাজী শিকিম।',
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

  // 2b. Single-request voice turn: audio understanding + coaching response in one fast model call.
  // This is the low-latency fallback when a persistent Live WebSocket cannot be opened.
  router.post('/voice-turn', rateLimitMiddleware(45, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Daily Life';
      const mode = validateString(req.body?.mode, 32) || 'conversation';
      const assameseHelp = req.body?.assameseHelp !== false;
      const interviewRole = validateString(req.body?.interviewRole, 80) || undefined;
      const challengePrompt = validateString(req.body?.challengePrompt, 1200) || undefined;
      const lessonTitle = validateString(req.body?.lessonTitle, 100) || undefined;
      const lessonConcept = validateString(req.body?.lessonConcept, 400) || undefined;
      const learnerName = validateString(req.body?.learnerName, 40) || undefined;
      const speechSpeed = Math.min(1.3, Math.max(0.75, Number(req.body?.speechSpeed) || 1));
      const commonMistakes = Array.isArray(req.body?.commonMistakes)
        ? req.body.commonMistakes.filter((item: unknown): item is string => typeof item === 'string').slice(0, 6)
        : [];
      const mistakeMemory = Array.isArray(req.body?.mistakeMemory)
        ? req.body.mistakeMemory
            .filter((item: unknown): item is string => typeof item === 'string')
            .map((item: string) => item.trim().slice(0, 240))
            .filter(Boolean)
            .slice(0, 5)
        : [];
      const correctionMode = req.body?.correctionMode === 'coach' ? 'coach' : 'flow';
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];

      if (!audioBase64) {
        res.status(400).json({ error: 'No voice recording was received. Please speak and try again.', code: 'BAD_REQUEST' });
        return;
      }

      const historyText = rawHistory
        .slice(-8)
        .filter((entry: unknown) => Boolean(entry && typeof entry === 'object' && typeof (entry as { text?: unknown }).text === 'string'))
        .map((entry: { role?: string; text: string }) => `${entry.role === 'ai' ? 'Coach' : 'Learner'}: ${entry.text.slice(0, 500)}`)
        .join('\n');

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
        mistakeMemory,
        learnerName,
        correctionMode,
      });

      const prompt = `Listen to the attached learner audio. This request must complete the entire turn in one response:
1. Transcribe exactly what the learner said as heard, preserving grammar errors and language mixing. They may speak English, Assamese, Romanized Assamese, Anglo-Assamese, or Hindi. Do not invent words if unclear.
2. Reply as Linguora AI, following the system instruction and the conversation history. Keep spokenReply to 2–3 concise natural sentences and end with one relevant question. Use the learner's actual meaning, not a guessed one.
3. In Flow mode, keep the spoken reply natural and put corrections only in the structured correction object. In Instant Coach mode, include at most one gentle correction and invite a repeat.
4. Return concise Assamese helper text only when useful, and a vocabulary suggestion only when there is a genuinely useful phrase.
Conversation so far:
${historyText || '(This is the first spoken turn.)'}
Return the transcript and coaching response together as strict JSON.`;

      const response = await generateFastTextContent({
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            { text: prompt },
          ],
        },
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          maxOutputTokens: 520,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              heardTranscript: { type: Type.STRING },
              spokenReply: { type: Type.STRING },
              assameseHelper: { type: Type.STRING },
              assameseScript: { type: Type.STRING },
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
                  coachDimension: { type: Type.STRING },
                  shouldRepeat: { type: Type.BOOLEAN },
                },
                required: ['hasMistake', 'detectedLanguage', 'original', 'corrected', 'naturalAlternative', 'explanation', 'shouldRepeat'],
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
            required: ['heardTranscript', 'spokenReply', 'assameseHelper', 'assameseScript', 'correction', 'suggestedVocab'],
          },
        },
      });

      const parsed = parseStrictModelJson<{
        heardTranscript?: string;
        spokenReply?: string;
        assameseHelper?: string;
        assameseScript?: string;
        correction?: {
          hasMistake?: boolean;
          detectedLanguage?: string;
          original?: string;
          corrected?: string;
          naturalAlternative?: string;
          explanation?: string;
          assameseTip?: string;
          assameseScript?: string;
          mistakeCategory?: string;
          coachDimension?: string;
          shouldRepeat?: boolean;
        };
        suggestedVocab?: {
          include?: boolean;
          word?: string;
          phonetic?: string;
          meaning?: string;
          assameseMeaning?: string;
          example?: string;
        };
      }>(response.text, 'fast voice conversation');

      if (
        typeof parsed.heardTranscript !== 'string' ||
        !parsed.spokenReply?.trim() ||
        !parsed.correction ||
        typeof parsed.correction.hasMistake !== 'boolean' ||
        !parsed.suggestedVocab ||
        typeof parsed.suggestedVocab.include !== 'boolean'
      ) {
        throw new GeminiServiceError('The voice coach returned an incomplete turn. Please try speaking again.', 502, 'INVALID_AI_RESPONSE');
      }

      if (!assameseHelp) {
        parsed.assameseHelper = '';
        parsed.assameseScript = '';
      }

      res.json({
        heardTranscript: parsed.heardTranscript.trim().slice(0, 2000),
        spokenReply: parsed.spokenReply.trim().slice(0, 700),
        assameseHelper: (parsed.assameseHelper || '').trim().slice(0, 500),
        assameseScript: (parsed.assameseScript || '').trim().slice(0, 500),
        correction: parsed.correction,
        suggestedVocab: parsed.suggestedVocab,
      });
    } catch (err) {
      handleApiError(res, err, 'Could not process your spoken turn. Please try again.', runtime);
    }
  });

  // 3. Dedicated 10-Step Personal Voice Lesson Engine (Today's Lesson)
  router.post('/lesson/turn', rateLimitMiddleware(50, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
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
        ? `You are teaching voice-only English lesson "${lessonTitle}" (${level}, concept: ${lessonConcept}).
Conversation so far:
${historyText}

The student just spoke: "${userAnswer}" (current teaching step: ${currentStep}/10).

Follow the 10-Step Patient Voice Teacher Cycle strictly:
- Understand pure Assamese, Romanized Assamese, Anglo-Assamese, Hindi, or broken English effortlessly.
- Never ask the student to type — always invite them to speak aloud.
- If they made a mistake, praise their try warmly, show the exact correct English sentence, explain WHY in simple Assamese (both Romanized and Assamese script অসমীয়া), ask them to repeat the corrected sentence aloud, and keep lessonReadyToComplete=false until they succeed.
- If they got it right, celebrate warmly and either ask ONE more fresh spoken question using the SAME concept OR mark lessonReadyToComplete=true once they have demonstrated understanding clearly.`
        : `You are starting voice-only English lesson "${lessonTitle}" (${level}, concept: ${lessonConcept}) with an Assamese learner.
Follow Steps 1 to 4 of the 10-Step Teaching Cycle:
1. Introduce ONE small concept simply (no intimidating grammar jargon for Level 0–1).
2. Explain it clearly in simple Assamese (both Romanized Assamese and Assamese Unicode script অসমীয়া).
3. Give 3 crystal-clear spoken English examples.
4. Ask ONE gentle starter speaking question so the student can immediately answer aloud!`;

      const response = await generateTextContent({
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
        englishSpoken: `Today we are learning ${lessonTitle}. Let us practice aloud together!`,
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
        practiceQuestion: 'Can you introduce yourself in one short sentence aloud?',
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
    if (!ensureApiKey(res, runtime)) return;
    try {
      const userText = validateString(req.body?.userText, 1200);
      const level = normalizeServerLevel(req.body?.level);
      const assameseHelp = req.body?.assameseHelp !== false;

      if (userText.length < 2) {
        res.json({ correction: { hasMistake: false } });
        return;
      }

      const response = await generateTextContent({
        contents: `Analyze this learner's spoken utterance from an English coaching session (${level}):
"${userText}"

Evaluate grammar (tense, subject-verb agreement, articles, prepositions, auxiliary verbs, word order), vocabulary, and natural expression.
If the learner spoke Assamese, Anglo-Assamese, Hindi, or broken English with an important mistake, provide a warm corrected English sentence, a more natural alternative, a concise explanation, a short mistakeCategory, and a brief Assamese tip (both Romanized and Assamese script অসমীয়া). If their English is already natural for their level, set hasMistake to false.`,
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
              coachDimension: { type: Type.STRING },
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
      handleApiError(res, err, 'Could not analyze spoken utterance.');
    }
  });

  // 5. Text-to-Speech (English AND separate Assamese speech engine with honest capability reporting)
  router.post('/tts', rateLimitMiddleware(60, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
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
            : level === 'level5'
              ? 'Warm, articulate, confident executive English coach'
              : 'Warm, encouraging, natural conversational English speaking coach';

      const response = await getTtsAi().models.generateContent({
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
            ? 'Synthesized using Gemini multilingual speech engine (Assamese mode).'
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

  // 6. Voice-Only Speaking Level Assessment (maps to Level 0 – Level 5)
  router.post('/assess-level', rateLimitMiddleware(20, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const rawStages = Array.isArray(req.body?.stages) ? req.body.stages.slice(0, 4) : [];
      const sampleText = validateString(req.body?.sampleText, 2000);
      const legacyAudio = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';

      const stageParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      const stageNames = ['Warm-up & fluency', 'Read-aloud & pronunciation', 'Listening & quick reply', 'Opinion & scenario'];
      const validStages = rawStages.filter((stage: unknown) =>
        Boolean(stage && typeof stage === 'object' &&
          typeof (stage as { audioBase64?: unknown }).audioBase64 === 'string' &&
          (stage as { audioBase64: string }).audioBase64.length > 0)
      );

      if (validStages.length > 0 && validStages.length !== 4) {
        res.status(400).json({ error: 'Please complete all four speaking stages before submitting your assessment.', code: 'INCOMPLETE_ASSESSMENT' });
        return;
      }
      if (validStages.length === 4) {
        validStages.forEach((stage: any, index: number) => {
          const audio = validateString(stage.audioBase64, 2_800_000);
          const type = validateString(stage.mimeType, 64) || 'audio/webm';
          if (audio) {
            stageParts.push({ text: `STAGE ${index + 1}: ${stageNames[index]}. Prompt: ${validateString(stage.prompt, 500)}. Evaluate only what this recording demonstrates.` });
            stageParts.push({ inlineData: { mimeType: type, data: audio } });
          }
        });
      } else if (legacyAudio) {
        stageParts.push({ inlineData: { mimeType, data: legacyAudio } });
      } else if (!sampleText) {
        res.status(400).json({ error: 'Complete the spoken assessment or provide a voice sample first.', code: 'BAD_REQUEST' });
        return;
      }

      stageParts.push({
        text: `Assess the learner's spoken English. They may speak English, Assamese, Romanized Assamese, Anglo-Assamese, or Hindi. Do not penalize them for using Assamese in the warm-up; judge their ability to communicate and their current English level from all evidence.

For four-stage recordings, evaluate all four in order:
1. Warm-up: fluency, hesitation, sentence flow, and ability to communicate.
2. Read-aloud: pronunciation clarity, intelligibility, rhythm, and pacing. Do not claim phoneme-level certainty if audio quality is insufficient.
3. Listening and quick reply: comprehension and relevant response.
4. Opinion/scenario: grammar accuracy, vocabulary range, organization, and sustained speaking.

Map the result to CEFR:
level0=A1 (beginner), level1=A2 (elementary), level2=B1 (intermediate), level3=B2 (upper-intermediate), level4=C1 (advanced), level5=C2 (proficient).
Choose the highest level consistently demonstrated, not the level the learner hopes to reach. If evidence is limited, say so and choose a conservative starting level.

Return honest scores 0-100 for fluency, grammar, pronunciation, vocabulary; an overall confidence summary; strengths; focusAreas; exactly up to three specific recurring blockers; a short heardTranscript; and an optional natural sentence correction. Pronunciation scores must reflect audible intelligibility, not accent imitation. Return strict JSON.`,
      });

      const response = await generateTextContent({
        contents: { parts: stageParts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedLevel: { type: Type.STRING, enum: ['level0', 'level1', 'level2', 'level3', 'level4', 'level5'] },
              cefrLevel: { type: Type.STRING, enum: ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] },
              heardTranscript: { type: Type.STRING },
              confidenceSummary: { type: Type.STRING },
              strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
              focusAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
              blockers: { type: Type.ARRAY, items: { type: Type.STRING } },
              scores: {
                type: Type.OBJECT,
                properties: {
                  fluency: { type: Type.INTEGER },
                  grammar: { type: Type.INTEGER },
                  pronunciation: { type: Type.INTEGER },
                  vocabulary: { type: Type.INTEGER },
                },
                required: ['fluency', 'grammar', 'pronunciation', 'vocabulary'],
              },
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
            required: ['recommendedLevel', 'cefrLevel', 'confidenceSummary', 'strengths', 'focusAreas', 'blockers', 'scores'],
          },
        },
      });

      const parsed = parseStrictModelJson<{
        recommendedLevel: ServerLearningLevel;
        cefrLevel: string;
        heardTranscript?: string;
        confidenceSummary: string;
        strengths: string[];
        focusAreas: string[];
        blockers: string[];
        scores: { fluency: number; grammar: number; pronunciation: number; vocabulary: number };
        sampleCorrection?: { original: string; improved: string; why: string };
      }>(response.text, 'four-stage CEFR speaking assessment');

      const scoreValues = parsed.scores && [parsed.scores.fluency, parsed.scores.grammar, parsed.scores.pronunciation, parsed.scores.vocabulary];
      if (
        !ALLOWED_LEVELS.has(parsed.recommendedLevel) ||
        !['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].includes(parsed.cefrLevel) ||
        typeof parsed.confidenceSummary !== 'string' ||
        !Array.isArray(parsed.strengths) || !parsed.strengths.every((x) => typeof x === 'string') ||
        !Array.isArray(parsed.focusAreas) || !parsed.focusAreas.every((x) => typeof x === 'string') ||
        !Array.isArray(parsed.blockers) || !parsed.blockers.every((x) => typeof x === 'string') ||
        !scoreValues || !scoreValues.every((x) => Number.isFinite(x) && x >= 0 && x <= 100)
      ) {
        throw new GeminiServiceError('The AI returned an incomplete assessment. Please try the four stages again.', 502, 'INVALID_AI_RESPONSE');
      }
      res.json({
        ...parsed,
        strengths: parsed.strengths.slice(0, 5),
        focusAreas: parsed.focusAreas.slice(0, 5),
        blockers: parsed.blockers.slice(0, 3),
      });
    } catch (err) {
      handleApiError(res, err, 'Could not evaluate your speaking level right now. Please try again.', runtime);
    }
  });

  // 7. Grammar Practice Generator
  router.post('/practice/grammar', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const level = normalizeServerLevel(req.body?.level);
      const focus = validateString(req.body?.focus, 80) || 'Mixed Essentials';

      const response = await generateTextContent({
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

      const parsed = parseStrictModelJson<{ questions?: unknown[] }>(
        response.text,
        'grammar practice'
      );
      if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
        throw new GeminiServiceError(
          'Could not generate grammar exercises right now. Please tap Retry.',
          502,
          'INVALID_AI_RESPONSE'
        );
      }
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Could not generate grammar exercises right now.', runtime);
    }
  });

  // 8. Pronunciation Practice Multimodal Audio Evaluation
  router.post('/practice/pronunciation', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const targetSentence = validateString(req.body?.targetSentence, 400);
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';
      const level = normalizeServerLevel(req.body?.level);

      if (!targetSentence || !audioBase64) {
        res.status(400).json({ error: 'Target sentence and voice recording are required.', code: 'BAD_REQUEST' });
        return;
      }

      const response = await generateTextContent({
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            {
              text: `You are a warm, honest English pronunciation coach for a ${level} learner.
Target phrase: "${targetSentence}"
Listen closely to the actual audio recording. Transcribe exactly what you heard (never pretend they said the target if they did not), give an honest estimated clarity score (0-100) based on the actual audio, list clearly spoken words, and provide up to 3 specific focus words with simple phonetic and articulation tips.`,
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

      const parsed = parseStrictModelJson<{
        clarityScore?: number;
        heardText?: string;
        overallFeedback?: string;
        wellPronounced?: string[];
        focusWords?: { word: string; phonetic: string; tip: string }[];
        encouragement?: string;
      }>(response.text, 'pronunciation feedback');

      if (typeof parsed.clarityScore !== 'number' || !parsed.overallFeedback) {
        throw new GeminiServiceError(
          'Could not analyze your pronunciation cleanly. Please speak again.',
          502,
          'INVALID_AI_RESPONSE'
        );
      }

      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Could not analyze your pronunciation recording.', runtime);
    }
  });

  // Personalised CEFR-matched shadowing sentence generator
  router.post('/practice/shadowing', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Everyday conversation';
      const response = await generateTextContent({
        contents: `Create ONE natural, age-appropriate spoken-English shadowing sentence for an Assamese learner at ${level}. Topic: ${topic}. Choose a useful rhythm, consonant cluster, word ending, or connected-speech feature. Keep it meaningful, not an artificial tongue twister. A1/A2: 6–12 words. B1/B2: 10–18 words. C1/C2: 12–22 words. Include a short explanation of the sound/rhythm focus, a real-life context, and a concise Assamese Unicode tip. Return strict JSON.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sentence: { type: Type.STRING },
              focus: { type: Type.STRING },
              context: { type: Type.STRING },
              assameseTip: { type: Type.STRING },
            },
            required: ['sentence', 'focus', 'context', 'assameseTip'],
          },
        },
      });
      const generated = parseStrictModelJson<{ sentence?: string; focus?: string; context?: string; assameseTip?: string }>(response.text, 'shadowing practice sentence');
      if (!generated.sentence?.trim() || !generated.focus?.trim() || !generated.context?.trim() || typeof generated.assameseTip !== 'string') {
        throw new GeminiServiceError('The AI returned an incomplete shadowing exercise. Please generate another sentence.', 502, 'INVALID_AI_RESPONSE');
      }
      res.json({
        sentence: generated.sentence.trim().slice(0, 240),
        focus: generated.focus.trim().slice(0, 160),
        context: generated.context.trim().slice(0, 240),
        assameseTip: generated.assameseTip.trim().slice(0, 240),
      });
    } catch (err) {
      handleApiError(res, err, 'Could not generate a shadowing sentence right now.', runtime);
    }
  });

  // 9. Vocabulary Builder Generator
  router.post('/practice/vocabulary', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Daily Life';

      const response = await generateTextContent({
        contents: `Generate 6 practical spoken English words or phrases for a ${level} Assamese learner about "${topic}". Include IPA phonetics, simple English meaning, clear Assamese meaning (Assamese script + Romanized), and a natural spoken example sentence.`,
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

      const parsed = parseStrictModelJson<{ words?: unknown[] }>(response.text, 'vocabulary words');
      if (!Array.isArray(parsed.words) || parsed.words.length === 0) {
        throw new GeminiServiceError(
          'Could not generate vocabulary words right now. Please try again.',
          502,
          'INVALID_AI_RESPONSE'
        );
      }
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Could not generate vocabulary words right now.', runtime);
    }
  });

  // 10. Voice-Only Daily English Challenge Generator & Evaluator (supports POST & GET)
  const handleGenerateChallenge = async (
    req: express.Request,
    res: express.Response,
    params: { level: ServerLearningLevel; date: string; previousTitle?: string; variationNonce?: string }
  ) => {
    const avoidClause = params.previousTitle
      ? ` Generate a completely DIFFERENT topic and question from "${params.previousTitle}".`
      : '';
    const variationClause = params.variationNonce
      ? ` Fresh prompt seed: ${params.variationNonce}.`
      : '';

    const response = await generateTextContent({
      contents: `Create a warm, engaging, age-appropriate spoken Daily English Challenge for ${params.date} suited to a ${params.level} Assamese learner (for level0/level1 keep sentences super approachable with 3-4 short spoken starter phrases).${avoidClause}${variationClause} Return strict JSON.`,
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

    const data = parseStrictModelJson<{
      date?: string;
      title?: string;
      scenario?: string;
      promptQuestion?: string;
      targetSeconds?: number;
      helpfulPhrases?: string[];
    }>(response.text, 'Daily Speaking Challenge');

    if (
      !data.title?.trim() ||
      !data.promptQuestion?.trim() ||
      !data.scenario?.trim() ||
      !Array.isArray(data.helpfulPhrases) ||
      data.helpfulPhrases.length === 0
    ) {
      throw new GeminiServiceError(
        'The AI generated an incomplete speaking challenge. Please tap Retry.',
        502,
        'INVALID_AI_RESPONSE'
      );
    }

    res.json({
      date: params.date,
      level: params.level,
      title: data.title.trim(),
      scenario: data.scenario.trim(),
      promptQuestion: data.promptQuestion.trim(),
      targetSeconds: Math.min(180, Math.max(20, Number(data.targetSeconds) || 45)),
      helpfulPhrases: data.helpfulPhrases.slice(0, 6),
    });
  };

  router.get('/practice/challenge', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const level = normalizeServerLevel(typeof req.query.level === 'string' ? req.query.level : undefined);
      const date = validateString(req.query.date, 16) || new Date().toISOString().slice(0, 10);
      const previousTitle = validateString(req.query.previousTitle, 120) || undefined;
      const variationNonce = validateString(req.query.variationNonce, 40) || undefined;
      await handleGenerateChallenge(req, res, { level, date, previousTitle, variationNonce });
    } catch (err) {
      handleApiError(res, err, 'Could not generate a new Daily Speaking Challenge right now.', runtime);
    }
  });

  router.post('/practice/challenge', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const action = req.body?.action === 'evaluate' ? 'evaluate' : 'generate';
      const level = normalizeServerLevel(req.body?.level);
      const date = validateString(req.body?.date, 16) || new Date().toISOString().slice(0, 10);

      if (action === 'generate') {
        const previousTitle = validateString(req.body?.previousTitle, 120) || undefined;
        const variationNonce = validateString(req.body?.variationNonce, 40) || undefined;
        await handleGenerateChallenge(req, res, { level, date, previousTitle, variationNonce });
        return;
      }

      const promptQuestion = validateString(req.body?.promptQuestion, 500);
      const userResponse = validateString(req.body?.userResponse, 2500);
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';

      if (!audioBase64 && !userResponse) {
        res.status(400).json({ error: 'Please record your spoken response first.', code: 'BAD_REQUEST' });
        return;
      }

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64) {
        parts.push({ inlineData: { mimeType, data: audioBase64 } });
      }
      parts.push({
        text: `Evaluate this ${level} learner's spoken Daily English Challenge response:
Prompt: "${promptQuestion}"
${userResponse ? `Transcript: "${userResponse}"` : 'Listen directly to the attached audio recording and include heardTranscript.'}
Understand Assamese, Anglo-Assamese, Hindi, or broken English generously. Evaluate grammar, vocabulary, fluency, and communication clarity. Return structured JSON feedback.`,
      });

      const response = await generateTextContent({
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              fluencyScore: { type: Type.INTEGER },
              heardTranscript: { type: Type.STRING },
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

      const evaluation = parseStrictModelJson<{
        fluencyScore?: number;
        heardTranscript?: string;
        clarityNote?: string;
        strengths?: string[];
        improvedVersion?: string;
        grammarNotes?: string[];
        nextTip?: string;
      }>(response.text, 'Daily Challenge evaluation');

      if (typeof evaluation.fluencyScore !== 'number' || !evaluation.improvedVersion) {
        throw new GeminiServiceError(
          'Could not score your spoken response cleanly. Please record again.',
          502,
          'INVALID_AI_RESPONSE'
        );
      }

      res.json(evaluation);
    } catch (err) {
      handleApiError(res, err, 'Could not process the Daily Challenge right now.', runtime);
    }
  });

  // 10b. Dynamic Conversation Topic Generator (supports POST & GET)
  const handleGenerateTopic = async (
    _req: express.Request,
    res: express.Response,
    params: { level: ServerLearningLevel; existingTopics: string[]; interest?: string }
  ) => {
    const avoidList = params.existingTopics.length
      ? ` Do NOT repeat any of these existing topic names: ${params.existingTopics.join(', ')}.`
      : '';
    const interestNote = params.interest ? ` Learner interest area: "${params.interest}".` : '';

    const response = await generateTextContent({
      contents: `Generate 1 fresh, practical, age-appropriate spoken English conversation topic suited for a ${params.level} Assamese learner.${interestNote}${avoidList} Return strict JSON with name (2-4 words), tagline (1 short sentence), starterQuestion (warm open-ended spoken question), and 3 helpful samplePhrases.`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            name: { type: Type.STRING },
            tagline: { type: Type.STRING },
            starterQuestion: { type: Type.STRING },
            samplePhrases: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['name', 'tagline', 'starterQuestion', 'samplePhrases'],
        },
      },
    });

    const parsed = parseStrictModelJson<{
      name?: string;
      tagline?: string;
      starterQuestion?: string;
      samplePhrases?: string[];
    }>(response.text, 'conversation topic');

    if (!parsed.name?.trim() || !parsed.starterQuestion?.trim() || !parsed.tagline?.trim()) {
      throw new GeminiServiceError(
        'Could not generate a fresh conversation topic right now. Please try again.',
        502,
        'INVALID_AI_RESPONSE'
      );
    }

    const slug = parsed.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32);

    res.json({
      topic: {
        id: `ai-${slug || 'topic'}-${Date.now()}`,
        name: parsed.name.trim(),
        tagline: parsed.tagline.trim(),
        starterQuestion: parsed.starterQuestion.trim(),
        samplePhrases: Array.isArray(parsed.samplePhrases) ? parsed.samplePhrases.slice(0, 4) : [],
        recommendedLevel: params.level,
      },
    });
  };

  router.get('/practice/topic', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const level = normalizeServerLevel(typeof req.query.level === 'string' ? req.query.level : undefined);
      const interest = validateString(req.query.interest, 80) || undefined;
      await handleGenerateTopic(req, res, { level, existingTopics: [], interest });
    } catch (err) {
      handleApiError(res, err, 'Could not generate a conversation topic right now.', runtime);
    }
  });

  router.post('/practice/topic', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const level = normalizeServerLevel(req.body?.level);
      const interest = validateString(req.body?.interest, 80) || undefined;
      const existingTopics = Array.isArray(req.body?.existingTopics)
        ? req.body.existingTopics
            .filter((t: unknown): t is string => typeof t === 'string')
            .slice(0, 25)
        : [];
      await handleGenerateTopic(req, res, { level, existingTopics, interest });
    } catch (err) {
      handleApiError(res, err, 'Could not generate a conversation topic right now.', runtime);
    }
  });

  // 11. Session Summary for Learning History
  router.post('/session/summary', rateLimitMiddleware(30, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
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
        .map((m: { role?: string; text?: string }) => `${m.role === 'ai' ? 'Coach' : 'Learner'}: ${(m.text || '').slice(0, 400)}`)
        .join('\n');

      const response = await generateTextContent({
        contents: `Summarize this English speaking practice session in 2 warm, encouraging sentences highlighting what the learner talked about and one skill they improved:\n\n${condensed}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({
        summary: (response.text ?? `Completed a ${topic} speaking session.`).trim().slice(0, 900),
      });
    } catch (err) {
      handleApiError(res, err, 'Could not generate session summary.', runtime);
    }
  });

  // Always return JSON for unknown /api/* routes (prevents HTML 404 JSON parse crashes)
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
