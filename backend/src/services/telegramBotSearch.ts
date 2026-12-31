import { randomUUID } from 'node:crypto';
import { Api } from 'telegram';
import { DEFAULT_LOCALE, type TelegramLocale } from '../i18n/telegram.js';
import type {
    TelegramChannelVideoSearchItem,
    TelegramGlobalSearchCursor,
    TelegramSearchAccountWarning,
} from './telegramGlobalSearch.js';

export const BOT_SEARCH_PAGE_SIZE = 5;
export const BOT_SEARCH_SHORTCUT_ZH = '🔎 频道搜索';
export const BOT_SEARCH_SHORTCUT_EN = '🔎 Channel search';
const SESSION_TTL_MS = 15 * 60_000;
const SEARCH_PROMPT_TTL_MS = 5 * 60_000;

export function isBotSearchShortcutText(text: string): boolean {
    const trimmed = text.trim();
    return trimmed === BOT_SEARCH_SHORTCUT_ZH || trimmed === BOT_SEARCH_SHORTCUT_EN;
}

export function buildBotSearchShortcutKeyboard(locale: TelegramLocale = DEFAULT_LOCALE): Api.ReplyKeyboardMarkup {
    return new Api.ReplyKeyboardMarkup({
        resize: true,
        persistent: true,
        rows: [
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButton({
                        text: locale === 'en' ? BOT_SEARCH_SHORTCUT_EN : BOT_SEARCH_SHORTCUT_ZH,
                    }),
                ],
            }),
        ],
    });
}

export interface BotSearchPendingDownload {
    mode: 'all' | 'single';
    itemIds: string[];
    selectedIds?: string[];
}

export interface BotSearchSession {
    token: string;
    scope: string;
    query: string;
    folder: string;
    customFileName?: string;
    pendingDownload?: BotSearchPendingDownload;
    items: TelegramChannelVideoSearchItem[];
    nextCursors: Record<string, TelegramGlobalSearchCursor>;
    hasMore: boolean;
    warnings: TelegramSearchAccountWarning[];
    page: number;
    queuedIds: Set<string>;
    messageId?: number;
    peer?: Api.TypePeer;
    expiresAt: number;
}

export class TelegramBotSearchSessions {
    private sessions = new Map<string, BotSearchSession>();
    private pendingFolderInputs = new Map<string, { token: string; expiresAt: number }>();
    private pendingFileNameInputs = new Map<string, { token: string; expiresAt: number }>();
    private pendingSearchQueries = new Map<string, number>();
    constructor(private now = Date.now) {}

    private prune(now: number) {
        for (const [token, session] of this.sessions) {
            if (session.expiresAt <= now) this.sessions.delete(token);
        }
        for (const [scope, pending] of this.pendingFolderInputs) {
            if (pending.expiresAt <= now || !this.sessions.has(pending.token)) {
                this.pendingFolderInputs.delete(scope);
            }
        }
        for (const [scope, pending] of this.pendingFileNameInputs) {
            if (pending.expiresAt <= now || !this.sessions.has(pending.token)) {
                this.pendingFileNameInputs.delete(scope);
            }
        }
        for (const [scope, expiresAt] of this.pendingSearchQueries) {
            if (expiresAt <= now) this.pendingSearchQueries.delete(scope);
        }
    }

    setPendingSearchQuery(scope: string): void {
        const now = this.now();
        this.prune(now);
        this.pendingFolderInputs.delete(scope);
        this.pendingFileNameInputs.delete(scope);
        this.pendingSearchQueries.set(scope, now + SEARCH_PROMPT_TTL_MS);
    }

    consumePendingSearchQuery(scope: string): boolean {
        const now = this.now();
        this.prune(now);
        const expiresAt = this.pendingSearchQueries.get(scope);
        if (!expiresAt || expiresAt <= now) return false;
        this.pendingSearchQueries.delete(scope);
        return true;
    }

