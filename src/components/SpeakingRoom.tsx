import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkPlus,
  BookOpen,
  Check,
  Hand,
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
  CoachingMode,
  ConversationEngineMode,
  EnglishCorrection,
  LearningLevel,
  LessonUnit,
  ServerHealthInfo,
  SessionMode,
  SuggestedVocab,
  TranscriptMessage,
  UserProfile,
  VoicePlaybackPreference,
  VoiceStatus,
} from '../types';
import { getTodayDateString } from '../services/storageService';
import { safeApiFetch } from '../utils/apiClient';
import {
  blobToBase64,
  float32ToPcm16Base64,
  getExistingPcmStreamPlayer,
  getPlaybackGeneration,
  getSharedPcmStreamPlayer,
  hasDeviceEnglishVoice,
  pcm16Base64ToFloat32,
  pcmBase64ChunksToWavBase64,
  pickBestRecorderOptions,
  playBase64Audio,
  playStreamingTTS,
  resampleFloat32,
  speakAssameseWithFallback,
  speakWithDeviceEnglishVoice,
  stopActiveAudioPlayback,
  streamSentenceIntoPcmPlayer,
  unlockAudioOutputContext,
} from '../utils/audioUtils';
import { createTurnPerfTracker, recordPerfEvent } from '../utils/perfMonitor';
import { AudioWaveform } from './AudioWaveform';

interface SpeakingRoomProps {
  profile: UserProfile;
  learnerFirstName: string;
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
  heardTranscript?: string;
  noSpeechDetected?: boolean;
  spokenReply: string;
  assameseHelper?: string;
  assameseScript?: string;
  correction?: EnglishCorrection;
  suggestedVocab?: SuggestedVocab & { include?: boolean };
  serverTiming?: {
    geminiMs?: number;
    singlePassAudio?: boolean;
  };
}

interface GuidedTurnRequest {
  userText?: string;
  audioBase64?: string;
  mimeType?: string;
  isGreeting?: boolean;
  topicOverride?: string;
  micDurationMs?: number;
  audioBytes?: number;
  audioEncodeMs?: number;
}

const LIVE_CONNECT_TIMEOUT_MS = 8000;
const MAX_LIVE_RECONNECT_ATTEMPTS = 3;
const VAD_CALIBRATION_MS = 350;
const VAD_SILENCE_TIMEOUT_MS = 2000;
const VAD_MAX_RECORDING_MS = 30000;
const VAD_REQUIRED_SPEECH_FRAMES = 3;
const VOICE_SPEED_OPTIONS = [0.85, 1.0, 1.15, 1.25] as const;

function getTimeOfDayGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function extractRecentQuestions(msgs: TranscriptMessage[]): string[] {
  const out: string[] = [];
  for (let i = msgs.length - 1; i >= 0 && out.length < 6; i -= 1) {
    const m = msgs[i];
    if (m.role !== 'ai') continue;
    const matches = m.text.match(/[^.!?]*\?/g);
    if (matches && matches.length > 0) {
      out.push(matches[matches.length - 1].trim().slice(0, 100));
    }
  }
  return out.reverse();
}

