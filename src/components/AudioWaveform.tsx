import React, { useEffect, useRef } from 'react';
import { VoiceStatus } from '../types';

interface AudioWaveformProps {
  status: VoiceStatus;
  levelRef: React.MutableRefObject<number>;
  muted: boolean;
}

export const AudioWaveform: React.FC<AudioWaveformProps> = ({ status, levelRef, muted }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let phase = 0;
    const barCount = 36;
    const barHeights = new Float32Array(barCount).fill(0.12);

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const targetW = Math.round(rect.width * dpr);
        const targetH = Math.round(rect.height * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
      }

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const isDark = document.documentElement.classList.contains('dark');
      const liveAmp = muted && status === 'listening' ? 0.04 : Math.min(1, levelRef.current);

      phase += reducedMotion ? 0.01 : status === 'speaking' ? 0.12 : status === 'thinking' ? 0.09 : 0.06;

      const gap = w / (barCount * 1.85);
      const barWidth = Math.max(2 * dpr, (w - gap * (barCount - 1)) / barCount);
      const totalWidth = barCount * barWidth + (barCount - 1) * gap;
      const startX = (w - totalWidth) / 2;
      const centerY = h / 2;

      const grad = ctx.createLinearGradient(startX, 0, startX + totalWidth, 0);
      if (status === 'speaking') {
        grad.addColorStop(0, '#6366F1');
        grad.addColorStop(0.5, '#7C3AED');
        grad.addColorStop(1, '#3B82F6');
      } else if (status === 'listening' && !muted) {
        grad.addColorStop(0, '#4F46E5');
        grad.addColorStop(0.5, '#6366F1');
        grad.addColorStop(1, '#8B5CF6');
      } else if (status === 'thinking' || status === 'connecting') {
        grad.addColorStop(0, '#818CF8');
        grad.addColorStop(1, '#A78BFA');
      } else {
        grad.addColorStop(0, isDark ? 'rgba(148,163,184,0.32)' : 'rgba(100,116,139,0.28)');
        grad.addColorStop(1, isDark ? 'rgba(148,163,184,0.22)' : 'rgba(100,116,139,0.22)');
      }

      ctx.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        const norm = Math.abs((i / (barCount - 1)) * 2 - 1);
        const envelope = Math.cos(norm * Math.PI * 0.5);

        let target = 0.09;
        if (status === 'listening' && !muted) {
          const wave = Math.sin(phase * 1.6 + i * 0.48) * 0.5 + 0.5;
          target = 0.1 + envelope * (0.15 + liveAmp * 0.85 * (0.45 + 0.55 * wave));
        } else if (status === 'speaking') {
          const waveA = Math.sin(phase * 1.4 + i * 0.42) * 0.5 + 0.5;
          const waveB = Math.cos(phase * 0.9 - i * 0.27) * 0.5 + 0.5;
          const energy = Math.max(0.28, liveAmp);
          target = 0.12 + envelope * energy * (0.35 + 0.65 * waveA * waveB);
        } else if (status === 'thinking' || status === 'connecting') {
          const pulse = Math.sin(phase * 1.5 - i * 0.35) * 0.5 + 0.5;
          target = 0.1 + envelope * (0.14 + 0.24 * pulse);
        } else {
          const gentle = Math.sin(phase * 0.5 + i * 0.3) * 0.5 + 0.5;
          target = 0.08 + envelope * 0.08 * gentle;
        }

        barHeights[i] += (target - barHeights[i]) * 0.22;
        const barH = Math.max(4 * dpr, barHeights[i] * (h * 0.86));
        const x = startX + i * (barWidth + gap);
        const y = centerY - barH / 2;
        const radius = Math.min(barWidth / 2, barH / 2);

        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barH, radius);
        ctx.fill();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [status, levelRef, muted]);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Live audio waveform"
      className="h-16 w-full max-w-md mx-auto block"
    />
  );
};
