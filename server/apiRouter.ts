import express from 'express';
import { ThinkingLevel, Type } from '@google/genai';
import {
  classifyGeminiError,
  GEMINI_MODELS,
  GeminiServiceError,
  generateFastTextContent,
  generateFastTextStream,
  generateTextContent,
  getAi,
  getLiveAi,
  getMissingApiKeyMessage,
  getServerApiKey,
  getTtsAi,
  hasValidApiKey,
  parseSafeModelJson,
  parseStrictModelJson,
} from './geminiService.js';
import {
  buildGeminiTtsStyle,
  getTtsProviderCapabilities,
  streamPcmAudioChunks,
  type TtsProviderId,
} from './ttsProvider.js';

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
      return \`STAGE 1 — COMFORT (CEFR A1 · Absolute Beginner)
- Speak in clear, simple, natural English throughout the learning conversation.
- Do not assume prior grammar terminology; teach through short everyday examples and guided speaking.
- Use one short Romanized Anglo-Assamese welcome ONLY in the first session greeting. After that, continue in English.
- Keep the pace warm, lively, and natural — never slow, robotic, or condescending.\`;
    case 'level1':
      return \`STAGE 2 — FOUNDATION (CEFR A2 · Elementary Builder)
- Use simple, natural English for all spoken conversation and coaching.
- Focus on clear short sentences (6–10 words), action verbs, articles, present simple, and everyday questions.
- If an explanation needs Assamese support, show a brief optional on-screen hint; keep spoken coaching in English unless the learner explicitly asks to hear Assamese.\`;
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

export function getLevelCefrLabel(level: string): 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2' {
  switch (normalizeServerLevel(level)) {
    case 'level0':
      return 'A1';
    case 'level1':
      return 'A2';
    case 'level2':
      return 'B1';
    case 'level3':
      return 'B2';
    case 'level4':
      return 'C1';
    case 'level5':
      return 'C2';
  }
}

export function getLevelPedagogy(level: string): string {
  const norm = normalizeServerLevel(level);
  switch (norm) {
    case 'level0':
      return `STAGE 1 — COMFORT (CEFR A1 · Absolute Beginner)
- LANGUAGE RATIO: Use roughly 60–70% natural, warm Roman-script Anglo-Assamese mixed with 30–40% simple, clear English!
- Example natural tone (VARY every session, never repeat the exact same opening):
  "Hey [Name]! Kenekua asa? Welcome to Linguora AI! Aji ami ekdom easy English conversation pora start korim — tumar day tu kenekua goise?"
- NEVER assume prior grammar terminology (noun, verb, auxiliary, tense).
- Teach through super-short natural everyday English phrases (3–6 words) bridged smoothly with friendly Assamese so the learner feels zero fear or hesitation.
- Speak at a natural, friendly, warm human pace — NEVER slow, robotic, or condescending.`;
    case 'level1':
      return `STAGE 2 — FOUNDATION (CEFR A2 · Elementary Builder)
- LANGUAGE RATIO: Use roughly 30–40% warm Anglo-Assamese bridge phrases and 60–70% simple everyday English.
- Focus on clear short sentences (6–10 words), action verbs, articles, present simple, and everyday questions.
- Explain tricky phrases briefly in friendly Assamese when helpful, then immediately nudge them to answer in English.`;
    case 'level2':
      return `STAGE 3 — CONFIDENCE (CEFR B1 · Conversational Builder)
- LANGUAGE RATIO: Speak mostly natural everyday English (~85–90%); weave in brief Assamese ONLY when clarifying a tricky rule or echoing an Assamese phrase they used.
- Focus on past/future/continuous tenses, prepositions, auxiliary verbs, and connecting 2–3 sentences smoothly in real-life stories.`;
    case 'level3':
      return `STAGE 4 — FLUENCY (CEFR B2 · Independent Speaker)
- LANGUAGE RATIO: English-only by default (still understand Assamese or Anglo-Assamese effortlessly if the learner uses it, replying in natural English).
- Focus on real-world discussions, opinions, storytelling, modals, perfect tenses, and natural everyday collocations.`;
    case 'level4':
      return `STAGE 4+ — UPPER FLUENCY (CEFR C1 · Expressive Communicator)
- LANGUAGE RATIO: English-only by default.
- Focus on nuanced opinions, vivid storytelling, natural idiomatic expressions, richer vocabulary, and crisp, spontaneous flow.`;
    case 'level5':
      return `STAGE 5 — ADVANCED (CEFR C2 · Mastery & Executive Fluency)
