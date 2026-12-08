import { Pencil, Download, Trash2, Star, FolderInput } from "lucide-react";
import { Fragment, useEffect } from "react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "./DropdownMenu";

export interface ContextMenuItem {
    label: string;
    icon: React.ReactNode;
    onClick: () => void;
    variant?: "default" | "danger";
}

interface ContextMenuProps {
    x: number;
    y: number;
    isOpen: boolean;
    onClose: () => void;
    items: ContextMenuItem[];
}

export const ContextMenu = ({ x, y, isOpen, onClose, items }: ContextMenuProps) => {
    useEffect(() => {
        if (!isOpen) return;
        const handleScroll = () => onClose();
        window.addEventListener("scroll", handleScroll, true);
        return () => {
            window.removeEventListener("scroll", handleScroll, true);
        };
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    return (
        <DropdownMenu
            open={isOpen}
            onOpenChange={(open) => {
                if (!open) onClose();
            }}
            modal={false}
        >
            <DropdownMenuTrigger asChild>
                <span
                    aria-hidden="true"
                    className="pointer-events-none fixed h-px w-px"
                    style={{ left: x, top: y }}
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="start"
                side="bottom"
                sideOffset={2}
                collisionPadding={8}
                className="min-w-[176px]"
            >
                {items.map((item, index) => {
                    const showSeparator =
                        item.variant === "danger" &&
                        index > 0 &&
                        items[index - 1]?.variant !== "danger";
                    return (
                        <Fragment key={`${item.label}-${index}`}>
                            {showSeparator && <DropdownMenuSeparator />}
                            <DropdownMenuItem
                                variant={item.variant === "danger" ? "danger" : "default"}
                                className="min-h-11 gap-3 px-3.5 py-2.5 text-base md:min-h-10 md:py-2 md:text-sm"
                                onSelect={() => {
                                    item.onClick();
                                    onClose();
                                }}
                            >
                                {item.icon}
                                <span>{item.label}</span>
                            </DropdownMenuItem>
                        </Fragment>
                    );
                })}
            </DropdownMenuContent>
        </DropdownMenu>
    );
};

// Helper to create standard file context menu items
export const createFileMenuItems = (
    t: (key: string) => string,
    onRename?: () => void,
    onDownload?: () => void,
    onToggleFavorite?: () => void,
    isFavorite: boolean = false,
    onDelete?: () => void,
    onMove?: () => void
): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];

    if (onRename) {
        items.push({
            label: t('files.ui.actions.rename'),
            icon: <Pencil className="h-4 w-4" />,
            onClick: onRename,
        });
    }

    if (onMove) {
        items.push({
            label: t('files.ui.actions.move'),
            icon: <FolderInput className="h-4 w-4" />,
            onClick: onMove,
        });
    }
    if (onDownload) {
        items.push({
            label: t('files.ui.actions.download'),
            icon: <Download className="h-4 w-4" />,
            onClick: onDownload,
        });
    }

    if (onToggleFavorite) {
        items.push({
            label: isFavorite ? t('files.ui.actions.unfavorite') : t('files.ui.actions.favorite'),
            icon: <Star className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />,
            onClick: onToggleFavorite,
        });
    }

    if (onDelete) {
        items.push({
            label: t('files.ui.actions.delete'),
            icon: <Trash2 className="h-4 w-4" />,
            onClick: onDelete,
            variant: "danger",
        });
    }

    return items;
};

// Helper to create standard folder context menu items
export const createFolderMenuItems = (
    t: (key: string) => string,
    onRename?: () => void,
    onToggleFavorite?: () => void,
    isFavorite: boolean = false,
    onDelete?: () => void,
    onMove?: () => void
): ContextMenuItem[] => {
    const items: ContextMenuItem[] = [];

    if (onRename) {
        items.push({
            label: t('files.ui.actions.rename'),
            icon: <Pencil className="h-4 w-4" />,
            onClick: onRename,
        });
    }

    if (onMove) {
        items.push({
            label: t('files.ui.actions.move'),
            icon: <FolderInput className="h-4 w-4" />,
            onClick: onMove,
        });
    }
    if (onDelete) {
        items.push({
            label: t('files.ui.actions.delete'),
            icon: <Trash2 className="h-4 w-4" />,
            onClick: onDelete,
            variant: "danger",
        });
    }

    if (onToggleFavorite) {
        items.splice(onDelete ? items.length - 1 : items.length, 0, {
            label: isFavorite ? t('files.ui.actions.unfavorite') : t('files.ui.actions.favorite'),
            icon: <Star className={`h-4 w-4 ${isFavorite ? 'fill-current' : ''}`} />,
            onClick: onToggleFavorite,
        });
    }

    return items;
};
