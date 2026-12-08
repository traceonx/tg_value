import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
    Search,
    X,
    Download,
    Check,
    ExternalLink,
    Film,
    FolderInput,
    FileVideo,
    AlertTriangle,
    Loader2,
    CheckSquare,
    Square,
} from "lucide-react";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { cn } from "../../lib/utils";
import fileApi from "../../services/api";
import { formatBytes } from "../../services/formatBytes";

export interface ChannelSearchItem {
    id: string;
    source: string;
    channelId: string;
    channelTitle: string;
    channelUsername?: string;
    messageId: number;
    date: number;
    fileName: string;
    mimeType: string;
    size: number;
    duration?: number;
    caption: string;
    link: string;
    accountId: string;
    accountLabel: string;
}

interface SearchAccountOption {
    id: string;
    label: string;
    username: string | null;
    healthState: string;
    connected: boolean;
    cooldownSeconds: number;
}

interface SearchWarning {
    accountId: string;
    accountLabel: string;
    reason: 'cooldown' | 'expired' | 'busy' | 'offline' | 'error';
    message: string;
    cooldownSeconds?: number;
}

type SearchCursors = Record<string, {
    offsetRate: number;
    offsetPeerChannelId?: string;
    offsetPeerAccessHash?: string;
    offsetId: number;
}>;

interface DownloadDraft {
    items: ChannelSearchItem[];
    folderName: string;
    fileNames: Record<string, string>;
}

const AVATAR_TONES = [
    "bg-violet-500/15 text-violet-600 dark:text-violet-300",
    "bg-sky-500/15 text-sky-600 dark:text-sky-300",
    "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
    "bg-amber-500/15 text-amber-600 dark:text-amber-300",
    "bg-rose-500/15 text-rose-600 dark:text-rose-300",
    "bg-indigo-500/15 text-indigo-600 dark:text-indigo-300",
];

function channelAvatarTone(channelId: string): string {
    let hash = 0;
    for (let i = 0; i < channelId.length; i++) hash = (hash * 31 + channelId.charCodeAt(i)) | 0;
    return AVATAR_TONES[Math.abs(hash) % AVATAR_TONES.length];
}

function channelInitial(title: string): string {
    const clean = title.trim().replace(/^@/, "");
    return clean ? Array.from(clean)[0].toUpperCase() : "C";
}