    clearPendingSearchQuery(scope: string): void {
        this.pendingSearchQueries.delete(scope);
    }

    create(input: {
        scope: string;
        query: string;
        folder: string;
        items: TelegramChannelVideoSearchItem[];
        nextCursors: Record<string, TelegramGlobalSearchCursor>;
        hasMore: boolean;
        warnings: TelegramSearchAccountWarning[];
    }): BotSearchSession {
        const now = this.now();
        this.prune(now);
        const token = randomUUID().replaceAll('-', '').slice(0, 16);
        const session: BotSearchSession = {
            token,
            scope: input.scope,
            query: input.query,
            folder: input.folder,
            items: [...input.items],
            nextCursors: { ...input.nextCursors },
            hasMore: input.hasMore,
            warnings: [...input.warnings],
            page: 0,
            queuedIds: new Set<string>(),
            expiresAt: now + SESSION_TTL_MS,
        };
        this.sessions.set(token, session);
        return session;
    }

    get(token: string, scope: string): BotSearchSession | null {
        const now = this.now();
        this.prune(now);
        const session = this.sessions.get(token);
        if (!session || session.scope !== scope || session.expiresAt <= now) return null;
        session.expiresAt = now + SESSION_TTL_MS;
        return session;
    }

    setPendingFolderInput(scope: string, token: string): void {
        const now = this.now();
        this.prune(now);
        this.pendingFileNameInputs.delete(scope);
        this.pendingFolderInputs.set(scope, { token, expiresAt: now + SESSION_TTL_MS });
    }

    consumePendingFolderInput(scope: string): BotSearchSession | null {
        const now = this.now();
        this.prune(now);
        const pending = this.pendingFolderInputs.get(scope);
        if (!pending) return null;
        this.pendingFolderInputs.delete(scope);
        return this.get(pending.token, scope);
    }

    clearPendingFolderInput(scope: string): void {
        this.pendingFolderInputs.delete(scope);
    }

    setPendingFileNameInput(scope: string, token: string): void {
        const now = this.now();
        this.prune(now);
        this.pendingFolderInputs.delete(scope);
        this.pendingFileNameInputs.set(scope, { token, expiresAt: now + SESSION_TTL_MS });
    }

    consumePendingFileNameInput(scope: string): BotSearchSession | null {
        const now = this.now();
        this.prune(now);
        const pending = this.pendingFileNameInputs.get(scope);
        if (!pending) return null;
        this.pendingFileNameInputs.delete(scope);
        return this.get(pending.token, scope);
    }

    clearPendingFileNameInput(scope: string): void {
        this.pendingFileNameInputs.delete(scope);
    }

    appendPage(
        session: BotSearchSession,
        items: TelegramChannelVideoSearchItem[],
        nextCursors: Record<string, TelegramGlobalSearchCursor>,
        hasMore: boolean,
        warnings: TelegramSearchAccountWarning[],
    ): number {
        const seen = new Set(session.items.map(item => item.id.toLowerCase()));
        let added = 0;
        for (const item of items) {
            const key = item.id.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            session.items.push(item);
            added++;
        }
        session.nextCursors = { ...nextCursors };
        session.hasMore = hasMore;
        session.warnings = [...warnings];
        session.expiresAt = this.now() + SESSION_TTL_MS;
        return added;
    }
}

export function formatBotSearchBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return '';
    if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
}

