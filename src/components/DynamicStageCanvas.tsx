import React, { useEffect, useRef } from 'react';

interface AmbientParticlesCanvasProps {
  active: boolean;
  isPlaying: boolean;
}

interface StarSpec {
  left: number;
  top: number;
  size: number;
  spriteUrl: string;
  alpha: number;
}

const PALETTE_HUES = [24, 345, 38, 285, 195];

/**
 * 1:1 SVG replica of the original createGlowSprite(hue):
 * soft colored radial halo + delicate 52%-radius elliptical 4-point star flare.
 */
const STAR_SPRITE_URLS: string[] = PALETTE_HUES.map((hue) => {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">` +
    `<defs><radialGradient id="g" cx="50%" cy="50%" r="50%">` +
    `<stop offset="0%" stop-color="rgba(255,255,255,1)"/>` +
    `<stop offset="18%" stop-color="hsla(${hue},95%,88%,0.92)"/>` +
    `<stop offset="45%" stop-color="hsla(${hue},92%,66%,0.36)"/>` +
    `<stop offset="100%" stop-color="hsla(${hue},90%,55%,0)"/>` +
    `</radialGradient></defs>` +
    `<rect width="32" height="32" fill="url(#g)"/>` +
    `<ellipse cx="16" cy="16" rx="8.3" ry="1.1" fill="rgba(255,255,255,0.85)"/>` +
    `<ellipse cx="16" cy="16" rx="1.1" ry="8.3" fill="rgba(255,255,255,0.85)"/>` +
    `</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
});

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 34 stars matching the exact online size (11.5px-27.6px), alpha (0.45-0.95), and uniform 2D spread,
 * grouped into 3 parallax layers so Chrome only composites 3 GPU layers instead of 34.
 */
const STAR_GROUPS: { className: string; stars: StarSpec[] }[] = (() => {
  const rand = mulberry32(20260409);
  const groupDefs = [
    { className: 'stardust-layer-a', count: 11 },
    { className: 'stardust-layer-b', count: 11 },
    { className: 'stardust-layer-c', count: 12 },
  ];
  return groupDefs.map(({ className, count }) => ({
    className,
    stars: Array.from({ length: count }, () => {
      const baseSize = 10 + rand() * 14;
      const size = baseSize * 1.15; // matches online playing scale (0.9 + 1 * 0.25)
      const spriteUrl = STAR_SPRITE_URLS[Math.floor(rand() * STAR_SPRITE_URLS.length)];
      const alpha = 0.45 + rand() * 0.5;
      return {
        left: rand() * 98,
        top: rand() * 96,
        size,
        spriteUrl,
        alpha,
      };
    }),
  }));
})();

/**
 * Lightweight GPU-composited atmospheric stardust layer (34 stars across 3 parallax layers, zero JS timers).
 */
export const AmbientParticlesCanvas: React.FC<AmbientParticlesCanvasProps> = React.memo(
  ({ active, isPlaying }) => {
    if (!active) return null;
    const playState = isPlaying ? 'running' : 'paused';

    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden opacity-90"
      >
        {STAR_GROUPS.map((group) => (
          <div
            key={group.className}
            className={`stardust-layer ${group.className}`}
            style={{ animationPlayState: playState }}
          >
            {group.stars.map((s, idx) => (
              <span
                key={idx}
                className="absolute bg-no-repeat bg-contain"
                style={{
                  left: `${s.left.toFixed(2)}%`,
                  top: `${s.top.toFixed(2)}%`,
                  width: `${s.size.toFixed(1)}px`,
                  height: `${s.size.toFixed(1)}px`,
                  opacity: Number(s.alpha.toFixed(2)),
                  backgroundImage: s.spriteUrl,
                }}
              />
            ))}
          </div>
        ))}
      </div>
    );
  }
);
AmbientParticlesCanvas.displayName = 'AmbientParticlesCanvas';

interface RadialSpectrumCanvasProps {
  active: boolean;
  isPlaying: boolean;
  getPreciseTime: () => number;
}

/**
 * Circular glowing soundwave ring behind the showcase.
 * VSync-aligned ~30fps rAF pacing (silky smooth, single batched stroke, 1x buffer)
 * and halts completely when paused or tab is hidden.
 */
export const RadialSpectrumCanvas: React.FC<RadialSpectrumCanvasProps> = React.memo(
  ({ active, isPlaying, getPreciseTime }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const playingRef = useRef(isPlaying);
    const getTimeRef = useRef(getPreciseTime);
    const wakeRef = useRef<(() => void) | null>(null);
    playingRef.current = isPlaying;
    getTimeRef.current = getPreciseTime;

    useEffect(() => {
      if (active) wakeRef.current?.();
    }, [active, isPlaying]);

    useEffect(() => {
      if (!active) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;

      const barCount = 48;
      const smoothed = new Float32Array(barCount);
      let rafId = 0;
      let lastDraw = 0;
      let energy = playingRef.current ? 1 : 0.1;
      let size = 360;
      let ringGrad: CanvasGradient | null = null;

      const drawFrame = (now: number) => {
        const targetEnergy = playingRef.current ? 1 : 0.1;
        energy += (targetEnergy - energy) * 0.14;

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
          smoothed[i] += (rawTarget - smoothed[i]) * 0.22;

          const len = Math.max(3, smoothed[i] * maxBar);
          ctx.moveTo(cx + cos * baseR, cy + sin * baseR);
          ctx.lineTo(cx + cos * (baseR + len), cy + sin * (baseR + len));
        }

        ctx.stroke();
        ctx.globalAlpha = 1;
      };

      const stopLoop = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      };

      const tick = (now: number) => {
        rafId = 0;
        if (document.hidden) return;
        if (now - lastDraw >= 32) {
          lastDraw = now;
          drawFrame(now);
          if (!playingRef.current && Math.abs(energy - 0.1) < 0.008) {
            return;
          }
        }
        rafId = window.requestAnimationFrame(tick);
      };

      const startLoop = () => {
        if (document.hidden || rafId) return;
        lastDraw = 0;
        rafId = window.requestAnimationFrame(tick);
      };

      const setupSize = () => {
        size = canvas.clientWidth || 360;
        canvas.width = Math.max(1, Math.floor(size));
        canvas.height = Math.max(1, Math.floor(size));
        ctx.setTransform(1, 0, 0, 1, 0, 0);

        ringGrad = ctx.createLinearGradient(0, 0, size, size);
        ringGrad.addColorStop(0, 'rgba(253, 186, 116, 0.85)');
        ringGrad.addColorStop(0.5, 'rgba(251, 113, 133, 0.85)');
        ringGrad.addColorStop(1, 'rgba(192, 132, 252, 0.8)');
        drawFrame(performance.now());
      };

      const onVisibilityChange = () => {
        if (document.hidden) {
          stopLoop();
        } else {
          startLoop();
        }
      };

      wakeRef.current = startLoop;
      setupSize();
      startLoop();
      window.addEventListener('resize', setupSize);
      document.addEventListener('visibilitychange', onVisibilityChange);

      return () => {
        wakeRef.current = null;
        stopLoop();
        window.removeEventListener('resize', setupSize);
        document.removeEventListener('visibilitychange', onVisibilityChange);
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
  }
);
RadialSpectrumCanvas.displayName = 'RadialSpectrumCanvas';

interface SpectrumWaveBarProps {
  active: boolean;
  isPlaying: boolean;
  getPreciseTime: () => number;
}

/**
 * Tiny 216x26 mirrored 24-bar equalizer on a single 1x Canvas (VSync-aligned ~25fps).
 * Uses 1 GPU layer instead of 20 separate CSS animated layers, and halts when paused or hidden.
 */
export const SpectrumWaveBar: React.FC<SpectrumWaveBarProps> = React.memo(
  ({ active, isPlaying, getPreciseTime }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const playingRef = useRef(isPlaying);
    const getTimeRef = useRef(getPreciseTime);
    const wakeRef = useRef<(() => void) | null>(null);
    playingRef.current = isPlaying;
    getTimeRef.current = getPreciseTime;

    useEffect(() => {
      if (active) wakeRef.current?.();
    }, [active, isPlaying]);

    useEffect(() => {
      if (!active) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { alpha: true });
      if (!ctx) return;

      const bars = 24;
      const heights = new Float32Array(bars);
      let rafId = 0;
      let lastDraw = 0;
      let energy = playingRef.current ? 1 : 0.12;

      const w = 216;
      const h = 26;
      canvas.width = w;
      canvas.height = h;
      ctx.setTransform(1, 0, 0, 1, 0, 0);

      const sharedGrad = ctx.createLinearGradient(0, 0, w, h);
      sharedGrad.addColorStop(0, 'rgba(253, 186, 116, 0.92)');
      sharedGrad.addColorStop(0.5, 'rgba(251, 113, 133, 0.92)');
      sharedGrad.addColorStop(1, 'rgba(192, 132, 252, 0.88)');

      const gap = 4.5;
      const barW = (w - gap * (bars - 1)) / bars;
      const half = (bars - 1) / 2;

      const drawFrame = (now: number) => {
        const targetEnergy = playingRef.current ? 1 : 0.12;
        energy += (targetEnergy - energy) * 0.16;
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
          heights[i] += (target - heights[i]) * 0.26;

          const barH = Math.max(3, heights[i] * (h - 2));
          const x = i * (barW + gap);
          const y = (h - barH) / 2;
          ctx.fillRect(x, y, barW, barH);
        }
      };

      const stopLoop = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      };

      const tick = (now: number) => {
        rafId = 0;
        if (document.hidden) return;
        if (now - lastDraw >= 40) {
          lastDraw = now;
          drawFrame(now);
          if (!playingRef.current && Math.abs(energy - 0.12) < 0.008) {
            return;
          }
        }
        rafId = window.requestAnimationFrame(tick);
      };

      const startLoop = () => {
        if (document.hidden || rafId) return;
        lastDraw = 0;
        rafId = window.requestAnimationFrame(tick);
      };

      const onVisibilityChange = () => {
        if (document.hidden) {
          stopLoop();
        } else {
          startLoop();
        }
      };

      wakeRef.current = startLoop;
      drawFrame(performance.now());
      startLoop();
      document.addEventListener('visibilitychange', onVisibilityChange);

      return () => {
        wakeRef.current = null;
        stopLoop();
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    }, [active]);

    if (!active) return null;

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="w-[216px] h-[26px] mx-auto opacity-95"
      />
    );
  }
);
SpectrumWaveBar.displayName = 'SpectrumWaveBar';
