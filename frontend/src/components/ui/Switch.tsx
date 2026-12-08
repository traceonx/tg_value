import * as SwitchPrimitive from '@radix-ui/react-switch';
import { cn } from '../../lib/utils';

/** Accessible on/off toggle built on Radix Switch with V3 styling. */
export function Switch({ checked, onChange, label, disabled, tone = 'primary', className }: {
    checked: boolean;
    onChange: (next: boolean) => void;
    label: string;
    disabled?: boolean;
    /** `danger` marks a switch whose "on" state lowers security. */
    tone?: 'primary' | 'danger';
    className?: string;
}) {
    return (
        <SwitchPrimitive.Root
            checked={checked}
            onCheckedChange={onChange}
            aria-label={label}
            disabled={disabled}
            className={cn(
                'relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-[180ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50',
                checked
                    ? (tone === 'danger' ? 'border-destructive bg-destructive' : 'border-primary bg-primary')
                    : 'border-border bg-muted',
                className,
            )}
        >
            <SwitchPrimitive.Thumb
                className={cn(
                    'pointer-events-none block h-[22px] w-[22px] rounded-full bg-white shadow-sm transition-transform duration-[180ms]',
                    checked ? 'translate-x-6' : 'translate-x-0.5',
                )}
            />
        </SwitchPrimitive.Root>
    );
}
