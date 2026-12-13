import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  BookOpen,
  Check,
  Headphones,
  Loader2,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Square,
  Volume2,
} from 'lucide-react';
import {
  AI_VOICES,
  ANGLO_ASSAMESE_EXAMPLES,
  CONVERSATION_TOPICS,
  getNextRecommendedLesson,
  LEARNING_LEVELS,
  SMART_CONVERSATION_STARTERS,
} from '../data/curriculum';
import {
  ConversationEngineMode,
  EnglishCorrection,
  LearningLevel,
  LessonUnit,
  ServerHealthInfo,
  SessionMode,
  SuggestedVocab,
  TranscriptMessage,
  UserProfile,
  VoiceStatus,
} from '../types';
import { safeApiFetch } from '../utils/apiClient';
import {
  blobToBase64,
  float32ToPcm16Base64,
  pcm16Base64ToFloat32,
  pcmBase64ChunksToWavBase64,
  playBase64Audio,
  resampleFloat32,
  speakAssameseWithFallback,
  speakTextWithTTS,
  stopActiveAudioPlayback,
} from '../utils/audioUtils';
import { AudioWaveform } from './AudioWaveform';

interface SpeakingRoomProps {
  profile: UserProfile;
  topic: string;
  sessionMode: SessionMode;
  interviewRole?: string;
  challengePrompt?: string;
  activeLesson?: LessonUnit | null;
  onUpdatePreferences: (
    patch: Partial<
      Pick<UserProfile, 'level' | 'preferredTopic' | 'preferredVoice' | 'speechSpeed' | 'assameseHelp'>
    >
  ) => void;
  onSelectTopic: (topic: string) => void;
  onOpenAssessment: () => void;
  onOpenTodaysLesson: () => void;
  onSaveWord: (vocab: SuggestedVocab) => Promise<void>;
  onRecordMistake: (mistakeCategory: string) => void;
  onSessionComplete: (payload: {
    mode: SessionMode;
    topic: string;
    level: LearningLevel;
    durationSeconds: number;
    transcript: TranscriptMessage[];
    correctionsCount: number;
  }) => Promise<void>;
}

interface ConverseApiResponse {
  spokenReply: string;
  assameseHelper?: string;
  assameseScript?: string;
  correction?: EnglishCorrection;
  suggestedVocab?: SuggestedVocab & { include?: boolean };
}

const LIVE_CONNECT_TIMEOUT_MS = 8000;

