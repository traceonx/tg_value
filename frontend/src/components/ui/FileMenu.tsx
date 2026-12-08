import { Download, FolderInput, MoreVertical, Pencil, Trash2, Star } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "./Button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "./DropdownMenu";

interface FileMenuProps {
    onDelete?: () => void;
    onToggleFavorite?: () => void;
    onDownload?: () => void;
    onRename?: () => void;
    onMove?: () => void;
    isFavorite?: boolean;
}

export const FileMenu = ({ onDelete, onToggleFavorite, onDownload, onRename, onMove, isFavorite = false }: FileMenuProps) => {
    const { t } = useTranslation();

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 text-muted-foreground hover:text-foreground rounded-full hover:bg-muted transition-colors touch-manipulation"
                    onClick={(e) => e.stopPropagation()}
                    aria-label={t("file.moreActions")}
                >
                    <MoreVertical className="h-5 w-5" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" sideOffset={6} className="w-40">
                {onDownload && (
                    <DropdownMenuItem onSelect={() => onDownload()}>
                        <Download className="h-4 w-4 shrink-0" />
                        <span>{t("file.download")}</span>
                    </DropdownMenuItem>
                )}
                {onRename && (
                    <DropdownMenuItem onSelect={() => onRename()}>
                        <Pencil className="h-4 w-4 shrink-0" />
                        <span>{t("file.rename")}</span>
                    </DropdownMenuItem>
                )}
                {onMove && (
                    <DropdownMenuItem onSelect={() => onMove()}>
                        <FolderInput className="h-4 w-4 shrink-0" />
                        <span>{t("file.move")}</span>
                    </DropdownMenuItem>
                )}
                {onToggleFavorite && (
                    <DropdownMenuItem variant="favorite" onSelect={() => onToggleFavorite()}>
                        <Star className={`h-4 w-4 shrink-0 ${isFavorite ? 'fill-current' : ''}`} />
                        <span>{isFavorite ? t("file.unfavorite") : t("file.favorite")}</span>
                    </DropdownMenuItem>
                )}
                {onDelete && (
                    <>
                        {(onDownload || onRename || onMove || onToggleFavorite) && <DropdownMenuSeparator />}
                        <DropdownMenuItem variant="danger" onSelect={() => onDelete()}>
                            <Trash2 className="h-4 w-4 shrink-0" />
                            <span>{t("file.delete")}</span>
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
};
