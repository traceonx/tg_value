import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { StorageStats } from "../../services/api";

interface StorageWidgetProps {
    stats?: StorageStats | null;
    // Legacy props for backwards compatibility
    used?: number;
    total?: number;
}

export const StorageWidget = ({ stats, used, total }: StorageWidgetProps) => {
    const { t } = useTranslation();

    // Use new stats if available, otherwise fall back to legacy props
    if (stats) {
        return (
            <div className="rounded-[12px] bg-primary/[0.04] p-3.5 border border-border/60 space-y-3">
                {/* Server Storage */}
                <div>
                    <div className="flex items-center justify-between mb-1.5">
                        <h4 className="text-xs font-medium text-muted-foreground">{t('files.ui.storage.server')}</h4>
                        <span className="text-xs font-medium text-foreground/80 tabular-nums">{stats.server.usedPercent}%</span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-secondary/80 overflow-hidden">
                        <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${stats.server.usedPercent}%` }}
                            transition={{ duration: 0.8, ease: "easeOut" }}
                            className={`h-full rounded-full ${stats.server.usedPercent > 90 ? 'bg-destructive' :
                                    stats.server.usedPercent > 70 ? 'bg-[#D97706] dark:bg-[#E4B863]' : 'bg-primary'
                                }`}
                        />
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground tabular-nums">
                        {stats.server.used} / {stats.server.total}
                    </p>
                </div>

                {/* TG Vault Usage */}
                <div className="pt-2 border-t border-border/50">
                    <div className="flex items-center justify-between mb-1">
                        <h4 className="text-xs font-medium text-muted-foreground">TG Vault</h4>
                        <span className="text-xs text-muted-foreground tabular-nums">{t('files.ui.storage.fileCount', { count: stats.tgvault.fileCount })}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                        {t('files.ui.storage.used', { value: stats.tgvault.used })}
                    </p>
                </div>
            </div>
        );
    }

    // Legacy mode
    const percentage = used && total ? Math.min((used / total) * 100, 100) : 0;

    return (
        <div className="rounded-[12px] bg-primary/[0.04] p-3.5 border border-border/60">
            <div className="flex items-center justify-between mb-2">
                <h4 className="text-sm font-medium">{t("sidebar.storage.uc")}</h4>
                <span className="text-xs font-medium text-foreground/80 tabular-nums">{Math.round(percentage)}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-secondary/80 overflow-hidden">
                <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${percentage}%` }}
                    transition={{ duration: 0.8, ease: "easeOut" }}
                    className="h-full bg-primary rounded-full"
                />
            </div>
            <p className="mt-2 text-xs text-muted-foreground tabular-nums">
                {t("sidebar.storage.used", { used, total })}
            </p>
        </div>
    );
};