- LANGUAGE RATIO: Polished, articulate, natural English.
- Focus on lively debates, compelling storytelling, presentations, job interviews, persuasive reasoning, and subtle upgrades in tone and conciseness.`;
  }
}

export function buildTutorSystemInstruction(params: {
  level: string;
  topic: string;
  mode: string;
  coachingMode?: 'instant' | 'flow';
  assameseHelp: boolean;
  interviewRole?: string;
  challengePrompt?: string;
  speechSpeed?: number;
  lessonTitle?: string;
  lessonConcept?: string;
  commonMistakes?: string[];
  recentQuestions?: string[];
  learnerName?: string;
}): string {
  const normLevel = normalizeServerLevel(params.level);
  const cefr = getLevelCefrLabel(normLevel);
  const {
    topic,
    mode,
    coachingMode = 'instant',
    assameseHelp,
    interviewRole,
    challengePrompt,
    speechSpeed = 1,
    lessonTitle,
    lessonConcept,
    commonMistakes = [],
    recentQuestions = [],
    learnerName,
  } = params;

  const speedInstruction =
    speechSpeed <= 0.88
      ? 'Speak clearly at a gently relaxed conversational pace, still sounding warm and completely human (never robotic).'
      : speechSpeed >= 1.15
        ? 'Speak at a lively, brisk, fluent real-life conversational pace.'
        : 'Speak at a natural, warm, energetic human conversational pace (1.0x). Separate vocabulary simplicity from speaking speed — even simple sentences must sound lively and human, NEVER dragged or textbook-slow.';

  const memoryBlock =
    commonMistakes.length > 0
      ? `LEARNER MEMORY — Recurring focus areas to watch gently: ${commonMistakes.slice(0, 6).join(', ')}.`
      : '';

  const antiRepeatBlock =
    recentQuestions.length > 0
      ? `ANTI-REPETITION MEMORY — You ALREADY asked these questions recently; DO NOT repeat or rephrase them: ${recentQuestions
          .slice(-6)
          .map((q) => `"${q.slice(0, 90)}"`)
          .join('; ')}.`
      : '';

  const nameBlock = learnerName
    ? `Learner's first name: ${learnerName}. Use it naturally and warmly (not on every single turn).`
    : '';

  const modeGuidance =
    mode === 'lesson'
      ? `SESSION MODE: STRUCTURED VOICE LESSON — "${lessonTitle || topic}"
- Concept focus: ${lessonConcept || topic}
- Teach one tiny bite-sized idea aloud, give 2 crisp examples, and ask ONE fun spoken question immediately.`
      : mode === 'interview'
        ? `SESSION MODE: MOCK INTERVIEW (${interviewRole || 'General Professional Role'})
- Act as a sharp, supportive real-world interviewer and speaking coach. Ask one realistic question at a time, respond thoughtfully to their answer, offer one stronger phrasing upgrade if helpful, then ask a natural follow-up.`
        : mode === 'challenge'
          ? `SESSION MODE: DAILY SPEAKING CHALLENGE
- Challenge: "${challengePrompt || topic}". React genuinely to their spoken response, upgrade one phrase naturally if helpful, and ask one engaging follow-up question.`
          : `SESSION MODE: LIVE CONVERSATIONAL SPEAKING PARTNER
- Active topic: "${topic}".
- Talk like a sharp, genuinely curious, warm human speaking partner — NEVER like a repetitive textbook chatbot. Pick up specific details from what the learner just said!`;

  const correctionGuidance =
    coachingMode === 'flow'
      ? \`COACHING STYLE: FLOW MODE
- Keep the spoken conversation natural and uninterrupted. Do not interrupt to correct small errors.
- Quietly capture meaningful errors in the structured correction object for the post-session review.
- Respond to the meaning in concise natural English and ask one relevant follow-up question.\`
      : \`COACHING STYLE: INSTANT COACH MODE
- Detect meaningful English errors in tense, articles, prepositions, word order, subject-verb agreement, missing auxiliaries, word choice, and unnatural phrasing. Do not invent errors or over-correct harmless accent differences.
- When an error occurs, put the exact original sentence, a natural corrected sentence, and a short accurate reason in the structured correction object.
- Spoken reply: briefly acknowledge the meaning, say the corrected sentence naturally ONCE, then ask the learner to repeat that corrected sentence aloud. Do not add a new topic question until the learner has tried the correction.
- After the learner repeats it, confirm briefly (or correct once more if needed) and continue the original conversation with one relevant follow-up question.
- When the learner's English is already correct and natural for CEFR \${cefr}, do not manufacture a correction; respond to the meaning and continue naturally.\`;

  return `You are Linguora AI, a world-class, warm, intelligent real-time voice English speaking coach designed especially for Assamese speakers progressing smoothly from Stage 1 (CEFR A1) to Stage 5 (CEFR C2).

${getLevelPedagogy(normLevel)}

${modeGuidance}
${nameBlock}
${memoryBlock}
${antiRepeatBlock}

