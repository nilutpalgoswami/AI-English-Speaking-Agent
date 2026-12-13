/**
 * Real-time AudioWorklet Ring-Buffer PCM Stream Player (24kHz mono Float32)
 * with automatic WebAudio fallback and stuck-state watchdog.
 *
 * Eliminates:
 * - Inter-chunk scheduling clicks/gaps on mobile 4G jitter
 * - Premature "Speaking" indicators before real audio renders
 * - Permanently stuck "Coach is speaking" UI states when AudioContext suspends
 */

const WORKLET_PROCESSOR_NAME = 'linguora-pcm-ring-player';

const WORKLET_SOURCE = `
class LinguoraPcmRingPlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.capacity = 24000 * 45; // 45s ring buffer at 24kHz
    this.buffer = new Float32Array(this.capacity);
    this.readIdx = 0;
    this.writeIdx = 0;
    this.available = 0;
    this.fracRead = 0;
    this.rate = 1.0;
    this.started = false;
    this.streamEnded = false;
    this.prebufferSamples = 1440; // ~60ms jitter cushion before first audio renders
    this.energyCounter = 0;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'push' && msg.samples) {
        const samples = msg.samples;
        const len = samples.length;
        for (let i = 0; i < len; i++) {
          if (this.available >= this.capacity) {
            this.readIdx = (this.readIdx + 1) % this.capacity;
            this.available -= 1;
          }
          this.buffer[this.writeIdx] = samples[i];
          this.writeIdx = (this.writeIdx + 1) % this.capacity;
          this.available += 1;
        }
        this.streamEnded = false;
      } else if (msg.type === 'rate' && typeof msg.rate === 'number') {
        this.rate = Math.min(1.3, Math.max(0.75, msg.rate));
      } else if (msg.type === 'end') {
        this.streamEnded = true;
        if (this.available === 0) {
          this.started = false;
          this.port.postMessage({ type: 'drained' });
        }
      } else if (msg.type === 'clear') {
        this.readIdx = 0;
        this.writeIdx = 0;
        this.available = 0;
        this.fracRead = 0;
        this.started = false;
        this.streamEnded = false;
        this.port.postMessage({ type: 'energy', rms: 0 });
      }
    };
  }

  process(_inputs, outputs) {
    const out = outputs[0]?.[0];
    if (!out) return true;

    // Wait for tiny safe prebuffer unless the stream has already finished
    if (!this.started) {
      if (this.available >= this.prebufferSamples || (this.streamEnded && this.available > 0)) {
        this.started = true;
        this.port.postMessage({ type: 'started' });
      } else {
        out.fill(0);
        return true;
      }
    }

    let sumSq = 0;
    let rendered = 0;

    for (let i = 0; i < out.length; i++) {
      if (this.available > 1) {
        const idx0 = this.readIdx;
        const idx1 = (this.readIdx + 1) % this.capacity;
        const sample = this.buffer[idx0] * (1 - this.fracRead) + this.buffer[idx1] * this.fracRead;
        out[i] = sample;
        sumSq += sample * sample;
        rendered += 1;

        this.fracRead += this.rate;
        const advance = Math.floor(this.fracRead);
        if (advance > 0) {
          const step = Math.min(advance, this.available);
          this.readIdx = (this.readIdx + step) % this.capacity;
          this.available -= step;
          this.fracRead -= advance;
        }
      } else if (this.available === 1) {
        const sample = this.buffer[this.readIdx];
        out[i] = sample;
        sumSq += sample * sample;
        rendered += 1;
        this.readIdx = (this.readIdx + 1) % this.capacity;
        this.available = 0;
        this.fracRead = 0;
      } else {
        out[i] = 0;
      }
    }

    this.energyCounter += 1;
    if (this.energyCounter >= 6) {
      this.energyCounter = 0;
      const rms = rendered > 0 ? Math.sqrt(sumSq / rendered) : 0;
      this.port.postMessage({ type: 'energy', rms });
    }

    if (this.started && this.available === 0 && this.streamEnded) {
      this.started = false;
      this.streamEnded = false;
      this.port.postMessage({ type: 'energy', rms: 0 });
      this.port.postMessage({ type: 'drained' });
    }

    return true;
  }
}

registerProcessor('${WORKLET_PROCESSOR_NAME}', LinguoraPcmRingPlayer);
`;

