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
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AI_VOICES,
  CONVERSATION_TOPICS,
  getNextRecommendedLesson,
  LEARNING_LEVELS,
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
import { getTodayDateString } from '../services/storageService';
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
  learnerFirstName: string;
  mistakeMemory: string[];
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

const LIVE_CONNECT_TIMEOUT_MS = 12000;

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const SpeakingRoom: React.FC<SpeakingRoomProps> = ({
  profile,
  learnerFirstName,
  mistakeMemory,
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
  const [paused, setPaused] = useState(false);
  const [isTapRecording, setIsTapRecording] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [correctionMode, setCorrectionMode] = useState<'flow' | 'coach'>('flow');
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [liveSubtitle, setLiveSubtitle] = useState('');
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [replayingSpeed, setReplayingSpeed] = useState<'slow' | 'normal' | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [savedWordSet, setSavedWordSet] = useState<Record<string, boolean>>({});
  const [lastAiAudio, setLastAiAudio] = useState<{ base64: string; mimeType: string; text: string } | null>(null);

  // Refs to prevent stale closures & duplicate mic sessions
  const isActiveRef = useRef(false);
  const isStartingRef = useRef(false);
  const mutedRef = useRef(false);
  const pausedRef = useRef(false);
  const statusRef = useRef<VoiceStatus>('idle');
  const engineModeRef = useRef<ConversationEngineMode>('continuous');
  const audioLevelRef = useRef(0);
  const sessionStartMsRef = useRef<number>(0);
  const messagesRef = useRef<TranscriptMessage[]>([]);
  const prevMessageCountRef = useRef<number>(0);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);

  const sendGuidedTurnRef = useRef<(userText: string, isGreeting?: boolean, topicOverride?: string) => Promise<void>>(
    async () => {}
  );
  const sendGuidedAudioTurnRef = useRef<(blob: Blob, mimeType: string) => Promise<void>>(async () => {});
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

  // Pre-check backend capabilities (/api/health)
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
            health.adminMessage ||
              'Administrator setup required: GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in your environment variables and redeploy.'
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
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    engineModeRef.current = engineMode;
  }, [engineMode]);

  // INTERNAL container scroll ONLY when a new message is appended during a conversation
  // Never calls scrollIntoView() and NEVER scrolls the window on page load!
  useEffect(() => {
    messagesRef.current = messages;
    if (messages.length > prevMessageCountRef.current && transcriptScrollRef.current) {
      transcriptScrollRef.current.scrollTop = transcriptScrollRef.current.scrollHeight;
    }
    prevMessageCountRef.current = messages.length;
  }, [messages]);

  // Session timer
  useEffect(() => {
    if (!isActive) return;
    const interval = window.setInterval(() => {
      if (!pausedRef.current) {
        setElapsedSeconds((prev) => prev + 1);
      }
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
    isStartingRef.current = false;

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

  // Background grammar & Assamese correction analyzer for Gemini Live turns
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

  // Schedule 24kHz PCM audio chunk from Gemini Live API without gaps
  const scheduleLiveAudioChunk = useCallback(
    (base64Pcm: string) => {
      if (pausedRef.current) return;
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

  // Fast fallback voice pipeline: one multimodal Gemini call transcribes and coaches together.
  const transcribeAndSendBlob = useCallback(async (blob: Blob, mimeType: string) => {
    setStatus('thinking');
    setLiveSubtitle('Understanding your speech and preparing a reply...');
    try {
      await sendGuidedAudioTurnRef.current(blob, mimeType);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Voice processing failed. Please speak again.');
      setStatus('listening');
      if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
        window.setTimeout(() => void startContinuousCycleRef.current(), 900);
      }
    }
  }, []);

  // ---------- CONTINUOUS VOICE PIPELINE (Hands-Free Auto-VAD) ----------
  const startContinuousListeningCycle = useCallback(async () => {
    if (!isActiveRef.current || engineModeRef.current !== 'continuous') return;
    if (mutedRef.current || pausedRef.current) {
      setStatus('listening');
      return;
    }
    if (guidedRecorderRef.current?.state === 'recording') return;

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
        if ((mutedRef.current || pausedRef.current) && !manualStopSubmitRef.current) {
          setStatus('listening');
          return;
        }

        const blob = new Blob(guidedChunksRef.current, { type: mimeType });
        if (blob.size < 600 || (!vadSpeechStartedRef.current && !manualStopSubmitRef.current)) {
          if (isActiveRef.current && !mutedRef.current && !pausedRef.current) {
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
        audioLevelRef.current = mutedRef.current || pausedRef.current ? 0 : Math.min(1, rms * 5.2);

        const now = Date.now();
        if (!mutedRef.current && !pausedRef.current && rms > 0.022) {
          vadSpeechStartedRef.current = true;
          vadLastLoudTimeRef.current = now;
        } else if (vadSpeechStartedRef.current && now - vadLastLoudTimeRef.current > 2200) {
          guidedRecorderRef.current?.stop();
          return;
        }

        vadRafRef.current = requestAnimationFrame(detectLoop);
      };
      vadRafRef.current = requestAnimationFrame(detectLoop);
    } catch {
      setErrorBanner(
        'Microphone access was denied. Please allow microphone permission in your browser settings to speak with Linguora AI.'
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
          setLiveSubtitle('Tap the microphone, speak your sentence clearly, then tap Stop to hear your coach.');
          setStatus('listening');
          return;
        }
        await transcribeAndSendBlob(blob, mimeType);
      };

      recorder.start(200);
      guidedRecorderRef.current = recorder;
      setIsTapRecording(true);
      setStatus('listening');
      audioLevelRef.current = 0.42;
      setLiveSubtitle('Recording your voice... speak in English, Assamese, or Anglo-Assamese, then tap Stop.');
    } catch {
      setErrorBanner('Microphone permission is required for voice practice. Allow microphone access and tap again.');
      setStatus('error');
    }
  }, [ensureMicStream, isTapRecording, transcribeAndSendBlob]);

  // ---------- SEND VOICE TURN (Continuous & Tap-to-Talk) ----------
  const sendGuidedTurn = useCallback(
    async (userText: string, isGreeting = false, topicOverride?: string) => {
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
            topic: topicOverride || topic,
            mode: sessionMode,
            assameseHelp: profile.assameseHelp,
            interviewRole,
            challengePrompt,
            speechSpeed: profile.speechSpeed,
            lessonTitle: activeLesson?.title,
            lessonConcept: activeLesson?.conceptSummary,
            commonMistakes: profile.commonMistakes || [],
            mistakeMemory: mistakeMemory.slice(0, 5),
            learnerName: learnerFirstName,
            correctionMode,
            isGreeting,
          },
          timeoutMs: 30000,
        });

        if (!data.spokenReply) {
          throw new Error('Linguora AI returned an empty reply. Please try speaking again.');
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

        // Speak reply aloud with real Gemini TTS
        if (!pausedRef.current) {
          setStatus('speaking');
          audioLevelRef.current = 0.52;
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
                : 'Audio playback was blocked by the browser — tap Replay to listen.'
            );
          }
        }

        audioLevelRef.current = 0;
        if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
          void startContinuousCycleRef.current();
        } else if (isActiveRef.current) {
          setStatus('listening');
        } else {
          setStatus('idle');
        }
      } catch (err) {
        setErrorBanner(
          err instanceof Error ? err.message : 'Something went wrong during the voice conversation.'
        );
        setStatus(isActiveRef.current ? 'listening' : 'idle');
      } finally {
        isStartingRef.current = false;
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
      learnerFirstName,
      mistakeMemory,
      correctionMode,
      onRecordMistake,
    ]
  );

  useEffect(() => {
    sendGuidedTurnRef.current = sendGuidedTurn;
  }, [sendGuidedTurn]);

  const sendGuidedAudioTurn = useCallback(
    async (blob: Blob, mimeType: string) => {
      setErrorBanner(null);
      setAudioNotice(null);
      setStatus('thinking');
      const audioBase64 = await blobToBase64(blob);
      const historyPayload = messagesRef.current.slice(-10).map((message) => ({
        role: message.role,
        text: message.text,
      }));

      const data = await safeApiFetch<ConverseApiResponse & { heardTranscript: string }>('/api/voice-turn', {
        method: 'POST',
        body: {
          audioBase64,
          mimeType,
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
          mistakeMemory: mistakeMemory.slice(0, 5),
          learnerName: learnerFirstName,
          correctionMode,
        },
        timeoutMs: 24000,
      });

      const heardTranscript = (data.heardTranscript || '').trim();
      if (!heardTranscript) {
        setLiveSubtitle('I could not hear the words clearly. Please try once more, a little closer to your microphone.');
        setStatus('listening');
        if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
          window.setTimeout(() => void startContinuousCycleRef.current(), 300);
        }
        return;
      }
      if (!data.spokenReply?.trim()) {
        throw new Error('Linguora AI understood your voice but could not prepare a reply. Please try again.');
      }

      const userMsgId = `u_${Date.now()}`;
      const userMessage: TranscriptMessage = {
        id: userMsgId,
        role: 'user',
        text: heardTranscript,
        timestamp: Date.now(),
        correction: data.correction?.hasMistake ? data.correction : undefined,
      };
      setMessages((previous) => [...previous, userMessage]);
      if (data.correction?.hasMistake && data.correction.mistakeCategory) {
        onRecordMistake(data.correction.mistakeCategory);
      }

      const aiMsgId = `a_${Date.now() + 1}`;
      const aiMessage: TranscriptMessage = {
        id: aiMsgId,
        role: 'ai',
        text: data.spokenReply,
        timestamp: Date.now(),
        assameseHelper: data.assameseHelper?.trim() || undefined,
        assameseScript: data.assameseScript?.trim() || undefined,
        suggestedVocab: data.suggestedVocab?.include ? data.suggestedVocab : undefined,
      };
      setMessages((previous) => [...previous, aiMessage]);
      setLiveSubtitle(data.spokenReply);

      if (!pausedRef.current) {
        setStatus('speaking');
        audioLevelRef.current = 0.5;
        try {
          const tts = await speakTextWithTTS(data.spokenReply, {
            voiceName: profile.preferredVoice,
            level: profile.level,
            speechSpeed: profile.speechSpeed,
            language: 'english',
          });
          setLastAiAudio({ base64: tts.audioBase64, mimeType: tts.mimeType, text: data.spokenReply });
          if (tts.audioBase64) {
            setMessages((previous) => previous.map((message) =>
              message.id === aiMsgId
                ? { ...message, audioBase64: tts.audioBase64, audioMimeType: tts.mimeType }
                : message
            ));
          }
        } catch (ttsError) {
          setAudioNotice(ttsError instanceof Error ? `Voice playback note: ${ttsError.message}` : 'Voice playback failed. You can replay the sentence.');
        }
      }

      audioLevelRef.current = 0;
      if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
        void startContinuousCycleRef.current();
      } else if (isActiveRef.current) {
        setStatus('listening');
      } else {
        setStatus('idle');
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
      learnerFirstName,
      mistakeMemory,
      correctionMode,
      onRecordMistake,
    ]
  );

  useEffect(() => {
    sendGuidedAudioTurnRef.current = sendGuidedAudioTurn;
  }, [sendGuidedAudioTurn]);

  // ---------- FALLBACK FROM LIVE TO CONTINUOUS MODE ----------
  const fallbackFromLiveToContinuous = useCallback(
    (reason: string, topicOverride?: string) => {
      cleanupAudioAndSockets();
      setEngineMode('continuous');
      engineModeRef.current = 'continuous';
      setAudioNotice(reason);
      if (isActiveRef.current) {
        setLiveSubtitle('Switched to Continuous Voice Mode — Linguora AI is greeting you...');
        void sendGuidedTurnRef.current('', true, topicOverride);
      }
    },
    [cleanupAudioAndSockets]
  );

  // ---------- START LIVE API VOICE CONVERSATION ----------
  const startLiveSession = useCallback(
    async (topicOverride?: string) => {
      setErrorBanner(null);
      setAudioNotice(null);

      if (serverHealth && !serverHealth.liveSupported) {
        fallbackFromLiveToContinuous(
          'Using Continuous Hands-Free Voice Mode on serverless hosting.',
          topicOverride
        );
        return;
      }

      setStatus('connecting');
      setLiveSubtitle('Connecting to Linguora AI Live Voice...');
      setLiveUserDraft('');
      liveAiChunksRef.current = [];
      liveAiTranscriptRef.current = '';
      liveUserTranscriptRef.current = '';

      try {
        const stream = await ensureMicStream();

        const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const isLocalNodeHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
        const wsPath = serverHealth?.runtime === 'node' || isLocalNodeHost ? '/ws/live' : '/api/ws';
        const ws = new WebSocket(`${wsProtocol}//${window.location.host}${wsPath}`);
        wsRef.current = ws;

        let connectedOnce = false;

        clearLiveConnectTimeout();
        wsConnectTimeoutRef.current = window.setTimeout(() => {
          if (!connectedOnce && isActiveRef.current) {
            fallbackFromLiveToContinuous(
              'Live Voice timed out after 8 seconds — switched automatically to Continuous Voice Mode.',
              topicOverride
            );
          }
        }, LIVE_CONNECT_TIMEOUT_MS);

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              type: 'setup',
              level: profile.level,
              topic: topicOverride || topic,
              mode: sessionMode,
              voiceName: profile.preferredVoice,
              speechSpeed: profile.speechSpeed,
              assameseHelp: profile.assameseHelp,
              interviewRole,
              challengePrompt,
              lessonTitle: activeLesson?.title,
              lessonConcept: activeLesson?.conceptSummary,
              commonMistakes: profile.commonMistakes || [],
              mistakeMemory: mistakeMemory.slice(0, 5),
              correctionMode,
              learnerName: learnerFirstName,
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
              isStartingRef.current = false;
              clearLiveConnectTimeout();
              setStatus('thinking');
              setLiveSubtitle('Linguora AI is greeting you...');

              const inputCtx = new AudioContext({ sampleRate: 16000 });
              inputCtxRef.current = inputCtx;
              const source = inputCtx.createMediaStreamSource(stream);
              const processor = inputCtx.createScriptProcessor(2048, 1, 1);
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
                  audioLevelRef.current = mutedRef.current || pausedRef.current ? 0 : Math.min(1, rms * 5.5);
                }

                if (mutedRef.current || pausedRef.current) return;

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
                `Live Voice unavailable (${msg.message || 'connection error'}). Switched to Continuous Voice Mode.`,
                topicOverride
              );
            }
          } catch {
            // ignore malformed frame
          }
        };

        ws.onerror = () => {
          if (isActiveRef.current && engineModeRef.current === 'live') {
            fallbackFromLiveToContinuous(
              connectedOnce
                ? 'Live Voice had a network interruption. Switched to the fast backup speaking mode.'
                : 'Could not open Live Voice. Switched to the fast backup speaking mode.',
              topicOverride
            );
          }
        };

        ws.onclose = () => {
          if (isActiveRef.current && engineModeRef.current === 'live') {
            fallbackFromLiveToContinuous(
              connectedOnce
                ? 'Live Voice connection ended unexpectedly. Switched to the fast backup speaking mode.'
                : 'Live Voice closed before connecting. Switched to the fast backup speaking mode.',
              topicOverride
            );
          }
        };
      } catch {
        clearLiveConnectTimeout();
        isStartingRef.current = false;
        setErrorBanner(
          'Microphone permission is required for voice conversations. Please allow microphone access in your browser settings and tap Start Speaking again.'
        );
        setIsActive(false);
        isActiveRef.current = false;
        setStatus('error');
      }
    },
    [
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
      learnerFirstName,
      mistakeMemory,
      correctionMode,
      analyzeUtteranceInBackground,
      scheduleLiveAudioChunk,
      stopLivePlaybackQueue,
    ]
  );

  const handleStartConversation = async (topicOverride?: string) => {
    if (isStartingRef.current) return;
    isStartingRef.current = true;
    setErrorBanner(null);
    setAudioNotice(null);
    setMessages([]);
    prevMessageCountRef.current = 0;
    setLastAiAudio(null);
    setElapsedSeconds(0);
    sessionStartMsRef.current = Date.now();
    setIsActive(true);
    isActiveRef.current = true;
    setMuted(false);
    mutedRef.current = false;
    setPaused(false);
    pausedRef.current = false;

    if (engineMode === 'live') {
      await startLiveSession(topicOverride);
    } else {
      await sendGuidedTurnRef.current('', true, topicOverride);
    }
  };

  const handleStartTopicVoice = async (selectedTopic: string) => {
    onSelectTopic(selectedTopic);
    onUpdatePreferences({ preferredTopic: selectedTopic });
    await handleStartConversation(selectedTopic);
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
    const duration = Math.max(1, elapsedSeconds || Math.floor((Date.now() - sessionStartMsRef.current) / 1000));
    const finalTranscript = [...messagesRef.current];
    const correctionsCount = finalTranscript.filter((m) => m.correction?.hasMistake).length;

    isActiveRef.current = false;
    setIsActive(false);
    setPaused(false);
    pausedRef.current = false;
    setMuted(false);
    mutedRef.current = false;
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

  const handleTogglePause = () => {
    const next = !paused;
    setPaused(next);
    pausedRef.current = next;
    if (next) {
      stopLivePlaybackQueue();
      stopActiveAudioPlayback();
      if (engineMode === 'continuous' && guidedRecorderRef.current?.state === 'recording') {
        vadSpeechStartedRef.current = false;
        manualStopSubmitRef.current = false;
        guidedRecorderRef.current.stop();
      }
      setStatus('listening');
    } else if (engineMode === 'continuous' && isActive && !mutedRef.current) {
      void startContinuousCycleRef.current();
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
      } else if (!next && !pausedRef.current && status === 'listening') {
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
    connecting: 'Connecting to Live Voice...',
    listening: paused
      ? 'Session paused'
      : engineMode === 'tap'
        ? isTapRecording
          ? 'Recording — tap to send'
          : 'Tap microphone to speak'
        : muted
          ? 'Microphone muted'
          : 'Listening to you',
    thinking: 'Thinking...',
    speaking: 'Coach is speaking',
    error: 'Microphone needed',
  };

  const currentLevelMeta = LEARNING_LEVELS.find((l) => l.id === profile.level) || LEARNING_LEVELS[0];
  const recommendedLesson = getNextRecommendedLesson(profile.completedLessons || [], profile.level);

  const today = getTodayDateString();
  const routineIsToday = profile.dailyRoutineDate === today;
  const todayMinutes = routineIsToday
    ? profile.dailyRoutineVocabMin +
      profile.dailyRoutineGrammarMin +
      profile.dailyRoutineSpeakMin +
      profile.dailyRoutinePronunciationMin +
      profile.dailyRoutineRevisionMin
    : 0;
  const dailyGoalPct = Math.min(100, Math.round((todayMinutes / 30) * 100));

  const latestCorrectionMsg = correctionMode === 'coach' || !isActive
    ? [...messages].reverse().find((m) => m.correction?.hasMistake)
    : undefined;
  const latestAssameseMsg = [...messages]
    .reverse()
    .find((m) => m.role === 'ai' && (m.assameseScript || m.assameseHelper));

  const quickVoiceTopics = CONVERSATION_TOPICS.slice(0, 6);

  return (
    <div className="space-y-6 pb-8">
      {/* Main Voice Coach Split Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left / Primary Voice Studio Stage */}
        <section className="xl:col-span-7 flex flex-col justify-between rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-5 sm:p-8 shadow-sm">
          {/* Personalized Greeting + Daily Practice Progress */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {getTimeOfDayGreeting()}, {learnerFirstName}
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Ready to improve your English?
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenTodaysLesson}
                  className="min-h-[40px] px-3 py-2 rounded-xl text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors whitespace-nowrap flex items-center gap-1.5"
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

            {/* Level + Daily Practice Progress Strip */}
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-4 py-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-teal-800 dark:text-teal-300">
                    {currentLevelMeta.shortLabel}
                  </span>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                  <span>
                    {activeLesson
                      ? `Lesson: ${activeLesson.shortTitle}`
                      : sessionMode === 'interview'
                        ? `Interview: ${interviewRole || 'General'}`
                        : `Topic: ${topic}`}
                  </span>
                  {isActive && (
                    <>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="font-mono-num font-semibold text-teal-700 dark:text-teal-400">
                        {formatTimer(elapsedSeconds)}
                      </span>
                    </>
                  )}
                </div>
                <span className="font-mono-num text-slate-500 dark:text-slate-400">
                  Daily goal: <strong className="text-slate-800 dark:text-slate-200">{todayMinutes}</strong> / 30 min
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  style={{ width: `${dailyGoalPct}%` }}
                  className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-all duration-300"
                />
              </div>
            </div>

            {/* Voice Engine Selector (Live / Continuous / Tap-to-Talk) */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
                <button
                  type="button"
                  disabled={isActive || (serverHealth !== null && !serverHealth.liveSupported)}
                  onClick={() => setEngineMode('live')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-45 ${
                    engineMode === 'live'
                      ? 'bg-white dark:bg-teal-600 text-slate-900 dark:text-white shadow-sm'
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
                      ? 'bg-white dark:bg-teal-600 text-slate-900 dark:text-white shadow-sm'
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
                      ? 'bg-white dark:bg-teal-600 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Tap-to-Talk
                </button>
              </div>

              {serverHealth && !serverHealth.liveSupported && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Continuous voice active on serverless host
                </span>
              )}
            </div>

            {/* Expandable Coach Settings Drawer */}
            {showSettings && (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">Correction Style</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" onClick={() => setCorrectionMode('flow')} className={`min-h-[42px] rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${correctionMode === 'flow' ? 'bg-teal-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'}`}>Flow Mode</button>
                    <button type="button" onClick={() => setCorrectionMode('coach')} className={`min-h-[42px] rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${correctionMode === 'coach' ? 'bg-teal-700 text-white' : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'}`}>Instant Coach</button>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{correctionMode === 'flow' ? 'Keep speaking naturally. Linguora saves corrections for your review after the session.' : 'Get one gentle correction at a time and practise saying the improved sentence aloud.'}</p>
                </div>

                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    English proficiency (CEFR A1 → C2)
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {LEARNING_LEVELS.map((lvl) => (
                      <button
                        key={lvl.id}
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({ level: lvl.id, speechSpeed: lvl.defaultSpeed })
                        }
                        className={`min-h-[38px] px-2 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          profile.level === lvl.id
                            ? 'bg-teal-700 dark:bg-teal-600 text-white'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-teal-500'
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

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label
                      htmlFor="speaking-topic-select"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                    >
                      Conversation Topic
                    </label>
                    <select
                      id="speaking-topic-select"
                      value={topic}
                      onChange={(e) => {
                        onSelectTopic(e.target.value);
                        onUpdatePreferences({ preferredTopic: e.target.value });
                      }}
                      className="w-full min-h-[40px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
                    >
                      {CONVERSATION_TOPICS.map((t) => (
                        <option key={t.id} value={t.name}>
                          {t.name}
                        </option>
                      ))}
                    </select>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                        Assamese Explanations
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={profile.assameseHelp}
                        onClick={() => onUpdatePreferences({ assameseHelp: !profile.assameseHelp })}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors ${
                          profile.assameseHelp
                            ? 'bg-teal-700 dark:bg-teal-600 text-white'
                            : 'bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {profile.assameseHelp ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                        Coach Voice
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {AI_VOICES.map((v) => (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() => onUpdatePreferences({ preferredVoice: v.id })}
                            className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition-colors ${
                              profile.preferredVoice === v.id
                                ? 'bg-slate-900 dark:bg-teal-600 text-white'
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
                        <label
                          htmlFor="speech-speed-slider"
                          className="text-xs font-medium text-slate-600 dark:text-slate-300"
                        >
                          Speaking Speed
                        </label>
                        <span className="text-xs font-mono-num font-semibold text-teal-700 dark:text-teal-400">
                          {profile.speechSpeed.toFixed(2)}x
                        </span>
                      </div>
                      <input
                        id="speech-speed-slider"
                        type="range"
                        min={0.8}
                        max={1.15}
                        step={0.05}
                        value={profile.speechSpeed}
                        onChange={(e) => onUpdatePreferences({ speechSpeed: Number(e.target.value) })}
                        className="w-full accent-teal-700 dark:accent-teal-500"
                      />
                      <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                        <span>Slow (0.8x)</span>
                        <span>Normal (1.0x)</span>
                        <span>Fluent (1.15x)</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Central Focal Anchor: Status + Microphone Studio Control + Real Waveform */}
          <div className="my-7 flex flex-col items-center text-center">
            <div
              role="status"
              aria-live="polite"
              className="mb-4 flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {status === 'listening' && !muted && !paused && (
                <Mic className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              )}
              {(muted || paused) && isActive && (
                <MicOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
              {(status === 'thinking' || status === 'connecting') && (
                <Loader2 className="w-4 h-4 text-teal-700 dark:text-teal-400 animate-spin" />
              )}
              {status === 'speaking' && (
                <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              )}
              {status === 'idle' && <Headphones className="w-4 h-4 text-slate-400" />}
              {status === 'error' && <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
              <span>{statusLabel[status]}</span>
            </div>

            {/* Large Central Tactile Microphone Button (Zero purple neon, zero decorative ping) */}
            <div className="relative flex items-center justify-center my-2">
              <div
                aria-hidden="true"
                className={`absolute h-36 w-36 rounded-full border-2 transition-all duration-300 ${
                  isActive && !muted && !paused && (status === 'listening' || status === 'speaking')
                    ? status === 'speaking'
                      ? 'border-sky-500/40 scale-105'
                      : 'border-teal-600/40 scale-105'
                    : 'border-slate-200 dark:border-slate-800 scale-100'
                }`}
              />

              <button
                type="button"
                onClick={
                  engineMode === 'tap'
                    ? () => void handleTapToTalkToggle()
                    : !isActive
                      ? () => void handleStartConversation()
                      : paused
                        ? handleTogglePause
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
                      ? 'Start Speaking'
                      : paused
                        ? 'Resume session'
                        : muted
                          ? 'Unmute microphone'
                          : engineMode === 'continuous' && status === 'listening'
                            ? 'Finish sentence and send'
                            : 'Mute microphone'
                }
                className={`relative z-10 h-28 w-28 sm:h-32 sm:w-32 rounded-full flex flex-col items-center justify-center gap-1.5 text-white shadow-lg transition-transform duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700 ${
                  isTapRecording
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : !isActive
                      ? 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
                      : paused || muted
                        ? 'bg-slate-700 hover:bg-slate-800'
                        : status === 'speaking'
                          ? 'bg-sky-700 dark:bg-sky-600'
                          : 'bg-teal-700 dark:bg-teal-600'
                }`}
              >
                {status === 'connecting' || status === 'thinking' ? (
                  <Loader2 className="w-9 h-9 animate-spin" />
                ) : isTapRecording ? (
                  <Square className="w-8 h-8 fill-current" />
                ) : paused ? (
                  <Play className="w-9 h-9 fill-current ml-0.5" />
                ) : muted ? (
                  <MicOff className="w-9 h-9" />
                ) : status === 'speaking' ? (
                  <Volume2 className="w-9 h-9" />
                ) : (
                  <Mic className="w-9 h-9" />
                )}
                <span className="text-[11px] font-semibold tracking-tight">
                  {engineMode === 'tap'
                    ? isTapRecording
                      ? 'Stop & Send'
                      : 'Tap to Speak'
                    : !isActive
                      ? 'Start Speaking'
                      : paused
                        ? 'Resume'
                        : muted
                          ? 'Muted'
                          : status === 'speaking'
                            ? 'AI Speaking'
                            : engineMode === 'continuous' && status === 'listening'
                              ? 'Tap if Done'
                              : 'Listening'}
                </span>
              </button>
            </div>

            {/* Real-Time Acoustic Waveform */}
            <div className="w-full mt-4">
              <AudioWaveform status={status} levelRef={audioLevelRef} muted={muted || paused} />
            </div>

            {/* Live Spoken Subtitles */}
            <div className="mt-4 w-full max-w-xl min-h-[56px] rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-4 py-3 flex items-center justify-center">
              <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                {liveUserDraft
                  ? `You: “${liveUserDraft}”`
                  : liveSubtitle
                    ? liveSubtitle
                    : isActive
                      ? engineMode === 'tap'
                        ? 'Tap the microphone, speak your sentence aloud, then tap Stop.'
                        : 'Speak naturally in English, Assamese, or Anglo-Assamese — your coach is listening.'
                      : 'Tap Start Speaking to begin a natural voice conversation. No typing needed.'}
              </p>
            </div>

            {/* Subtle Inline Assamese Explanation Strip (when needed) */}
            {profile.assameseHelp && latestAssameseMsg && (
              <div className="mt-3 w-full max-w-xl rounded-xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200/70 dark:border-teal-900/60 px-4 py-2.5 text-left flex items-start justify-between gap-3">
                <div className="space-y-0.5 text-xs min-w-0">
                  <p className="font-semibold text-teal-800 dark:text-teal-300">
                    Assamese Guide
                  </p>
                  {latestAssameseMsg.assameseScript && (
                    <p className="text-slate-800 dark:text-slate-200 leading-snug">
                      {latestAssameseMsg.assameseScript}
                    </p>
                  )}
                  {latestAssameseMsg.assameseHelper && (
                    <p className="text-slate-600 dark:text-slate-400 leading-snug">
                      {latestAssameseMsg.assameseHelper}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleSpeakAssamese(
                      'inline_as',
                      latestAssameseMsg.assameseScript || latestAssameseMsg.assameseHelper || ''
                    )
                  }
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-teal-200 dark:border-teal-800 text-[11px] font-semibold text-teal-800 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-slate-800 flex items-center gap-1 shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  {playingId === 'inline_as' ? 'Playing...' : 'Hear'}
                </button>
              </div>
            )}

            {/* Latest Corrected Sentence Spotlight */}
            {latestCorrectionMsg?.correction?.hasMistake && (
              <div className="mt-3 w-full max-w-xl rounded-xl bg-amber-50/75 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-4 py-2.5 text-left flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    Say it naturally
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    “{latestCorrectionMsg.correction.corrected}”
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void handleSpeakPhrase(
                      'spot_corr',
                      latestCorrectionMsg.correction!.corrected,
                      0.8
                    )
                  }
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1 shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Slow
                </button>
              </div>
            )}

            {!isActive && messages.some((message) => message.role === 'user' && message.correction?.hasMistake) && (
              <section className="mt-4 w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-3 text-left">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Your session review</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Review these improvements and practise saying them aloud.</p>
                </div>
                {messages.filter((message) => message.role === 'user' && message.correction?.hasMistake).slice(0, 8).map((message) => (
                  <div key={message.id} className="border-t border-slate-100 dark:border-slate-800 pt-2.5 space-y-1.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">You said: “{message.correction?.original || message.text}”</p>
                    <p className="text-sm font-semibold text-teal-800 dark:text-teal-300">Natural English: “{message.correction?.naturalAlternative || message.correction?.corrected}”</p>
                    {message.correction?.explanation && <p className="text-xs text-slate-600 dark:text-slate-400">{message.correction.explanation}</p>}
                    <button type="button" onClick={() => void handleSpeakPhrase(`review_${message.id}`, message.correction?.corrected || message.text, 0.85)} className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-300"><Volume2 className="w-3.5 h-3.5" /> Listen and repeat</button>
                  </div>
                ))}
              </section>
            )}
          </div>

          {/* Primary Voice Controls Row: Pause / Resume / Mute / Replay / Slow / Normal / End */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            {!isActive ? (
              <button
                type="button"
                onClick={() => void handleStartConversation()}
                className="min-h-[48px] px-7 py-2.5 rounded-2xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-sm font-semibold shadow-sm transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                <Mic className="w-4 h-4" />
                Start Speaking
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleTogglePause}
                  className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-medium border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                    paused
                      ? 'bg-teal-50 dark:bg-teal-950/60 border-teal-300 dark:border-teal-800 text-teal-800 dark:text-teal-300'
                      : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
                  }`}
                >
                  {paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {paused ? 'Resume' : 'Pause'}
                </button>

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
                    {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    {muted ? 'Unmute' : 'Mute'}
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
                  Replay
                </button>

                <button
                  type="button"
                  onClick={() => void handleEndConversation()}
                  className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-700 text-white transition-colors flex items-center gap-1.5 whitespace-nowrap"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  End Session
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
                  className="font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 whitespace-nowrap"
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

          {/* Voice-First Quick Launchers when Idle (Zero Text Chat!) */}
          {!isActive && messages.length === 0 && (
            <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-4">
              {/* Next Recommended Lesson quick bar */}
              <div className="rounded-2xl bg-teal-50/75 dark:bg-teal-950/35 border border-teal-200/80 dark:border-teal-900/60 p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
                    Recommended Next Lesson · Lesson {recommendedLesson.order}
                  </p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {recommendedLesson.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenTodaysLesson}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500 text-white text-xs font-semibold whitespace-nowrap transition-colors"
                >
                  Start Lesson
                </button>
              </div>

              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Tap a topic to start speaking aloud immediately
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {quickVoiceTopics.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void handleStartTopicVoice(item.name)}
                      className="min-h-[44px] text-left rounded-xl border border-slate-200 dark:border-slate-800 hover:border-teal-500 dark:hover:border-teal-500 bg-slate-50/80 dark:bg-slate-900/50 px-3.5 py-2.5 transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {item.name}
                      </span>
                      <Mic className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Right / Live Conversation Transcript & Gentle Coaching Feed (100% Voice-Driven, Zero Text Input) */}
        <section className="xl:col-span-5 flex flex-col rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 shadow-sm overflow-hidden min-h-[420px] xl:max-h-[760px]">
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200/90 dark:border-slate-800">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Live Transcript &amp; Coaching
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Spoken turns, gentle corrections &amp; Assamese support
              </p>
            </div>
            {messages.length > 0 && !isActive && (
              <button
                type="button"
                onClick={() => void handleReplayLastAi(1.0, 'normal')}
                disabled={replayingSpeed !== null}
                className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
              >
                Replay Last
              </button>
            )}
          </div>

          <div
            ref={transcriptScrollRef}
            className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4"
          >
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 px-4">
                <div className="w-11 h-11 rounded-2xl bg-teal-50 dark:bg-teal-950/60 flex items-center justify-center text-teal-700 dark:text-teal-400 mb-3">
                  <Mic className="w-5 h-5" />
                </div>
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Your spoken conversation appears here
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 max-w-xs leading-relaxed">
                  Speak freely in Assamese, Anglo-Assamese, broken English, or Hindi. Your AI coach listens, replies aloud in clear English, and gently guides every mistake.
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
                          ? 'bg-teal-700 dark:bg-teal-600 text-white rounded-br-md'
                          : 'bg-slate-100 dark:bg-slate-800/90 text-slate-900 dark:text-slate-100 rounded-bl-md'
                      }`}
                    >
                      <p>{msg.text}</p>
                      {(msg.assameseHelper || msg.assameseScript) && (
                        <div className="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-slate-700 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                          {msg.assameseScript && <p className="font-medium">{msg.assameseScript}</p>}
                          {msg.assameseHelper && (
                            <p className="text-slate-500 dark:text-slate-400">{msg.assameseHelper}</p>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakAssamese(
                                `as_${msg.id}`,
                                msg.assameseScript || msg.assameseHelper || ''
                              )
                            }
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline pt-0.5"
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
                          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 flex items-center gap-1 transition-colors"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {playingId === `slow_${msg.id}` ? 'Playing...' : 'Slow (0.8x)'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleSpeakPhrase(msg.id, msg.text, 1.0, msg.audioBase64, msg.audioMimeType)
                          }
                          className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 flex items-center gap-1 transition-colors"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          {playingId === msg.id ? 'Playing...' : 'Normal'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Gentle Intelligent Correction Card */}
                  {msg.correction?.hasMistake && (
                    <div className="rounded-xl border border-teal-200/80 dark:border-teal-900/70 bg-teal-50/60 dark:bg-teal-950/30 p-3.5 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-teal-800 dark:text-teal-300 font-semibold">
                        <span>
                          Natural English
                          {msg.correction.coachDimension ? ` · ${msg.correction.coachDimension}` : ''}
                        </span>
                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakPhrase(`corr_slow_${msg.id}`, msg.correction!.corrected, 0.8)
                            }
                            className="flex items-center gap-1 text-teal-700 dark:text-teal-300 hover:underline whitespace-nowrap"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            Slow
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakPhrase(`corr_${msg.id}`, msg.correction!.corrected, 1.0)
                            }
                            className="flex items-center gap-1 text-teal-700 dark:text-teal-300 hover:underline whitespace-nowrap"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                            Normal
                          </button>
                        </div>
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">
                        “{msg.correction.corrected}”
                      </p>
                      {msg.correction.naturalAlternative &&
                        msg.correction.naturalAlternative !== msg.correction.corrected && (
                          <p className="text-slate-700 dark:text-slate-300">
                            Even smoother: <span className="font-medium">“{msg.correction.naturalAlternative}”</span>
                          </p>
                        )}
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                        {msg.correction.explanation}
                      </p>
                      {(msg.correction.assameseTip || msg.correction.assameseScript) && (
                        <div className="pt-1.5 border-t border-teal-200/60 dark:border-teal-900/60 space-y-1">
                          {msg.correction.assameseScript && (
                            <p className="text-slate-700 dark:text-slate-300 font-medium">
                              {msg.correction.assameseScript}
                            </p>
                          )}
                          {msg.correction.assameseTip && (
                            <p className="text-slate-600 dark:text-slate-400">
                              {msg.correction.assameseTip}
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
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline"
                          >
                            <Volume2 className="w-3 h-3" />
                            {playingId === `corr_as_${msg.id}` ? 'Playing Assamese...' : 'Hear Assamese Tip'}
                          </button>
                        </div>
                      )}
                      {msg.correction.shouldRepeat && (
                        <p className="font-medium text-teal-800 dark:text-teal-300">
                          Try repeating “{msg.correction.corrected}” aloud now!
                        </p>
                      )}
                    </div>
                  )}

                  {/* Suggested Vocabulary Quick-Save */}
                  {msg.suggestedVocab && msg.suggestedVocab.word && (
                    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 px-3.5 py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          Useful phrase: {msg.suggestedVocab.word}{' '}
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
                        className="shrink-0 min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-medium text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/60 flex items-center gap-1.5 transition-colors"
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
          </div>

          {/* Voice-Only Footer Reminder (Zero Typing Box) */}
          <div className="px-5 py-3 border-t border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>Voice-only speaking practice</span>
            <span className="font-medium text-teal-700 dark:text-teal-400">
              {isActive ? (paused ? 'Paused' : muted ? 'Muted' : 'Mic live') : 'Press Start Speaking'}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
};