function formatDuration(seconds?: number): string {
    if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return "";
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function formatMessageDate(unixSeconds: number, isEn: boolean): string {
    if (!unixSeconds) return "";
    const date = new Date(unixSeconds * 1000);
    const now = new Date();
    const sameYear = date.getFullYear() === now.getFullYear();
    return new Intl.DateTimeFormat(isEn ? "en-US" : "zh-CN", {
        ...(sameYear ? {} : { year: "numeric" }),
        month: "short",
        day: "numeric",
    }).format(date);
}

function renderHighlighted(text: string, query: string): React.ReactNode {
    const tokens = query.trim().split(/\s+/).filter(token => token.length > 0);
    if (!text || tokens.length === 0) return text;
    const escaped = tokens.map(token => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const regex = new RegExp(`(${escaped.join("|")})`, "gi");
    const parts = text.split(regex);
    return parts.map((part, index) => (
        index % 2 === 1
            ? <mark key={index} className="rounded bg-primary/15 px-0.5 text-foreground font-medium">{part}</mark>
            : <React.Fragment key={index}>{part}</React.Fragment>
    ));
}

function todayDateFolder(): string {
    const parts = new Intl.DateTimeFormat("en", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const part = (type: string) => parts.find(item => item.type === type)?.value || "";
    return `${part("year")}-${part("month")}-${part("day")}`;
}

function sanitizeSegment(raw: string, maxLen = 60): string {
    return raw
        .replace(/https?:\/\/\S+/gi, "")
        .replace(/[\\/:*?"<>|\r\n\t]+/g, " ")
        .replace(/\s+/g, " ")
        .replace(/^[.\s]+|[.\s]+$/g, "")
        .slice(0, maxLen)
        .trim();
}

function suggestFolderName(items: ChannelSearchItem[], query: string): string {
    const fromQuery = sanitizeSegment(query, 48);
    if (fromQuery) return fromQuery;
    const fromChannel = sanitizeSegment(items[0]?.channelTitle || "", 48);
    if (fromChannel) return fromChannel;
    return todayDateFolder();
}

function suggestFileName(item: ChannelSearchItem): string {
    const original = item.fileName.trim();
    const dotIdx = original.lastIndexOf(".");
    const ext = dotIdx > 0 ? original.slice(dotIdx) : ".mp4";
    const isGeneric = /^(?:video|file)_\d+(?:\.[^.]+)?$/i.test(original);
    if (isGeneric && item.caption.trim()) {
        const firstLine = item.caption.split(/\r?\n/).map(line => line.trim()).find(Boolean) || "";
        const cleaned = sanitizeSegment(firstLine.replace(/#\S+/g, "").trim(), 72);
        if (cleaned) return `${cleaned}${ext}`;
    }
    return sanitizeSegment(original, 120) || `video_${item.messageId}${ext}`;
}

export const ChannelSearchPage = ({
    onNavigateTasks,
}: {
    onNavigateTasks?: () => void;
}) => {
    const { t, i18n } = useTranslation();
    const isEn = i18n.language?.toLowerCase().startsWith("en");

    const [accounts, setAccounts] = useState<SearchAccountOption[]>([]);
    const [existingFolders, setExistingFolders] = useState<string[]>([]);
    const [selectedAccountId, setSelectedAccountId] = useState<string>("all");
    const [query, setQuery] = useState("");
    const [activeQuery, setActiveQuery] = useState("");
    const [items, setItems] = useState<ChannelSearchItem[]>([]);
    const [nextCursors, setNextCursors] = useState<SearchCursors>({});
    const [hasMore, setHasMore] = useState(false);
    const [warnings, setWarnings] = useState<SearchWarning[]>([]);
    const [channelFilter, setChannelFilter] = useState<string>("all");

    const [loading, setLoading] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
    const [queuedIds, setQueuedIds] = useState<Set<string>>(() => new Set());
    const [submitting, setSubmitting] = useState(false);
    const [draft, setDraft] = useState<DownloadDraft | null>(null);

    useEffect(() => {
        let active = true;
        void fileApi.getTelegramSearchAccounts()
            .then(data => { if (active) setAccounts(data.accounts || []); })
            .catch(() => undefined);
        void fileApi.getFolderAggregations()
            .then(folders => {
                if (!active) return;
                const names = folders
                    .map(folder => folder.name?.trim())
                    .filter((name): name is string => Boolean(name && name !== "root" && name !== "/"))
                    .slice(0, 6);
                setExistingFolders(names);
            })
            .catch(() => undefined);
        return () => { active = false; };
    }, []);

    const openDownloadModal = (targets: ChannelSearchItem[]) => {
        if (targets.length === 0) return;
        const fileNames: Record<string, string> = {};
        for (const item of targets) {
            fileNames[item.id] = suggestFileName(item);
        }
        setDraft({
            items: targets,
            folderName: suggestFolderName(targets, activeQuery),
            fileNames,
        });
    };

    const runSearch = async (event?: React.FormEvent) => {
        event?.preventDefault();
        const trimmed = query.trim();
        if (!trimmed) return;
        setLoading(true);
        setError(null);
        setNotice(null);
        setSelectedIds(new Set());
        setChannelFilter("all");
        try {
            const res = await fileApi.searchTelegramChannelVideos({
                query: trimmed,
                accountId: selectedAccountId === "all" ? undefined : selectedAccountId,
                limit: 20,
            });
            setActiveQuery(res.query);
            setItems(res.items || []);
            setNextCursors(res.nextCursors || {});
            setHasMore(Boolean(res.hasMore));
            setWarnings(res.warnings || []);
        } catch (err) {
            setError(err instanceof Error ? err.message : t("channelSearch.errors.searchFailed"));
        } finally {
            setLoading(false);
        }
    };

    const loadMore = async () => {
        if (!activeQuery || !hasMore || loadingMore) return;
        setLoadingMore(true);
        setError(null);
        try {
            const res = await fileApi.searchTelegramChannelVideos({
                query: activeQuery,
                accountId: selectedAccountId === "all" ? undefined : selectedAccountId,
                limit: 20,
                cursors: nextCursors,
            });
            setItems(prev => {
                const seen = new Set(prev.map(item => item.id.toLowerCase()));
                const merged = [...prev];
                for (const item of res.items || []) {
                    if (!seen.has(item.id.toLowerCase())) {
                        seen.add(item.id.toLowerCase());
                        merged.push(item);
                    }
                }
                return merged;
            });
            setNextCursors(res.nextCursors || {});
            setHasMore(Boolean(res.hasMore));
            if (res.warnings?.length) setWarnings(res.warnings);
        } catch (err) {
            setError(err instanceof Error ? err.message : t("channelSearch.errors.loadMoreFailed"));
        } finally {
            setLoadingMore(false);
        }
    };

    const channelBuckets = useMemo(() => {
        const counts = new Map<string, { source: string; title: string; count: number }>();
        for (const item of items) {
            const existing = counts.get(item.source);
            if (existing) existing.count += 1;
            else counts.set(item.source, { source: item.source, title: item.channelTitle, count: 1 });
        }
        return [...counts.values()].sort((a, b) => b.count - a.count);
    }, [items]);

    const visibleItems = useMemo(() => (
        channelFilter === "all" ? items : items.filter(item => item.source === channelFilter)
    ), [items, channelFilter]);

    const allVisibleSelected = visibleItems.length > 0 && visibleItems.every(item => selectedIds.has(item.id));

    const toggleSelectAllVisible = () => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (allVisibleSelected) {
                visibleItems.forEach(item => next.delete(item.id));
            } else {
                visibleItems.forEach(item => next.add(item.id));
            }
            return next;
        });
    };

    const toggleSelect = (id: string) => {
        setSelectedIds(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    };

    const confirmDraftDownload = async () => {
        if (!draft || draft.items.length === 0 || submitting) return;
        setSubmitting(true);
        setError(null);
        setNotice(null);
        try {
            const res = await fileApi.downloadTelegramSearchVideos({
                items: draft.items.map(item => ({
                    source: item.source,
                    messageId: item.messageId,
                    accountId: item.accountId,
                    fileName: draft.fileNames[item.id]?.trim() || undefined,
                })),
                folderName: draft.folderName.trim() || undefined,
            });
            setQueuedIds(prev => {
                const next = new Set(prev);
                draft.items.forEach(item => next.add(item.id));
                return next;
            });
            setSelectedIds(prev => {
                const next = new Set(prev);
                draft.items.forEach(item => next.delete(item.id));
                return next;
            });
            setDraft(null);
            setNotice(t("channelSearch.queuedNotice", { count: res.totalItems, folder: res.folder }));
        } catch (err) {
            setError(err instanceof Error ? err.message : t("channelSearch.errors.queueFailed"));
        } finally {
            setSubmitting(false);
        }
    };

    const draftFolderSuggestions = useMemo(() => {
        if (!draft) return [];
        const raw = [
            sanitizeSegment(activeQuery, 48),
            sanitizeSegment(draft.items[0]?.channelTitle || "", 48),
            todayDateFolder(),
            ...existingFolders,
        ];
        return Array.from(new Set(raw.filter(Boolean))).slice(0, 6);
    }, [draft, activeQuery, existingFolders]);

    return (
        <div className="mx-auto max-w-4xl space-y-4 pb-20">
            {/* Telegram-style search header */}
            <Card className="p-4 space-y-3">
                <form onSubmit={runSearch} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="text"
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            placeholder={t("channelSearch.placeholder")}
                            className="h-10 w-full rounded-full border border-border bg-muted/40 pl-10 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:bg-background focus:outline-none focus:ring-2 focus:ring-primary/20 transition-colors"
                        />
                        {query && (
                            <button
                                type="button"
                                onClick={() => setQuery("")}
                                aria-label={t("channelSearch.clearSearch")}
                                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X className="h-3.5 w-3.5" />
                            </button>
                        )}
                    </div>
                    {accounts.length > 0 && (
                        <select
                            value={selectedAccountId}
                            onChange={e => setSelectedAccountId(e.target.value)}
                            aria-label={t("channelSearch.accountAria")}
                            className="h-10 rounded-full border border-border bg-background px-3.5 text-xs text-foreground focus:border-primary focus:outline-none"
                        >
                            <option value="all">
                                {t("channelSearch.allAccounts", { count: accounts.length })}
                            </option>
                            {accounts.map(account => (
                                <option key={account.id} value={account.id}>
                                    {account.label}{account.cooldownSeconds > 0 ? t("channelSearch.accountCooldown", { seconds: account.cooldownSeconds }) : ""}
                                </option>
                            ))}
                        </select>
                    )}
                    <Button type="submit" disabled={loading || !query.trim()} className="h-10 rounded-full px-5 shrink-0">
                        {loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Search className="mr-1.5 h-4 w-4" />}
                        {t("channelSearch.searchButton")}
                    </Button>
                </form>

                {/* Telegram-like channel filter pills */}
                {channelBuckets.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 scrollbar-hide">
                        <button
                            type="button"
                            onClick={() => setChannelFilter("all")}
                            className={cn(
                                "shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                                channelFilter === "all"
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                            )}
                        >
                            {t("channelSearch.allChannels", { count: items.length })}
                        </button>
                        {channelBuckets.map(bucket => (
                            <button
                                key={bucket.source}
                                type="button"
                                onClick={() => setChannelFilter(bucket.source)}
                                className={cn(
                                    "shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors",
                                    channelFilter === bucket.source
                                        ? "bg-primary text-primary-foreground"
                                        : "bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground",
                                )}
                            >
                                {bucket.title} ({bucket.count})
                            </button>
                        ))}
                    </div>
                )}

                {warnings.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        <span>{warnings.map(w => `${w.accountLabel}: ${w.message}`).join(" · ")}</span>
                    </div>
                )}
            </Card>

            {error && (
                <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive">
                    {error}
                </div>
            )}

            {notice && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                    <span>{notice}</span>
                    {onNavigateTasks && (
                        <button
                            type="button"
                            onClick={onNavigateTasks}
                            className="font-medium underline hover:opacity-80 shrink-0"
                        >
                            {t("channelSearch.viewTasks")}
                        </button>
                    )}
                </div>
            )}

            {/* Telegram-style message search list */}
            {activeQuery && (
                <Card className="overflow-hidden">
                    <div className="flex items-center justify-between border-b border-border/60 px-4 py-2.5 text-xs text-muted-foreground">
                        <button
                            type="button"
                            onClick={toggleSelectAllVisible}
                            className="inline-flex items-center gap-1.5 hover:text-foreground transition-colors"
                        >
                            {allVisibleSelected
                                ? <CheckSquare className="h-4 w-4 text-primary" />
                                : <Square className="h-4 w-4" />}
                            <span>{t("channelSearch.selectAll")}</span>
                        </button>
                        <span>
                            {t("channelSearch.resultCount", { count: visibleItems.length })}
                        </span>
                    </div>

                    {visibleItems.length === 0 ? (
                        <div className="px-6 py-12 text-center text-sm text-muted-foreground">
                            {t("channelSearch.noResults", { query: activeQuery })}
                        </div>
                    ) : (
                        <ul className="divide-y divide-border/60">
                            {visibleItems.map(item => {
                                const selected = selectedIds.has(item.id);
                                const queued = queuedIds.has(item.id);
                                const durationText = formatDuration(item.duration);
                                const dateText = formatMessageDate(item.date, isEn);
                                return (
                                    <li
                                        key={item.id}
                                        className={cn(
                                            "group flex items-start gap-3 px-4 py-3 transition-colors hover:bg-muted/40",
                                            selected && "bg-primary/[0.05]",
                                        )}
                                    >
                                        <button
                                            type="button"
                                            onClick={() => toggleSelect(item.id)}
                                            aria-label={t("channelSearch.selectVideoAria")}
                                            className="mt-2.5 text-muted-foreground hover:text-primary shrink-0"
                                        >
                                            {selected
                                                ? <CheckSquare className="h-4 w-4 text-primary" />
                                                : <Square className="h-4 w-4" />}
                                        </button>

                                        {/* Telegram-style channel avatar with video badge */}
                                        <div
                                            onClick={() => openDownloadModal([item])}
                                            className={cn(
                                                "relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-sm font-semibold select-none",
                                                channelAvatarTone(item.channelId),
                                            )}
                                        >
                                            <span>{channelInitial(item.channelTitle)}</span>
                                            <span className="absolute -bottom-0.5 -right-0.5 flex h-4.5 w-4.5 items-center justify-center rounded-full bg-background ring-1 ring-border">
                                                <Film className="h-2.5 w-2.5 text-primary" />
                                            </span>
                                        </div>

                                        {/* Telegram-style message body (click opens confirm modal) */}
                                        <div
                                            onClick={() => openDownloadModal([item])}
                                            className="min-w-0 flex-1 cursor-pointer space-y-1"
                                        >
                                            <div className="flex items-baseline justify-between gap-2">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <span className="truncate text-sm font-semibold text-foreground">
                                                        {renderHighlighted(item.channelTitle, activeQuery)}
                                                    </span>
                                                    <span className="hidden sm:inline-block shrink-0 rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                                                        {item.accountLabel}
                                                    </span>
                                                </div>
                                                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                                    {dateText}
                                                </span>
                                            </div>

                                            <div className="text-sm text-foreground/90 break-words">
                                                {item.caption
                                                    ? renderHighlighted(item.caption, activeQuery)
                                                    : renderHighlighted(item.fileName, activeQuery)}
                                            </div>

                                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                                                <span className="truncate max-w-[260px] font-mono text-[11px]">
                                                    {renderHighlighted(item.fileName, activeQuery)}
                                                </span>
                                                {item.size > 0 && <span>· {formatBytes(item.size)}</span>}
                                                {durationText && <span>· {durationText}</span>}
                                                <a
                                                    href={item.link}
                                                    target="_blank"
                                                    rel="noreferrer"
                                                    onClick={e => e.stopPropagation()}
                                                    className="inline-flex items-center gap-0.5 text-primary/80 hover:text-primary hover:underline"
                                                >
                                                    <span>#{item.messageId}</span>
                                                    <ExternalLink className="h-3 w-3" />
                                                </a>
                                            </div>
                                        </div>

                                        {/* Right action */}
                                        <div className="shrink-0 pt-1">
                                            <Button
                                                size="sm"
                                                variant={queued ? "outline" : "default"}
                                                disabled={submitting}
                                                onClick={() => openDownloadModal([item])}
                                                className={cn("h-8 rounded-full px-3 text-xs", queued && "border-emerald-500/40 text-emerald-600 dark:text-emerald-400")}
                                            >
                                                {queued ? <Check className="mr-1 h-3.5 w-3.5" /> : <Download className="mr-1 h-3.5 w-3.5" />}
                                                {queued ? t("channelSearch.queued") : t("channelSearch.download")}
                                            </Button>
                                        </div>
                                    </li>
                                );
                            })}
                        </ul>
                    )}

                    {hasMore && (
                        <div className="border-t border-border/60 p-3 text-center">
                            <Button variant="outline" size="sm" onClick={loadMore} disabled={loadingMore} className="rounded-full px-5">
                                {loadingMore && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
                                {t("channelSearch.loadMore")}
                            </Button>
                        </div>
                    )}
                </Card>
            )}

            {/* Empty initial hint */}
            {!activeQuery && !loading && (
                <Card className="p-8 text-center space-y-2">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Search className="h-5 w-5" />
                    </div>
                    <h2 className="text-base font-semibold">
                        {t("channelSearch.emptyTitle")}
                    </h2>
                    <p className="mx-auto max-w-md text-xs text-muted-foreground leading-relaxed">
                        {t("channelSearch.emptyDescription")}
                    </p>
                </Card>
            )}

            {/* Floating batch selection bar */}
            {selectedIds.size > 0 && (
                <div className="fixed bottom-4 left-1/2 z-30 w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 rounded-2xl border border-primary/40 bg-card/95 px-4 py-3 shadow-xl backdrop-blur">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 text-xs">
                            <span className="rounded-full bg-primary px-2.5 py-1 font-medium text-primary-foreground">
                                {t("channelSearch.selectedCount", { count: selectedIds.size })}
                            </span>
                            <button
                                type="button"
                                onClick={() => setSelectedIds(new Set())}
                                className="text-muted-foreground hover:text-foreground underline"
                            >
                                {t("channelSearch.clearSelection")}
                            </button>
                        </div>
                        <Button
                            size="sm"
                            disabled={submitting}
                            onClick={() => openDownloadModal(items.filter(item => selectedIds.has(item.id)))}
                            className="h-9 rounded-full px-5 shrink-0"
                        >
                            <Download className="mr-1.5 h-3.5 w-3.5" />
                            {t("channelSearch.downloadSelected")}
                        </Button>
                    </div>
                </div>
            )}

            {/* Download confirmation modal with auto-generated folder & filename(s) */}
            {draft && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setDraft(null)}>
                    <div
                        className="w-full max-w-lg rounded-2xl border border-border bg-card p-5 shadow-2xl space-y-4"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="flex items-center justify-between">
                            <h3 className="text-sm font-semibold">
                                {draft.items.length === 1
                                    ? t("channelSearch.modalTitleSingle")
                                    : t("channelSearch.modalTitleBatch", { count: draft.items.length })}
                            </h3>
                            <button
                                type="button"
                                onClick={() => setDraft(null)}
                                className="rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        </div>

                        {/* Auto-generated save folder */}
                        <div className="space-y-2">
                            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                                <FolderInput className="h-3.5 w-3.5 text-primary" />
                                <span>{t("channelSearch.folderLabel")}</span>
                            </label>
                            <input
                                type="text"
                                value={draft.folderName}
                                onChange={e => setDraft(prev => prev ? { ...prev, folderName: e.target.value } : prev)}
                                placeholder={todayDateFolder()}
                                className="h-9 w-full rounded-lg border border-border bg-background px-3 text-xs text-foreground focus:border-primary focus:outline-none"
                            />
                            {draftFolderSuggestions.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5">
                                    {draftFolderSuggestions.map(name => (
                                        <button
                                            key={name}
                                            type="button"
                                            onClick={() => setDraft(prev => prev ? { ...prev, folderName: name } : prev)}
                                            className={cn(
                                                "rounded-full px-2.5 py-0.5 text-[11px] transition-colors",
                                                draft.folderName === name
                                                    ? "bg-primary/15 text-primary font-medium"
                                                    : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
                                            )}
                                        >
                                            {name}
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* Auto-generated filename(s) */}
                        <div className="space-y-2">
                            <label className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                                <FileVideo className="h-3.5 w-3.5 text-primary" />
                                <span>
                                    {draft.items.length === 1
                                        ? t("channelSearch.fileNameLabelSingle")
                                        : t("channelSearch.fileNameLabelBatch")}
                                </span>
                            </label>
                            <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                                {draft.items.map(item => (
                                    <div key={item.id} className="space-y-1 rounded-xl bg-muted/40 p-2.5">
                                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                                            <span className="truncate">{item.channelTitle} · #{item.messageId}</span>
                                            {item.size > 0 && <span className="shrink-0">{formatBytes(item.size)}</span>}
                                        </div>
                                        <input
                                            type="text"
                                            value={draft.fileNames[item.id] ?? ""}
                                            onChange={e => setDraft(prev => prev ? {
                                                ...prev,
                                                fileNames: { ...prev.fileNames, [item.id]: e.target.value },
                                            } : prev)}
                                            className="h-8 w-full rounded-md border border-border bg-background px-2.5 text-xs text-foreground focus:border-primary focus:outline-none"
                                        />
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <Button variant="outline" size="sm" onClick={() => setDraft(null)}>
                                {t("channelSearch.cancel")}
                            </Button>
                            <Button
                                size="sm"
                                disabled={submitting}
                                onClick={() => void confirmDraftDownload()}
                            >
                                {submitting ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Download className="mr-1.5 h-3.5 w-3.5" />}
                                {t("channelSearch.confirmDownload")}
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
