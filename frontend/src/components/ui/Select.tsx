import * as SelectPrimitive from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '../../lib/utils';

export interface SelectOption {
    value: string;
    label: string;
    disabled?: boolean;
}

export function Select({
    value,
    onValueChange,
    options,
    placeholder,
    ariaLabel,
    disabled,
    className,
    contentClassName,
}: {
    value: string;
    onValueChange: (value: string) => void;
    options: SelectOption[];
    placeholder?: string;
    ariaLabel?: string;
    disabled?: boolean;
    className?: string;
    contentClassName?: string;
}) {
    return (
        <SelectPrimitive.Root value={value} onValueChange={onValueChange} disabled={disabled}>
            <SelectPrimitive.Trigger
                aria-label={ariaLabel}
                className={cn(
                    'inline-flex h-10 min-w-0 items-center justify-between gap-2 rounded-[8px] border border-input bg-card/80 px-3 text-sm text-foreground outline-none transition-all duration-[180ms]',
                    'hover:border-primary/40 focus-visible:border-primary focus-visible:ring-2 focus-visible:ring-ring/30',
                    'disabled:cursor-not-allowed disabled:opacity-50',
                    className,
                )}
            >
                <SelectPrimitive.Value placeholder={placeholder} className="truncate" />
                <SelectPrimitive.Icon asChild>
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </SelectPrimitive.Icon>
            </SelectPrimitive.Trigger>
            <SelectPrimitive.Portal>
                <SelectPrimitive.Content
                    position="popper"
                    sideOffset={6}
                    className={cn(
                        'mp-glass-popup z-[130] max-h-72 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-[12px] p-1 text-foreground shadow-xl',
                        contentClassName,
                    )}
                >
                    <SelectPrimitive.Viewport className="p-0.5">
                        {options.map(option => (
                            <SelectPrimitive.Item
                                key={option.value}
                                value={option.value}
                                disabled={option.disabled}
                                className={cn(
                                    'relative flex cursor-pointer select-none items-center rounded-[8px] py-2 pl-8 pr-3 text-sm outline-none transition-colors duration-[150ms]',
                                    'data-[highlighted]:bg-primary/12 data-[highlighted]:text-primary',
                                    'data-[state=checked]:font-medium data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
                                )}
                            >
                                <span className="absolute left-2.5 flex h-3.5 w-3.5 items-center justify-center">
                                    <SelectPrimitive.ItemIndicator>
                                        <Check className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                                    </SelectPrimitive.ItemIndicator>
                                </span>
                                <SelectPrimitive.ItemText>{option.label}</SelectPrimitive.ItemText>
                            </SelectPrimitive.Item>
                        ))}
                    </SelectPrimitive.Viewport>
                </SelectPrimitive.Content>
            </SelectPrimitive.Portal>
        </SelectPrimitive.Root>
    );
}
