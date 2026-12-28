import bigInt from 'big-integer';
import { Api } from 'telegram';
import { extractFileInfo, getEstimatedFileSize } from '../utils/telegramMedia.js';
import { telegramAccountRepository, type TelegramUserAccountRecord } from './telegramAccountRepository.js';
import { telegramAccountStopReason } from './telegramAccountSafety.js';
import { stopTelegramAccountForError } from './telegramMultiAccountRuntime.js';
import { telegramUserClientPool } from './telegramUserClientPool.js';

export interface TelegramGlobalSearchCursor {
    offsetRate: number;
    offsetPeerChannelId?: string;
    offsetPeerAccessHash?: string;
    offsetId: number;
}

export interface TelegramGlobalVideoSearchRequest {
    query: string;
    accountId?: string;
    limit?: number;
    cursors?: Record<string, TelegramGlobalSearchCursor>;
}

export interface TelegramChannelVideoSearchItem {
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

export interface TelegramSearchAccountWarning {
    accountId: string;
    accountLabel: string;
    reason: 'cooldown' | 'expired' | 'busy' | 'offline' | 'error';
    message: string;
    cooldownSeconds?: number;
}

export interface TelegramGlobalVideoSearchResult {
    query: string;
    items: TelegramChannelVideoSearchItem[];
    nextCursors: Record<string, TelegramGlobalSearchCursor>;
    hasMore: boolean;
    searchedAccountIds: string[];
    warnings: TelegramSearchAccountWarning[];
}

export interface TelegramSearchClientLike {
    invoke(request: Api.messages.SearchGlobal | Api.messages.Search): Promise<any>;
    getDialogs?(params?: { limit?: number }): Promise<any[]>;
}

export interface TelegramLeasedSearchAccount {
    accountId: string;
    client: TelegramSearchClientLike;
    release(): void;
}

export interface TelegramGlobalSearchDeps {
    listEnabledAccounts(): Promise<TelegramUserAccountRecord[]>;
    acquireAccount(accountId: string): TelegramLeasedSearchAccount | null | Promise<TelegramLeasedSearchAccount | null>;
    stopAccountForError(accountId: string, error: unknown): Promise<void>;
    now?: () => number;
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const VIDEO_EXT_PATTERN = /\.(mp4|mkv|mov|webm|avi|m4v|flv|ts|m2ts|wmv|mpeg|mpg|3gp)$/i;

function formatAccountLabel(account: Pick<TelegramUserAccountRecord, 'displayName' | 'username' | 'id'>): string {
    if (account.displayName?.trim()) return account.displayName.trim();
    if (account.username?.trim()) return `@${account.username.trim().replace(/^@/, '')}`;
    return account.id.slice(0, 8);
}

function getPeerChannelId(peer: any): string | null {
    if (!peer) return null;
    const raw = peer.channelId ?? peer.channel_id;
    if (raw === undefined || raw === null) return null;
    const id = String(raw).trim();
    return /^\d+$/.test(id) ? id : null;
}

function extractVideoDuration(message: Api.Message): number | undefined {
    const doc = (message as any)?.document || (message as any)?.video || (message as any)?.media?.document;
    const attrs = Array.isArray(doc?.attributes) ? doc.attributes : [];
    const videoAttr = attrs.find((attr: any) => attr?.className === 'DocumentAttributeVideo');
    const duration = Number(videoAttr?.duration);
    return Number.isFinite(duration) && duration > 0 ? Math.round(duration) : undefined;
}

function isAnimatedGif(message: Api.Message): boolean {
    const doc = (message as any)?.document || (message as any)?.video || (message as any)?.media?.document;
    const attrs = Array.isArray(doc?.attributes) ? doc.attributes : [];
    return attrs.some((attr: any) => attr?.className === 'DocumentAttributeAnimated');
}

export function isSearchableChannelVideoMessage(message: Api.Message): boolean {
    if (!message || !message.media || (message as any).sticker || isAnimatedGif(message)) return false;
    const fileInfo = extractFileInfo(message);
    if (!fileInfo) return false;
    if (fileInfo.mimeType.toLowerCase().startsWith('video/')) return true;
    if (VIDEO_EXT_PATTERN.test(fileInfo.fileName)) return true;
    const doc = (message as any)?.document || (message as any)?.video || (message as any)?.media?.document;
    const attrs = Array.isArray(doc?.attributes) ? doc.attributes : [];
    return attrs.some((attr: any) => attr?.className === 'DocumentAttributeVideo');
}

function hasChannelDiscussionComments(message: Api.Message): boolean {
    const replies = (message as any)?.replies;
    return Boolean(replies?.comments) && Number(replies?.replies || 0) > 0;
}

function hasChannelMediaGroup(message: Api.Message): boolean {
    const groupedId = (message as any)?.groupedId ?? (message as any)?.grouped_id;
    return groupedId !== undefined && groupedId !== null && String(groupedId).trim() !== '';
}

function hasChannelPhotoMedia(message: Api.Message): boolean {
    const media = (message as any)?.media;
    return Boolean(media && (media.className === 'MessageMediaPhoto' || media.photo));
}

export function isSearchableChannelPostCandidate(message: Api.Message): boolean {
    if (!message || (message as any).sticker || isAnimatedGif(message)) return false;
    if (isSearchableChannelVideoMessage(message)) return true;
    const caption = String((message as any).message || '').trim();
    if (!caption) return false;
    return hasChannelMediaGroup(message) || hasChannelDiscussionComments(message) || hasChannelPhotoMedia(message);
}

function buildOffsetPeer(cursor?: TelegramGlobalSearchCursor): Api.TypeInputPeer {
    if (cursor?.offsetPeerChannelId && /^\d+$/.test(cursor.offsetPeerChannelId)) {
        const accessHash = cursor.offsetPeerAccessHash && /^-?\d+$/.test(cursor.offsetPeerAccessHash)
            ? bigInt(cursor.offsetPeerAccessHash)
            : bigInt.zero;
        return new Api.InputPeerChannel({
            channelId: bigInt(cursor.offsetPeerChannelId),
            accessHash,
        });
    }
    return new Api.InputPeerEmpty();
}

export async function searchTelegramChannelVideosWithDeps(
    request: TelegramGlobalVideoSearchRequest,
    deps: TelegramGlobalSearchDeps,
): Promise<TelegramGlobalVideoSearchResult> {
    const query = String(request.query || '').trim();
    const limit = Math.max(1, Math.min(MAX_LIMIT, Math.floor(Number(request.limit) || DEFAULT_LIMIT)));
    const now = deps.now ?? Date.now;
    const cursors = request.cursors || {};
    const requestedAccountId = request.accountId?.trim() || undefined;

    if (!query) {
        return { query: '', items: [], nextCursors: {}, hasMore: false, searchedAccountIds: [], warnings: [] };
    }

    const enabledAccounts = await deps.listEnabledAccounts();
    const targetAccounts = requestedAccountId
        ? enabledAccounts.filter(account => account.id === requestedAccountId)
        : enabledAccounts;

    const deduped = new Map<string, TelegramChannelVideoSearchItem>();
    const nextCursors: Record<string, TelegramGlobalSearchCursor> = {};
    const searchedAccountIds: string[] = [];
    const warnings: TelegramSearchAccountWarning[] = [];

    for (const account of targetAccounts) {
        const accountLabel = formatAccountLabel(account);
        if (request.cursors && !cursors[account.id]) {
            continue;
        }
        if (account.healthState === 'session_expired') {
            warnings.push({
                accountId: account.id,
                accountLabel,
                reason: 'expired',
                message: '账号会话已失效，已跳过',
            });
            continue;
        }
        const cooldownUntilMs = account.cooldownUntil ? new Date(account.cooldownUntil).getTime() : 0;
        if (cooldownUntilMs > now()) {
            const cooldownSeconds = Math.max(1, Math.ceil((cooldownUntilMs - now()) / 1000));
            warnings.push({
                accountId: account.id,
                accountLabel,
                reason: 'cooldown',
                cooldownSeconds,
                message: `账号冷却中（剩余 ${cooldownSeconds} 秒），已自动跳过`,
            });
            continue;
        }

        const leased = await deps.acquireAccount(account.id);
        if (!leased) {
            warnings.push({
                accountId: account.id,
                accountLabel,
                reason: 'offline',
                message: '账号正在连接或暂时离线，已跳过（请稍后重试）',
            });
            continue;
        }

        try {
            const cursor = cursors[account.id];
            const response = await leased.client.invoke(new Api.messages.SearchGlobal({
                broadcastsOnly: true,
                q: query,
                filter: new Api.InputMessagesFilterEmpty(),
                minDate: 0,
                maxDate: 0,
                offsetRate: cursor?.offsetRate || 0,
                offsetPeer: buildOffsetPeer(cursor),
                offsetId: cursor?.offsetId || 0,
                limit,
            }));

            searchedAccountIds.push(account.id);
            const rawMessages: Api.Message[] = Array.isArray(response?.messages) ? response.messages : [];
            const chats = new Map<string, any>();
            for (const chat of Array.isArray(response?.chats) ? response.chats : []) {
                if (chat?.id !== undefined && chat?.id !== null) {
                    chats.set(String(chat.id), chat);
                }
            }

            let lastChannelMessage: { channelId: string; accessHash?: string; messageId: number; date: number } | null = null;
            let matchedForAccount = 0;

            const collectMatchedMessage = (message: Api.Message, chat: any, channelId: string) => {
                const isDirectVideo = isSearchableChannelVideoMessage(message);
                if (!isDirectVideo && !isSearchableChannelPostCandidate(message)) return;
                const fileInfo = extractFileInfo(message);
                if (isDirectVideo && !fileInfo) return;

                const username = typeof chat?.username === 'string' && chat.username.trim()
                    ? chat.username.trim().replace(/^@/, '')
                    : undefined;
                const source = username ? `@${username}` : `-100${channelId}`;
                const key = `${source.toLowerCase()}:${message.id}`;
                if (deduped.has(key)) return;

                const channelTitle = String(chat?.title || (username ? `@${username}` : `Channel ${channelId}`));
                const link = username
                    ? `https://t.me/${username}/${message.id}`
                    : `https://t.me/c/${channelId}/${message.id}`;
                const caption = String((message as any).message || '').trim().slice(0, 300);
                const firstLine = caption.split(/\r?\n/)[0]?.trim().slice(0, 72);
                const displayName = isDirectVideo
                    ? fileInfo!.fileName
                    : (firstLine || fileInfo?.fileName || `Post #${message.id}`);

                deduped.set(key, {
                    id: `${source}:${message.id}`,
                    source,
                    channelId,
                    channelTitle,
                    ...(username ? { channelUsername: username } : {}),
                    messageId: message.id,
                    date: Number(message.date) || 0,
                    fileName: displayName,
                    mimeType: fileInfo?.mimeType || 'video/mp4',
                    size: isDirectVideo ? getEstimatedFileSize(message) : 0,
                    duration: extractVideoDuration(message),
                    caption,
                    link,
                    accountId: account.id,
                    accountLabel,
                });
                matchedForAccount += 1;
            };

            for (const message of rawMessages) {
                if (!message || typeof message.id !== 'number' || message.id <= 0) continue;
                const channelId = getPeerChannelId((message as any).peerId);
                if (!channelId) continue;
                const chat = chats.get(channelId);
                // Strictly keep broadcast channels (exclude megagroups unless broadcast flag is set).
                if (chat && chat.broadcast === false) continue;

                const accessHash = chat?.accessHash !== undefined && chat?.accessHash !== null
                    ? String(chat.accessHash)
                    : undefined;
                lastChannelMessage = {
                    channelId,
                    accessHash,
                    messageId: message.id,
                    date: Number(message.date) || 0,
                };
                collectMatchedMessage(message, chat, channelId);
            }

            if (rawMessages.length >= limit && lastChannelMessage) {
                const nextRate = Number(response?.nextRate);
                nextCursors[account.id] = {
                    offsetRate: Number.isFinite(nextRate) && nextRate > 0 ? nextRate : lastChannelMessage.date,
                    offsetPeerChannelId: lastChannelMessage.channelId,
                    offsetPeerAccessHash: lastChannelMessage.accessHash,
                    offsetId: lastChannelMessage.messageId,
                };
            }

            // Fallback: Telegram SearchGlobal often misses CJK substrings or archived/muted channels
            // that per-channel messages.Search finds directly.
            if (!cursor && matchedForAccount === 0 && typeof leased.client.getDialogs === 'function') {
                const dialogs = await leased.client.getDialogs({ limit: 100 });
                const channels = (Array.isArray(dialogs) ? dialogs : []).filter((dialog: any) => {
                    const entity = dialog?.entity;
                    return Boolean(entity && entity.className === 'Channel' && entity.broadcast !== false && dialog?.inputEntity);
                });
                for (const dialog of channels) {
                    if (deduped.size >= limit) break;
                    const entity = dialog.entity;
                    const channelId = String(entity.id ?? '').trim();
                    if (!/^\d+$/.test(channelId)) continue;
                    const channelResp = await leased.client.invoke(new Api.messages.Search({
                        peer: dialog.inputEntity,
                        q: query,
                        filter: new Api.InputMessagesFilterEmpty(),
                        minDate: 0,
                        maxDate: 0,
                        offsetId: 0,
                        addOffset: 0,
                        limit: Math.min(10, limit),
                        maxId: 0,
                        minId: 0,
                        hash: bigInt.zero,
                    }));
                    const channelMsgs: Api.Message[] = Array.isArray(channelResp?.messages) ? channelResp.messages : [];
                    for (const message of channelMsgs) {
                        if (!message || typeof message.id !== 'number' || message.id <= 0) continue;
                        collectMatchedMessage(message, entity, channelId);
                    }
                }
            }
        } catch (error) {
            await deps.stopAccountForError(account.id, error).catch(() => undefined);
            const stop = telegramAccountStopReason(error);
            if (stop?.kind === 'cooldown') {
                warnings.push({
                    accountId: account.id,
                    accountLabel,
                    reason: 'cooldown',
                    cooldownSeconds: stop.seconds,
                    message: `触发 Telegram 限流，已进入冷却（${stop.seconds} 秒）`,
                });
            } else if (stop?.kind === 'expired') {
                warnings.push({
                    accountId: account.id,
                    accountLabel,
                    reason: 'expired',
                    message: '账号授权已失效，需要重新登录',
                });
            } else {
                warnings.push({
                    accountId: account.id,
                    accountLabel,
                    reason: 'error',
                    message: error instanceof Error ? error.message : String(error),
                });
            }
        } finally {
            leased.release();
        }
    }

    const items = [...deduped.values()].sort((left, right) => right.date - left.date || right.messageId - left.messageId);
    return {
        query,
        items,
        nextCursors,
        hasMore: Object.keys(nextCursors).length > 0,
        searchedAccountIds,
        warnings,
    };
}

export async function searchTelegramChannelVideos(
    request: TelegramGlobalVideoSearchRequest,
): Promise<TelegramGlobalVideoSearchResult> {
    return searchTelegramChannelVideosWithDeps(request, {
        listEnabledAccounts: () => telegramAccountRepository.listEnabledAccounts(),
        acquireAccount: async accountId => {
            const leased = telegramUserClientPool.acquireAccount(accountId);
            if (leased) return leased;
            const client = telegramUserClientPool.getAccountClient(accountId);
            if (client) return { accountId, client, release: () => undefined };
            const connectedClient = await telegramUserClientPool.ensureAccountConnected(accountId, 15_000);
            if (!connectedClient) return null;
            const leasedAfterConnect = telegramUserClientPool.acquireAccount(accountId);
            if (leasedAfterConnect) return leasedAfterConnect;
            return { accountId, client: connectedClient, release: () => undefined };
        },
        stopAccountForError: (accountId, error) => stopTelegramAccountForError(accountId, error),
    });
}
