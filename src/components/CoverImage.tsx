import React, { useState } from 'react';
import { Disc3 } from 'lucide-react';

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
  iconSize = 20,
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${className} ${roundedClass} flex shrink-0 items-center justify-center bg-gradient-to-br from-zinc-800 via-zinc-900 to-zinc-800 border border-white/10 text-zinc-500`}
        aria-label={alt}
      >
        <Disc3 size={iconSize} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${className} ${roundedClass} shrink-0 object-cover bg-zinc-900 border border-white/10`}
    />
  );
};
