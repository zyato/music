import React, { useEffect, useRef } from 'react';

interface AmbientParticlesCanvasProps {
  active: boolean;
  isPlaying: boolean;
}

interface Particle {
  x: number;
  y: number;
  size: number;
  vy: number;
  vx: number;
  phase: number;
  phaseSpeed: number;
  alpha: number;
  spriteIdx: number;
}

const PALETTE_HUES = [24, 345, 38, 285, 195];

function createGlowSprite(hue: number): HTMLCanvasElement {
  const size = 32;
  const off = document.createElement('canvas');
  off.width = size;
  off.height = size;
  const octx = off.getContext('2d');
  if (octx) {
    const half = size / 2;
    const grad = octx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `hsla(${hue}, 95%, 82%, 1)`);
    grad.addColorStop(0.35, `hsla(${hue}, 90%, 64%, 0.45)`);
    grad.addColorStop(1, `hsla(${hue}, 90%, 55%, 0)`);
    octx.fillStyle = grad;
    octx.fillRect(0, 0, size, size);
  }
  return off;
}

/**
 * Lightweight atmospheric stardust canvas.
 * Uses pre-rendered offscreen glow sprites (zero per-frame gradient allocations),
 * 1x CSS pixel resolution for soft bokeh, and 30fps frame pacing.
 */
export const AmbientParticlesCanvas: React.FC<AmbientParticlesCanvasProps> = ({
  active,
  isPlaying,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(isPlaying);
  playingRef.current = isPlaying;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const sprites = PALETTE_HUES.map(createGlowSprite);

    let rafId = 0;
    let width = 0;
    let height = 0;
    let energy = playingRef.current ? 1 : 0.25;
    let particles: Particle[] = [];

    const initParticles = (w: number, h: number) => {
      const count = Math.min(28, Math.max(14, Math.floor((w * h) / 55000)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        size: 8 + Math.random() * 14,
        vy: 0.28 + Math.random() * 0.55,
        vx: (Math.random() - 0.5) * 0.25,
        phase: Math.random() * Math.PI * 2,
        phaseSpeed: 0.015 + Math.random() * 0.025,
        alpha: 0.22 + Math.random() * 0.48,
        spriteIdx: Math.floor(Math.random() * sprites.length),
      }));
    };

    const resize = () => {
      // Soft bokeh looks identical at 1x resolution and cuts pixel fill cost by 4x on Retina.
      width = canvas.clientWidth || window.innerWidth;
      height = canvas.clientHeight || window.innerHeight;
      canvas.width = width;
      canvas.height = height;
      if (particles.length === 0) {
        initParticles(width, height);
      }
    };

    resize();
    window.addEventListener('resize', resize);

    let lastDraw = 0;
    const render = (ts: number) => {
      rafId = window.requestAnimationFrame(render);
      if (ts - lastDraw < 33) return; // ~30fps
      const dt = Math.min(64, Math.max(16, ts - (lastDraw || ts))) / 33.333;
      lastDraw = ts;

      const targetEnergy = playingRef.current ? 1 : 0.22;
      energy += (targetEnergy - energy) * 0.08 * dt;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.phase += p.phaseSpeed * (0.45 + energy * 0.9) * dt;
        p.y -= p.vy * (0.35 + energy * 1.15) * dt;
        p.x += (p.vx + Math.sin(p.phase) * 0.42) * (0.4 + energy * 0.8) * dt;

        if (p.y < -p.size) {
          p.y = height + p.size;
          p.x = Math.random() * width;
        } else if (p.x < -p.size) {
          p.x = width + p.size;
        } else if (p.x > width + p.size) {
          p.x = -p.size;
        }

        const twinkle = 0.55 + 0.45 * Math.sin(p.phase * 1.6);
        ctx.globalAlpha = p.alpha * twinkle * (0.45 + energy * 0.65);
        const s = p.size * (0.9 + energy * 0.25);
        ctx.drawImage(sprites[p.spriteIdx], p.x - s * 0.5, p.y - s * 0.5, s, s);
      }
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(render);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 w-full h-full opacity-80"
    />
  );
};

interface RadialSpectrumCanvasProps {
  active: boolean;
  isPlaying: boolean;
  getPreciseTime: () => number;
}

/**
 * Circular glowing soundwave ring behind the album showcase.
 * Pre-computes gradient & trig tables and runs at 30fps to stay feather-light.
 */
