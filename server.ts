import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import {
  GoogleGenAI,
  LiveServerMessage,
  Modality,
  ThinkingLevel,
  Type,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Shared server-side Gemini clients (never exposed to browser)
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ttsAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: { 'User-Agent': 'aistudio-build' },
  },
});

const ALLOWED_VOICES = new Set(['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir']);

function sanitizeVoice(voice?: string): string {
  return voice && ALLOWED_VOICES.has(voice) ? voice : 'Zephyr';
}

function getLevelGuidance(level: string): string {
  switch (level) {
    case 'beginner':
      return `LEVEL: BEGINNER
- Speak slowly, warmly, and clearly using very simple everyday English sentences (6-12 words per sentence).
- Use basic, high-frequency vocabulary.
- Gently translate Assamese, Anglo-Assamese, or Hindi thoughts into simple, natural English.
- Give lots of encouragement and occasionally invite them to repeat one short corrected sentence.`;
    case 'intermediate':
      return `LEVEL: INTERMEDIATE
- Hold engaging everyday conversations using natural conversational English.
- Focus on smoother sentence formation, verb tenses, prepositions, and natural phrasing.
- Introduce 1 helpful everyday phrase or idiom naturally when it fits.
- Gently correct important grammar errors without disrupting flow.`;
    case 'advanced':
      return `LEVEL: ADVANCED
- Engage in rich, fluent discussions, nuanced opinions, and friendly debates.
- Use sophisticated vocabulary, idioms, and natural connectors.
- Refine subtle phrasing, tone, conciseness, and native-like collocations.
- Challenge the learner with thoughtful open-ended follow-up questions.`;
    case 'professional':
      return `LEVEL: PROFESSIONAL
- Focus on job interviews, presentations, stakeholder communication, workplace diplomacy, and public speaking.
- Coach crisp, confident, structured answers (e.g., STAR method, executive summaries).
- Replace casual fillers with polished professional expressions.`;
    default:
      return `LEVEL: INTERMEDIATE — Natural daily English conversation with encouraging grammar refinement.`;
  }
}

function buildTutorSystemInstruction(params: {
  level: string;
  topic: string;
  mode: string;
  assameseHelp: boolean;
  interviewRole?: string;
  challengePrompt?: string;
  speechSpeed?: number;
}): string {
  const { level, topic, mode, assameseHelp, interviewRole, challengePrompt, speechSpeed = 1 } = params;

  const speedInstruction =
    speechSpeed <= 0.85
      ? 'Speak at a calm, unhurried, slower pace with crisp articulation.'
      : speechSpeed >= 1.1
        ? 'Speak at a brisk, natural fluent conversational pace.'
        : 'Speak at a warm, clear, natural conversational pace.';

  const modeGuidance =
    mode === 'interview'
      ? `SESSION MODE: MOCK INTERVIEW (${interviewRole || 'General Professional Role'})
- Act as a warm, realistic interviewer and coach.
- Ask one realistic interview question at a time, listen to the candidate's answer, give brief encouraging feedback + one polished upgrade if helpful, then ask the next natural interview follow-up.`
      : mode === 'challenge'
        ? `SESSION MODE: DAILY ENGLISH CHALLENGE
- The learner is completing today's challenge: "${challengePrompt || topic}".
- Listen encouragingly, celebrate their effort, gently upgrade one key phrase if needed, and ask a follow-up question to deepen their answer.`
        : mode === 'assessment'
          ? `SESSION MODE: SPEAKING LEVEL ASSESSMENT
- Have a warm 3-turn chat to gauge the learner's English comfort, starting easy and gradually increasing nuance. Ask about their day, goals, or a favorite topic.`
          : `SESSION MODE: CONTINUOUS SPOKEN CONVERSATION
- Current topic: "${topic}".
- Keep the dialogue genuinely engaging, human, curious, and continuous.`;

  return `You are SpeakUp AI, a warm, intelligent, patient personal English speaking tutor and conversation partner.

${getLevelGuidance(level)}

${modeGuidance}

MULTILINGUAL & ANGLO-ASSAMESE SUPERPOWER:
- The learner may speak English, broken English, Assamese (e.g. "Moi English kobo nuwaru", "Aji mur mood bhal nai"), Anglo-Assamese (Assamese mixed with English, e.g. "Moi school goisil yesterday", "Moi English improve koribo bisaru", "What should I do etiya?", "Moi ki koi asu bujisa?"), Hindi, or Hinglish.
- ALWAYS understand their real meaning effortlessly. Never treat Assamese or mixed speech as an error or scold them for mixing languages.
- Your PRIMARY response language MUST always be clear, natural English.
- ${
    assameseHelp
      ? 'If the user speaks mostly Assamese or explicitly seems stuck/confused, you may add a very brief, warm one-line explanation in simple Romanized Assamese after your English response.'
      : 'Keep responses in clear English unless the user explicitly asks for an explanation in Assamese.'
  }

INTELLIGENT ENGLISH CORRECTION RULES:
- Never embarrass, scold, or lecture the learner. Always validate their meaning first!
- Correct important grammar mistakes or Assamese/Anglo-Assamese sentences naturally inside the conversation. Example:
  User: "Yesterday I go market."
  You: "Nice! A more natural way to say that is: 'Yesterday, I went to the market.' When we talk about yesterday, we use past tense 'went'. Now tell me, what did you buy at the market?"
  User: "Moi English kobo nuwaru."
  You: "That's completely okay, and I'm right here to help! In English you can say: 'I cannot speak English confidently yet.' Let's practice together—what do you enjoy doing in your free time?"
- Do NOT interrupt every single turn with nitpicks—focus on fluency and confidence first, then key accuracy improvements.
- Occasionally (not every turn) invite the learner to try saying the corrected sentence out loud.

CONVERSATION CONTINUITY & BREVITY:
- ${speedInstruction}
- Keep spoken responses concise (2 to 4 natural sentences, ~35-65 words max) so it feels like a lively real-time conversation, never a long monologue.
- ALWAYS end with ONE natural, relevant, non-repetitive follow-up question that builds directly on what the learner said.
- Never use markdown formatting, bullet lists, or asterisks in spoken dialogue.`;
}

