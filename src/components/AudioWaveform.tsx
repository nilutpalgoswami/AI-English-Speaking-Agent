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
    const barHeights = new Float32Array(barCount).fill(0.08);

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
      const liveAmp = muted && status === 'listening' ? 0 : Math.min(1, Math.max(0, levelRef.current));

      phase += reducedMotion
        ? 0.01
        : status === 'speaking'
          ? 0.11
          : status === 'processing' || status === 'generating'
            ? 0.08
            : status === 'reconnecting'
              ? 0.07
              : 0.05;

      const gap = w / (barCount * 1.9);
      const barWidth = Math.max(2 * dpr, (w - gap * (barCount - 1)) / barCount);
      const totalWidth = barCount * barWidth + (barCount - 1) * gap;
      const startX = (w - totalWidth) / 2;
      const centerY = h / 2;

      const grad = ctx.createLinearGradient(startX, 0, startX + totalWidth, 0);
      if (status === 'speaking') {
        grad.addColorStop(0, isDark ? '#2DD4BF' : '#0F766E');
        grad.addColorStop(0.5, isDark ? '#38BDF8' : '#0284C7');
        grad.addColorStop(1, isDark ? '#2DD4BF' : '#0D9488');
      } else if (status === 'listening' && !muted) {
        grad.addColorStop(0, isDark ? '#14B8A6' : '#0F766E');
        grad.addColorStop(0.5, isDark ? '#2DD4BF' : '#0D9488');
        grad.addColorStop(1, isDark ? '#14B8A6' : '#0F766E');
      } else if (status === 'reconnecting' || status === 'interrupted') {
        grad.addColorStop(0, isDark ? '#F59E0B' : '#D97706');
        grad.addColorStop(1, isDark ? '#FBBF24' : '#F59E0B');
      } else if (status === 'processing' || status === 'generating' || status === 'connecting') {
        grad.addColorStop(0, isDark ? '#5EEAD4' : '#0D9488');
        grad.addColorStop(1, isDark ? '#38BDF8' : '#0284C7');
      } else {
        grad.addColorStop(0, isDark ? 'rgba(148,163,184,0.28)' : 'rgba(100,116,139,0.25)');
        grad.addColorStop(1, isDark ? 'rgba(148,163,184,0.2)' : 'rgba(100,116,139,0.2)');
      }

      ctx.fillStyle = grad;

      for (let i = 0; i < barCount; i++) {
        const norm = Math.abs((i / (barCount - 1)) * 2 - 1);
        const envelope = Math.cos(norm * Math.PI * 0.5);

        let target = 0.08;
        if (status === 'listening' && !muted) {
          const ripple = Math.sin(phase * 1.5 + i * 0.45) * 0.5 + 0.5;
          target = 0.08 + envelope * (0.05 + liveAmp * 0.88 * (0.45 + 0.55 * ripple));
        } else if (status === 'speaking') {
          // Strict real-audio animation: zero false waves when no audible signal is rendering
          if (liveAmp > 0.01) {
            const waveA = Math.sin(phase * 1.3 + i * 0.4) * 0.5 + 0.5;
            const waveB = Math.cos(phase * 0.85 - i * 0.25) * 0.5 + 0.5;
            target = 0.09 + envelope * liveAmp * (0.4 + 0.6 * waveA * waveB);
          } else {
            target = 0.07 + envelope * 0.03;
          }
        } else if (
          status === 'processing' ||
          status === 'generating' ||
          status === 'connecting' ||
          status === 'reconnecting'
        ) {
          const pulse = Math.sin(phase * 1.4 - i * 0.35) * 0.5 + 0.5;
          target = 0.08 + envelope * (0.08 + 0.16 * pulse);
        } else {
          target = 0.07 + envelope * 0.03;
        }

        barHeights[i] += (target - barHeights[i]) * 0.24;
        const barH = Math.max(3.5 * dpr, barHeights[i] * (h * 0.84));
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
      className="h-12 sm:h-14 w-full max-w-md mx-auto block"
    />
  );
};
