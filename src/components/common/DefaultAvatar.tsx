import { useId } from 'react';
import { cn } from '../../utils/cn';

export interface DefaultAvatarProps {
  className?: string;
}

export function DefaultAvatar({ className = 'h-8 w-8' }: DefaultAvatarProps) {
  const clipId = useId();
  return (
    <svg
      viewBox="0 0 100 100"
      aria-hidden="true"
      className={cn('shrink-0 rounded-full select-none', className)}
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="50" cy="50" r="50" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect width="100" height="100" fill="#EFE5FA" />
        <circle cx="50" cy="39" r="17" fill="#8B49CC" />
        <circle cx="50" cy="94" r="34" fill="#8B49CC" />
      </g>
    </svg>
  );
}
