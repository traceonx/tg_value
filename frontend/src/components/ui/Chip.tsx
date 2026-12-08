import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

export type Tone = 'primary' | 'info' | 'warning' | 'success' | 'danger' | 'neutral';

/** V3 tonal semantic pills: Apple HIG in light mode, cinema-balanced tones in dark mode. */
export const TONE_CLASSES: Record<Tone, string> = {
    primary: 'bg-primary/12 text-primary dark:bg-primary/20 dark:text-violet-200',
    info: 'bg-[#007AFF]/12 text-[#0066D6] dark:bg-[#7C9CC4]/18 dark:text-[#A8C4E6]',
    warning: 'bg-[#D97706]/12 text-[#B45309] dark:bg-[#E4B863]/18 dark:text-[#F0CB7F]',
    success: 'bg-[#248A3D]/12 text-[#1E7533] dark:bg-[#69C59A]/18 dark:text-[#86D9B2]',
    danger: 'bg-[#FF3B30]/12 text-[#D92D20] dark:bg-[#FF7B7B]/18 dark:text-[#FF9E9E]',
    neutral: 'bg-muted/80 text-muted-foreground',
};

/** Pill-shaped status label. */
export function Chip({ tone = 'neutral', icon, children, className }: { tone?: Tone; icon?: ReactNode; children: ReactNode; className?: string }) {
    return (
        <span className={cn('inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 text-xs font-medium', TONE_CLASSES[tone], className)}>
            {icon}{children}
        </span>
    );
}