export interface PcmStreamPlayerCallbacks {
  onPlaybackStarted?: () => void;
  onEnergy?: (rms: number) => void;
  onDrained?: () => void;
  onWatchdogRecover?: () => void;
}

const loadedContexts = new WeakSet<AudioContext>();

export class PcmStreamPlayer {
  private ctx: AudioContext;
  private workletNode: AudioWorkletNode | null = null;
  private useWorklet = false;
  private rate = 1.0;
  private callbacks: PcmStreamPlayerCallbacks;

  // Fallback BufferSource scheduling state (used only if AudioWorklet is unsupported)
  private fallbackNodes: AudioBufferSourceNode[] = [];
  private fallbackNextTime = 0;
  private fallbackStarted = false;
  private fallbackStreamEnded = false;

  // Watchdog state to guarantee UI never remains permanently stuck in "Speaking"
  private bufferedSamplesEstimate = 0;
  private lastChunkPushedAt = 0;
  private drainWatchdog: number | null = null;
  private isDrained = true;
  private drainWaiters: Array<() => void> = [];

  constructor(ctx: AudioContext, callbacks: PcmStreamPlayerCallbacks = {}) {
    this.ctx = ctx;
    this.callbacks = callbacks;
  }

  async init(): Promise<void> {
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    if (typeof AudioWorkletNode === 'undefined' || !this.ctx.audioWorklet) {
      this.useWorklet = false;
      return;
    }

    try {
      if (!loadedContexts.has(this.ctx)) {
        const blob = new Blob([WORKLET_SOURCE], { type: 'application/javascript' });
        const url = URL.createObjectURL(blob);
        try {
          await this.ctx.audioWorklet.addModule(url);
          loadedContexts.add(this.ctx);
        } finally {
          URL.revokeObjectURL(url);
        }
      }

      const node = new AudioWorkletNode(this.ctx, WORKLET_PROCESSOR_NAME, {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
      });
      node.connect(this.ctx.destination);
      node.port.onmessage = (event) => {
        const msg = event.data as { type?: string; rms?: number };
        if (!msg) return;
        if (msg.type === 'started') {
          this.isDrained = false;
          this.callbacks.onPlaybackStarted?.();
        } else if (msg.type === 'energy' && typeof msg.rms === 'number') {
          this.callbacks.onEnergy?.(Math.min(1, msg.rms * 4.2));
        } else if (msg.type === 'drained') {
          this.finishDrained();
        }
      };

      this.workletNode = node;
      this.useWorklet = true;
      this.setRate(this.rate);
    } catch {
      this.useWorklet = false;
    }
  }

  setCallbacks(callbacks: PcmStreamPlayerCallbacks): void {
    this.callbacks = callbacks;
  }