export const SpeakingRoom: React.FC<SpeakingRoomProps> = ({
  profile,
  topic,
  sessionMode,
  interviewRole,
  challengePrompt,
  activeLesson,
  onUpdatePreferences,
  onSelectTopic,
  onOpenAssessment,
  onOpenTodaysLesson,
  onSaveWord,
  onRecordMistake,
  onSessionComplete,
}) => {
  const [serverHealth, setServerHealth] = useState<ServerHealthInfo | null>(null);
  const [engineMode, setEngineMode] = useState<ConversationEngineMode>('continuous');
  const [isActive, setIsActive] = useState(false);
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [isTapRecording, setIsTapRecording] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [liveSubtitle, setLiveSubtitle] = useState('');
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [textInput, setTextInput] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [replayingSpeed, setReplayingSpeed] = useState<'slow' | 'normal' | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [savedWordSet, setSavedWordSet] = useState<Record<string, boolean>>({});
  const [lastAiAudio, setLastAiAudio] = useState<{ base64: string; mimeType: string; text: string } | null>(null);

  // Refs to prevent stale closures inside Web Audio / WebSocket callbacks
  const isActiveRef = useRef(false);
  const mutedRef = useRef(false);
  const statusRef = useRef<VoiceStatus>('idle');
  const engineModeRef = useRef<ConversationEngineMode>('continuous');
  const audioLevelRef = useRef(0);
  const sessionStartMsRef = useRef<number>(0);
  const messagesRef = useRef<TranscriptMessage[]>([]);
  const sendGuidedTurnRef = useRef<(userText: string, isGreeting?: boolean) => Promise<void>>(
    async () => {}
  );
  const startContinuousCycleRef = useRef<() => Promise<void>>(async () => {});

  // Live API WebSocket & Audio refs
  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectTimeoutRef = useRef<number | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const liveAiChunksRef = useRef<string[]>([]);
  const liveAiTranscriptRef = useRef<string>('');
  const liveUserTranscriptRef = useRef<string>('');

  // Guided Continuous & Tap-to-Talk Voice Pipeline refs
  const guidedRecorderRef = useRef<MediaRecorder | null>(null);
  const guidedChunksRef = useRef<Blob[]>([]);
  const vadRafRef = useRef<number | null>(null);
  const vadAnalyserRef = useRef<AnalyserNode | null>(null);
  const vadSpeechStartedRef = useRef(false);
  const vadLastLoudTimeRef = useRef(0);
  const manualStopSubmitRef = useRef(false);

  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  // Pre-check backend capabilities (/api/health) so we never hang on Live WS when deployed on Vercel
  useEffect(() => {
    let cancelled = false;
    const checkHealth = async () => {
      try {
        const health = await safeApiFetch<ServerHealthInfo>('/api/health', { timeoutMs: 8000 });
        if (cancelled) return;
        setServerHealth(health);
        if (health.liveSupported && health.hasApiKey) {
          setEngineMode('live');
          engineModeRef.current = 'live';
        } else {
          setEngineMode('continuous');
          engineModeRef.current = 'continuous';
        }
        if (!health.hasApiKey) {
          setErrorBanner(
            'The server is missing GEMINI_API_KEY. Add GEMINI_API_KEY in your environment variables to enable AI speaking.'
          );
        }
      } catch {
        if (cancelled) return;
        setEngineMode('continuous');
        engineModeRef.current = 'continuous';
      }
    };
    void checkHealth();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    engineModeRef.current = engineMode;
  }, [engineMode]);

  useEffect(() => {
    messagesRef.current = messages;
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, liveSubtitle, liveUserDraft]);

  // Session timer
  useEffect(() => {
    if (!isActive) return;
    const interval = window.setInterval(() => {
      setElapsedSeconds(Math.floor((Date.now() - sessionStartMsRef.current) / 1000));
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isActive]);

  const clearLiveConnectTimeout = useCallback(() => {
    if (wsConnectTimeoutRef.current !== null) {
      window.clearTimeout(wsConnectTimeoutRef.current);
      wsConnectTimeoutRef.current = null;
    }
  }, []);

  const stopLivePlaybackQueue = useCallback(() => {
    activeSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {
        // already stopped
      }
    });
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextPlayTimeRef.current = outputCtxRef.current.currentTime;
    }
  }, []);

  const cleanupAudioAndSockets = useCallback(() => {
    clearLiveConnectTimeout();

    if (vadRafRef.current) {
      cancelAnimationFrame(vadRafRef.current);
      vadRafRef.current = null;
    }
    if (guidedRecorderRef.current && guidedRecorderRef.current.state !== 'inactive') {
      try {
        guidedRecorderRef.current.onstop = null;
        guidedRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    guidedRecorderRef.current = null;
    vadAnalyserRef.current = null;
    setIsTapRecording(false);

    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    stopLivePlaybackQueue();
    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }

    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.onclose = null;
        wsRef.current.onerror = null;
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }

    stopActiveAudioPlayback();
    audioLevelRef.current = 0;
  }, [clearLiveConnectTimeout, stopLivePlaybackQueue]);

  useEffect(() => {
    return () => {
      isActiveRef.current = false;
      cleanupAudioAndSockets();
    };
  }, [cleanupAudioAndSockets]);

  // Background grammar/Anglo-Assamese correction analyzer for Gemini Live turns
  const analyzeUtteranceInBackground = useCallback(
    async (messageId: string, userText: string) => {
      if (!userText || userText.trim().length < 3) return;
      try {
        const data = await safeApiFetch<{ correction?: EnglishCorrection }>('/api/analyze-turn', {
          method: 'POST',
          body: {
            userText,
            level: profile.level,
            assameseHelp: profile.assameseHelp,
          },
          timeoutMs: 18000,
        });
        if (data.correction?.hasMistake) {
          setMessages((prev) =>
            prev.map((m) => (m.id === messageId ? { ...m, correction: data.correction } : m))
          );
          if (data.correction.mistakeCategory) {
            onRecordMistake(data.correction.mistakeCategory);
          }
        }
      } catch {
        // non-blocking enrichment
      }
    },
    [profile.level, profile.assameseHelp, onRecordMistake]
  );

  // Schedule 24kHz PCM audio chunk from Gemini Live API cleanly without gaps
  const scheduleLiveAudioChunk = useCallback(
    (base64Pcm: string) => {
      if (!outputCtxRef.current) {
        outputCtxRef.current = new AudioContext({ sampleRate: 24000 });
        nextPlayTimeRef.current = outputCtxRef.current.currentTime;
      }
      const ctx = outputCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      const float32 = pcm16Base64ToFloat32(base64Pcm);
      if (!float32.length) return;

      let sumSq = 0;
      for (let i = 0; i < float32.length; i += 4) {
        sumSq += float32[i] * float32[i];
      }
      const rms = Math.sqrt(sumSq / Math.max(1, float32.length / 4));
      audioLevelRef.current = Math.min(1, rms * 4.5);

      const buffer = ctx.createBuffer(1, float32.length, 24000);
      buffer.copyToChannel(float32, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = Math.min(1.25, Math.max(0.8, profile.speechSpeed));
      source.connect(ctx.destination);

      const startTime = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
      source.start(startTime);
      nextPlayTimeRef.current = startTime + buffer.duration / source.playbackRate.value;

      activeSourcesRef.current.push(source);
      source.onended = () => {
        activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
        if (activeSourcesRef.current.length === 0 && isActiveRef.current && statusRef.current === 'speaking') {
          audioLevelRef.current = 0;
          setStatus('listening');
        }
      };

      setStatus('speaking');
      liveAiChunksRef.current.push(base64Pcm);
    },
    [profile.speechSpeed]
  );

  // Helper to obtain or reuse microphone stream
  const ensureMicStream = useCallback(async (): Promise<MediaStream> => {
    const current = micStreamRef.current;
    if (current && current.getAudioTracks().some((t) => t.readyState === 'live')) {
      return current;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    micStreamRef.current = stream;
    return stream;
  }, []);

  // Process recorded audio blob via /api/transcribe -> sendGuidedTurnRef
  const transcribeAndSendBlob = useCallback(async (blob: Blob, mimeType: string) => {
    setStatus('thinking');
    setLiveSubtitle('Listening carefully to what you said...');
    try {
      const audioBase64 = await blobToBase64(blob);
      const trData = await safeApiFetch<{ transcript?: string }>('/api/transcribe', {
        method: 'POST',
        body: { audioBase64, mimeType },
        timeoutMs: 25000,
      });

      const spokenText = (trData.transcript || '').trim();
      if (!spokenText) {
        setLiveSubtitle('I could not hear words clearly—please speak again a little closer to the mic.');
        setStatus('listening');
        if (isActiveRef.current && engineModeRef.current === 'continuous') {
          void startContinuousCycleRef.current();
        }
        return;
      }

      await sendGuidedTurnRef.current(spokenText, false);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Voice processing failed. Please try again.');
      setStatus('listening');
      if (isActiveRef.current && engineModeRef.current === 'continuous') {
        window.setTimeout(() => void startContinuousCycleRef.current(), 1500);
      }
    }
  }, []);

  // ---------- CONTINUOUS VOICE PIPELINE (Hands-Free Auto-VAD) ----------
  const startContinuousListeningCycle = useCallback(async () => {
    if (!isActiveRef.current || engineModeRef.current !== 'continuous') return;
    if (mutedRef.current) {
      setStatus('listening');
      return;
    }

    try {
      const stream = await ensureMicStream();

      if (!inputCtxRef.current || inputCtxRef.current.state === 'closed') {
        inputCtxRef.current = new AudioContext();
      }
      const ctx = inputCtxRef.current;
      if (ctx.state === 'suspended') await ctx.resume();

      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      vadAnalyserRef.current = analyser;

      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      guidedChunksRef.current = [];
      vadSpeechStartedRef.current = false;
      manualStopSubmitRef.current = false;
      vadLastLoudTimeRef.current = Date.now();

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) guidedChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        if (vadRafRef.current) {
          cancelAnimationFrame(vadRafRef.current);
          vadRafRef.current = null;
        }
        if (!isActiveRef.current || engineModeRef.current !== 'continuous') return;
        if (mutedRef.current && !manualStopSubmitRef.current) {
          setStatus('listening');
          return;
        }

        const blob = new Blob(guidedChunksRef.current, { type: mimeType });
        if (blob.size < 600 || (!vadSpeechStartedRef.current && !manualStopSubmitRef.current)) {
          if (isActiveRef.current && !mutedRef.current) {
            window.setTimeout(() => void startContinuousCycleRef.current(), 250);
          }
          return;
        }

        await transcribeAndSendBlob(blob, mimeType);
      };

      recorder.start(250);
      guidedRecorderRef.current = recorder;
      setStatus('listening');

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      const detectLoop = () => {
        if (
          !isActiveRef.current ||
          engineModeRef.current !== 'continuous' ||
          !vadAnalyserRef.current ||
          guidedRecorderRef.current?.state !== 'recording'
        ) {
          return;
        }
        vadAnalyserRef.current.getByteTimeDomainData(dataArray);
        let sumSq = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const v = (dataArray[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / dataArray.length);
        audioLevelRef.current = mutedRef.current ? 0 : Math.min(1, rms * 5.2);

        const now = Date.now();
        if (!mutedRef.current && rms > 0.022) {
          vadSpeechStartedRef.current = true;
          vadLastLoudTimeRef.current = now;
        } else if (vadSpeechStartedRef.current && now - vadLastLoudTimeRef.current > 1650) {
          guidedRecorderRef.current?.stop();
          return;
        }

        vadRafRef.current = requestAnimationFrame(detectLoop);
      };
      vadRafRef.current = requestAnimationFrame(detectLoop);
    } catch {
      setErrorBanner(
        'Microphone access was denied. Allow microphone permission in your browser settings or type below.'
      );
      setStatus('error');
    }
  }, [ensureMicStream, transcribeAndSendBlob]);

  useEffect(() => {
    startContinuousCycleRef.current = startContinuousListeningCycle;
  }, [startContinuousListeningCycle]);

  // ---------- TAP-TO-TALK RECORDING ----------
  const handleTapToTalkToggle = useCallback(async () => {
    if (statusRef.current === 'thinking' || statusRef.current === 'speaking') {
      stopActiveAudioPlayback();
    }

    if (isTapRecording) {
      setIsTapRecording(false);
      if (guidedRecorderRef.current && guidedRecorderRef.current.state === 'recording') {
        manualStopSubmitRef.current = true;
        guidedRecorderRef.current.stop();
      }
      return;
    }

    setErrorBanner(null);
    if (!isActiveRef.current) {
      sessionStartMsRef.current = Date.now();
      setIsActive(true);
      isActiveRef.current = true;
    }

    try {
      const stream = await ensureMicStream();
      const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
      const recorder = new MediaRecorder(stream, { mimeType });
      guidedChunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) guidedChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        setIsTapRecording(false);
        audioLevelRef.current = 0;
        const blob = new Blob(guidedChunksRef.current, { type: mimeType });
        if (blob.size < 450) {
          setLiveSubtitle('Tap the microphone, speak your sentence, and tap again to send.');
          setStatus('listening');
          return;
        }
        await transcribeAndSendBlob(blob, mimeType);
      };

      recorder.start(200);
      guidedRecorderRef.current = recorder;
      setIsTapRecording(true);
      setStatus('listening');
      audioLevelRef.current = 0.45;
      setLiveSubtitle('Recording... speak in English, Assamese, or Anglo-Assamese, then tap Stop to send.');
    } catch {
      setErrorBanner('Microphone access is needed for Tap-to-Talk, or you can type below.');
      setStatus('error');
    }
  }, [ensureMicStream, isTapRecording, transcribeAndSendBlob]);

  // ---------- SEND TURN (Continuous + Tap-to-Talk + Text Fallback) ----------
  const sendGuidedTurn = useCallback(
    async (userText: string, isGreeting = false) => {
      setErrorBanner(null);
      setAudioNotice(null);
      setStatus('thinking');

      const userMsgId = `u_${Date.now()}`;
      if (!isGreeting) {
        const userMsg: TranscriptMessage = {
          id: userMsgId,
          role: 'user',
          text: userText,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, userMsg]);
      }

      try {
        const historyPayload = messagesRef.current.slice(-12).map((m) => ({
          role: m.role,
          text: m.text,
        }));

        const data = await safeApiFetch<ConverseApiResponse>('/api/converse', {
          method: 'POST',
          body: {
            userMessage: userText,
            history: historyPayload,
            level: profile.level,
            topic,
            mode: sessionMode,
            assameseHelp: profile.assameseHelp,
            interviewRole,
            challengePrompt,
            speechSpeed: profile.speechSpeed,
            lessonTitle: activeLesson?.title,
            lessonConcept: activeLesson?.conceptSummary,
            commonMistakes: profile.commonMistakes || [],
            isGreeting,
          },
          timeoutMs: 30000,
        });

        if (!data.spokenReply) {
          throw new Error('SpeakUp AI returned an empty reply. Please try again.');
        }

        if (!isGreeting && data.correction?.hasMistake) {
          setMessages((prev) =>
            prev.map((m) => (m.id === userMsgId ? { ...m, correction: data.correction } : m))
          );
          if (data.correction.mistakeCategory) {
            onRecordMistake(data.correction.mistakeCategory);
          }
        }

        const aiMsgId = `a_${Date.now()}`;
        const aiMsg: TranscriptMessage = {
          id: aiMsgId,
          role: 'ai',
          text: data.spokenReply,
          timestamp: Date.now(),
          assameseHelper: data.assameseHelper?.trim() || undefined,
          assameseScript: data.assameseScript?.trim() || undefined,
          suggestedVocab: data.suggestedVocab?.include ? data.suggestedVocab : undefined,
        };
        setMessages((prev) => [...prev, aiMsg]);
        setLiveSubtitle(data.spokenReply);

        // Speak reply aloud with Gemini TTS
        setStatus('speaking');
        audioLevelRef.current = 0.55;
        try {
          const ttsRes = await speakTextWithTTS(data.spokenReply, {
            voiceName: profile.preferredVoice,
            level: profile.level,
            speechSpeed: profile.speechSpeed,
            language: 'english',
          });
          setLastAiAudio({ base64: ttsRes.audioBase64, mimeType: ttsRes.mimeType, text: data.spokenReply });
          setMessages((prev) =>
            prev.map((m) =>
              m.id === aiMsgId
                ? { ...m, audioBase64: ttsRes.audioBase64, audioMimeType: ttsRes.mimeType }
                : m
            )
          );
        } catch (ttsErr) {
          setAudioNotice(
            ttsErr instanceof Error
              ? `Voice playback note: ${ttsErr.message}`
              : 'Voice audio could not play automatically—tap Replay on the message.'
          );
        }

        audioLevelRef.current = 0;
        if (isActiveRef.current && engineModeRef.current === 'continuous') {
          void startContinuousCycleRef.current();
        } else if (isActiveRef.current && engineModeRef.current === 'tap') {
          setStatus('listening');
        } else {
          setStatus('idle');
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Something went wrong during the conversation.'
        );
        setStatus(isActiveRef.current ? 'listening' : 'idle');
      }
    },
    [
      profile.level,
      profile.assameseHelp,
      profile.preferredVoice,
      profile.speechSpeed,
      profile.commonMistakes,
      topic,
      sessionMode,
      interviewRole,
      challengePrompt,
      activeLesson?.title,
      activeLesson?.conceptSummary,
      onRecordMistake,
    ]
  );

  useEffect(() => {
    sendGuidedTurnRef.current = sendGuidedTurn;
  }, [sendGuidedTurn]);

  // ---------- FALLBACK FROM LIVE TO CONTINUOUS MODE ----------
  const fallbackFromLiveToContinuous = useCallback(
    (reason: string) => {
      cleanupAudioAndSockets();
      setEngineMode('continuous');
      engineModeRef.current = 'continuous';
      setAudioNotice(reason);
      if (isActiveRef.current) {
        setLiveSubtitle('Switched to Continuous Voice Mode—SpeakUp AI is greeting you...');
        void sendGuidedTurnRef.current('', true);
      }
    },
    [cleanupAudioAndSockets]
  );

  // ---------- START LIVE API CONVERSATION (with strict 8s timeout + Retry + fallback) ----------
  const startLiveSession = useCallback(async () => {
    setErrorBanner(null);
    setAudioNotice(null);

    if (serverHealth && !serverHealth.liveSupported) {
      fallbackFromLiveToContinuous(
        'Live WebSocket voice is not supported on serverless hosting—using Continuous Voice Mode instead.'
      );
      return;
    }

    setStatus('connecting');
    setLiveSubtitle('Connecting to SpeakUp AI Live Voice (up to 8 seconds)...');
    setLiveUserDraft('');
    liveAiChunksRef.current = [];
    liveAiTranscriptRef.current = '';
    liveUserTranscriptRef.current = '';

    try {
      const stream = await ensureMicStream();

      const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      let connectedOnce = false;

      // Enforce hard timeout so Connecting never hangs forever
      clearLiveConnectTimeout();
      wsConnectTimeoutRef.current = window.setTimeout(() => {
        if (!connectedOnce && isActiveRef.current) {
          fallbackFromLiveToContinuous(
            'Live Voice connection timed out after 8 seconds. Switched automatically to Continuous Voice Mode.'
          );
        }
      }, LIVE_CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'setup',
            level: profile.level,
            topic,
            mode: sessionMode,
            voiceName: profile.preferredVoice,
            speechSpeed: profile.speechSpeed,
            assameseHelp: profile.assameseHelp,
            interviewRole,
            challengePrompt,
            lessonTitle: activeLesson?.title,
            lessonConcept: activeLesson?.conceptSummary,
            commonMistakes: profile.commonMistakes || [],
          })
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data as string) as {
            type: string;
            data?: string;
            text?: string;
            message?: string;
          };

          if (msg.type === 'connected') {
            connectedOnce = true;
            clearLiveConnectTimeout();
            setStatus('thinking');
            setLiveSubtitle('SpeakUp AI is greeting you...');

            const inputCtx = new AudioContext({ sampleRate: 16000 });
            inputCtxRef.current = inputCtx;
            const source = inputCtx.createMediaStreamSource(stream);
            const processor = inputCtx.createScriptProcessor(4096, 1, 1);
            processorRef.current = processor;

            processor.onaudioprocess = (e) => {
              if (!isActiveRef.current || ws.readyState !== WebSocket.OPEN) return;
              const rawInput = e.inputBuffer.getChannelData(0);

              let sumSq = 0;
              for (let i = 0; i < rawInput.length; i += 4) {
                sumSq += rawInput[i] * rawInput[i];
              }
              const rms = Math.sqrt(sumSq / Math.max(1, rawInput.length / 4));
              if (statusRef.current === 'listening') {
                audioLevelRef.current = mutedRef.current ? 0 : Math.min(1, rms * 5.5);
              }

              if (mutedRef.current) return;

              const pcmFloat =
                inputCtx.sampleRate === 16000
                  ? rawInput
                  : resampleFloat32(rawInput, inputCtx.sampleRate, 16000);
              const base64 = float32ToPcm16Base64(pcmFloat);
              ws.send(JSON.stringify({ type: 'audio', data: base64 }));
            };

            source.connect(processor);
            processor.connect(inputCtx.destination);
            return;
          }

          if (msg.type === 'inputTranscript' && msg.text) {
            liveUserTranscriptRef.current = `${liveUserTranscriptRef.current} ${msg.text}`.trim();
            setLiveUserDraft(liveUserTranscriptRef.current);
            return;
          }

          if (msg.type === 'outputTranscript' && msg.text) {
            if (liveUserTranscriptRef.current.trim()) {
              const committedUser = liveUserTranscriptRef.current.trim();
              liveUserTranscriptRef.current = '';
              setLiveUserDraft('');
              const uId = `u_${Date.now()}`;
              setMessages((prev) => [
                ...prev,
                { id: uId, role: 'user', text: committedUser, timestamp: Date.now() },
              ]);
              void analyzeUtteranceInBackground(uId, committedUser);
            }

            liveAiTranscriptRef.current = `${liveAiTranscriptRef.current} ${msg.text}`.trim();
            setLiveSubtitle(liveAiTranscriptRef.current);
            return;
          }

          if (msg.type === 'audio' && msg.data) {
            if (liveUserTranscriptRef.current.trim()) {
              const committedUser = liveUserTranscriptRef.current.trim();
              liveUserTranscriptRef.current = '';
              setLiveUserDraft('');
              const uId = `u_${Date.now()}`;
              setMessages((prev) => [
                ...prev,
                { id: uId, role: 'user', text: committedUser, timestamp: Date.now() },
              ]);
              void analyzeUtteranceInBackground(uId, committedUser);
            }
            scheduleLiveAudioChunk(msg.data);
            return;
          }

          if (msg.type === 'interrupted') {
            stopLivePlaybackQueue();
            setStatus('listening');
            return;
          }

          if (msg.type === 'turnComplete') {
            const committedAi = liveAiTranscriptRef.current.trim();
            const chunks = [...liveAiChunksRef.current];
            liveAiTranscriptRef.current = '';
            liveAiChunksRef.current = [];

            let wavBase64: string | undefined;
            if (chunks.length > 0) {
              wavBase64 = pcmBase64ChunksToWavBase64(chunks, 24000);
              setLastAiAudio({
                base64: wavBase64,
                mimeType: 'audio/wav',
                text: committedAi || 'Latest AI voice response',
              });
            }

            if (committedAi) {
              setMessages((prev) => [
                ...prev,
                {
                  id: `a_${Date.now()}`,
                  role: 'ai',
                  text: committedAi,
                  timestamp: Date.now(),
                  audioBase64: wavBase64,
                  audioMimeType: wavBase64 ? 'audio/wav' : undefined,
                },
              ]);
            }

            if (activeSourcesRef.current.length === 0 && isActiveRef.current) {
              setStatus('listening');
            }
            return;
          }

          if (msg.type === 'error') {
            fallbackFromLiveToContinuous(
              `Live Voice unavailable (${msg.message || 'connection error'}). Switched to Continuous Voice Mode.`
            );
          }
        } catch {
          // ignore malformed ws frame
        }
      };

      ws.onerror = () => {
        if (!connectedOnce && isActiveRef.current) {
          fallbackFromLiveToContinuous(
            'Could not open Live Voice WebSocket. Switched automatically to Continuous Voice Mode.'
          );
        }
      };

      ws.onclose = () => {
        if (!connectedOnce && isActiveRef.current) {
          fallbackFromLiveToContinuous(
            'Live Voice closed before connecting. Switched automatically to Continuous Voice Mode.'
          );
        }
      };
    } catch {
      clearLiveConnectTimeout();
      setErrorBanner(
        'Microphone permission is required for voice conversations. Allow microphone access or type a sentence below to practice.'
      );
      setIsActive(false);
      isActiveRef.current = false;
      setStatus('error');
    }
  }, [
    serverHealth,
    ensureMicStream,
    clearLiveConnectTimeout,
    fallbackFromLiveToContinuous,
    profile.level,
    profile.preferredVoice,
    profile.speechSpeed,
    profile.assameseHelp,
    profile.commonMistakes,
    topic,
    sessionMode,
    interviewRole,
    challengePrompt,
    activeLesson?.title,
    activeLesson?.conceptSummary,
    analyzeUtteranceInBackground,
    scheduleLiveAudioChunk,
    stopLivePlaybackQueue,
  ]);

  const handleStartConversation = async () => {
    setErrorBanner(null);
    setAudioNotice(null);
    setMessages([]);
    setLastAiAudio(null);
    setElapsedSeconds(0);
    sessionStartMsRef.current = Date.now();
    setIsActive(true);
    isActiveRef.current = true;
    setMuted(false);
    mutedRef.current = false;

    if (engineMode === 'live') {
      await startLiveSession();
    } else {
      await sendGuidedTurnRef.current('', true);
    }
  };

  const handleRetryLive = async () => {
    cleanupAudioAndSockets();
    setEngineMode('live');
    engineModeRef.current = 'live';
    if (!isActiveRef.current) {
      sessionStartMsRef.current = Date.now();
      setIsActive(true);
      isActiveRef.current = true;
    }
    await startLiveSession();
  };

  const handleEndConversation = async () => {
    const duration = Math.max(1, Math.floor((Date.now() - sessionStartMsRef.current) / 1000));
    const finalTranscript = [...messagesRef.current];
    const correctionsCount = finalTranscript.filter((m) => m.correction?.hasMistake).length;

    isActiveRef.current = false;
    setIsActive(false);
    setStatus('idle');
    setLiveSubtitle('');
    setLiveUserDraft('');
    cleanupAudioAndSockets();

    if (finalTranscript.length > 0) {
      await onSessionComplete({
        mode: sessionMode,
        topic,
        level: profile.level,
        durationSeconds: duration,
        transcript: finalTranscript,
        correctionsCount,
      });
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (engineMode === 'continuous' && isActive) {
      if (next && guidedRecorderRef.current?.state === 'recording') {
        vadSpeechStartedRef.current = false;
        manualStopSubmitRef.current = false;
        guidedRecorderRef.current.stop();
      } else if (!next && status === 'listening') {
        void startContinuousCycleRef.current();
      }
    }
  };

  const handleReplayLastAi = async (speed: number, speedTag: 'slow' | 'normal') => {
    if (replayingSpeed) return;
    const latestAi = [...messages].reverse().find((m) => m.role === 'ai');
    if (!lastAiAudio && !latestAi) return;

    setReplayingSpeed(speedTag);
    try {
      if (lastAiAudio?.base64) {
        await playBase64Audio(lastAiAudio.base64, lastAiAudio.mimeType, speed);
      } else if (latestAi) {
        const res = await speakTextWithTTS(latestAi.text, {
          voiceName: profile.preferredVoice,
          level: profile.level,
          speechSpeed: speed,
          language: 'english',
        });
        setLastAiAudio({ base64: res.audioBase64, mimeType: res.mimeType, text: latestAi.text });
      }
    } catch {
      setErrorBanner('Could not replay the AI voice right now.');
    } finally {
      setReplayingSpeed(null);
    }
  };

  const handleSpeakPhrase = async (
    id: string,
    text: string,
    speed: number,
    existingAudio?: string,
    existingMime?: string
  ) => {
    setPlayingId(id);
    setAudioNotice(null);
    try {
      if (existingAudio) {
        await playBase64Audio(existingAudio, existingMime || 'audio/wav', speed);
      } else {
        await speakTextWithTTS(text, {
          voiceName: profile.preferredVoice,
          level: profile.level,
          speechSpeed: speed,
          language: 'english',
        });
      }
    } catch (err) {
      setAudioNotice(err instanceof Error ? err.message : 'Could not play English audio.');
    } finally {
      setPlayingId(null);
    }
  };

  const handleSpeakAssamese = async (id: string, assameseText: string) => {
    setPlayingId(id);
    setAudioNotice(null);
    try {
      const res = await speakAssameseWithFallback(assameseText, {
        voiceName: profile.preferredVoice,
        speechSpeed: 0.9,
      });
      if (res.note) setAudioNotice(res.note);
    } finally {
      setPlayingId(null);
    }
  };

  const handleSendTextMessage = async (customText?: string) => {
    const content = (customText ?? textInput).trim();
    if (!content) return;
    setTextInput('');
    setErrorBanner(null);

    if (isActive && engineMode === 'live' && wsRef.current?.readyState === WebSocket.OPEN) {
      const uId = `u_${Date.now()}`;
      setMessages((prev) => [...prev, { id: uId, role: 'user', text: content, timestamp: Date.now() }]);
      wsRef.current.send(JSON.stringify({ type: 'text', text: content }));
      setStatus('thinking');
      void analyzeUtteranceInBackground(uId, content);
      return;
    }

    if (!isActive) {
      sessionStartMsRef.current = Date.now();
      setIsActive(true);
      isActiveRef.current = true;
      if (engineMode === 'live') {
        setEngineMode('continuous');
        engineModeRef.current = 'continuous';
      }
    } else if (guidedRecorderRef.current?.state === 'recording') {
      vadSpeechStartedRef.current = false;
      manualStopSubmitRef.current = false;
      guidedRecorderRef.current.stop();
    }

    await sendGuidedTurnRef.current(content, false);
  };

  const handleSendCurrentContinuousRecording = () => {
    if (engineMode === 'continuous' && guidedRecorderRef.current?.state === 'recording') {
      vadSpeechStartedRef.current = true;
      manualStopSubmitRef.current = true;
      guidedRecorderRef.current.stop();
    }
  };

  const handleSaveSuggestedWord = async (vocab: SuggestedVocab) => {
    await onSaveWord(vocab);
    setSavedWordSet((prev) => ({ ...prev, [vocab.word.toLowerCase()]: true }));
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const statusLabel: Record<VoiceStatus, string> = {
    idle: 'Ready to speak',
    connecting: 'Connecting...',
    listening:
      engineMode === 'tap'
        ? isTapRecording
          ? 'Recording — Tap to Send'
          : 'Tap mic to speak'
        : muted
          ? 'Microphone paused'
          : 'Listening',
    thinking: 'Thinking',
    speaking: 'Speaking',
    error: 'Microphone needed',
  };

  const currentLevelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];
  const recommendedLesson = getNextRecommendedLesson(profile.completedLessons || [], profile.level);

  return (
    <div className="space-y-6 pb-8">
      {/* Main Voice Studio Stage + Live Transcript Split on Desktop */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left / Primary Voice Studio Panel */}
        <section className="xl:col-span-7 flex flex-col justify-between rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-8 shadow-sm">
          {/* Top Context Row */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                Let&apos;s Speak English!
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                Speak in English, Assamese, or Anglo-Assamese—your patient AI teacher guides every sentence.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onOpenTodaysLesson}
                className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition-colors whitespace-nowrap flex items-center gap-1.5"
              >
                <BookOpen className="w-3.5 h-3.5" />
                Today&apos;s Lesson
              </button>
              <button
                type="button"
                onClick={onOpenAssessment}
                className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                Check Level
              </button>
              <button
                type="button"
                onClick={() => setShowSettings((s) => !s)}
                aria-expanded={showSettings}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Voice and tutor settings"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Unboxed Session Metadata Strip */}
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-200">
              {currentLevelMeta.shortLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {activeLesson
                ? `Lesson: ${activeLesson.shortTitle}`
                : sessionMode === 'interview'
                  ? `Interview: ${interviewRole || 'General'}`
                  : `Topic: ${topic}`}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Mode:{' '}
              {engineMode === 'live'
                ? 'Live Voice'
                : engineMode === 'continuous'
                  ? 'Continuous'
                  : 'Tap-to-Talk'}
            </span>
            {isActive && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num text-indigo-600 dark:text-indigo-400 font-medium">
                  {formatTimer(elapsedSeconds)}
                </span>
              </>
            )}
          </div>

          {/* Voice Mode Quick Switcher (disabled while live session active) */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
              <button
                type="button"
                disabled={isActive || (serverHealth !== null && !serverHealth.liveSupported)}
                onClick={() => setEngineMode('live')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                  engineMode === 'live'
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Live Voice
              </button>
              <button
                type="button"
                disabled={isActive}
                onClick={() => setEngineMode('continuous')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                  engineMode === 'continuous'
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Continuous
              </button>
              <button
                type="button"
                disabled={isActive}
                onClick={() => setEngineMode('tap')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                  engineMode === 'tap'
                    ? 'bg-white dark:bg-indigo-600 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Tap-to-Talk
              </button>
            </div>

            {serverHealth && !serverHealth.liveSupported && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                Continuous &amp; Tap-to-Talk active on serverless host
              </span>
            )}
          </div>

          {/* Expandable Tutor Settings Drawer */}
          {showSettings && (
            <div className="mt-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/70 p-4 space-y-4">
              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                  English Learning Level
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {LEARNING_LEVELS.map((lvl) => (
                    <button
                      key={lvl.id}
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({ level: lvl.id, speechSpeed: lvl.defaultSpeed })
                      }
                      className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        profile.level === lvl.id
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      {lvl.badge}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {currentLevelMeta.label}: {currentLevelMeta.description}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-700/60">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                    Conversation Topic
                  </label>
                  <select
                    value={topic}
                    onChange={(e) => {
                      onSelectTopic(e.target.value);
                      onUpdatePreferences({ preferredTopic: e.target.value });
                    }}
                    className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {CONVERSATION_TOPICS.map((t) => (
                      <option key={t.id} value={t.name}>
                        {t.name}
                      </option>
                    ))}
                  </select>

                  <div className="mt-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Assamese Support
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={profile.assameseHelp}
                      onClick={() => onUpdatePreferences({ assameseHelp: !profile.assameseHelp })}
                      className={`min-h-[32px] px-3 rounded-lg text-xs font-medium transition-colors ${
                        profile.assameseHelp
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {profile.assameseHelp ? 'Enabled' : 'Off'}
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                      AI Tutor Voice
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {AI_VOICES.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => onUpdatePreferences({ preferredVoice: v.id })}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                            profile.preferredVoice === v.id
                              ? 'bg-slate-900 dark:bg-indigo-600 text-white'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {v.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        Speaking Speed
                      </label>
                      <span className="text-xs font-mono-num text-indigo-600 dark:text-indigo-400">
                        {profile.speechSpeed.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.8}
                      max={1.15}
                      step={0.05}
                      value={profile.speechSpeed}
                      onChange={(e) => onUpdatePreferences({ speechSpeed: Number(e.target.value) })}
                      className="w-full accent-indigo-600"
                    />
                    <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                      <span>Slow (0.8x)</span>
                      <span>Normal (1.0x)</span>
                      <span>Fluent</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Central Focal Anchor: Status + Animated Microphone + Waveform */}
          <div className="my-6 flex flex-col items-center text-center">
            <div
              role="status"
              aria-live="polite"
              className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {status === 'listening' && !muted && (
                <Mic className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              )}
              {status === 'listening' && muted && (
                <MicOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
              {(status === 'thinking' || status === 'connecting') && (
                <Loader2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 animate-spin" />
              )}
              {status === 'speaking' && (
                <Volume2 className="w-4 h-4 text-violet-600 dark:text-violet-400" />
              )}
              {status === 'idle' && <Headphones className="w-4 h-4 text-slate-400" />}
              {status === 'error' && <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
              <span>{statusLabel[status]}</span>
            </div>

            {/* Large Central Animated Microphone Button */}
            <div className="relative flex items-center justify-center my-2">
              {isActive && !muted && (status === 'listening' || status === 'speaking') && (
                <span
                  aria-hidden="true"
                  className={`absolute h-36 w-36 rounded-full opacity-20 animate-ping ${
                    status === 'speaking'
                      ? 'bg-violet-500'
                      : isTapRecording
                        ? 'bg-rose-500'
                        : 'bg-indigo-500'
                  }`}
                />
              )}

              <button
                type="button"
                onClick={
                  engineMode === 'tap'
                    ? () => void handleTapToTalkToggle()
                    : !isActive
                      ? () => void handleStartConversation()
                      : engineMode === 'continuous' && status === 'listening' && !muted
                        ? handleSendCurrentContinuousRecording
                        : handleToggleMute
                }
                aria-label={
                  engineMode === 'tap'
                    ? isTapRecording
                      ? 'Stop recording and send'
                      : 'Tap to speak'
                    : !isActive
                      ? 'Start Conversation'
                      : muted
                        ? 'Resume microphone'
                        : engineMode === 'continuous' && status === 'listening'
                          ? 'Finish speaking and send'
                          : 'Pause microphone'
                }
                className={`relative z-10 h-28 w-28 sm:h-32 sm:w-32 rounded-full flex flex-col items-center justify-center gap-1.5 text-white shadow-xl transition-transform duration-200 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-600 ${
                  isTapRecording
                    ? 'bg-rose-600 shadow-rose-600/35'
                    : !isActive
                      ? 'bg-gradient-to-br from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-indigo-600/30'
                      : muted
                        ? 'bg-slate-700 shadow-slate-900/20'
                        : status === 'speaking'
                          ? 'bg-gradient-to-br from-violet-600 to-blue-600 shadow-violet-600/30'
                          : 'bg-gradient-to-br from-indigo-600 to-blue-600 shadow-indigo-600/35'
                }`}
              >
                {status === 'connecting' || status === 'thinking' ? (
                  <Loader2 className="w-10 h-10 animate-spin" />
                ) : isTapRecording ? (
                  <Square className="w-9 h-9 fill-current" />
                ) : muted ? (
                  <MicOff className="w-10 h-10" />
                ) : status === 'speaking' ? (
                  <Volume2 className="w-10 h-10" />
                ) : (
                  <Mic className="w-10 h-10" />
                )}
                <span className="text-[11px] font-semibold tracking-tight">
                  {engineMode === 'tap'
                    ? isTapRecording
                      ? 'Tap to Send'
                      : 'Tap to Speak'
                    : !isActive
                      ? 'Start Speaking'
                      : muted
                        ? 'Paused'
                        : status === 'speaking'
                          ? 'AI Speaking'
                          : engineMode === 'continuous' && status === 'listening'
                            ? 'Listening...'
                            : 'Live Mic'}
                </span>
              </button>
            </div>

            {/* Live Waveform Visualizer */}
            <div className="w-full mt-4">
              <AudioWaveform status={status} levelRef={audioLevelRef} muted={muted} />
            </div>

            {/* Live Conversation Subtitles */}
            <div className="mt-4 w-full max-w-xl min-h-[56px] rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center justify-center">
              <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                {liveUserDraft
                  ? `You: “${liveUserDraft}”`
                  : liveSubtitle
                    ? liveSubtitle
                    : isActive
                      ? engineMode === 'tap'
                        ? 'Tap the microphone button, speak your sentence, then tap Stop to send.'
                        : 'Speak naturally in English, Assamese, or Anglo-Assamese—SpeakUp AI is listening.'
                      : 'Press Start Conversation to hear SpeakUp AI greet you, or pick a starter below.'}
              </p>
            </div>
          </div>

          {/* Primary Conversation Controls Row */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {!isActive ? (
              <button
                type="button"
                onClick={() => void handleStartConversation()}
                className="min-h-[46px] px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold shadow-sm transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                <Mic className="w-4 h-4" />
                Start Conversation
              </button>
            ) : (
              <>
                {engineMode !== 'tap' && (
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                      muted
                        ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                        : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    {muted ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                    {muted ? 'Resume Mic' : 'Pause Mic'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void handleReplayLastAi(0.8, 'slow')}
                  disabled={replayingSpeed !== null || (!lastAiAudio && !messages.some((m) => m.role === 'ai'))}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${replayingSpeed === 'slow' ? 'animate-spin' : ''}`} />
                  Slow (0.8x)
                </button>

                <button
                  type="button"
                  onClick={() => void handleReplayLastAi(1.0, 'normal')}
                  disabled={replayingSpeed !== null || (!lastAiAudio && !messages.some((m) => m.role === 'ai'))}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-45 transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <RotateCcw className={`w-3.5 h-3.5 ${replayingSpeed === 'normal' ? 'animate-spin' : ''}`} />
                  Normal
                </button>

                <button
                  type="button"
                  onClick={() => void handleEndConversation()}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  End &amp; Save
                </button>
              </>
            )}
          </div>

          {audioNotice && (
            <div className="mt-4 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <span>{audioNotice}</span>
              {serverHealth?.liveSupported && engineMode !== 'live' && (
                <button
                  type="button"
                  onClick={() => void handleRetryLive()}
                  className="font-semibold text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  Retry Live Voice
                </button>
              )}
            </div>
          )}

          {errorBanner && (
            <div
              role="alert"
              className="mt-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 px-4 py-3 text-sm text-rose-700 dark:text-rose-300 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorBanner(null)}
                className="text-xs font-semibold underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Quick-Try Starters & Resume Learning Prompt when Idle */}
          {!isActive && messages.length === 0 && (
            <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
              {/* Next Recommended Lesson quick bar */}
              <div className="rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                    Next Step in Your Learning Path · Lesson {recommendedLesson.order}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {recommendedLesson.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenTodaysLesson}
                  className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  Resume Lesson
                </button>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Try speaking or tap a starter (Assamese, Anglo-Assamese &amp; Beginner English)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {ANGLO_ASSAMESE_EXAMPLES.map((ex) => (
                    <button
                      key={ex.label}
                      type="button"
                      onClick={() => void handleSendTextMessage(ex.text)}
                      className="text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-2.5 transition-colors"
                    >
                      <span className="block text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                        {ex.label}
                      </span>
                      <span className="block text-xs text-slate-700 dark:text-slate-200 mt-0.5 truncate">
                        “{ex.text}”
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Smart Daily Conversation Prompts
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SMART_CONVERSATION_STARTERS.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => void handleSendTextMessage(s.text)}
                      className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-indigo-400 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                    >
                      {s.text}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right / Live Conversation Transcript & Inline Coaching Panel */}
        <section className="xl:col-span-5 flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden min-h-[420px] xl:max-h-[760px]">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Live Transcript &amp; Coaching
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Natural corrections &amp; Assamese support appear automatically
              </p>
            </div>
            {messages.length > 0 && !isActive && (
              <button
                type="button"
                onClick={() => void handleReplayLastAi(1.0, 'normal')}
                disabled={replayingSpeed !== null}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap"
              >
                Replay Last
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
                <Sparkles className="w-8 h-8 text-indigo-500/70 mb-3" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Your conversation transcript will appear here
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-xs leading-relaxed">
                  Speak freely in Assamese, Anglo-Assamese, broken English, or Hindi. SpeakUp AI replies aloud in clear English and explains mistakes gently in Assamese.
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className="space-y-2">
                  <div
                    className={`flex flex-col ${
                      msg.role === 'user' ? 'items-end' : 'items-start'
                    }`}
                  >
                    <div
                      className={`max-w-[92%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-indigo-600 text-white rounded-br-md'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-md'
                      }`}
                    >
                      <p>{msg.text}</p>
                      {(msg.assameseHelper || msg.assameseScript) && (
                        <div className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-700 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                          {msg.assameseHelper && <p>Assamese: {msg.assameseHelper}</p>}
                          {msg.assameseScript && <p className="text-slate-500 dark:text-slate-400">{msg.assameseScript}</p>}
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakAssamese(
                                `as_${msg.id}`,
                                msg.assameseScript || msg.assameseHelper || ''
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:underline pt-0.5"
                          >
                            <Volume2 className="w-3 h-3" />
                            {playingId === `as_${msg.id}` ? 'Playing Assamese...' : 'Hear Assamese'}
                          </button>
                        </div>
                      )}
                    </div>

                    {msg.role === 'ai' && (
                      <div className="mt-1 flex items-center gap-3 px-1">
                        <button
                          type="button"
                          onClick={() =>
                            void handleSpeakPhrase(`slow_${msg.id}`, msg.text, 0.8, msg.audioBase64, msg.audioMimeType)
                          }
                          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1 transition-colors"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {playingId === `slow_${msg.id}` ? 'Playing...' : 'Slow (0.8x)'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleSpeakPhrase(msg.id, msg.text, 1.0, msg.audioBase64, msg.audioMimeType)
                          }
                          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 flex items-center gap-1 transition-colors"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {playingId === msg.id ? 'Playing...' : 'Normal'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Intelligent English Correction Coaching Card */}
                  {msg.correction?.hasMistake && (
                    <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/70 bg-indigo-50/70 dark:bg-indigo-950/35 p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-indigo-800 dark:text-indigo-300 font-semibold">
                        <span>More natural English · {msg.correction.detectedLanguage}</span>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakPhrase(`corr_slow_${msg.id}`, msg.correction!.corrected, 0.8)
                            }
                            className="flex items-center gap-1 text-indigo-700 dark:text-indigo-300 hover:underline whitespace-nowrap"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            Slow
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakPhrase(`corr_${msg.id}`, msg.correction!.corrected, 1.0)
                            }
                            className="flex items-center gap-1 text-indigo-700 dark:text-indigo-300 hover:underline whitespace-nowrap"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            Hear it
                          </button>
                        </div>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        “{msg.correction.corrected}”
                      </p>
                      {msg.correction.naturalAlternative &&
                        msg.correction.naturalAlternative !== msg.correction.corrected && (
                          <p className="text-slate-700 dark:text-slate-300">
                            Even more natural: <span className="font-medium">“{msg.correction.naturalAlternative}”</span>
                          </p>
                        )}
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                        {msg.correction.explanation}
                      </p>
                      {(msg.correction.assameseTip || msg.correction.assameseScript) && (
                        <div className="pt-1 border-t border-indigo-200/60 dark:border-indigo-900/60 space-y-1">
                          {msg.correction.assameseTip && (
                            <p className="text-slate-700 dark:text-slate-300">
                              Assamese tip: {msg.correction.assameseTip}
                            </p>
                          )}
                          {msg.correction.assameseScript && (
                            <p className="text-slate-500 dark:text-slate-400">
                              {msg.correction.assameseScript}
                            </p>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakAssamese(
                                `corr_as_${msg.id}`,
                                msg.correction!.assameseScript || msg.correction!.assameseTip || ''
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 dark:text-indigo-300 hover:underline"
                          >
                            <Volume2 className="w-3 h-3" />
                            {playingId === `corr_as_${msg.id}` ? 'Playing Assamese...' : 'Hear Assamese Tip'}
                          </button>
                        </div>
                      )}
                      {msg.correction.shouldRepeat && (
                        <p className="font-medium text-indigo-700 dark:text-indigo-300">
                          Try repeating the corrected sentence out loud once!
                        </p>
                      )}
                    </div>
                  )}

                  {/* Suggested Vocabulary Quick-Save */}
                  {msg.suggestedVocab && msg.suggestedVocab.word && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          New word: {msg.suggestedVocab.word}{' '}
                          <span className="font-mono-num font-normal text-slate-500">
                            {msg.suggestedVocab.phonetic}
                          </span>
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                          {msg.suggestedVocab.meaning}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={savedWordSet[msg.suggestedVocab.word.toLowerCase()]}
                        onClick={() => void handleSaveSuggestedWord(msg.suggestedVocab!)}
                        className="shrink-0 min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 flex items-center gap-1.5 transition-colors"
                      >
                        {savedWordSet[msg.suggestedVocab.word.toLowerCase()] ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            Saved
                          </>
                        ) : (
                          <>
                            <BookmarkPlus className="w-3.5 h-3.5" />
                            Save
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Type-to-Speak Fallback Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendTextMessage();
            }}
            className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center gap-2"
          >
            <input
              type="text"
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder="Or type in English, Assamese, or Anglo-Assamese..."
              className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <button
              type="submit"
              disabled={!textInput.trim() || status === 'thinking'}
              aria-label="Send message"
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white disabled:opacity-45 transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </section>
      </div>
    </div>
  );
};
