import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from 'react';
import { cn } from '../../lib/utils';

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownMenuPortal = DropdownMenuPrimitive.Portal;

export const DropdownMenuContent = forwardRef<
    ElementRef<typeof DropdownMenuPrimitive.Content>,
    ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>
>(({ className, sideOffset = 6, collisionPadding = 8, onClick, ...props }, ref) => (
    <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
            ref={ref}
            sideOffset={sideOffset}
            collisionPadding={collisionPadding}
            onClick={(event) => {
                event.stopPropagation();
                onClick?.(event);
            }}
            className={cn(
                'mp-glass-popup z-[140] min-w-[168px] overflow-hidden rounded-[12px] p-1.5 text-foreground shadow-2xl',
                'origin-[var(--radix-dropdown-menu-content-transform-origin)]',
                className,
            )}
            {...props}
        />
    </DropdownMenuPrimitive.Portal>
));
DropdownMenuContent.displayName = 'DropdownMenuContent';

export interface DropdownMenuItemProps
    extends ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Item> {
    variant?: 'default' | 'danger' | 'favorite';
}

export const DropdownMenuItem = forwardRef<
    ElementRef<typeof DropdownMenuPrimitive.Item>,
    DropdownMenuItemProps
>(({ className, variant = 'default', ...props }, ref) => (
    <DropdownMenuPrimitive.Item
        ref={ref}
        className={cn(
            'relative flex min-h-10 cursor-pointer select-none items-center gap-2.5 rounded-[8px] px-3 py-2 text-sm font-medium outline-none transition-colors duration-[150ms] touch-manipulation',
            'data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
            variant === 'default' && 'text-foreground data-[highlighted]:bg-primary/12 data-[highlighted]:text-primary',
            variant === 'danger' && 'text-red-600 dark:text-red-400 data-[highlighted]:bg-red-500/12 data-[highlighted]:text-red-600 dark:data-[highlighted]:text-red-400',
            variant === 'favorite' && 'text-amber-600 dark:text-amber-400 data-[highlighted]:bg-amber-500/12 data-[highlighted]:text-amber-600 dark:data-[highlighted]:text-amber-400',
            className,
        )}
        {...props}
    />
));
DropdownMenuItem.displayName = 'DropdownMenuItem';

export const DropdownMenuSeparator = forwardRef<
    ElementRef<typeof DropdownMenuPrimitive.Separator>,
    ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Separator>
>(({ className, ...props }, ref) => (
    <DropdownMenuPrimitive.Separator
        ref={ref}
        className={cn('my-1 h-px bg-border/60', className)}
        {...props}
    />
));
DropdownMenuSeparator.displayName = 'DropdownMenuSeparator';