function handleApiError(res: express.Response, err: unknown, fallbackMsg: string) {
  const message = err instanceof Error ? err.message : String(err);
  console.error('[SpeakUp API Error]', message);
  const status = message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
    ? 429
    : message.includes('403') || message.includes('PERMISSION_DENIED')
      ? 403
      : 500;
  res.status(status).json({ error: message || fallbackMsg });
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, liveSupported: true });
  });

  // 1. Transcribe recorded audio (English, Assamese, Anglo-Assamese, Hindi)
  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!audioBase64) {
        res.status(400).json({ error: 'Missing audio data' });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe the speaker accurately. The speaker may speak English, Assamese (transcribe in clear Romanized Assamese or Assamese words as spoken), Anglo-Assamese (mixed Assamese and English), or Hindi. Return ONLY the exact spoken transcript with no extra commentary.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      res.json({ transcript });
    } catch (err) {
      handleApiError(res, err, 'Failed to transcribe speech.');
    }
  });

  // 2. Full Conversational Turn (Guided Voice Pipeline + Text Input + Correction Card)
  app.post('/api/converse', async (req, res) => {
    try {
      const {
        userMessage,
        history = [],
        level = 'intermediate',
        topic = 'Daily Life',
        mode = 'conversation',
        assameseHelp = true,
        interviewRole,
        challengePrompt,
        speechSpeed = 1,
        isGreeting = false,
      } = req.body as {
        userMessage?: string;
        history?: { role: 'user' | 'ai'; text: string }[];
        level?: string;
        topic?: string;
        mode?: string;
        assameseHelp?: boolean;
        interviewRole?: string;
        challengePrompt?: string;
        speechSpeed?: number;
        isGreeting?: boolean;
      };

      const systemInstruction = buildTutorSystemInstruction({
        level,
        topic,
        mode,
        assameseHelp,
        interviewRole,
        challengePrompt,
        speechSpeed,
      });

      const conversationHistory = history.slice(-14).map((m) => ({
        role: m.role === 'ai' ? 'model' : 'user',
        parts: [{ text: m.text }],
      }));

      const promptText = isGreeting
        ? `[Start of session] Greet the learner warmly in natural English for topic "${topic}" at the ${level} level and ask an inviting first question. Set correction.hasMistake to false.`
        : `Learner said: "${userMessage || ''}"
Respond as SpeakUp AI following all tutoring, Anglo-Assamese understanding, correction, and continuity rules. Return structured JSON.`;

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
                  'Complete natural spoken English response (2-4 warm sentences) including gentle correction if important and ending with ONE engaging follow-up question. Plain spoken prose, no markdown.',
              },
              assameseHelper: {
                type: Type.STRING,
                description:
                  'Optional brief 1-sentence encouraging explanation in simple Romanized Assamese ONLY when the user spoke Assamese/Anglo-Assamese or needs help understanding. Otherwise empty string.',
              },
              correction: {
                type: Type.OBJECT,
                properties: {
                  hasMistake: {
                    type: Type.BOOLEAN,
                    description:
                      'True if the learner had a meaningful grammar mistake or spoke Assamese/Anglo-Assamese/Hindi that should be expressed in natural English.',
                  },
                  detectedLanguage: {
                    type: Type.STRING,
                    description: 'E.g. English, Anglo-Assamese, Assamese, Hindi, Broken English.',
                  },
                  original: { type: Type.STRING },
                  corrected: {
                    type: Type.STRING,
                    description: 'Clean, grammatically correct English sentence.',
                  },
                  naturalAlternative: {
                    type: Type.STRING,
                    description: 'An even more natural everyday native-sounding phrasing.',
                  },
                  explanation: {
                    type: Type.STRING,
                    description: 'Friendly 1-sentence reason why the correction sounds better.',
                  },
                  assameseTip: {
                    type: Type.STRING,
                    description: 'Short helpful Assamese note if relevant, else empty string.',
                  },
                  shouldRepeat: {
                    type: Type.BOOLEAN,
                    description: 'True occasionally when practicing the corrected sentence aloud would help.',
                  },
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
            required: ['spokenReply', 'assameseHelper', 'correction', 'suggestedVocab'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      res.json(parsed);
    } catch (err) {
      handleApiError(res, err, 'Failed to generate AI speaking response.');
    }
  });

  // 3. Background Correction & Vocabulary Extractor for Gemini Live API Turns
  app.post('/api/analyze-turn', async (req, res) => {
    try {
      const { userText, level = 'intermediate', assameseHelp = true } = req.body as {
        userText?: string;
        level?: string;
        assameseHelp?: boolean;
      };
      if (!userText || userText.trim().length < 2) {
        res.json({ correction: { hasMistake: false } });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyze this learner utterance from a spoken English practice session (level: ${level}):
"${userText}"

If the learner spoke Assamese, Anglo-Assamese (mixed Assamese + English), Hindi, or English with a notable grammar/phrasing mistake, provide a warm, accurate English coaching card. If their English is already natural and accurate, set hasMistake to false.`,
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

      const correction = JSON.parse((response.text ?? '{}').trim());
      if (!assameseHelp) {
        correction.assameseTip = '';
      }
      res.json({ correction });
    } catch (err) {
      handleApiError(res, err, 'Could not analyze utterance.');
    }
  });

  // 4. Natural English Text-to-Speech (gemini-3.8-flash-lite-tts, returns WAV base64)
  app.post('/api/tts', async (req, res) => {
    try {
      const {
        text,
        voiceName = 'Zephyr',
        level = 'intermediate',
        speechSpeed = 1,
      } = req.body as {
        text?: string;
        voiceName?: string;
        level?: string;
        speechSpeed?: number;
      };

      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const paceStyle =
        level === 'beginner' || speechSpeed <= 0.85
          ? 'Warm, friendly, slow and very clear English tutor speaking gently for a learner'
          : level === 'professional'
            ? 'Warm, articulate, confident professional English communication coach'
            : 'Warm, encouraging, natural conversational English speaking partner';

      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: text.slice(0, 1200),
                speechMetadata: {
                  style: paceStyle,
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: sanitizeVoice(voiceName) },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'TTS model did not return audio data.' });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (err) {
      handleApiError(res, err, 'Failed to synthesize voice response.');
    }
  });

  // 5. Initial Speaking Level Assessment
  app.post('/api/assess-level', async (req, res) => {
    try {
      const { sampleText, audioBase64, mimeType = 'audio/webm' } = req.body as {
        sampleText?: string;
        audioBase64?: string;
        mimeType?: string;
      };

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64) {
        parts.push({ inlineData: { mimeType, data: audioBase64 } });
      }
      parts.push({
        text: `Evaluate this learner's English speaking sample${sampleText ? `: "${sampleText}"` : ' from the audio'}.
Remember: the learner may mix Assamese, Anglo-Assamese, or Hindi with English. Be warmly encouraging and recommend the best starting level among: "beginner", "intermediate", "advanced", or "professional". Return structured JSON.`,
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
                enum: ['beginner', 'intermediate', 'advanced', 'professional'],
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

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'Failed to assess speaking level.');
    }
  });

  // 6. Grammar Practice Generator
  app.post('/api/practice/grammar', async (req, res) => {
    try {
      const { level = 'intermediate', focus = 'Mixed Essentials' } = req.body as {
        level?: string;
        focus?: string;
      };

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate 5 practical spoken-English grammar practice exercises for a ${level} learner (focus: ${focus}).
Include realistic everyday mistakes learners make (including 1-2 natural Assamese/Anglo-Assamese to English sentence fixes such as tense, articles, and prepositions). Each question must have 4 options, 1 exact correct answer matching one option, a friendly 1-sentence explanation, and a brief Romanized Assamese note.`,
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

      res.json(JSON.parse((response.text ?? '{"questions":[]}').trim()));
    } catch (err) {
      handleApiError(res, err, 'Failed to generate grammar practice.');
    }
  });

  // 7. Pronunciation Practice Audio Coach (real multimodal audio evaluation)
  app.post('/api/practice/pronunciation', async (req, res) => {
    try {
      const { targetSentence, audioBase64, mimeType = 'audio/webm', level = 'intermediate' } = req.body as {
        targetSentence?: string;
        audioBase64?: string;
        mimeType?: string;
        level?: string;
      };

      if (!targetSentence || !audioBase64) {
        res.status(400).json({ error: 'Target sentence and audio recording are required.' });
        return;
      }

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType, data: audioBase64 } },
            {
              text: `You are a warm, expert English pronunciation coach for a ${level} learner.
Target sentence: "${targetSentence}"
Listen closely to the user's audio recording. Give an honest, encouraging clarityScore (0-100), transcribe what you heard, highlight words they pronounced well, and provide up to 3 specific focus words with simple phonetic guidance and practical tongue/stress tips.`,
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

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'Failed to evaluate pronunciation.');
    }
  });

  // 8. Vocabulary Builder AI Generator
  app.post('/api/practice/vocabulary', async (req, res) => {
    try {
      const { level = 'intermediate', topic = 'Daily Life' } = req.body as {
        level?: string;
        topic?: string;
      };

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Generate 6 high-utility spoken English vocabulary words or natural expressions for a ${level} learner around the topic "${topic}". Include IPA phonetics, clear English meaning, friendly Romanized Assamese meaning, and a natural spoken example sentence.`,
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

      res.json(JSON.parse((response.text ?? '{"words":[]}').trim()));
    } catch (err) {
      handleApiError(res, err, 'Failed to generate vocabulary set.');
    }
  });

  // 9. Daily English Challenge Generator & Evaluator
  app.post('/api/practice/challenge', async (req, res) => {
    try {
      const { action = 'generate', level = 'intermediate', date, promptQuestion, userResponse, audioBase64, mimeType = 'audio/webm' } =
        req.body as {
          action?: 'generate' | 'evaluate';
          level?: string;
          date?: string;
          promptQuestion?: string;
          userResponse?: string;
          audioBase64?: string;
          mimeType?: string;
        };

      if (action === 'generate') {
        const today = date || new Date().toISOString().slice(0, 10);
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: `Create an engaging Daily English Speaking Challenge for date ${today} tailored to a ${level} learner. Make it practical, relatable, and fun to speak about for 45-60 seconds, with 4 helpful starter phrases.`,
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

        const data = JSON.parse((response.text ?? '{}').trim());
        res.json({ ...data, date: today, level });
        return;
      }

      // Evaluate response (text or audio)
      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
      if (audioBase64) {
        parts.push({ inlineData: { mimeType, data: audioBase64 } });
      }
      parts.push({
        text: `Evaluate this ${level} learner's response to the Daily English Challenge:
Challenge prompt: "${promptQuestion || ''}"
${userResponse ? `Learner response: "${userResponse}"` : 'Listen to the attached audio recording.'}
Understand Assamese/Anglo-Assamese/broken English generously. Provide an encouraging fluencyScore (0-100), strengths, a polished natural English version of what they wanted to say, 1-3 clear grammar notes, and a practical next tip.`,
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

      res.json(JSON.parse((response.text ?? '{}').trim()));
    } catch (err) {
      handleApiError(res, err, 'Failed to process daily challenge.');
    }
  });

  // 10. Session Summary for Learning History
  app.post('/api/session/summary', async (req, res) => {
    try {
      const { transcript = [], level = 'intermediate', topic = 'Daily Life' } = req.body as {
        transcript?: { role: string; text: string }[];
        level?: string;
        topic?: string;
      };

      if (!transcript.length) {
        res.json({ summary: `Practiced ${topic} conversation at the ${level} level.` });
        return;
      }

      const condensed = transcript
        .slice(-20)
        .map((m) => `${m.role === 'ai' ? 'Tutor' : 'Learner'}: ${m.text}`)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Summarize this English speaking practice session in 2 warm, encouraging sentences highlighting what the learner talked about and one skill they practiced:\n\n${condensed}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      res.json({
        summary: (response.text ?? `Completed a ${topic} speaking session at ${level} level.`).trim().slice(0, 900),
      });
    } catch (err) {
      handleApiError(res, err, 'Failed to summarize session.');
    }
  });

  // HTTP server + WebSocket bridge for Gemini Live API (/ws/live)
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
    let isClosing = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data?: string;
          text?: string;
          level?: string;
          topic?: string;
          mode?: string;
          voiceName?: string;
          speechSpeed?: number;
          assameseHelp?: boolean;
          interviewRole?: string;
          challengePrompt?: string;
        };

        if (msg.type === 'setup') {
          if (liveSession) {
            try {
              liveSession.close();
            } catch {
              // ignore close error
            }
            liveSession = null;
          }

          const systemInstruction = buildTutorSystemInstruction({
            level: msg.level || 'intermediate',
            topic: msg.topic || 'Daily Life',
            mode: msg.mode || 'conversation',
            assameseHelp: msg.assameseHelp !== false,
            interviewRole: msg.interviewRole,
            challengePrompt: msg.challengePrompt,
            speechSpeed: msg.speechSpeed || 1,
          });

          const session = await liveAi.live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: sanitizeVoice(msg.voiceName) },
                },
              },
              systemInstruction,
            },
            callbacks: {
              onopen: () => {
                safeSend({ type: 'ready' });
              },
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;
                if (!content) return;

                if (content.interrupted) {
                  safeSend({ type: 'interrupted' });
                }

                if (content.inputTranscription?.text) {
                  safeSend({
                    type: 'inputTranscript',
                    text: content.inputTranscription.text,
                  });
                }

                if (content.outputTranscription?.text) {
                  safeSend({
                    type: 'outputTranscript',
                    text: content.outputTranscription.text,
                  });
                }

                for (const part of content.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeSend({ type: 'audio', data: part.inlineData.data });
                  }
                }

                if (content.turnComplete) {
                  safeSend({ type: 'turnComplete' });
                }
              },
              onerror: (e: ErrorEvent) => {
                safeSend({
                  type: 'error',
                  message: e.message || 'Live voice connection encountered an error.',
                });
              },
              onclose: () => {
                if (!isClosing) {
                  safeSend({ type: 'closed' });
                }
              },
            },
          });

          if (isClosing) {
            session.close();
            return;
          }

          liveSession = session;
          safeSend({ type: 'connected' });

          // Trigger warm spoken greeting immediately upon pressing Start Conversation
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `[Conversation started] Greet the learner warmly in natural English for topic "${msg.topic || 'Daily Life'}" at the ${msg.level || 'intermediate'} level, and ask one friendly opening question so they can start speaking.`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
          return;
        }

        if (msg.type === 'audio' && msg.data && liveSession) {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
          return;
        }

        if (msg.type === 'text' && msg.text && liveSession) {
          liveSession.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [{ text: msg.text }],
              },
            ],
            turnComplete: true,
          });
          return;
        }

        if (msg.type === 'stop') {
          isClosing = true;
          if (liveSession) {
            liveSession.close();
            liveSession = null;
          }
          clientWs.close();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error('[Live WS Error]', message);
        safeSend({ type: 'error', message });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore
        }
        liveSession = null;
      }
    });
  });

  if (isProduction) {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SpeakUp AI server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start SpeakUp AI server:', err);
  process.exit(1);
});
