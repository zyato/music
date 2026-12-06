import React, { useId, useState } from 'react';

interface DefaultAlbumCoverProps {
  title: string;
  className?: string;
  roundedClass?: string;
  /** Only enabled on hero showcase in dynamic mode; list thumbnails stay static for zero CPU cost */
  animated?: boolean;
  isPlaying?: boolean;
}

/**
 * Designed fallback album artwork for tracks/items without a cover (or failed image loads).
 * Matches the player's warm amber -> rose -> violet cosmic palette in both dynamic and lite modes.
 */
export const DefaultAlbumCover: React.FC<DefaultAlbumCoverProps> = React.memo(
  ({ title, className = 'w-full h-full', roundedClass = 'rounded-2xl', animated = false, isPlaying = false }) => {
    const uid = useId().replace(/:/g, '');
    const ringId = `defCoverRing-${uid}`;
    const coreId = `defCoverCore-${uid}`;

    return (
      <div
        aria-label={title}
        className={`${className} ${roundedClass} relative shrink-0 overflow-hidden bg-gradient-to-br from-[#191026] via-[#261220] to-[#110c17] flex items-center justify-center select-none`}
      >
        {/* Warm amber & rose/violet ambient color pools */}
        <div
          className="pointer-events-none absolute -top-1/4 -left-1/4 w-3/4 h-3/4 rounded-full"
          style={{
            background:
              'radial-gradient(circle at center, rgba(251,146,60,0.42) 0%, rgba(244,63,94,0.18) 48%, transparent 74%)',
          }}
        />
        <div
          className="pointer-events-none absolute -bottom-1/4 -right-1/4 w-4/5 h-4/5 rounded-full"
          style={{
            background:
              'radial-gradient(circle at center, rgba(168,85,247,0.34) 0%, rgba(236,72,153,0.14) 50%, transparent 74%)',
          }}
        />

        {/* Concentric vinyl/soundwave orbit artwork */}
        <svg
          viewBox="0 0 240 240"
          fill="none"
          aria-hidden="true"
          className="relative z-10 w-full h-full"
        >
          <defs>
            <linearGradient id={ringId} x1="28" y1="28" x2="212" y2="212" gradientUnits="userSpaceOnUse">
              <stop stopColor="#fdba74" stopOpacity="0.68" />
              <stop offset="0.5" stopColor="#fb7185" stopOpacity="0.58" />
              <stop offset="1" stopColor="#c084fc" stopOpacity="0.68" />
            </linearGradient>
            <linearGradient id={coreId} x1="78" y1="78" x2="162" y2="162" gradientUnits="userSpaceOnUse">
              <stop stopColor="#fb923c" />
              <stop offset="0.52" stopColor="#f43f5e" />
              <stop offset="1" stopColor="#a855f7" />
            </linearGradient>
          </defs>

          {/* Fine static concentric vinyl grooves */}
          <circle cx="120" cy="120" r="96" stroke="rgba(255,255,255,0.09)" strokeWidth="1.2" />
          <circle cx="120" cy="120" r="78" stroke="rgba(255,255,255,0.11)" strokeWidth="1.2" />
          <circle cx="120" cy="120" r="60" stroke="rgba(255,255,255,0.13)" strokeWidth="1.2" />

          {/* Dashed cosmic orbit (rotates gently only on hero cover in dynamic mode) */}
          <g
            className={animated ? 'animate-vinyl-spin' : ''}
            style={
              animated
                ? {
                    transformOrigin: '120px 120px',
                    animationDuration: '28s',
                    animationPlayState: isPlaying ? 'running' : 'paused',
                  }
                : undefined
            }
          >
            <circle
              cx="120"
              cy="120"
              r="87"
              stroke={`url(#${ringId})`}
              strokeWidth="1.8"
              strokeDasharray="10 14 2 14"
              strokeLinecap="round"
            />
            <circle cx="120" cy="33" r="3.2" fill="#fdba74" />
            <circle cx="207" cy="120" r="2.4" fill="#f9a8d4" />
            <circle cx="58" cy="182" r="2.4" fill="#d8b4fe" />
          </g>

          {/* Center glowing music emblem */}
          <circle cx="120" cy="120" r="44" fill="rgba(9,9,13,0.72)" stroke={`url(#${ringId})`} strokeWidth="2" />
          <circle cx="120" cy="120" r="34" fill={`url(#${coreId})`} opacity={animated ? '0.95' : '0.9'} />
          {/* Stylized eighth-note icon */}
          <path
            d="M114 133a6 6 0 1 1-2.6-5V108l21-4.5v19.5a6 6 0 1 1-2.6-5v-10l-15.8 3.3v21.7z"
            fill="#ffffff"
          />
        </svg>

        {/* Subtle inner glass border */}
        <div className={`pointer-events-none absolute inset-0 ${roundedClass} ring-1 ring-inset ring-white/15`} />
      </div>
    );
  }
);
DefaultAlbumCover.displayName = 'DefaultAlbumCover';

interface CoverImageProps {
  src?: string;
  alt: string;
  className?: string;
  roundedClass?: string;
  iconSize?: number;
}

export const CoverImage: React.FC<CoverImageProps> = ({
  src,
  alt,
  className = 'w-12 h-12',
  roundedClass = 'rounded-lg',
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return (
      <DefaultAlbumCover
        title={alt}
        className={className}
        roundedClass={roundedClass}
      />
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={`${className} ${roundedClass} shrink-0 object-cover bg-zinc-900 border border-white/10`}
    />
  );
};
