import type { ElementType, ReactNode } from 'react';
import { cn } from '../../lib/utils';
import { Card } from './Card';
import { TONE_CLASSES, type Tone } from './Chip';

/** Summary tile: label and tinted icon on top, value and detail below. */
export function StatCard({ icon: Icon, tone = 'primary', label, value, unit, children, className }: {
    icon?: ElementType;
    tone?: Tone;
    label: string;
    value?: ReactNode;
    unit?: ReactNode;
    children?: ReactNode;
    className?: string;
}) {
    return (
        <Card aria-label={label} className={cn('flex flex-col gap-3 p-5', className)}>
            <div className="flex items-center justify-between gap-3">
                <h3 className="text-sm font-medium text-muted-foreground">{label}</h3>
                {Icon && <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]', TONE_CLASSES[tone])}><Icon className="h-[18px] w-[18px]" aria-hidden="true" /></span>}
            </div>
            {value !== undefined && <p className="text-2xl font-semibold tracking-tight tabular-nums">{value}{unit !== undefined && <span className="ml-1 text-sm font-normal text-muted-foreground">{unit}</span>}</p>}
            {children}
        </Card>
    );
}
