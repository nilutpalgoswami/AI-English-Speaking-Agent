import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality, ThinkingLevel } from '@google/genai';
import {
  buildTutorSystemInstruction,
  createApiRouter,
  getLiveAi,
  hasValidApiKey,
  normalizeServerLevel,
  sanitizeVoice,
} from './server/apiRouter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '15mb' }));

  // Handle malformed JSON request bodies as clean JSON instead of Express HTML
  app.use(
    (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (err && req.path.startsWith('/api')) {
        res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_BODY' });
        return;
      }
      next(err);
    }
  );

  app.use('/api', createApiRouter('node'));

  // HTTP server + WebSocket bridge for Gemini Live API (/ws/live)
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const pathname = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`).pathname;
    if (pathname === '/ws/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveAi>['live']['connect']>> | null = null;
    let isClosing = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    if (!hasValidApiKey()) {
      safeSend({
        type: 'error',
        message:
          'Administrator setup required: GEMINI_API_KEY is missing on the server. Add it in your environment settings and restart.',
      });
      clientWs.close();
      return;
    }

    // Keep WebSocket alive across mobile proxies during quiet thinking pauses
    const pingTimer = setInterval(() => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.ping();
      }
    }, 20_000);

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data?: string;
          level?: string;
          topic?: string;
          mode?: string;
          coachingMode?: 'instant' | 'flow';
          voiceName?: string;
          speechSpeed?: number;
          assameseHelp?: boolean;
          interviewRole?: string;
          challengePrompt?: string;
          lessonTitle?: string;
          lessonConcept?: string;
          commonMistakes?: string[];
          recentQuestions?: string[];
          learnerName?: string;
          isReconnect?: boolean;
          previousTurns?: { speaker: 'user' | 'ai'; text: string }[];
          ts?: number;
        };

        if (msg.type === 'ping') {
          safeSend({ type: 'pong', ts: msg.ts ?? Date.now() });
          return;
        }

        if (msg.type === 'setup') {
          const setupStartedAt = Date.now();
          if (liveSession) {
            try {
              liveSession.close();
            } catch {
              // ignore close error
            }
            liveSession = null;
          }

          const normLevel = normalizeServerLevel(msg.level);
          const coachingMode = msg.coachingMode === 'flow' ? 'flow' : 'instant';
          const systemInstruction = buildTutorSystemInstruction({
            level: normLevel,
            topic: msg.topic || 'Daily Life',
            mode: msg.mode || 'conversation',
            coachingMode,
            assameseHelp: msg.assameseHelp !== false,
            interviewRole: msg.interviewRole,
            challengePrompt: msg.challengePrompt,
            speechSpeed: msg.speechSpeed || 1,
            lessonTitle: msg.lessonTitle,
            lessonConcept: msg.lessonConcept,
            commonMistakes: msg.commonMistakes,
            recentQuestions: msg.recentQuestions,
            learnerName: msg.learnerName,
          });

          const session = await getLiveAi().live.connect({
            model: 'gemini-4-live',
            config: {
              responseModalities: [Modality.AUDIO],
              thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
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
                  safeSend({ type: 'inputTranscript', text: content.inputTranscription.text });
                }
                if (content.outputTranscription?.text) {
                  safeSend({ type: 'outputTranscript', text: content.outputTranscription.text });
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
          safeSend({
            type: 'connected',
            setupMs: Date.now() - setupStartedAt,
            reconnected: Boolean(msg.isReconnect),
          });

          if (msg.isReconnect && Array.isArray(msg.previousTurns) && msg.previousTurns.length > 0) {
            // Seamlessly restore recent conversation memory on reconnect without re-greeting
            const recentSummary = msg.previousTurns
              .slice(-8)
              .map((t) => `${t.speaker === 'user' ? 'Learner' : 'Coach'}: ${t.text}`)
              .join('\n');
            session.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `[Session reconnected silently. Do not greet again. Continue naturally from this recent conversation when the learner speaks next:\n${recentSummary}]`,
                    },
                  ],
                },
              ],
              turnComplete: false,
            });
          } else {
            // Trigger concise warm spoken greeting suited to the learner's progressive stage
            const liveGreeting =
              normLevel === 'level0'
                ? `[Voice Session Started] Greet ${msg.learnerName || 'the learner'} warmly at a lively, natural human pace in 1–2 short sentences blending ~60–70% warm Roman-script Anglo-Assamese and ~30–40% simple English (like "Hey ${msg.learnerName || 'friend'}! Kenekua asa? Welcome to Linguora AI! Aji ami ekdom easy English conversation pora start korim — ...") on "${msg.topic || 'Daily Experiences'}" and ask ONE easy opening question.`
                : normLevel === 'level1'
                  ? `[Voice Session Started] Greet ${msg.learnerName || 'the learner'} warmly at a natural human pace in 1–2 short sentences blending simple English with ~30–40% warm Roman-script Anglo-Assamese on "${msg.topic || 'Daily Experiences'}", and end with ONE friendly question.`
                  : `[Voice Session Started] Greet ${msg.learnerName || 'the learner'} warmly at a natural conversational pace in 1–2 lively English sentences on "${msg.topic || 'Daily Experiences'}", and end with ONE fresh, engaging question (avoid cliché "How are you today?").`;
            session.sendClientContent({
              turns: [
                {
                  role: 'user',
                  parts: [{ text: liveGreeting }],
                },
              ],
              turnComplete: true,
            });
          }
          return;
        }

        if (msg.type === 'contextUpdate' && liveSession) {
          const nextMode = msg.coachingMode === 'flow' ? 'flow' : 'instant';
          const instruction =
            nextMode === 'flow'
              ? '[Coaching Update] Switch to FLOW MODE: prioritize smooth, uninterrupted conversation. Do NOT pause to correct grammar aloud unless the meaning is completely unclear. Keep replies warm, natural, and concise (2 short sentences + 1 engaging question).'
              : '[Coaching Update] Switch to INSTANT COACH MODE: if the learner makes a meaningful grammar mistake, gently model one short natural correction, invite them to say it once, and continue with 1 engaging question.';
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: instruction }] }],
            turnComplete: false,
          });
          return;
        }

        if (msg.type === 'audio' && msg.data && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
          return;
        }

        if (msg.type === 'audioStreamEnd' && liveSession) {
          liveSession.sendRealtimeInput({ audioStreamEnd: true });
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
        safeSend({
          type: 'error',
          message: 'Live Voice session could not connect. Switching to Fast Voice mode.',
        });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      clearInterval(pingTimer);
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
      server: {
        middlewareMode: true,
        ws: {
          server,
          path: '/__vite_hmr',
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Linguora AI server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start Linguora AI server:', err);
  process.exit(1);
});
