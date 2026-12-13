import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import {
  buildTutorSystemInstruction,
  getLiveAi,
  hasValidApiKey,
  normalizeServerLevel,
  sanitizeVoice,
} from './apiRouter.js';

/**
 * Shared Gemini Live bridge used by both the local Node server and Vercel's
 * native WebSocket function. The Gemini API key remains server-side.
 */
export function attachLiveSocketBridge(wss: WebSocketServer): void {
  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<ReturnType<typeof getLiveAi>['live']['connect']>> | null = null;
    let isClosing = false;
    let setupStarted = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    if (!hasValidApiKey()) {
      safeSend({
        type: 'error',
        message: 'GEMINI_API_KEY is not configured on the server.',
      });
      clientWs.close();
      return;
    }

    const pingTimer = setInterval(() => {
      if (clientWs.readyState === WebSocket.OPEN) clientWs.ping();
    }, 25000);

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          data?: string;
          level?: string;
          topic?: string;
          mode?: string;
          voiceName?: string;
          speechSpeed?: number;
          assameseHelp?: boolean;
          interviewRole?: string;
          challengePrompt?: string;
          lessonTitle?: string;
          lessonConcept?: string;
          commonMistakes?: string[];
          mistakeMemory?: string[];
          learnerName?: string;
          correctionMode?: 'flow' | 'coach';
        };

        if (msg.type === 'setup') {
          if (setupStarted) return;
          setupStarted = true;

          const normLevel = normalizeServerLevel(msg.level);
          const systemInstruction = buildTutorSystemInstruction({
            level: normLevel,
            topic: msg.topic || 'Daily Life',
            mode: msg.mode || 'conversation',
            assameseHelp: msg.assameseHelp !== false,
            interviewRole: msg.interviewRole,
            challengePrompt: msg.challengePrompt,
            speechSpeed: msg.speechSpeed || 1,
            lessonTitle: msg.lessonTitle,
            lessonConcept: msg.lessonConcept,
            commonMistakes: msg.commonMistakes,
            mistakeMemory: msg.mistakeMemory,
            learnerName: msg.learnerName,
            correctionMode: msg.correctionMode || 'flow',
          });

          const session = await getLiveAi().live.connect({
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
              onopen: () => safeSend({ type: 'ready' }),
              onmessage: (message: LiveServerMessage) => {
                const content = message.serverContent;
                if (!content) return;

                if (content.interrupted) safeSend({ type: 'interrupted' });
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
                if (content.turnComplete) safeSend({ type: 'turnComplete' });
              },
              onerror: (event: ErrorEvent) => {
                safeSend({
                  type: 'error',
                  message: event.message || 'Live voice connection encountered an error.',
                });
              },
              onclose: () => {
                if (!isClosing) safeSend({ type: 'closed' });
              },
            },
          });

          if (isClosing) {
            session.close();
            return;
          }

          liveSession = session;
          safeSend({ type: 'connected' });

          session.sendClientContent({
            turns: [{
              role: 'user',
              parts: [{
                text: `[Voice Session Started] Greet ${msg.learnerName || 'the learner'} warmly in natural spoken English suited for ${normLevel} on "${msg.topic || 'Daily Life'}", and ask one friendly opening question so they can start speaking immediately.`,
              }],
            }],
            turnComplete: true,
          });
          return;
        }

        if (msg.type === 'audio' && msg.data && liveSession) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
          return;
        }

        if (msg.type === 'stop') {
          isClosing = true;
          liveSession?.close();
          liveSession = null;
          clientWs.close();
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error('[Linguora Live WS Error]', message);
        safeSend({
          type: 'error',
          message: 'Live Voice could not connect. Switching to the backup speaking mode.',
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
          // The remote session may already have closed.
        }
        liveSession = null;
      }
    });

    clientWs.on('error', (error) => {
      console.warn('[Linguora Client WS Error]', error.message);
    });
  });
}
