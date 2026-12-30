import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';

interface FigureThumbProps {
  src: string;
  alt: string;
  className?: string;
}

export function FigureThumb({ src, alt, className = 'w-full h-full' }: FigureThumbProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#181f2c] text-[#7b8799] ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-6 h-6 mb-1 opacity-70" />
        <span className="text-[11px] font-medium px-2 text-center line-clamp-1">{alt}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover object-top ${className}`}
    />
  );
}