export function formatBotSearchDuration(seconds?: number): string {
    if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function getBotSearchPageItems(session: BotSearchSession): TelegramChannelVideoSearchItem[] {
    const start = session.page * BOT_SEARCH_PAGE_SIZE;
    return session.items.slice(start, start + BOT_SEARCH_PAGE_SIZE);
}

export function buildBotSearchPageView(
    session: BotSearchSession,
    locale: TelegramLocale = DEFAULT_LOCALE,
): { message: string; buttons?: Api.ReplyInlineMarkup } {
    const isEn = locale === 'en';
    if (session.pendingDownload) {
        const byId = new Map(session.items.map(item => [item.id, item]));
        const candidates = session.pendingDownload.itemIds
            .map(id => byId.get(id))
            .filter((item): item is TelegramChannelVideoSearchItem => Boolean(item) && !session.queuedIds.has(item!.id));
        if (candidates.length > 0) {
            const selectedSet = new Set(session.pendingDownload.selectedIds ?? candidates.map(item => item.id));
            const selectedCount = candidates.filter(item => selectedSet.has(item.id)).length;
            const isBatch = candidates.length > 1;
            const title = isEn
                ? (isBatch ? `📦 Confirm download (${selectedCount}/${candidates.length} selected)` : '📄 Confirm download')
                : (isBatch ? `📦 确认下载（已选 ${selectedCount}/${candidates.length} 项）` : '📄 确认下载');
            const folderLine = isEn ? `📁 Save folder: ${session.folder}` : `📁 保存目录：${session.folder}`;
            const namingLine = session.customFileName
                ? (isEn
                    ? (selectedCount > 1 ? `📝 File naming: prefix "${session.customFileName}" (auto-numbered)` : `📝 File name: ${session.customFileName}`)
                    : (selectedCount > 1 ? `📝 文件命名：自定义前缀「${session.customFileName}」（自动编号）` : `📝 文件命名：${session.customFileName}`))
                : (isEn ? '📝 File naming: Keep original filename' : '📝 文件命名：保留原文件名');
            const lines: string[] = [title, folderLine, namingLine, ''];
            candidates.forEach((item, index) => {
                const checked = selectedSet.has(item.id);
                const meta = [formatBotSearchBytes(item.size), formatBotSearchDuration(item.duration)].filter(Boolean).join(' · ');
                const captionTitle = item.caption ? item.caption.split(/\r?\n/)[0]?.trim().slice(0, 60) : '';
                const headline = captionTitle && captionTitle !== item.fileName
                    ? `${captionTitle} (${item.fileName})`
                    : item.fileName;
                lines.push(`${index + 1}. ${isBatch ? `${checked ? '✅' : '⬜'} ` : ''}${headline}${meta ? ` · ${meta}` : ''}`);
            });
            const rows: Api.KeyboardButtonRow[] = [];
            if (isBatch) {
                for (let start = 0; start < candidates.length; start += 5) {
                    const chunk = candidates.slice(start, start + 5);
                    rows.push(new Api.KeyboardButtonRow({
                        buttons: chunk.map((item, offset) => {
                            const idx = start + offset;
                            const checked = selectedSet.has(item.id);
                            return new Api.KeyboardButtonCallback({
                                text: `${checked ? '✅' : '⬜'} ${idx + 1}`,
                                data: Buffer.from(`gsearch_${session.token}_toggle_${idx}`),
                            });
                        }),
                    }));
                }
            }
            rows.push(
                new Api.KeyboardButtonRow({
                    buttons: [
                        new Api.KeyboardButtonCallback({
                            text: isEn
                                ? (isBatch ? `✅ Start download (${selectedCount})` : '✅ Start download')
                                : (isBatch ? `✅ 立即开始下载 (${selectedCount})` : '✅ 立即开始下载'),
                            data: Buffer.from(`gsearch_${session.token}_confirm`),
                        }),
                        new Api.KeyboardButtonCallback({
                            text: isEn ? '↩️ Back' : '↩️ 返回列表',
                            data: Buffer.from(`gsearch_${session.token}_back`),
                        }),
                    ],
                }),
                new Api.KeyboardButtonRow({
                    buttons: [
                        new Api.KeyboardButtonCallback({
                            text: isEn ? '📁 Change folder' : '📁 修改目录',
                            data: Buffer.from(`gsearch_${session.token}_folder`),
                        }),
                        new Api.KeyboardButtonCallback({
                            text: isEn ? '✏️ Custom filename' : '✏️ 自定义文件名',
                            data: Buffer.from(`gsearch_${session.token}_rename`),
                        }),
                    ],
                }),
            );
            return { message: lines.join('\n'), buttons: new Api.ReplyInlineMarkup({ rows }) };
        }
        session.pendingDownload = undefined;
    }

    const totalPages = Math.max(1, Math.ceil(session.items.length / BOT_SEARCH_PAGE_SIZE));
    const page = Math.max(0, Math.min(session.page, totalPages - 1));
    session.page = page;
    const slice = getBotSearchPageItems(session);

    const header = isEn
        ? `🔎 Channel video search: "${session.query}" (Page ${page + 1}/${totalPages}${session.hasMore ? '+' : ''})`
        : `🔎 频道视频搜索：「${session.query}」（第 ${page + 1}/${totalPages}${session.hasMore ? '+' : ''} 页）`;
    const folderLine = isEn
        ? `📁 Save folder: ${session.folder}`
        : `📁 保存目录：${session.folder}`;

    const lines: string[] = [header, folderLine, ''];
    if (slice.length === 0) {
        lines.push(isEn ? 'No matching channel videos found.' : '未在已加入的频道中找到匹配视频。');
    } else {
        slice.forEach((item, index) => {
            const meta = [formatBotSearchBytes(item.size), formatBotSearchDuration(item.duration)].filter(Boolean).join(' · ');
            const snippet = item.caption ? item.caption.replace(/\s+/g, ' ').slice(0, 72) : '';
            lines.push(`${index + 1}. ${item.fileName}${meta ? ` (${meta})` : ''}`);
            lines.push(`   📢 ${item.channelTitle} · ${item.link}`);
            if (snippet) lines.push(`   ${snippet}`);
        });
    }

    if (session.warnings.length > 0) {
        lines.push('');
        const warnText = session.warnings.map(w => `${w.accountLabel}: ${w.message}`).join('；');
        lines.push(isEn ? `⚠️ ${warnText}` : `⚠️ ${warnText}`);
    }

    const rows: Api.KeyboardButtonRow[] = [];
    if (slice.length > 0) {
        rows.push(new Api.KeyboardButtonRow({
            buttons: slice.map((item, index) => {
                const done = session.queuedIds.has(item.id);
                return new Api.KeyboardButtonCallback({
                    text: done ? `✅ ${index + 1}` : `⬇ ${index + 1}`,
                    data: Buffer.from(`gsearch_${session.token}_dl_${index}`),
                });
            }),
        }));
        rows.push(new Api.KeyboardButtonRow({
            buttons: [
                new Api.KeyboardButtonCallback({
                    text: isEn ? `📦 Download page (${slice.length})` : `📦 下载本页全部 (${slice.length})`,
                    data: Buffer.from(`gsearch_${session.token}_all`),
                }),
                new Api.KeyboardButtonCallback({
                    text: isEn ? '📁 Change folder' : '📁 修改目录',
                    data: Buffer.from(`gsearch_${session.token}_folder`),
                }),
            ],
        }));
    }

    const navButtons: Api.KeyboardButtonCallback[] = [];
    if (page > 0) {
        navButtons.push(new Api.KeyboardButtonCallback({
            text: isEn ? '⬅ Prev' : '⬅ 上一页',
            data: Buffer.from(`gsearch_${session.token}_prev`),
        }));
    }
    if (page + 1 < totalPages || session.hasMore) {
        navButtons.push(new Api.KeyboardButtonCallback({
            text: isEn ? 'Next ➡' : '下一页 ➡',
            data: Buffer.from(`gsearch_${session.token}_next`),
        }));
    }
    if (navButtons.length > 0) {
        rows.push(new Api.KeyboardButtonRow({ buttons: navButtons }));
    }

    return {
        message: lines.join('\n'),
        buttons: rows.length > 0 ? new Api.ReplyInlineMarkup({ rows }) : undefined,
    };
}