export const RadialSpectrumCanvas: React.FC<RadialSpectrumCanvasProps> = ({
  active,
  isPlaying,
  getPreciseTime,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(isPlaying);
  const getTimeRef = useRef(getPreciseTime);
  playingRef.current = isPlaying;
  getTimeRef.current = getPreciseTime;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const barCount = 48;
    const smoothed = new Float32Array(barCount);
    let rafId = 0;
    let energy = playingRef.current ? 1 : 0.12;
    let size = 360;
    let ringGrad: CanvasGradient | null = null;

    const setupSize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      size = canvas.clientWidth || 360;
      canvas.width = Math.floor(size * dpr);
      canvas.height = Math.floor(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      ringGrad = ctx.createLinearGradient(0, 0, size, size);
      ringGrad.addColorStop(0, 'rgba(253, 186, 116, 0.85)');
      ringGrad.addColorStop(0.5, 'rgba(251, 113, 133, 0.85)');
      ringGrad.addColorStop(1, 'rgba(192, 132, 252, 0.8)');
    };

    setupSize();
    window.addEventListener('resize', setupSize);

    let lastDraw = 0;
    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (now - lastDraw < 33) return; // ~30fps
      lastDraw = now;

      const targetEnergy = playingRef.current ? 1 : 0.1;
      energy += (targetEnergy - energy) * 0.12;

      const t = playingRef.current ? getTimeRef.current() : now * 0.0005;
      const cx = size / 2;
      const cy = size / 2;
      const baseR = size * 0.375;
      const maxBar = size * 0.09;

      ctx.clearRect(0, 0, size, size);

      const rotationOffset = now * (playingRef.current ? 0.00022 : 0.00005);
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = ringGrad || 'rgba(251, 146, 60, 0.78)';
      ctx.globalAlpha = 0.25 + energy * 0.65;

      // Batch all radial bars into a single stroke path (1 draw call instead of 64!)
      ctx.beginPath();
      const beat = Math.pow(Math.sin(t * 2.25) * 0.5 + 0.5, 2.2);

      for (let i = 0; i < barCount; i++) {
        const ratio = i / barCount;
        const angle = ratio * Math.PI * 2 + rotationOffset;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        const sym = Math.abs(Math.sin(ratio * Math.PI * 2));
        const wave1 = Math.sin(t * 5.2 + i * 0.52) * 0.5 + 0.5;
        const wave2 = Math.sin(t * 8.7 - i * 0.85) * 0.5 + 0.5;
        const rawTarget =
          (0.14 + (wave1 * 0.55 + wave2 * 0.45) * (0.55 + sym * 0.45) * (0.72 + beat * 0.45)) *
          energy;
        smoothed[i] += (rawTarget - smoothed[i]) * 0.24;

        const len = Math.max(3, smoothed[i] * maxBar);
        ctx.moveTo(cx + cos * baseR, cy + sin * baseR);
        ctx.lineTo(cx + cos * (baseR + len), cy + sin * (baseR + len));
      }

      ctx.stroke();
      ctx.globalAlpha = 1;
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', setupSize);
    };
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute -inset-10 sm:-inset-14 w-[calc(100%+5rem)] h-[calc(100%+5rem)] sm:w-[calc(100%+7rem)] sm:h-[calc(100%+7rem)]"
    />
  );
};

interface SpectrumWaveBarProps {
  active: boolean;
  isPlaying: boolean;
  getPreciseTime: () => number;
}

/**
 * Sleek mirrored 24-bar glowing equalizer strip beneath track metadata.
 * Reuses a single CanvasGradient and renders at 30fps.
 */
export const SpectrumWaveBar: React.FC<SpectrumWaveBarProps> = ({
  active,
  isPlaying,
  getPreciseTime,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playingRef = useRef(isPlaying);
  const getTimeRef = useRef(getPreciseTime);
  playingRef.current = isPlaying;
  getTimeRef.current = getPreciseTime;

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const bars = 24;
    const heights = new Float32Array(bars);
    let rafId = 0;
    let energy = playingRef.current ? 1 : 0.14;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = 216;
    const h = 26;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const sharedGrad = ctx.createLinearGradient(0, 0, w, h);
    sharedGrad.addColorStop(0, 'rgba(253, 186, 116, 0.92)');
    sharedGrad.addColorStop(0.5, 'rgba(251, 113, 133, 0.92)');
    sharedGrad.addColorStop(1, 'rgba(192, 132, 252, 0.88)');

    const gap = 4.5;
    const barW = (w - gap * (bars - 1)) / bars;
    const half = (bars - 1) / 2;

    let lastDraw = 0;
    const draw = (now: number) => {
      rafId = window.requestAnimationFrame(draw);
      if (now - lastDraw < 33) return; // ~30fps
      lastDraw = now;

      const targetEnergy = playingRef.current ? 1 : 0.12;
      energy += (targetEnergy - energy) * 0.14;
      const t = playingRef.current ? getTimeRef.current() : now * 0.0004;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = sharedGrad;

      for (let i = 0; i < bars; i++) {
        const distFromCenter = Math.abs(i - half) / half;
        const arch = 1 - distFromCenter * 0.62;
        const idx = Math.min(i, bars - 1 - i);

        const v1 = Math.sin(t * 6.4 + idx * 0.58) * 0.5 + 0.5;
        const v2 = Math.cos(t * 10.2 - idx * 0.92) * 0.5 + 0.5;
        const target = (0.15 + (v1 * 0.58 + v2 * 0.42) * arch) * energy;
        heights[i] += (target - heights[i]) * 0.28;

        const barH = Math.max(3, heights[i] * (h - 2));
        const x = i * (barW + gap);
        const y = (h - barH) / 2;
        ctx.fillRect(x, y, barW, barH);
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [active]);

  if (!active) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="w-[216px] h-[26px] mx-auto opacity-95"
    />
  );
};