export const SpeakingRoom: React.FC<SpeakingRoomProps> = ({
  profile,
  learnerFirstName,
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
  const [coachingMode, setCoachingMode] = useState<CoachingMode>('instant');
  const [voicePlayback, setVoicePlayback] = useState<VoicePlaybackPreference>('gemini-stream');
  const [showFlowReview, setShowFlowReview] = useState(false);
  const [isActive, setIsActive] = useState(false);
  const [status, setStatus] = useState<VoiceStatus>('idle');
  const [muted, setMuted] = useState(false);
  const [paused, setPaused] = useState(false);
  const [isTapRecording, setIsTapRecording] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [messages, setMessages] = useState<TranscriptMessage[]>([]);
  const [liveSubtitle, setLiveSubtitle] = useState('');
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [replayingSpeed, setReplayingSpeed] = useState<'slow' | 'normal' | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [savedWordSet, setSavedWordSet] = useState<Record<string, boolean>>({});
  const [lastAiAudio, setLastAiAudio] = useState<{ base64: string; mimeType: string; text: string } | null>(null);

  // Refs to prevent stale closures & duplicate mic/API sessions
  const isActiveRef = useRef(false);
  const isStartingRef = useRef(false);
  const turnInFlightRef = useRef(false);
  const mutedRef = useRef(false);
  const pausedRef = useRef(false);
  const statusRef = useRef<VoiceStatus>('idle');
  const engineModeRef = useRef<ConversationEngineMode>('continuous');
  const coachingModeRef = useRef<CoachingMode>('instant');
  const voicePlaybackRef = useRef<VoicePlaybackPreference>('gemini-stream');
  const audioLevelRef = useRef(0);
  const sessionStartMsRef = useRef<number>(0);
  const messagesRef = useRef<TranscriptMessage[]>([]);
  const prevMessageCountRef = useRef<number>(0);
  const transcriptScrollRef = useRef<HTMLDivElement | null>(null);

  const sendGuidedTurnRef = useRef<(req: GuidedTurnRequest) => Promise<void>>(async () => {});
  const startContinuousCycleRef = useRef<() => Promise<void>>(async () => {});
  const startLiveSessionRef = useRef<
    (topicOverride?: string, opts?: { isReconnect?: boolean }) => Promise<void>
  >(async () => {});

  // Live API WebSocket & Audio refs
  const wsRef = useRef<WebSocket | null>(null);
  const wsConnectTimeoutRef = useRef<number | null>(null);
  const liveReconnectTimerRef = useRef<number | null>(null);
  const liveHeartbeatTimerRef = useRef<number | null>(null);
  const liveReconnectAttemptsRef = useRef(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const muteGainRef = useRef<GainNode | null>(null);
  const liveAiChunksRef = useRef<string[]>([]);
  const liveAiTranscriptRef = useRef<string>('');
  const liveUserTranscriptRef = useRef<string>('');
  const turnAbortControllerRef = useRef<AbortController | null>(null);

  // Guided Continuous & Tap-to-Talk Voice Pipeline refs
  const guidedRecorderRef = useRef<MediaRecorder | null>(null);
  const guidedChunksRef = useRef<Blob[]>([]);
  const vadRafRef = useRef<number | null>(null);
  const vadAnalyserRef = useRef<AnalyserNode | null>(null);
  const vadSpeechStartedRef = useRef(false);
  const vadLastLoudTimeRef = useRef(0);
  const vadRecordStartMsRef = useRef(0);
  const vadNoiseFloorRef = useRef(0.012);
  const vadConsecutiveSpeechRef = useRef(0);
  const manualStopSubmitRef = useRef(false);

  // Pre-check backend capabilities (/api/health)
  useEffect(() => {
    let cancelled = false;
    const checkHealth = async () => {
      try {
        const health = await safeApiFetch<ServerHealthInfo>('/api/health', { timeoutMs: 8000 });
        if (cancelled) return;
        setServerHealth(health);
        if (health.ttsProviders?.elevenlabs) {
          setVoicePlayback('elevenlabs');
          voicePlaybackRef.current = 'elevenlabs';
        }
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

  useEffect(() => {
    coachingModeRef.current = coachingMode;
  }, [coachingMode]);

  useEffect(() => {
    voicePlaybackRef.current = voicePlayback;
  }, [voicePlayback]);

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

  const clearLiveTimers = useCallback(() => {
    if (wsConnectTimeoutRef.current !== null) {
      window.clearTimeout(wsConnectTimeoutRef.current);
      wsConnectTimeoutRef.current = null;
    }
    if (liveReconnectTimerRef.current !== null) {
      window.clearTimeout(liveReconnectTimerRef.current);
      liveReconnectTimerRef.current = null;
    }
    if (liveHeartbeatTimerRef.current !== null) {
      window.clearInterval(liveHeartbeatTimerRef.current);
      liveHeartbeatTimerRef.current = null;
    }
  }, []);

  const stopLivePlaybackQueue = useCallback(() => {
    const player = getExistingPcmStreamPlayer();
    player?.clear();
    audioLevelRef.current = 0;
  }, []);

  // Keep AudioWorklet playback rate synced immediately whenever user changes speed
  useEffect(() => {
    const player = getExistingPcmStreamPlayer();
    player?.setRate(profile.speechSpeed);
  }, [profile.speechSpeed]);

  const cleanupAudioAndSockets = useCallback(
    (options: { keepMicStream?: boolean } = {}) => {
      clearLiveTimers();
      isStartingRef.current = false;
      turnInFlightRef.current = false;
      if (turnAbortControllerRef.current) {
        turnAbortControllerRef.current.abort();
        turnAbortControllerRef.current = null;
      }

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

      if (muteGainRef.current) {
        try {
          muteGainRef.current.disconnect();
        } catch {
          // ignore
        }
        muteGainRef.current = null;
      }

      if (inputCtxRef.current) {
        inputCtxRef.current.close().catch(() => {});
        inputCtxRef.current = null;
      }

      stopLivePlaybackQueue();

      if (!options.keepMicStream && micStreamRef.current) {
        micStreamRef.current.getTracks().forEach((t) => t.stop());
        micStreamRef.current = null;
      }

      if (wsRef.current) {
        try {
          wsRef.current.onclose = null;
          wsRef.current.onerror = null;
          wsRef.current.onmessage = null;
          if (wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({ type: 'stop' }));
          }
          wsRef.current.close();
        } catch {
          // ignore
        }
        wsRef.current = null;
      }

      stopActiveAudioPlayback();
      audioLevelRef.current = 0;
    },
    [clearLiveTimers, stopLivePlaybackQueue]
  );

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

  // Enqueue 24kHz PCM audio chunk from Gemini Live API into the AudioWorklet ring buffer.
  // Never marks 'speaking' prematurely — PcmStreamPlayer fires onPlaybackStarted only when
  // audible samples begin rendering, and guarantees onDrained via stuck-state watchdog!
  const scheduleLiveAudioChunk = useCallback(
    (base64Pcm: string) => {
      if (pausedRef.current) return;
      const float32 = pcm16Base64ToFloat32(base64Pcm);
      if (!float32.length) return;

      const pushToPlayer = (player: NonNullable<ReturnType<typeof getExistingPcmStreamPlayer>>) => {
        if (pausedRef.current || !isActiveRef.current) return;
        player.setRate(profile.speechSpeed);
        player.setCallbacks({
          onPlaybackStarted: () => {
            if (isActiveRef.current && !pausedRef.current) {
              setStatus('speaking');
            }
          },
          onEnergy: (rms: number) => {
            audioLevelRef.current = rms;
          },
          onDrained: () => {
            audioLevelRef.current = 0;
            if (isActiveRef.current && statusRef.current === 'speaking') {
              setStatus('listening');
            }
          },
          onWatchdogRecover: () => {
            recordPerfEvent('watchdogRecoveries');
          },
        });
        player.pushFloat32(float32, 24000);
      };

      const existing = getExistingPcmStreamPlayer();
      if (existing) {
        pushToPlayer(existing);
      } else {
        void getSharedPcmStreamPlayer().then((player) => {
          if (player) pushToPlayer(player);
        });
      }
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

  // Single-pass multimodal audio turn: encodes compact Opus blob -> streams directly to /api/converse/stream
  const sendAudioSinglePass = useCallback(
    async (blob: Blob, mimeType: string, micDurationMs: number) => {
      if (turnInFlightRef.current) return;
      setStatus('processing');
      setLiveSubtitle('Processing your speech...');
      try {
        const encodeStart = performance.now();
        const audioBase64 = await blobToBase64(blob);
        const audioEncodeMs = Math.round(performance.now() - encodeStart);

        await sendGuidedTurnRef.current({
          audioBase64,
          mimeType,
          isGreeting: false,
          micDurationMs,
          audioBytes: blob.size,
          audioEncodeMs,
        });
      } catch (err) {
        recordPerfEvent('failedSessions');
        setErrorBanner(err instanceof Error ? err.message : 'Voice processing failed. Please speak again.');
        setStatus('listening');
        if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
          window.setTimeout(() => void startContinuousCycleRef.current(), 1200);
        }
      }
    },
    []
  );

  // ---------- CONTINUOUS VOICE PIPELINE (Adaptive Ambient-Noise-Floor VAD) ----------
  const startContinuousListeningCycle = useCallback(async () => {
    if (!isActiveRef.current || engineModeRef.current !== 'continuous') return;
    if (turnInFlightRef.current || statusRef.current === 'speaking') return;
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

      const recorderOpts = pickBestRecorderOptions();
      const recorder = new MediaRecorder(stream, recorderOpts);
      const effectiveMime = recorder.mimeType || recorderOpts.mimeType || 'audio/webm';
      guidedChunksRef.current = [];
      vadSpeechStartedRef.current = false;
      vadConsecutiveSpeechRef.current = 0;
      vadNoiseFloorRef.current = 0.012;
      manualStopSubmitRef.current = false;
      const cycleStartMs = Date.now();
      vadRecordStartMsRef.current = cycleStartMs;
      vadLastLoudTimeRef.current = cycleStartMs;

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

        const blob = new Blob(guidedChunksRef.current, { type: effectiveMime });
        const micDurationMs = Math.max(0, Date.now() - vadRecordStartMsRef.current);

        if (blob.size < 650 || (!vadSpeechStartedRef.current && !manualStopSubmitRef.current)) {
          if (isActiveRef.current && !mutedRef.current && !pausedRef.current) {
            window.setTimeout(() => void startContinuousCycleRef.current(), 250);
          }
          return;
        }

        await sendAudioSinglePass(blob, effectiveMime, micDurationMs);
      };

      recorder.start(200);
      guidedRecorderRef.current = recorder;
      setStatus('listening');

      const dataArray = new Uint8Array(analyser.frequencyBinCount);
      let noiseSamplesSum = 0;
      let noiseSamplesCount = 0;

      const detectLoop = () => {
        if (
          !isActiveRef.current ||
          engineModeRef.current !== 'continuous' ||
          !vadAnalyserRef.current ||
          guidedRecorderRef.current?.state !== 'recording'
        ) {
          return;
        }

        // Safety: never capture AI speaker playback
        if (statusRef.current === 'speaking') {
          vadSpeechStartedRef.current = false;
          manualStopSubmitRef.current = false;
          guidedRecorderRef.current?.stop();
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
        const elapsedInCycle = now - cycleStartMs;

        // First 350ms: measure ambient room noise floor so fans/traffic don't falsely trigger
        if (elapsedInCycle < VAD_CALIBRATION_MS && !vadSpeechStartedRef.current) {
          noiseSamplesSum += rms;
          noiseSamplesCount += 1;
          vadNoiseFloorRef.current = noiseSamplesSum / Math.max(1, noiseSamplesCount);
        }

        const adaptiveThreshold = Math.max(0.018, Math.min(0.085, vadNoiseFloorRef.current * 2.5));

        if (!mutedRef.current && !pausedRef.current) {
          if (rms > adaptiveThreshold) {
            vadConsecutiveSpeechRef.current += 1;
            if (vadConsecutiveSpeechRef.current >= VAD_REQUIRED_SPEECH_FRAMES) {
              if (!vadSpeechStartedRef.current) {
                vadSpeechStartedRef.current = true;
                vadRecordStartMsRef.current = now;
              }
              vadLastLoudTimeRef.current = now;
            }
          } else {
            vadConsecutiveSpeechRef.current = 0;
            // Allow natural ~2.0 second thinking pause before ending utterance
            if (vadSpeechStartedRef.current && now - vadLastLoudTimeRef.current > VAD_SILENCE_TIMEOUT_MS) {
              guidedRecorderRef.current?.stop();
              return;
            }
          }

          // Cap very long recordings at 30s to keep payload fast and responsive
          if (vadSpeechStartedRef.current && now - vadRecordStartMsRef.current > VAD_MAX_RECORDING_MS) {
            guidedRecorderRef.current?.stop();
            return;
          }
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
  }, [ensureMicStream, sendAudioSinglePass]);

  useEffect(() => {
    startContinuousCycleRef.current = startContinuousListeningCycle;
  }, [startContinuousListeningCycle]);

  // ---------- TAP-TO-TALK RECORDING ----------
  const handleTapToTalkToggle = useCallback(async () => {
    // Synchronously unlock audio output on user tap (Android Chrome / Safari requirement)
    unlockAudioOutputContext();

    if (
      statusRef.current === 'processing' ||
      statusRef.current === 'generating' ||
      statusRef.current === 'speaking'
    ) {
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

    if (turnInFlightRef.current) return;

    setErrorBanner(null);
    if (!isActiveRef.current) {
      sessionStartMsRef.current = Date.now();
      setIsActive(true);
      isActiveRef.current = true;
    }

    try {
      const stream = await ensureMicStream();
      const recorderOpts = pickBestRecorderOptions();
      const recorder = new MediaRecorder(stream, recorderOpts);
      const effectiveMime = recorder.mimeType || recorderOpts.mimeType || 'audio/webm';
      guidedChunksRef.current = [];
      const startedAt = Date.now();

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) guidedChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        setIsTapRecording(false);
        audioLevelRef.current = 0;
        const blob = new Blob(guidedChunksRef.current, { type: effectiveMime });
        if (blob.size < 450) {
          setLiveSubtitle('Tap the microphone, speak your sentence clearly, then tap Stop to hear your coach.');
          setStatus('listening');
          return;
        }
        await sendAudioSinglePass(blob, effectiveMime, Date.now() - startedAt);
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
  }, [ensureMicStream, isTapRecording, sendAudioSinglePass]);

  // ---------- SEND VOICE TURN (True Sentence-Streaming Gemini + AudioWorklet Ring-Buffer TTS) ----------
  const sendGuidedTurn = useCallback(
    async ({
      userText = '',
      audioBase64,
      mimeType,
      isGreeting = false,
      topicOverride,
      micDurationMs,
      audioBytes,
      audioEncodeMs,
    }: GuidedTurnRequest) => {
      if (turnInFlightRef.current) return;
      turnInFlightRef.current = true;

      // Cancel any stale audio & in-flight turn requests immediately
      if (turnAbortControllerRef.current) {
        turnAbortControllerRef.current.abort();
      }
      const turnController = new AbortController();
      turnAbortControllerRef.current = turnController;
      stopActiveAudioPlayback();
      const myGen = getPlaybackGeneration();

      const useDeviceVoice = voicePlaybackRef.current === 'device-fast' && hasDeviceEnglishVoice();
      const activeProvider: 'gemini' | 'elevenlabs' =
        voicePlaybackRef.current === 'elevenlabs' && serverHealth?.ttsProviders?.elevenlabs
          ? 'elevenlabs'
          : 'gemini';

      const perf = createTurnPerfTracker(
        audioBase64 ? (useDeviceVoice ? 'single-pass-device' : 'single-pass-stream') : 'text-stream'
      );
      perf.mark({ micDurationMs, audioBytes, audioEncodeMs });
      const turnStartPerf = performance.now();

      setErrorBanner(null);
      setAudioNotice(null);
      setStatus(audioBase64 ? 'processing' : 'generating');

      const userMsgId = `u_${Date.now()}`;
      let userMsgCommitted = false;
      if (!isGreeting && userText) {
        userMsgCommitted = true;
        setMessages((prev) => [
          ...prev,
          { id: userMsgId, role: 'user', text: userText, timestamp: Date.now() },
        ]);
      }

      const historyPayload = messagesRef.current.slice(-10).map((m) => ({
        role: m.role,
        text: m.text,
      }));
      const recentQuestions = extractRecentQuestions(messagesRef.current);

      const requestBody = {
        userMessage: userText,
        audioBase64,
        mimeType,
        history: historyPayload,
        level: profile.level,
        topic: topicOverride || topic,
        mode: sessionMode,
        coachingMode: coachingModeRef.current,
        assameseHelp: profile.assameseHelp,
        interviewRole,
        challengePrompt,
        speechSpeed: profile.speechSpeed,
        lessonTitle: activeLesson?.title,
        lessonConcept: activeLesson?.conceptSummary,
        commonMistakes: profile.commonMistakes || [],
        recentQuestions,
        learnerName: learnerFirstName,
        isGreeting,
      };

      const aiMsgId = `a_${Date.now()}`;

      try {
        // Primary path: true sentence-streaming /api/converse/stream so Sentence #1 plays
        // BEFORE Sentences #2-3 and feedback metadata finish generating!
        const reqStart = performance.now();
        const streamRes = await fetch('/api/converse/stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
          signal: turnController.signal,
        });

        const contentType = (streamRes.headers.get('content-type') || '').toLowerCase();
        const canStream =
          streamRes.ok &&
          Boolean(streamRes.body) &&
          (contentType.includes('ndjson') || contentType.includes('text/plain'));

        if (canStream && streamRes.body) {
          const reader = streamRes.body.getReader();
          const decoder = new TextDecoder();
          let ndjsonBuf = '';
          let streamedReply = '';
          let heardTranscript = userText;
          let noSpeechDetected = false;
          let firstTokenMarked = false;
          let firstAudioChunkMarked = false;
          let firstAudioPlayMarked = false;
          let aiMsgInserted = false;
          let streamedSentenceCount = 0;
          const capturedPcmChunks: string[] = [];

          // Single sequential sentence TTS queue writing into ONE shared AudioWorklet ring buffer
          const player = useDeviceVoice ? null : await getSharedPcmStreamPlayer();
          if (player) {
            player.clear();
            player.setRate(activeProvider === 'elevenlabs' ? 1 : profile.speechSpeed);
            player.setCallbacks({
              onPlaybackStarted: () => {
                if (myGen !== getPlaybackGeneration() || !isActiveRef.current || pausedRef.current) return;
                setStatus('speaking');
                if (!firstAudioPlayMarked) {
                  firstAudioPlayMarked = true;
                  perf.mark({ firstAudioPlayMs: Math.round(performance.now() - turnStartPerf) });
                }
              },
              onEnergy: (rms: number) => {
                if (myGen === getPlaybackGeneration()) {
                  audioLevelRef.current = rms;
                }
              },
              onDrained: () => {
                if (myGen === getPlaybackGeneration()) {
                  audioLevelRef.current = 0;
                }
              },
              onWatchdogRecover: () => {
                recordPerfEvent('watchdogRecoveries');
              },
            });
          }

          let ttsQueuePromise = Promise.resolve();
          const enqueueSentenceSpeech = (sentenceText: string) => {
            if (pausedRef.current || !isActiveRef.current || turnController.signal.aborted) return;
            const trimmed = sentenceText.trim();
            if (!trimmed) return;
            streamedSentenceCount += 1;

            ttsQueuePromise = ttsQueuePromise.then(async () => {
              if (
                turnController.signal.aborted ||
                myGen !== getPlaybackGeneration() ||
                pausedRef.current ||
                !isActiveRef.current
              ) {
                return;
              }
              if (useDeviceVoice || !player) {
                await speakWithDeviceEnglishVoice(trimmed, {
                  speechSpeed: profile.speechSpeed,
                  keepGeneration: true,
                  onPlaybackStart: () => {
                    if (myGen !== getPlaybackGeneration()) return;
                    setStatus('speaking');
                    audioLevelRef.current = 0.45;
                    if (!firstAudioPlayMarked) {
                      firstAudioPlayMarked = true;
                      perf.mark({ firstAudioPlayMs: Math.round(performance.now() - turnStartPerf) });
                    }
                  },
                });
                return;
              }

              try {
                const res = await streamSentenceIntoPcmPlayer(trimmed, player, myGen, {
                  voiceName: profile.preferredVoice,
                  level: profile.level,
                  speechSpeed: profile.speechSpeed,
                  language: 'english',
                  provider: activeProvider,
                  signal: turnController.signal,
                  onFirstChunk: (chunkMs: number) => {
                    if (!firstAudioChunkMarked) {
                      firstAudioChunkMarked = true;
                      perf.mark({ firstAudioChunkMs: chunkMs });
                    }
                  },
                });

                if (res.pcmChunks.length > 0) {
                  capturedPcmChunks.push(...res.pcmChunks);
                }
              } catch {
                if (!turnController.signal.aborted && myGen === getPlaybackGeneration()) {
                  // Seamless device fallback if streaming TTS hit a brief quota/network hiccup
                  await speakWithDeviceEnglishVoice(trimmed, {
                    speechSpeed: profile.speechSpeed,
                    keepGeneration: true,
                    onPlaybackStart: () => {
                      if (myGen !== getPlaybackGeneration()) return;
                      setStatus('speaking');
                      audioLevelRef.current = 0.45;
                    },
                  }).catch(() => {});
                }
              }
            });
          };

          const handleEvent = (ev: Record<string, unknown>) => {
            const type = String(ev.type || '');
            if (type === 'noSpeech') {
              noSpeechDetected = true;
              return;
            }
            if (type === 'heard' && typeof ev.text === 'string') {
              heardTranscript = ev.text.trim();
              if (!isGreeting && heardTranscript && !userMsgCommitted) {
                userMsgCommitted = true;
                setMessages((prev) => [
                  ...prev,
                  { id: userMsgId, role: 'user', text: heardTranscript, timestamp: Date.now() },
                ]);
              }
              setStatus('generating');
              return;
            }
            if (type === 'token' && typeof ev.delta === 'string') {
              if (!firstTokenMarked) {
                firstTokenMarked = true;
                perf.mark({ firstTextTokenMs: Math.round(performance.now() - turnStartPerf) });
                if (statusRef.current === 'processing') {
                  setStatus('generating');
                }
              }
              streamedReply += ev.delta;
              setLiveSubtitle(streamedReply.trim());
              if (!aiMsgInserted && streamedReply.trim().length > 0) {
                aiMsgInserted = true;
                setMessages((prev) => [
                  ...prev,
                  { id: aiMsgId, role: 'ai', text: streamedReply.trim(), timestamp: Date.now() },
                ]);
              } else if (aiMsgInserted) {
                const currentText = streamedReply.trim();
                setMessages((prev) =>
                  prev.map((m) => (m.id === aiMsgId ? { ...m, text: currentText } : m))
                );
              }
              return;
            }
            if (type === 'sentence' && typeof ev.text === 'string') {
              enqueueSentenceSpeech(ev.text);
              return;
            }
            if (type === 'meta') {
              const correction = ev.correction as EnglishCorrection | undefined;
              const suggestedVocab = ev.suggestedVocab as (SuggestedVocab & { include?: boolean }) | undefined;
              const assameseHelper = typeof ev.assameseHelper === 'string' ? ev.assameseHelper.trim() : '';
              const assameseScript = typeof ev.assameseScript === 'string' ? ev.assameseScript.trim() : '';

              if (!isGreeting && correction?.hasMistake) {
                setMessages((prev) =>
                  prev.map((m) => (m.id === userMsgId ? { ...m, correction } : m))
                );
                if (correction.mistakeCategory) {
                  onRecordMistake(correction.mistakeCategory);
                }
              }
              if (assameseHelper || assameseScript || suggestedVocab?.include) {
                setMessages((prev) =>
                  prev.map((m) =>
                    m.id === aiMsgId
                      ? {
                          ...m,
                          assameseHelper: assameseHelper || m.assameseHelper,
                          assameseScript: assameseScript || m.assameseScript,
                          suggestedVocab: suggestedVocab?.include ? suggestedVocab : m.suggestedVocab,
                        }
                      : m
                  )
                );
              }
              return;
            }
            if (type === 'done') {
              const timing = ev.serverTiming as { geminiMs?: number } | undefined;
              perf.mark({
                networkRttMs: Math.round(performance.now() - reqStart),
                serverGeminiMs: timing?.geminiMs,
              });
              if (ev.noSpeechDetected) {
                noSpeechDetected = true;
              }
              if (typeof ev.spokenReply === 'string' && ev.spokenReply.trim()) {
                streamedReply = ev.spokenReply.trim();
                setLiveSubtitle(streamedReply);
                if (!aiMsgInserted) {
                  aiMsgInserted = true;
                  setMessages((prev) => [
                    ...prev,
                    { id: aiMsgId, role: 'ai', text: streamedReply, timestamp: Date.now() },
                  ]);
                } else {
                  setMessages((prev) =>
                    prev.map((m) => (m.id === aiMsgId ? { ...m, text: streamedReply } : m))
                  );
                }
              }
              return;
            }
            if (type === 'error') {
              throw new Error(
                typeof ev.message === 'string' ? ev.message : 'Streaming turn failed. Please try again.'
              );
            }
          };

          try {
            while (true) {
              const { value, done } = await reader.read();
              if (done) break;
              ndjsonBuf += decoder.decode(value, { stream: true });
              const lines = ndjsonBuf.split('\n');
              ndjsonBuf = lines.pop() ?? '';
              for (const line of lines) {
                const t = line.trim();
                if (!t) continue;
                let parsed: Record<string, unknown>;
                try {
                  parsed = JSON.parse(t) as Record<string, unknown>;
                } catch {
                  continue;
                }
                handleEvent(parsed);
              }
            }
            if (ndjsonBuf.trim()) {
              try {
                handleEvent(JSON.parse(ndjsonBuf.trim()) as Record<string, unknown>);
              } catch {
                // ignore trailing partial line
              }
            }
          } finally {
            reader.releaseLock();
          }

          if (turnController.signal.aborted || myGen !== getPlaybackGeneration()) {
            turnInFlightRef.current = false;
            return;
          }

          if (noSpeechDetected && !isGreeting) {
            setLiveSubtitle('I did not hear speech clearly — please speak a little closer to your microphone.');
            perf.finish({ note: 'no-speech-detected' });
            turnInFlightRef.current = false;
            setStatus('listening');
            if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
              void startContinuousCycleRef.current();
            }
            return;
          }

          // Wait for all enqueued sentence streams to finish feeding the ring buffer, then wait for true audio drain
          await ttsQueuePromise;
          if (!useDeviceVoice && player && streamedSentenceCount > 0 && myGen === getPlaybackGeneration()) {
            player.markStreamEnded();
            await player.waitUntilDrained();
          }

          if (capturedPcmChunks.length > 0 && streamedReply) {
            const wavBase64 = pcmBase64ChunksToWavBase64(capturedPcmChunks, 24000);
            setLastAiAudio({ base64: wavBase64, mimeType: 'audio/wav', text: streamedReply });
            setMessages((prev) =>
              prev.map((m) =>
                m.id === aiMsgId
                  ? { ...m, audioBase64: wavBase64, audioMimeType: 'audio/wav' }
                  : m
              )
            );
          }
        } else {
          // Graceful fallback to non-streaming /api/converse if /api/converse/stream is unavailable
          const data = await safeApiFetch<ConverseApiResponse>('/api/converse', {
            method: 'POST',
            body: requestBody,
            timeoutMs: 25000,
            signal: turnController.signal,
          });

          const networkRttMs = Math.round(performance.now() - reqStart);
          perf.mark({
            networkRttMs,
            serverGeminiMs: data.serverTiming?.geminiMs,
          });

          if (data.noSpeechDetected && !isGreeting) {
            setLiveSubtitle('I did not hear speech clearly — please speak a little closer to your microphone.');
            perf.finish({ note: 'no-speech-detected' });
            turnInFlightRef.current = false;
            setStatus('listening');
            if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
              void startContinuousCycleRef.current();
            }
            return;
          }

          if (!data.spokenReply) {
            throw new Error('Linguora AI did not generate a reply for this turn. Please speak again.');
          }

          const spokenByLearner = (data.heardTranscript || userText || '').trim();
          if (!isGreeting && spokenByLearner) {
            if (!userMsgCommitted) {
              setMessages((prev) => [
                ...prev,
                {
                  id: userMsgId,
                  role: 'user',
                  text: spokenByLearner,
                  timestamp: Date.now(),
                  correction: data.correction?.hasMistake ? data.correction : undefined,
                },
              ]);
            } else if (data.correction?.hasMistake) {
              setMessages((prev) =>
                prev.map((m) => (m.id === userMsgId ? { ...m, correction: data.correction } : m))
              );
            }
            if (data.correction?.hasMistake && data.correction.mistakeCategory) {
              onRecordMistake(data.correction.mistakeCategory);
            }
          }

          setMessages((prev) => [
            ...prev,
            {
              id: aiMsgId,
              role: 'ai',
              text: data.spokenReply,
              timestamp: Date.now(),
              assameseHelper: data.assameseHelper?.trim() || undefined,
              assameseScript: data.assameseScript?.trim() || undefined,
              suggestedVocab: data.suggestedVocab?.include ? data.suggestedVocab : undefined,
            },
          ]);
          setLiveSubtitle(data.spokenReply);

          if (!pausedRef.current && isActiveRef.current) {
            setStatus('generating');
            try {
              if (useDeviceVoice) {
                await speakWithDeviceEnglishVoice(data.spokenReply, {
                  speechSpeed: profile.speechSpeed,
                  onPlaybackStart: () => {
                    setStatus('speaking');
                    audioLevelRef.current = 0.45;
                    perf.mark({ firstAudioPlayMs: Math.round(performance.now() - turnStartPerf) });
                  },
                });
              } else {
                const ttsRes = await playStreamingTTS(data.spokenReply, {
                  voiceName: profile.preferredVoice,
                  level: profile.level,
                  speechSpeed: profile.speechSpeed,
                  language: 'english',
                  provider: activeProvider,
                  allowDeviceFallback: true,
                  onPlaybackStart: (firstChunkMs) => {
                    setStatus('speaking');
                    perf.mark({
                      firstAudioChunkMs: firstChunkMs,
                      firstAudioPlayMs: Math.round(performance.now() - turnStartPerf),
                    });
                  },
                  onEnergy: (rms) => {
                    audioLevelRef.current = rms;
                  },
                });
                if (ttsRes.audioBase64) {
                  setLastAiAudio({
                    base64: ttsRes.audioBase64,
                    mimeType: ttsRes.mimeType,
                    text: data.spokenReply,
                  });
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === aiMsgId
                        ? { ...m, audioBase64: ttsRes.audioBase64, audioMimeType: ttsRes.mimeType }
                        : m
                    )
                  );
                }
              }
            } catch (ttsErr) {
              setAudioNotice(
                ttsErr instanceof Error
                  ? `Voice playback note: ${ttsErr.message}`
                  : 'Audio playback was blocked by the browser — tap Replay to listen.'
              );
            }
          }
        }

        if (turnController.signal.aborted || myGen !== getPlaybackGeneration()) {
          turnInFlightRef.current = false;
          return;
        }

        perf.finish();
        audioLevelRef.current = 0;
        turnInFlightRef.current = false;

        if (isActiveRef.current && engineModeRef.current === 'continuous' && !pausedRef.current && !mutedRef.current) {
          void startContinuousCycleRef.current();
        } else if (isActiveRef.current) {
          setStatus('listening');
        } else {
          setStatus('idle');
        }
      } catch (err) {
        if (turnController.signal.aborted) {
          turnInFlightRef.current = false;
          return;
        }
        recordPerfEvent('failedSessions');
        perf.finish({ note: err instanceof Error ? err.message : 'error' });
        turnInFlightRef.current = false;
        setErrorBanner(
          err instanceof Error ? err.message : 'Something went wrong during the voice conversation.'
        );
        setStatus(isActiveRef.current ? 'listening' : 'idle');
      } finally {
        isStartingRef.current = false;
      }
    },
    [
      serverHealth?.ttsProviders?.elevenlabs,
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
      onRecordMistake,
    ]
  );

  useEffect(() => {
    sendGuidedTurnRef.current = sendGuidedTurn;
  }, [sendGuidedTurn]);

  // ---------- FALLBACK FROM LIVE TO FAST STREAMING CONTINUOUS MODE ----------
  const fallbackFromLiveToContinuous = useCallback(
    (reason: string, topicOverride?: string, preserveExisting = false) => {
      cleanupAudioAndSockets({ keepMicStream: true });
      liveReconnectAttemptsRef.current = 0;
      setEngineMode('continuous');
      engineModeRef.current = 'continuous';
      setAudioNotice(reason);
      if (isActiveRef.current) {
        if (preserveExisting && messagesRef.current.length > 0) {
          setLiveSubtitle('Switched seamlessly to Fast Streaming Voice — keep speaking anytime.');
          setStatus('listening');
          void startContinuousCycleRef.current();
        } else {
          setLiveSubtitle('Switched to Fast Streaming Voice — Linguora AI is greeting you...');
          void sendGuidedTurnRef.current({ isGreeting: true, topicOverride });
        }
      }
    },
    [cleanupAudioAndSockets]
  );

  // ---------- START LIVE API VOICE CONVERSATION (with Auto-Reconnect & Barge-In) ----------
  const startLiveSession = useCallback(
    async (topicOverride?: string, opts: { isReconnect?: boolean } = {}) => {
      const isReconnect = Boolean(opts.isReconnect);
      if (!isReconnect) {
        setErrorBanner(null);
        setAudioNotice(null);
        liveReconnectAttemptsRef.current = 0;
      }

      if (serverHealth && !serverHealth.liveSupported) {
        fallbackFromLiveToContinuous(
          'Fast Single-Pass Voice Mode active (serverless hosting does not support persistent WebSockets).',
          topicOverride,
          isReconnect
        );
        return;
      }

      setStatus(isReconnect ? 'reconnecting' : 'connecting');
      setLiveSubtitle(
        isReconnect ? 'Reconnecting Live Voice...' : 'Connecting to Linguora AI Live Voice...'
      );
      setLiveUserDraft('');
      liveAiChunksRef.current = [];
      liveAiTranscriptRef.current = '';
      liveUserTranscriptRef.current = '';

      const livePerf = createTurnPerfTracker('live');

      try {
        const stream = await ensureMicStream();

        const wsProtocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const ws = new WebSocket(`${wsProtocol}//${window.location.host}/ws/live`);
        wsRef.current = ws;

        let connectedOnce = false;
        let firstAudioLogged = false;
        const connectStartPerf = performance.now();

        clearLiveTimers();
        wsConnectTimeoutRef.current = window.setTimeout(() => {
          if (!connectedOnce && isActiveRef.current) {
            fallbackFromLiveToContinuous(
              'Live Voice timed out — switched automatically to Fast Streaming Voice Mode.',
              topicOverride,
              isReconnect
            );
          }
        }, LIVE_CONNECT_TIMEOUT_MS);

        ws.onopen = () => {
          const previousTurns = isReconnect
            ? messagesRef.current.slice(-8).map((m) => ({
                speaker: m.role === 'ai' ? ('ai' as const) : ('user' as const),
                text: m.text,
              }))
            : undefined;

          ws.send(
            JSON.stringify({
              type: 'setup',
              level: profile.level,
              topic: topicOverride || topic,
              mode: sessionMode,
              coachingMode: coachingModeRef.current,
              voiceName: profile.preferredVoice,
              speechSpeed: profile.speechSpeed,
              assameseHelp: profile.assameseHelp,
              interviewRole,
              challengePrompt,
              lessonTitle: activeLesson?.title,
              lessonConcept: activeLesson?.conceptSummary,
              commonMistakes: profile.commonMistakes || [],
              recentQuestions: extractRecentQuestions(messagesRef.current),
              learnerName: learnerFirstName,
              isReconnect,
              previousTurns,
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
              setupMs?: number;
              reconnected?: boolean;
            };

            if (msg.type === 'pong') return;

            if (msg.type === 'connected') {
              connectedOnce = true;
              liveReconnectAttemptsRef.current = 0;
              isStartingRef.current = false;
              clearLiveTimers();

              livePerf.mark({ wsSetupMs: msg.setupMs ?? Math.round(performance.now() - connectStartPerf) });

              if (msg.reconnected) {
                setStatus('listening');
                setLiveSubtitle('Live Voice reconnected — keep speaking!');
                setAudioNotice(null);
              } else {
                setStatus('generating');
                setLiveSubtitle('Linguora AI is greeting you...');
              }

              // Client heartbeat every 15s keeps mobile proxies alive
              liveHeartbeatTimerRef.current = window.setInterval(() => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
                }
              }, 15_000);

              // Stream 16kHz PCM in snappy 2048-sample chunks (128ms) through a muted GainNode(0)
              const inputCtx = new AudioContext({ sampleRate: 16000 });
              inputCtxRef.current = inputCtx;
              const source = inputCtx.createMediaStreamSource(stream);
              const processor = inputCtx.createScriptProcessor(2048, 1, 1);
              const zeroGain = inputCtx.createGain();
              zeroGain.gain.value = 0;
              processorRef.current = processor;
              muteGainRef.current = zeroGain;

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

                // While AI is speaking, suppress low-energy speaker echo but allow intentional loud barge-in
                if (statusRef.current === 'speaking' && rms < 0.045) {
                  return;
                }

                const pcmFloat =
                  inputCtx.sampleRate === 16000
                    ? rawInput
                    : resampleFloat32(rawInput, inputCtx.sampleRate, 16000);
                const base64 = float32ToPcm16Base64(pcmFloat);
                ws.send(JSON.stringify({ type: 'audio', data: base64 }));
              };

              source.connect(processor);
              processor.connect(zeroGain);
              zeroGain.connect(inputCtx.destination);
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
              if (!firstAudioLogged) {
                firstAudioLogged = true;
                livePerf.finish({
                  firstAudioPlayMs: Math.round(performance.now() - connectStartPerf),
                  note: isReconnect ? 'live-reconnected' : 'live-initial-greeting',
                });
              }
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
              recordPerfEvent('interruptions');
              stopLivePlaybackQueue();
              setStatus('interrupted');
              window.setTimeout(() => {
                if (isActiveRef.current && statusRef.current === 'interrupted') {
                  setStatus('listening');
                }
              }, 220);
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

              // Tell AudioWorklet ring buffer no more chunks are coming for this turn so it drains
              // cleanly and guarantees returning to 'listening' (zero stuck 'Coach is speaking')
              const player = getExistingPcmStreamPlayer();
              if (player) {
                player.markStreamEnded();
                if (!player.isPlaying() && isActiveRef.current) {
                  audioLevelRef.current = 0;
                  setStatus('listening');
                }
              } else if (isActiveRef.current) {
                audioLevelRef.current = 0;
                setStatus('listening');
              }
              return;
            }

            if (msg.type === 'error') {
              if (connectedOnce && liveReconnectAttemptsRef.current < MAX_LIVE_RECONNECT_ATTEMPTS) {
                ws.close();
              } else {
                recordPerfEvent('failedSessions');
                fallbackFromLiveToContinuous(
                  `Live Voice unavailable (${msg.message || 'connection error'}). Switched to Fast Voice Mode.`,
                  topicOverride,
                  connectedOnce
                );
              }
            }
          } catch {
            // ignore malformed frame
          }
        };

        const handleUnexpectedDrop = (closeReason: string) => {
          if (!isActiveRef.current || engineModeRef.current !== 'live') return;
          if (!connectedOnce && !isReconnect) {
            fallbackFromLiveToContinuous(closeReason, topicOverride, false);
            return;
          }

          // Mid-session disconnect: retry with exponential backoff while preserving transcript & mic
          if (liveReconnectAttemptsRef.current < MAX_LIVE_RECONNECT_ATTEMPTS) {
            liveReconnectAttemptsRef.current += 1;
            recordPerfEvent('wsReconnections');
            const attempt = liveReconnectAttemptsRef.current;
            const delayMs = attempt === 1 ? 800 : attempt === 2 ? 1600 : 3000;
            cleanupAudioAndSockets({ keepMicStream: true });
            setStatus('reconnecting');
            setLiveSubtitle(`Connection paused — reconnecting Live Voice (${attempt}/${MAX_LIVE_RECONNECT_ATTEMPTS})...`);
            liveReconnectTimerRef.current = window.setTimeout(() => {
              if (isActiveRef.current && engineModeRef.current === 'live') {
                void startLiveSessionRef.current(topicOverride, { isReconnect: true });
              }
            }, delayMs);
          } else {
            recordPerfEvent('failedSessions');
            fallbackFromLiveToContinuous(
              'Live Voice connection dropped — switched seamlessly to Fast Streaming Voice.',
              topicOverride,
              true
            );
          }
        };

        ws.onerror = () => {
          if (!connectedOnce && isActiveRef.current) {
            handleUnexpectedDrop('Could not open Live Voice WebSocket — switched automatically to Fast Voice Mode.');
          }
        };

        ws.onclose = () => {
          handleUnexpectedDrop('Live Voice closed — switched automatically to Fast Voice Mode.');
        };
      } catch {
        clearLiveTimers();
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
      clearLiveTimers,
      cleanupAudioAndSockets,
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
      analyzeUtteranceInBackground,
      scheduleLiveAudioChunk,
      stopLivePlaybackQueue,
    ]
  );

  useEffect(() => {
    startLiveSessionRef.current = startLiveSession;
  }, [startLiveSession]);

  const handleCoachingModeChange = (nextMode: CoachingMode) => {
    setCoachingMode(nextMode);
    coachingModeRef.current = nextMode;
    if (nextMode === 'instant') {
      setShowFlowReview(false);
    }
    // Seamlessly update live session without tearing down the WebSocket
    if (
      isActiveRef.current &&
      engineModeRef.current === 'live' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(JSON.stringify({ type: 'contextUpdate', coachingMode: nextMode }));
    }
  };

  const handleStartConversation = async (topicOverride?: string) => {
    if (isStartingRef.current) return;
    // CRITICAL: Unlock AudioContext synchronously inside user click/tap gesture (Android Chrome / Safari)
    unlockAudioOutputContext();

    isStartingRef.current = true;
    setErrorBanner(null);
    setAudioNotice(null);
    setShowFlowReview(false);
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
      await sendGuidedTurnRef.current({ isGreeting: true, topicOverride });
    }
  };

  const handleStartTopicVoice = async (selectedTopic: string) => {
    onSelectTopic(selectedTopic);
    onUpdatePreferences({ preferredTopic: selectedTopic });
    await handleStartConversation(selectedTopic);
  };

  const handleRetryLive = async () => {
    unlockAudioOutputContext();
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
    if (coachingModeRef.current === 'flow' && correctionsCount > 0) {
      setShowFlowReview(true);
    }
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
    if (engineMode === 'live' && isActive && next && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'audioStreamEnd' }));
    }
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
    unlockAudioOutputContext();
    const latestAi = [...messages].reverse().find((m) => m.role === 'ai');
    if (!lastAiAudio && !latestAi) return;

    setReplayingSpeed(speedTag);
    try {
      if (lastAiAudio?.base64) {
        await playBase64Audio(lastAiAudio.base64, lastAiAudio.mimeType, speed);
      } else if (latestAi) {
        const res = await playStreamingTTS(latestAi.text, {
          voiceName: profile.preferredVoice,
          level: profile.level,
          speechSpeed: speed,
          language: 'english',
          allowDeviceFallback: true,
        });
        if (res.audioBase64) {
          setLastAiAudio({ base64: res.audioBase64, mimeType: res.mimeType, text: latestAi.text });
        }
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
    unlockAudioOutputContext();
    setPlayingId(id);
    setAudioNotice(null);
    try {
      if (existingAudio) {
        await playBase64Audio(existingAudio, existingMime || 'audio/wav', speed);
      } else {
        await playStreamingTTS(text, {
          voiceName: profile.preferredVoice,
          level: profile.level,
          speechSpeed: speed,
          language: 'english',
          allowDeviceFallback: true,
        });
      }
    } catch (err) {
      setAudioNotice(err instanceof Error ? err.message : 'Could not play English audio.');
    } finally {
      setPlayingId(null);
    }
  };

  const handleSpeakAssamese = async (id: string, assameseText: string) => {
    unlockAudioOutputContext();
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

  const handleInterruptAi = () => {
    unlockAudioOutputContext();
    recordPerfEvent('interruptions');
    if (turnAbortControllerRef.current) {
      turnAbortControllerRef.current.abort();
      turnAbortControllerRef.current = null;
    }
    stopLivePlaybackQueue();
    stopActiveAudioPlayback();
    turnInFlightRef.current = false;
    audioLevelRef.current = 0;

    setStatus('interrupted');
    setLiveSubtitle('Interrupted — go ahead, your turn to speak.');

    window.setTimeout(() => {
      if (!isActiveRef.current) return;
      if (pausedRef.current) {
        setStatus('listening');
        return;
      }
      setStatus('listening');
      if (engineModeRef.current === 'continuous' && !mutedRef.current) {
        void startContinuousCycleRef.current();
      }
    }, 200);
  };

  const handleSendCurrentContinuousRecording = () => {
    if (engineMode === 'continuous' && guidedRecorderRef.current?.state === 'recording') {
      vadSpeechStartedRef.current = true;
      manualStopSubmitRef.current = true;
      guidedRecorderRef.current.stop();
    } else if (engineMode === 'live' && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'audioStreamEnd' }));
      setStatus('generating');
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
    connecting: 'Connecting Live Voice...',
    reconnecting: 'Reconnecting Live Voice...',
    listening: paused
      ? 'Session paused'
      : engineMode === 'tap'
        ? isTapRecording
          ? 'Recording — tap to send'
          : 'Tap microphone to speak'
        : muted
          ? 'Microphone muted'
          : 'Listening to you',
    processing: 'Processing your speech...',
    generating: 'Generating reply...',
    speaking: 'Coach is speaking',
    interrupted: 'Interrupted — your turn',
    completed: 'Turn complete',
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

  const sessionCorrections = messages.filter((m) => m.correction?.hasMistake);
  const latestCorrectionMsg = sessionCorrections[sessionCorrections.length - 1];
  const latestAssameseMsg = [...messages]
    .reverse()
    .find((m) => m.role === 'ai' && (m.assameseScript || m.assameseHelper));

  const quickVoiceTopics = CONVERSATION_TOPICS.slice(0, 6);

  return (
    <div className="space-y-6 pb-8">
      {/* Main Voice Coach Split Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        {/* Left / Primary Voice Studio Stage */}
        <section className="xl:col-span-7 flex flex-col justify-between rounded-3xl bg-white dark:bg-[#111822] border border-slate-200/90 dark:border-slate-800 p-4 sm:p-7 shadow-sm">
          {/* Personalized Greeting + Daily Practice Progress */}
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div>
                <h1 className="font-display text-xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {getTimeOfDayGreeting()}, {learnerFirstName}
                </h1>
                <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                  {currentLevelMeta.stageLabel} · {currentLevelMeta.stageLanguageMix}
                </p>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={onOpenTodaysLesson}
                  className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-semibold text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors whitespace-nowrap flex items-center gap-1.5"
                >
                  <BookOpen className="w-3.5 h-3.5" />
                  Today&apos;s Lesson
                </button>
                <button
                  type="button"
                  onClick={onOpenAssessment}
                  className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Check Level
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings((s) => !s)}
                  aria-expanded={showSettings}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  aria-label="Voice and tutor settings"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* CEFR Level + Daily Practice Progress Strip */}
            <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-600 dark:text-slate-300">
                  <span className="font-semibold text-teal-800 dark:text-teal-300">
                    {currentLevelMeta.badge} ({currentLevelMeta.shortLabel.split('·')[1]?.trim() || 'Coach'})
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

            {/* Voice Engine & Coaching Style Selector */}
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
                  Auto-Listen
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

              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80">
                <button
                  type="button"
                  onClick={() => handleCoachingModeChange('instant')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    coachingMode === 'instant'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Instant Coach
                </button>
                <button
                  type="button"
                  onClick={() => handleCoachingModeChange('flow')}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    coachingMode === 'flow'
                      ? 'bg-white dark:bg-slate-900 text-teal-800 dark:text-teal-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Flow Mode
                </button>
              </div>
            </div>

            {/* Expandable Coach Settings Drawer */}
            {showSettings && (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <div className="space-y-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                    CEFR Level &amp; Progressive Anglo-Assamese Stage (A1 → C2)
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
                        {lvl.cefr}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {currentLevelMeta.label} — {currentLevelMeta.description}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label
                      htmlFor="speaking-topic-select"
                      className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
                    >
                      Conversation Topic ({CONVERSATION_TOPICS.length} Topics)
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
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                          Speaking Speed (Natural Default: 1.0x)
                        </span>
                        <span className="text-xs font-mono-num font-semibold text-teal-700 dark:text-teal-400">
                          {profile.speechSpeed.toFixed(2)}x
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {VOICE_SPEED_OPTIONS.map((spd) => {
                          const selected = Math.abs(profile.speechSpeed - spd) < 0.03;
                          return (
                            <button
                              key={spd}
                              type="button"
                              onClick={() => onUpdatePreferences({ speechSpeed: spd })}
                              className={`min-h-[34px] rounded-lg text-xs font-mono-num font-semibold transition-colors ${
                                selected
                                  ? 'bg-teal-700 dark:bg-teal-600 text-white'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:border-teal-500'
                              }`}
                            >
                              {spd}x
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {engineMode !== 'live' && (
                      <div className="pt-1 space-y-1.5">
                        <span className="block text-xs font-medium text-slate-600 dark:text-slate-300">
                          Streaming Voice Provider
                        </span>
                        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                          <button
                            type="button"
                            onClick={() => setVoicePlayback('gemini-stream')}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                              voicePlayback === 'gemini-stream'
                                ? 'bg-teal-700 text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Gemini Stream
                          </button>
                          <button
                            type="button"
                            disabled={!serverHealth?.ttsProviders?.elevenlabs}
                            title={
                              serverHealth?.ttsProviders?.elevenlabs
                                ? 'Ultra-low-latency ElevenLabs Flash v2.5 streaming'
                                : 'Set ELEVENLABS_API_KEY on server to enable ElevenLabs Flash'
                            }
                            onClick={() => setVoicePlayback('elevenlabs')}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors disabled:opacity-45 ${
                              voicePlayback === 'elevenlabs'
                                ? 'bg-teal-700 text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {serverHealth?.ttsProviders?.elevenlabs
                              ? 'ElevenLabs Flash'
                              : 'ElevenLabs (Key Optional)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setVoicePlayback('device-fast')}
                            className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors ${
                              voicePlayback === 'device-fast'
                                ? 'bg-teal-700 text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            Instant Device
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Central Focal Anchor: Status + Microphone Studio Control + Real Waveform */}
          <div className="my-4 sm:my-6 flex flex-col items-center text-center">
            <div
              role="status"
              aria-live="polite"
              className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              {status === 'listening' && !muted && !paused && (
                <Mic className="w-4 h-4 text-teal-700 dark:text-teal-400" />
              )}
              {(muted || paused) && isActive && (
                <MicOff className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
              {(status === 'processing' ||
                status === 'generating' ||
                status === 'connecting' ||
                status === 'reconnecting') && (
                <Loader2 className="w-4 h-4 text-teal-700 dark:text-teal-400 animate-spin" />
              )}
              {status === 'speaking' && (
                <Volume2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              )}
              {status === 'interrupted' && (
                <Hand className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              )}
              {status === 'idle' && <Headphones className="w-4 h-4 text-slate-400" />}
              {status === 'error' && <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />}
              <span>{statusLabel[status]}</span>
            </div>

            {/* Large Central Tactile Microphone Button */}
            <div className="relative flex items-center justify-center my-1.5">
              <div
                aria-hidden="true"
                className={`absolute h-32 w-32 sm:h-36 sm:w-36 rounded-full border-2 transition-all duration-300 ${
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
                        : status === 'speaking' || status === 'generating' || status === 'processing'
                          ? handleInterruptAi
                          : (engineMode === 'continuous' || engineMode === 'live') &&
                              status === 'listening' &&
                              !muted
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
                        : status === 'speaking' || status === 'generating' || status === 'processing'
                          ? 'Interrupt AI and speak now'
                          : muted
                            ? 'Unmute microphone'
                            : (engineMode === 'continuous' || engineMode === 'live') && status === 'listening'
                              ? 'Finish sentence and send'
                              : 'Mute microphone'
                }
                className={`relative z-10 h-26 w-26 sm:h-32 sm:w-32 rounded-full flex flex-col items-center justify-center gap-1 text-white shadow-lg transition-transform duration-150 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-teal-700 ${
                  isTapRecording
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : !isActive
                      ? 'bg-teal-700 hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500'
                      : paused || muted
                        ? 'bg-slate-700 hover:bg-slate-800'
                        : status === 'reconnecting' || status === 'interrupted'
                          ? 'bg-amber-600 dark:bg-amber-600'
                          : status === 'speaking'
                            ? 'bg-sky-700 hover:bg-sky-800 dark:bg-sky-600'
                            : 'bg-teal-700 dark:bg-teal-600'
                }`}
              >
                {status === 'connecting' ||
                status === 'reconnecting' ||
                status === 'processing' ||
                status === 'generating' ? (
                  <Loader2 className="w-8 h-8 sm:w-9 sm:h-9 animate-spin" />
                ) : isTapRecording ? (
                  <Square className="w-8 h-8 fill-current" />
                ) : paused ? (
                  <Play className="w-8 h-8 sm:w-9 sm:h-9 fill-current ml-0.5" />
                ) : muted ? (
                  <MicOff className="w-8 h-8 sm:w-9 sm:h-9" />
                ) : status === 'speaking' ? (
                  <Volume2 className="w-8 h-8 sm:w-9 sm:h-9" />
                ) : (
                  <Mic className="w-8 h-8 sm:w-9 sm:h-9" />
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
                          : status === 'reconnecting'
                            ? 'Reconnecting'
                            : status === 'processing'
                              ? 'Processing'
                              : status === 'generating'
                                ? 'Generating'
                                : status === 'speaking'
                                  ? 'Tap to Interrupt'
                                  : (engineMode === 'continuous' || engineMode === 'live') &&
                                      status === 'listening'
                                    ? 'Tap if Done'
                                    : 'Listening'}
                </span>
              </button>
            </div>

            {/* Real-Time Acoustic Waveform (Strictly Driven by Real Audio Signal) */}
            <div className="w-full mt-3">
              <AudioWaveform status={status} levelRef={audioLevelRef} muted={muted || paused} />
            </div>

            {/* Live Spoken Subtitles */}
            <div className="mt-3 w-full max-w-xl min-h-[52px] rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 px-4 py-2.5 flex items-center justify-center">
              <p className="text-sm sm:text-[15px] text-slate-700 dark:text-slate-200 leading-relaxed">
                {liveUserDraft
                  ? `You: “${liveUserDraft}”`
                  : liveSubtitle
                    ? liveSubtitle
                    : isActive
                      ? engineMode === 'tap'
                        ? 'Tap the microphone, speak your sentence aloud, then tap Stop.'
                        : 'Speak naturally in Assamese, Anglo-Assamese, or English — Linguora AI is listening.'
                      : 'Tap Start Speaking for a lively, real-time voice conversation. No typing needed.'}
              </p>
            </div>

            {/* Subtle Inline Assamese Explanation Strip (when needed) */}
            {profile.assameseHelp && latestAssameseMsg && (
              <div className="mt-2.5 w-full max-w-xl rounded-xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200/70 dark:border-teal-900/60 px-4 py-2 text-left flex items-start justify-between gap-3">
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

            {/* Latest Corrected Sentence Spotlight (Instant Coach Mode) OR Structured Post-Session Review (Flow Mode) */}
            {coachingMode === 'instant' && latestCorrectionMsg?.correction?.hasMistake && (
              <div className="mt-2.5 w-full max-w-xl rounded-xl bg-amber-50/75 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/60 px-4 py-2.5 text-left flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                    Better English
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
                      0.85
                    )
                  }
                  className="min-h-[34px] px-3 py-1 rounded-lg bg-white dark:bg-slate-900 border border-amber-300/80 dark:border-amber-800 text-xs font-semibold text-amber-900 dark:text-amber-300 flex items-center gap-1 shrink-0"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  0.85x
                </button>
              </div>
            )}

            {coachingMode === 'flow' && sessionCorrections.length > 0 && (
              <div className="mt-2.5 w-full max-w-xl rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 px-4 py-3 text-left space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      Flow Mode Post-Session Coaching Review · {sessionCorrections.length}{' '}
                      {sessionCorrections.length === 1 ? 'upgrade' : 'upgrades'}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Captured quietly while you spoke without interruption
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowFlowReview((v) => !v)}
                    className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                  >
                    {showFlowReview ? 'Hide review' : 'Open review'}
                  </button>
                </div>
                {showFlowReview && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                    {sessionCorrections.map((m) => (
                      <div
                        key={`flow_${m.id}`}
                        className="rounded-lg bg-white dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 p-3 text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                            What you said
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void handleSpeakPhrase(`flow_say_${m.id}`, m.correction!.corrected, 1.0)
                            }
                            className="text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:underline flex items-center gap-1 shrink-0"
                          >
                            <Volume2 className="w-3 h-3" />
                            Listen
                          </button>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300 line-through decoration-rose-400/70">
                          “{m.correction!.original || m.text}”
                        </p>
                        <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 pt-0.5">
                          Better English
                        </p>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          “{m.correction!.corrected}”
                        </p>
                        {m.correction!.naturalAlternative &&
                          m.correction!.naturalAlternative !== m.correction!.corrected && (
                            <p className="text-slate-700 dark:text-slate-300">
                              Natural expression:{' '}
                              <span className="font-medium">“{m.correction!.naturalAlternative}”</span>
                            </p>
                          )}
                        {m.correction!.explanation && (
                          <p className="text-slate-500 dark:text-slate-400 leading-relaxed">
                            <span className="font-semibold text-slate-700 dark:text-slate-300">
                              Explanation:{' '}
                            </span>
                            {m.correction!.explanation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Primary Voice Controls Row: Interrupt AI / Pause / Mute / Speed / Replay / End */}
          <div className="space-y-2.5">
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
                  {(status === 'speaking' || status === 'generating' || status === 'processing') && (
                    <button
                      type="button"
                      onClick={handleInterruptAi}
                      className="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white shadow-sm transition-colors flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Hand className="w-3.5 h-3.5" />
                      Interrupt AI
                    </button>
                  )}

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
                    onClick={() => void handleReplayLastAi(profile.speechSpeed, 'normal')}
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

            {/* Quick Voice Speed Bar (0.85x / 1.0x / 1.15x / 1.25x) */}
            <div className="flex items-center justify-center gap-1.5">
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mr-1">
                Voice speed
              </span>
              {VOICE_SPEED_OPTIONS.map((spd) => {
                const selected = Math.abs(profile.speechSpeed - spd) < 0.03;
                return (
                  <button
                    key={`quick_${spd}`}
                    type="button"
                    onClick={() => onUpdatePreferences({ speechSpeed: spd })}
                    className={`min-h-[30px] px-2.5 py-0.5 rounded-lg text-[11px] font-mono-num font-semibold transition-colors ${
                      selected
                        ? 'bg-teal-700 dark:bg-teal-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {spd}x
                  </button>
                );
              })}
            </div>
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

                  {/* Gentle Intelligent Correction Card (always shown in Instant Coach, or post-session / when expanded in Flow Mode) */}
                  {msg.correction?.hasMistake && (coachingMode === 'instant' || !isActive || showFlowReview) && (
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