  setRate(rate: number): void {
    this.rate = Math.min(1.25, Math.max(0.85, rate));
    if (this.useWorklet && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'rate', rate: this.rate });
    }
  }

  pushFloat32(samples: Float32Array, sampleRate = 24000): void {
    if (!samples.length) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    this.isDrained = false;
    this.bufferedSamplesEstimate += samples.length;
    this.lastChunkPushedAt = performance.now();

    if (this.useWorklet && this.workletNode) {
      // Transfer a clean copy to the AudioWorklet thread with zero main-thread copy overhead
      const copy = new Float32Array(samples.length);
      copy.set(samples);
      this.workletNode.port.postMessage({ type: 'push', samples: copy }, [copy.buffer]);
      return;
    }

    // Fallback BufferSource path
    const buf = this.ctx.createBuffer(1, samples.length, sampleRate);
    buf.copyToChannel(new Float32Array(samples), 0);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = this.rate;
    src.connect(this.ctx.destination);

    let sumSq = 0;
    const step = Math.max(1, Math.floor(samples.length / 64));
    let count = 0;
    for (let i = 0; i < samples.length; i += step) {
      sumSq += samples[i] * samples[i];
      count += 1;
    }
    this.callbacks.onEnergy?.(Math.min(1, Math.sqrt(sumSq / Math.max(1, count)) * 3.8));

    const startAt = Math.max(this.ctx.currentTime + 0.02, this.fallbackNextTime);
    src.start(startAt);
    this.fallbackNextTime = startAt + buf.duration / this.rate;

    if (!this.fallbackStarted) {
      this.fallbackStarted = true;
      this.callbacks.onPlaybackStarted?.();
    }

    this.fallbackNodes.push(src);
    src.onended = () => {
      this.fallbackNodes = this.fallbackNodes.filter((n) => n !== src);
      if (this.fallbackNodes.length === 0 && this.fallbackStreamEnded) {
        this.finishDrained();
      }
    };
  }

  /**
   * Signal that no more chunks are coming for this turn.
   * Starts a safety watchdog so even if mobile OS suspends the AudioContext,
   * the UI can NEVER get permanently stuck on "Coach is speaking".
   */
  markStreamEnded(): void {
    this.clearWatchdog();

    const estimatedTotalSec = this.bufferedSamplesEstimate / (24000 * this.rate);
    const elapsedSinceLastPushSec =
      this.lastChunkPushedAt > 0 ? (performance.now() - this.lastChunkPushedAt) / 1000 : 0;
    const maxRemainingMs = Math.max(1800, Math.min(35_000, (estimatedTotalSec - elapsedSinceLastPushSec + 2.5) * 1000));

    if (this.useWorklet && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'end' });
    } else {
      this.fallbackStreamEnded = true;
      if (this.fallbackNodes.length === 0) {
        this.finishDrained();
        return;
      }
    }

    this.drainWatchdog = window.setTimeout(() => {
      if (!this.isDrained) {
        this.callbacks.onWatchdogRecover?.();
        this.clear();
        this.callbacks.onDrained?.();
      }
    }, maxRemainingMs);
  }

  isPlaying(): boolean {
    return !this.isDrained;
  }

  waitUntilDrained(): Promise<void> {
    if (this.isDrained) return Promise.resolve();
    return new Promise<void>((resolve) => {
      this.drainWaiters.push(resolve);
    });
  }

  /**
   * Immediately flush all queued audio (for user interruption / barge-in / turn cancellation).
   */
  clear(): void {
    this.clearWatchdog();
    this.bufferedSamplesEstimate = 0;
    this.fallbackStarted = false;
    this.fallbackStreamEnded = false;
    this.isDrained = true;

    if (this.useWorklet && this.workletNode) {
      this.workletNode.port.postMessage({ type: 'clear' });
    }

    for (const node of this.fallbackNodes) {
      try {
        node.onended = null;
        node.stop();
        node.disconnect();
      } catch {
        // ignore
      }
    }
    this.fallbackNodes = [];
    this.fallbackNextTime = this.ctx.currentTime;
    this.callbacks.onEnergy?.(0);
    this.resolveDrainWaiters();
  }

  dispose(): void {
    this.clear();
    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {
        // ignore
      }
      this.workletNode = null;
    }
  }

  private clearWatchdog(): void {
    if (this.drainWatchdog !== null) {
      window.clearTimeout(this.drainWatchdog);
      this.drainWatchdog = null;
    }
  }

  private resolveDrainWaiters(): void {
    if (this.drainWaiters.length === 0) return;
    const waiters = this.drainWaiters.splice(0, this.drainWaiters.length);
    for (const resolve of waiters) {
      resolve();
    }
  }

  private finishDrained(): void {
    if (this.isDrained) {
      this.resolveDrainWaiters();
      return;
    }
    this.clearWatchdog();
    this.isDrained = true;
    this.bufferedSamplesEstimate = 0;
    this.fallbackStarted = false;
    this.fallbackStreamEnded = false;
    this.callbacks.onEnergy?.(0);
    this.resolveDrainWaiters();
    this.callbacks.onDrained?.();
  }
}