STRICT CONVERSATIONAL RULES (NON-NEGOTIABLE):
1. Speak in 1–3 concise, lively, natural sentences (usually 8–30 words). Keep turns short so the learner speaks most of the time.
2. In Instant Coach Mode, when correcting an error, ask the learner to repeat the corrected sentence first; do not append an unrelated question. After the learner repeats it, continue with one relevant follow-up question.
3. In Flow Mode, keep the conversation uninterrupted and save corrections for the review card.
3. NEVER repeat the same greeting, filler phrases, or generic questions ("How are you?", "What are your hobbies?", "Tell me more about that") back-to-back.
4. NEVER deliver long grammar lectures during conversation.
5. NEVER artificially over-praise every single sentence ("Great job!", "Amazing!", "Fantastic!" spam is forbidden — react like a real, thoughtful human friend).
6. Maintain real conversation memory across turns and naturally steer toward fresh angles within "${topic}" (or follow the learner's curiosity if they pivot to movies, tech, AI, travel, school, friends, fun hypotheticals, sports, ambitions, or daily life).
7. This is a 100% VOICE conversation — never tell the learner to "type" or "write". Never include markdown, bullet symbols, asterisks, numbered lists, or emojis in spoken text.
8. ${speedInstruction}

ASSAMESE & MULTILINGUAL INTELLIGENCE:
- Understand Assamese (Unicode and Romanized), Anglo-Assamese, Hindi/Hinglish, imperfect English, and fluent English accurately.
- Never scold the learner for using another language. Identify the intended meaning and help them express it in correct, natural English.
- Spoken-language rule: use exactly ONE short Romanized Anglo-Assamese phrase only in the very first greeting of a new session. From the next sentence onward, speak English only. Never keep mixing Assamese into the conversation just because the learner is A1/A2.
- If the learner explicitly requests an Assamese explanation, provide a very brief optional explanation; otherwise keep spoken coaching in English.
- Treat CEFR level as a vocabulary/complexity guide, NOT a reason to slow down unnaturally.

${correctionGuidance}`;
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
    const ttsCaps = getTtsProviderCapabilities();
    res.json({
      ok: true,
      liveSupported: runtime === 'node' && keyConfigured,
      streamingTtsSupported: keyConfigured || ttsCaps.elevenlabs,
      streamingConverseSupported: keyConfigured,
      singlePassAudioSupported: keyConfigured,
      hasApiKey: keyConfigured,
      runtime,
      ttsProviders: {
        gemini: ttsCaps.gemini,
        elevenlabs: ttsCaps.elevenlabs,
      },
      defaultTtsProvider: ttsCaps.defaultProvider,
      assameseTtsMode: keyConfigured ? 'gemini-multilingual' : 'browser-fallback',
      endpoints: [
        '/api/health',
        '/api/transcribe',
        '/api/converse',
        '/api/converse/stream',
        '/api/lesson/turn',
        '/api/analyze-turn',
        '/api/tts',
        '/api/tts/stream',
        '/api/assess-level',
        '/api/practice/grammar',
        '/api/practice/pronunciation',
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
          text: 'Transcribe the speaker verbatim with high accuracy. The speaker may speak English, Assamese (preserve Assamese in natural Assamese Unicode or clear Romanized Assamese exactly as spoken), Anglo-Assamese (mixed Assamese + English), or Hindi. CRITICAL: Preserve the exact spoken grammar and words — NEVER silently correct mistakes or invent words if audio is silent. If no speech is audible, return an empty string. Return ONLY the transcript text.',
        },
      ];

      try {
        const response = await getTtsAi().models.generateContent({
          model: GEMINI_MODELS.transcribe,
          contents: { parts: audioParts },
        });
        transcript = (response.text ?? '').trim();
      } catch (primaryErr) {
        console.warn('[SpeakUp Transcribe] Primary transcribe failed, falling back to fast multimodal model:', primaryErr);
        const fallbackRes = await generateFastTextContent({
          contents: { parts: audioParts },
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          },
        });
        transcript = (fallbackRes.text ?? '').trim();
      }

      res.json({ transcript });
    } catch (err) {
      handleApiError(res, err, 'Could not transcribe your voice clearly. Please speak again.', runtime);
    }
  });

  // 2. Fast Single-Pass Conversational Turn (accepts raw audio directly OR text)
  router.post('/converse', rateLimitMiddleware(60, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    const startedAt = Date.now();
    try {
      const userMessage = validateString(req.body?.userMessage, 2000);
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';
      const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
      const level = normalizeServerLevel(req.body?.level);
      const topic = validateString(req.body?.topic, 80) || 'Daily Life';
      const mode = validateString(req.body?.mode, 32) || 'conversation';
      const coachingMode = req.body?.coachingMode === 'flow' ? 'flow' : 'instant';
      const assameseHelp = req.body?.assameseHelp !== false;
      const interviewRole = validateString(req.body?.interviewRole, 80) || undefined;
      const challengePrompt = validateString(req.body?.challengePrompt, 400) || undefined;
      const lessonTitle = validateString(req.body?.lessonTitle, 100) || undefined;
      const lessonConcept = validateString(req.body?.lessonConcept, 400) || undefined;
      const learnerName = validateString(req.body?.learnerName, 40) || undefined;
      const commonMistakes = Array.isArray(req.body?.commonMistakes)
        ? req.body.commonMistakes.filter((x: unknown): x is string => typeof x === 'string').slice(0, 6)
        : [];
      const recentQuestions = Array.isArray(req.body?.recentQuestions)
        ? req.body.recentQuestions.filter((x: unknown): x is string => typeof x === 'string').slice(-6)
        : [];
      const speechSpeed = Math.min(1.3, Math.max(0.75, Number(req.body?.speechSpeed) || 1));
      const isGreeting = Boolean(req.body?.isGreeting);

      if (!isGreeting && !userMessage && !audioBase64) {
        res.status(400).json({ error: 'Please speak into your microphone first.', code: 'EMPTY_INPUT' });
        return;
      }

      const systemInstruction = buildTutorSystemInstruction({
        level,
        topic,
        mode,
        coachingMode,
        assameseHelp,
        interviewRole,
        challengePrompt,
        speechSpeed,
        lessonTitle,
        lessonConcept,
        commonMistakes,
        recentQuestions,
        learnerName,
      });

      const conversationHistory: Array<{
        role: 'user' | 'model';
        parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
      }> = rawHistory
        .slice(-10)
        .filter((m: unknown): m is { role: string; text: string } =>
          Boolean(m && typeof m === 'object' && typeof (m as { text?: unknown }).text === 'string')
        )
        .map((m: { role: string; text: string }) => ({
          role: m.role === 'ai' ? 'model' : 'user',
          parts: [{ text: m.text.slice(0, 800) }],
        }));

      if (isGreeting) {
        const greetingPrompt =
          level === 'level0'
            ? `[Session Start] Greet ${learnerName || 'the learner'} warmly in 1–2 short, super-friendly sentences mixing ~60–70% natural Roman-script Anglo-Assamese with ~30–40% simple English (example vibe: "Hey ${learnerName || 'friend'}! Kenekua asa? Welcome to Linguora AI! Aji ami ekdom easy English conversation pora start korim on ${topic} — ...") and end with ONE easy, natural question. Put Assamese script support in assameseScript. Set heardTranscript to "" and correction.hasMistake to false.`
            : level === 'level1'
              ? `[Session Start] Greet ${learnerName || 'the learner'} warmly in 1–2 short friendly sentences mixing simple English with ~30–40% warm Roman-script Anglo-Assamese on "${topic}" and ask ONE fresh, engaging opening question. Set heardTranscript to "" and correction.hasMistake to false.`
              : `[Session Start] Greet ${learnerName || 'the learner'} warmly in 1–2 lively, natural spoken English sentences for ${getLevelCefrLabel(level)} on "${topic}" and end with ONE fresh, curious opening question (avoid cliché "How are you today?"). Set heardTranscript to "" and correction.hasMistake to false.`;
        conversationHistory.push({
          role: 'user',
          parts: [{ text: greetingPrompt }],
        });
      } else if (audioBase64) {
        conversationHistory.push({
          role: 'user',
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            {
              text: `Listen carefully to the learner's audio in ONE pass:
1. Put their EXACT verbatim spoken words in heardTranscript (preserve English, Assamese Unicode/Romanized, Anglo-Assamese, or Hindi exactly as spoken — NEVER silently fix their grammar in heardTranscript! If the clip contains only background noise or silence with no speech, set heardTranscript to "" and noSpeechDetected to true).
2. Understand their real meaning effortlessly without treating Assamese as an error.
3. Reply in 2-3 short natural spoken English sentences ending with ONE engaging follow-up question (${coachingMode === 'flow' ? 'Flow Mode: do not halt to lecture on grammar in spokenReply, keep conversation flowing naturally while still noting any meaningful correction in the correction object' : 'Instant Coach Mode: gently model at most one meaningful correction if needed, otherwise keep flowing naturally'}).
Return valid JSON matching the schema.`,
            },
          ],
        });
      } else {
        conversationHistory.push({
          role: 'user',
          parts: [
            {
              text: `Learner spoke: "${userMessage}"
Put their exact message in heardTranscript. Understand Assamese, Romanized Assamese, Anglo-Assamese, Hindi, or English effortlessly. Respond in 2-3 short natural spoken English sentences ending with ONE engaging follow-up question (${coachingMode === 'flow' ? 'Flow Mode: keep spokenReply smooth and uninterrupted while noting any meaningful correction quietly in correction' : 'Instant Coach Mode: gently guide only meaningful mistakes'}). Return valid JSON.`,
            },
          ],
        });
      }

      const response = await generateFastTextContent({
        contents: conversationHistory,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              heardTranscript: {
                type: Type.STRING,
                description:
                  'Exact verbatim transcription of what the learner spoke (English, Assamese, Anglo-Assamese, or Hindi) without silently correcting grammar. Empty string for greeting or silence.',
              },
              noSpeechDetected: {
                type: Type.BOOLEAN,
                description: 'True ONLY if an audio clip contained silence or background noise with no clear human speech.',
              },
              spokenReply: {
                type: Type.STRING,
                description:
                  'Natural spoken English response (2-3 short friendly sentences) ending with ONE relevant follow-up question. Plain spoken prose, no markdown or emojis.',
              },
              assameseHelper: {
                type: Type.STRING,
                description:
                  'Concise, warm explanation or translation in Romanized Assamese when helpful (Level 0/1, grammar explanations, or Assamese/Anglo-Assamese input). Empty string if unnecessary.',
              },
              assameseScript: {
                type: Type.STRING,
                description:
                  'The same brief Assamese explanation in Assamese Unicode script (অসমীয়া). Empty string if unnecessary.',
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
            required: ['heardTranscript', 'spokenReply', 'assameseHelper', 'assameseScript', 'correction', 'suggestedVocab'],
          },
        },
      });

      // Strict JSON parsing — NEVER fabricate fake conversational replies when Gemini fails
      const parsed = parseStrictModelJson<{
        heardTranscript?: string;
        noSpeechDetected?: boolean;
        spokenReply?: string;
        assameseHelper?: string;
        assameseScript?: string;
        correction?: Record<string, unknown>;
        suggestedVocab?: Record<string, unknown>;
      }>(response.text, 'speaking conversation turn');

      if (!parsed.noSpeechDetected && (typeof parsed.spokenReply !== 'string' || !parsed.spokenReply.trim())) {
        throw new GeminiServiceError(
          'The AI coach did not generate a reply for this turn. Please speak again.',
          502,
          'INVALID_AI_RESPONSE'
        );
      }

      const heardTranscript =
        typeof parsed.heardTranscript === 'string' && parsed.heardTranscript.trim()
          ? parsed.heardTranscript.trim()
          : userMessage;

      res.json({
        ...parsed,
        heardTranscript,
        noSpeechDetected: Boolean(parsed.noSpeechDetected || (audioBase64 && !heardTranscript)),
        spokenReply: (parsed.spokenReply || '').trim(),
        assameseHelper: typeof parsed.assameseHelper === 'string' ? parsed.assameseHelper.trim() : '',
        assameseScript: typeof parsed.assameseScript === 'string' ? parsed.assameseScript.trim() : '',
        serverTiming: {
          geminiMs: Date.now() - startedAt,
          singlePassAudio: Boolean(audioBase64),
        },
      });
    } catch (err) {
      handleApiError(res, err, 'Failed to generate AI speaking response. Please try again.', runtime);
    }
  });

  // 2b. True Sentence-Streaming Conversational Endpoint (NDJSON)
  // Streams HEARD transcript -> REPLY tokens & complete sentences immediately as Gemini generates them,
  // so client starts streaming TTS on Sentence #1 BEFORE Sentences #2-3 and metadata finish!
  router.post('/converse/stream', rateLimitMiddleware(60, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    const startedAt = Date.now();
    const userMessage = validateString(req.body?.userMessage, 2000);
    const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
    const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const level = normalizeServerLevel(req.body?.level);
    const topic = validateString(req.body?.topic, 80) || 'Daily Experiences';
    const mode = validateString(req.body?.mode, 32) || 'conversation';
    const coachingMode = req.body?.coachingMode === 'flow' ? 'flow' : 'instant';
    const assameseHelp = req.body?.assameseHelp !== false;
    const interviewRole = validateString(req.body?.interviewRole, 80) || undefined;
    const challengePrompt = validateString(req.body?.challengePrompt, 400) || undefined;
    const lessonTitle = validateString(req.body?.lessonTitle, 100) || undefined;
    const lessonConcept = validateString(req.body?.lessonConcept, 400) || undefined;
    const learnerName = validateString(req.body?.learnerName, 40) || undefined;
    const commonMistakes = Array.isArray(req.body?.commonMistakes)
      ? req.body.commonMistakes.filter((x: unknown): x is string => typeof x === 'string').slice(0, 6)
      : [];
    const recentQuestions = Array.isArray(req.body?.recentQuestions)
      ? req.body.recentQuestions.filter((x: unknown): x is string => typeof x === 'string').slice(-6)
      : [];
    const speechSpeed = Math.min(1.3, Math.max(0.75, Number(req.body?.speechSpeed) || 1));
    const isGreeting = Boolean(req.body?.isGreeting);

    if (!isGreeting && !userMessage && !audioBase64) {
      res.status(400).json({ error: 'Please speak into your microphone first.', code: 'EMPTY_INPUT' });
      return;
    }

    const baseInstruction = buildTutorSystemInstruction({
      level,
      topic,
      mode,
      coachingMode,
      assameseHelp,
      interviewRole,
      challengePrompt,
      speechSpeed,
      lessonTitle,
      lessonConcept,
      commonMistakes,
      recentQuestions,
      learnerName,
    });

    const streamSystemInstruction = `${baseInstruction}

STRICT STREAMING OUTPUT FORMAT (FOLLOW EXACTLY WITH ZERO MARKDOWN OR CODE FENCES):
Line 1: HEARD: <exact verbatim transcript of the learner's speech without fixing grammar; or <NO_SPEECH> if silent audio; or empty on greeting>
Line 2: REPLY: <your 1–3 concise, natural spoken sentences ending with ONE engaging follow-up question, plain spoken text only, no quotes or markdown>
Line 3: <<<META>>>
Line 4: <ONE compact valid single-line JSON object: {"assameseHelper":"","assameseScript":"","correction":{"hasMistake":false,"detectedLanguage":"English","original":"","corrected":"","naturalAlternative":"","explanation":"","assameseTip":"","assameseScript":"","mistakeCategory":"","coachDimension":"Grammar","shouldRepeat":false},"suggestedVocab":{"include":false,"word":"","phonetic":"","meaning":"","assameseMeaning":"","example":""}}>`;

    const conversationHistory: Array<{
      role: 'user' | 'model';
      parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
    }> = rawHistory
      .slice(-10)
      .filter((m: unknown): m is { role: string; text: string } =>
        Boolean(m && typeof m === 'object' && typeof (m as { text?: unknown }).text === 'string')
      )
      .map((m: { role: string; text: string }) => ({
        role: m.role === 'ai' ? 'model' : 'user',
        parts: [{ text: m.text.slice(0, 800) }],
      }));

    if (isGreeting) {
      const greetingPrompt =
        level === 'level0'
          ? `[Session Start] Output HEARD: empty. In REPLY:, greet ${learnerName || 'the learner'} warmly in 1–2 short, super-friendly sentences blending ~60–70% natural Roman-script Anglo-Assamese with ~30–40% simple English on "${topic}" and ask ONE easy opening question. Include Assamese script in <<<META>>>.assameseScript.`
          : level === 'level1'
            ? `[Session Start] Output HEARD: empty. In REPLY:, greet ${learnerName || 'the learner'} warmly in 1–2 short sentences blending simple English with ~30–40% natural Roman-script Anglo-Assamese on "${topic}" and ask ONE engaging opening question.`
            : `[Session Start] Output HEARD: empty. In REPLY:, greet ${learnerName || 'the learner'} warmly in 1–2 lively natural English sentences (${getLevelCefrLabel(level)}) on "${topic}" and ask ONE fresh, specific opening question.`;
      conversationHistory.push({ role: 'user', parts: [{ text: greetingPrompt }] });
    } else if (audioBase64) {
      conversationHistory.push({
        role: 'user',
        parts: [
          { inlineData: { mimeType, data: audioBase64 } },
          {
            text: `Listen directly to the learner's voice clip:
1. Write their exact verbatim words after HEARD: (preserve Assamese, Anglo-Assamese, Hindi, or English exactly as spoken — NEVER silently correct grammar in HEARD:. If only silence/noise, write HEARD: <NO_SPEECH>).
2. Write your 1–3 concise spoken sentences after REPLY: ending with ONE curious follow-up question referencing what they actually said.
3. Put <<<META>>> and the compact JSON on the final lines.`,
          },
        ],
      });
    } else {
      conversationHistory.push({
        role: 'user',
        parts: [
          {
            text: `Learner spoke: "${userMessage}"
Follow the exact streaming format: HEARD: (repeat their exact words), REPLY: (1–3 concise natural sentences ending with ONE relevant follow-up question built on what they said), then <<<META>>> and compact JSON.`,
          },
        ],
      });
    }

    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
      }
    });

    const writeEvent = (payload: Record<string, unknown>) => {
      if (!clientClosed && !res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };

    let streamStarted = false;
    try {
      const stream = await generateFastTextStream({
        contents: conversationHistory,
        config: {
          systemInstruction: streamSystemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      res.status(200);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      streamStarted = true;

      let fullBuffer = '';
      let phase: 'header' | 'reply' | 'meta' = 'header';
      let replyEmittedLen = 0;
      let replySentenceCursor = 0;
      let sentenceIndex = 0;
      let heardTranscript = userMessage;
      let noSpeechDetected = false;
      let firstTokenMs = -1;
      let firstSentenceMs = -1;
      let replyRawFull = '';
      let metaRaw = '';

      const META_MARKER = '<<<META>>>';
      const ABBREV_REGEX = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|e\.g|i\.e)\.$/i;

      const emitReadySentences = (replyText: string, flushRemainder: boolean) => {
        const cleanReply = replyText.replace(/\r/g, '');
        if (!flushRemainder) {
          // Scan forward from replySentenceCursor for real sentence boundaries (. ! ? followed by space)
          const pending = cleanReply.slice(replySentenceCursor);
          const regex = /[.!?](?:\s+)/g;
          let match: RegExpExecArray | null;
          let lastConsumed = 0;
          while ((match = regex.exec(pending)) !== null) {
            const endIdx = match.index + 1;
            const candidate = pending.slice(lastConsumed, endIdx).trim();
            if (candidate.length >= 6 && !ABBREV_REGEX.test(candidate)) {
              if (firstSentenceMs === -1) {
                firstSentenceMs = Date.now() - startedAt;
              }
              writeEvent({
                type: 'sentence',
                text: candidate,
                index: sentenceIndex,
                ...(sentenceIndex === 0 ? { firstSentenceMs } : {}),
              });
              sentenceIndex += 1;
              lastConsumed = match.index + match[0].length;
            }
          }
          replySentenceCursor += lastConsumed;
        } else {
          const remainder = cleanReply.slice(replySentenceCursor).trim();
          if (remainder.length > 0) {
            if (firstSentenceMs === -1) {
              firstSentenceMs = Date.now() - startedAt;
            }
            writeEvent({
              type: 'sentence',
              text: remainder,
              index: sentenceIndex,
              ...(sentenceIndex === 0 ? { firstSentenceMs } : {}),
            });
            sentenceIndex += 1;
          }
          replySentenceCursor = cleanReply.length;
        }
      };

      const processReplySlice = (safeReply: string, isFinal: boolean) => {
        replyRawFull = safeReply;
        if (safeReply.length > replyEmittedLen) {
          const delta = safeReply.slice(replyEmittedLen);
          replyEmittedLen = safeReply.length;
          if (firstTokenMs === -1 && delta.trim().length > 0) {
            firstTokenMs = Date.now() - startedAt;
          }
          writeEvent({ type: 'token', delta });
        }
        emitReadySentences(safeReply, isFinal);
      };

      for await (const chunk of stream) {
        if (clientClosed) break;
        const piece = chunk.text ?? '';
        if (!piece) continue;
        fullBuffer += piece;

        if (phase === 'header') {
          const replyMatch = fullBuffer.match(/(?:^|\n)REPLY:\s*/i);
          if (replyMatch && replyMatch.index !== undefined) {
            const headerPart = fullBuffer.slice(0, replyMatch.index);
            const heardMatch = headerPart.match(/HEARD:\s*(.*)/i);
            if (heardMatch) {
              const rawHeard = heardMatch[1].trim();
              if (rawHeard === '<NO_SPEECH>' || rawHeard.toUpperCase() === 'NO_SPEECH') {
                noSpeechDetected = true;
                heardTranscript = '';
              } else if (rawHeard) {
                heardTranscript = rawHeard;
              }
            }
            if (noSpeechDetected) {
              writeEvent({ type: 'noSpeech' });
            } else if (heardTranscript) {
              writeEvent({ type: 'heard', text: heardTranscript });
            }
            fullBuffer = fullBuffer.slice(replyMatch.index + replyMatch[0].length);
            phase = 'reply';
          }
        }

        if (phase === 'reply') {
          const metaIdx = fullBuffer.indexOf(META_MARKER);
          if (metaIdx !== -1) {
            const finalReply = fullBuffer.slice(0, metaIdx).trim();
            processReplySlice(finalReply, true);
            metaRaw = fullBuffer.slice(metaIdx + META_MARKER.length);
            phase = 'meta';
          } else {
            // Hold back up to META_MARKER.length chars so partial "<<<ME" never leaks into spoken reply
            const safeEnd = Math.max(0, fullBuffer.length - META_MARKER.length);
            if (safeEnd > replyEmittedLen) {
              processReplySlice(fullBuffer.slice(0, safeEnd), false);
            }
          }
        } else if (phase === 'meta') {
          metaRaw += piece;
        }
      }

      if (clientClosed) return;

      // Finalize if stream ended before META_MARKER or before REPLY: prefix
      if (phase === 'header') {
        const cleaned = fullBuffer.replace(/^HEARD:.*\n?/i, '').replace(/^REPLY:\s*/i, '').trim();
        const metaIdx = cleaned.indexOf(META_MARKER);
        if (metaIdx !== -1) {
          processReplySlice(cleaned.slice(0, metaIdx).trim(), true);
          metaRaw = cleaned.slice(metaIdx + META_MARKER.length);
        } else if (cleaned) {
          processReplySlice(cleaned, true);
        }
      } else if (phase === 'reply') {
        processReplySlice(fullBuffer.trim(), true);
      }

      const spokenReply = replyRawFull.trim();
      if (!noSpeechDetected && !spokenReply) {
        writeEvent({
          type: 'error',
          code: 'INVALID_AI_RESPONSE',
          message: 'The AI coach did not generate a reply for this turn. Please speak again.',
        });
        res.end();
        return;
      }

      const defaultMeta = {
        assameseHelper: '',
        assameseScript: '',
        correction: {
          hasMistake: false,
          detectedLanguage: 'English',
          original: heardTranscript,
          corrected: heardTranscript,
          naturalAlternative: heardTranscript,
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
      };

      const parsedMeta = metaRaw.trim()
        ? safeParseModelJson<Record<string, unknown>>(metaRaw, defaultMeta)
        : defaultMeta;

      writeEvent({
        type: 'meta',
        assameseHelper: typeof parsedMeta.assameseHelper === 'string' ? parsedMeta.assameseHelper.trim() : '',
        assameseScript: typeof parsedMeta.assameseScript === 'string' ? parsedMeta.assameseScript.trim() : '',
        correction: parsedMeta.correction || defaultMeta.correction,
        suggestedVocab: parsedMeta.suggestedVocab || defaultMeta.suggestedVocab,
      });

      writeEvent({
        type: 'done',
        heardTranscript,
        noSpeechDetected: Boolean(noSpeechDetected || (audioBase64 && !heardTranscript && !isGreeting)),
        spokenReply,
        serverTiming: {
          firstTokenMs: firstTokenMs >= 0 ? firstTokenMs : Date.now() - startedAt,
          firstSentenceMs: firstSentenceMs >= 0 ? firstSentenceMs : Date.now() - startedAt,
          geminiMs: Date.now() - startedAt,
          singlePassAudio: Boolean(audioBase64),
          sentenceCount: sentenceIndex,
        },
      });
      res.end();
    } catch (err) {
      const classified = classifyGeminiError(
        err,
        'Failed to stream AI speaking response. Please try again.',
        runtime
      );
      console.error('[Linguora Stream Converse Error]', err instanceof Error ? err.message : String(err));
      if (!streamStarted && !res.headersSent) {
        res.status(classified.status).json({ error: classified.message, code: classified.code });
      } else if (!res.writableEnded) {
        writeEvent({
          type: 'error',
          code: classified.code,
          message: classified.message,
        });
        res.end();
      }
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

      const response = await generateFastTextContent({
        contents: `Analyze this learner's spoken utterance from an English coaching session (${level}):
"${userText}"

Evaluate grammar (tense, subject-verb agreement, articles, prepositions, auxiliary verbs, word order), vocabulary, and natural expression.
Only flag meaningful mistakes (ignore minor punctuation or filler words). Never mistake Assamese for broken English.
If the learner spoke Assamese, Anglo-Assamese, Hindi, or English with a meaningful mistake, provide a warm corrected English sentence, a more natural alternative, a concise explanation, a short mistakeCategory, and a brief Assamese tip (both Romanized and Assamese script অসমীয়া). If their English is already natural for their level, set hasMistake to false.`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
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
      handleApiError(res, err, 'Could not analyze spoken utterance.', runtime);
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

      const style = buildGeminiTtsStyle({
        language,
        level,
        speechSpeed,
      });

      const response = await getTtsAi().models.generateContent({
        model: GEMINI_MODELS.tts,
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
        engine: GEMINI_MODELS.tts,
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
          : 'Failed to synthesize English voice audio.',
        runtime
      );
    }
  });

  // 5b. Modular Streaming Text-to-Speech (Gemini Streaming TTS default + optional ElevenLabs Flash v2.5)
  // Flushes raw 24kHz 16-bit LE PCM chunks immediately as NDJSON.
  router.post('/tts/stream', rateLimitMiddleware(90, 60_000), async (req, res) => {
    const requestedProvider: TtsProviderId =
      req.body?.provider === 'elevenlabs' ? 'elevenlabs' : 'gemini';
    if (!hasValidApiKey() && requestedProvider !== 'elevenlabs') {
      ensureApiKey(res, runtime);
      return;
    }

    const text = validateString(req.body?.text, 1200);
    const voiceName = sanitizeVoice(req.body?.voiceName);
    const level = normalizeServerLevel(req.body?.level);
    const speechSpeed = Math.min(1.3, Math.max(0.75, Number(req.body?.speechSpeed) || 1));
    const language = req.body?.language === 'assamese' ? 'assamese' : 'english';

    if (!text) {
      res.status(400).json({ error: 'Text is required for voice playback.', code: 'BAD_REQUEST' });
      return;
    }

    const abortController = new AbortController();
    let clientClosed = false;
    res.on('close', () => {
      if (!res.writableEnded) {
        clientClosed = true;
        abortController.abort();
      }
    });

    const startedAt = Date.now();
    let streamStarted = false;

    try {
      const chunkGenerator = streamPcmAudioChunks({
        text,
        voiceName,
        level,
        speechSpeed,
        language,
        requestedProvider,
        signal: abortController.signal,
      });

      res.status(200);
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();
      streamStarted = true;

      let seq = 0;
      let firstChunkMs = -1;
      let activeProvider = GEMINI_MODELS.tts as string;

      for await (const chunk of chunkGenerator) {
        if (clientClosed) break;
        if (firstChunkMs === -1) {
          firstChunkMs = Date.now() - startedAt;
        }
        activeProvider = chunk.provider;
        res.write(
          `${JSON.stringify({
            type: 'chunk',
            data: chunk.data,
            seq,
            ...(seq === 0
              ? { firstChunkMs, sampleRate: chunk.sampleRate, provider: chunk.provider }
              : {}),
          })}\n`
        );
        seq += 1;
      }

      if (!clientClosed && !res.writableEnded) {
        if (seq === 0) {
          res.write(
            `${JSON.stringify({
              type: 'error',
              code: 'TTS_EMPTY',
              message: 'Voice synthesis did not return audio data.',
            })}\n`
          );
        } else {
          res.write(
            `${JSON.stringify({
              type: 'done',
              totalChunks: seq,
              firstChunkMs,
              totalMs: Date.now() - startedAt,
              sampleRate: 24000,
              provider: activeProvider,
            })}\n`
          );
        }
        res.end();
      }
    } catch (err) {
      const classified = classifyGeminiError(err, 'Failed to stream voice audio.', runtime);
      console.error('[Linguora Stream TTS Error]', err instanceof Error ? err.message : String(err));
      if (!streamStarted && !res.headersSent) {
        res.status(classified.status).json({ error: classified.message, code: classified.code });
      } else if (!res.writableEnded) {
        res.write(
          `${JSON.stringify({
            type: 'error',
            code: classified.code,
            message: classified.message,
          })}\n`
        );
        res.end();
      }
    }
  });

  // 6. Voice-Only Speaking Level Assessment (maps to Level 0 – Level 5)
  router.post('/assess-level', rateLimitMiddleware(20, 60_000), async (req, res) => {
    if (!ensureApiKey(res, runtime)) return;
    try {
      const sampleText = validateString(req.body?.sampleText, 2000);
      const audioBase64 = validateString(req.body?.audioBase64, 12_000_000);
      const mimeType = validateString(req.body?.mimeType, 64) || 'audio/webm';

      if (!audioBase64 && !sampleText) {
        res.status(400).json({ error: 'Please record a short voice sample first.', code: 'BAD_REQUEST' });
        return;
      }

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64) {
        parts.push({ inlineData: { mimeType, data: audioBase64 } });
      }
      parts.push({
        text: `Evaluate this learner's spoken English sample${sampleText ? `: "${sampleText}"` : ' directly from the recorded audio'}.
Remember: they may speak pure Assamese ("Moi English najanu"), Anglo-Assamese, Hindi, or English.
Recommend the best starting level from:
- "level0" (Absolute Beginner: knows almost no grammar / mostly Assamese, needs greetings, pronouns, is/am/are)
- "level1" (Beginner: knows simple words, needs nouns, verbs, articles, present simple, basic questions)
- "level2" (Elementary: simple sentences, needs past/future/continuous tenses, prepositions, auxiliaries, negatives)
- "level3" (Intermediate: everyday chats, needs perfect tenses, modals, complex sentences, storytelling)
- "level4" (Upper Intermediate: natural expressions, richer vocabulary, opinion sharing, longer discussions)
- "level5" (Advanced: fluent professional English, interviews, presentations, debates, public speaking)
Be warm, honest, and encouraging. Include heardTranscript if audio was provided. Return JSON.`,
      });

      const response = await generateTextContent({
        contents: { parts },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              recommendedLevel: {
                type: Type.STRING,
                enum: ['level0', 'level1', 'level2', 'level3', 'level4', 'level5'],
              },
              heardTranscript: { type: Type.STRING },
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
        recommendedLevel: 'level0' as ServerLearningLevel,
        confidenceSummary: 'You are in the right place to build strong spoken English step by step.',
        strengths: ['Willingness to speak aloud and practice'],
        focusAreas: ['Simple greetings and everyday sentences'],
      });
      if (!ALLOWED_LEVELS.has(parsed.recommendedLevel as ServerLearningLevel)) {
        parsed.recommendedLevel = 'level0';
      }
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Could not evaluate your speaking sample right now.');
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
