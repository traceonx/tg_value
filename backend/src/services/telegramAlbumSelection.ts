import { randomUUID } from 'node:crypto';
import { Api, type TelegramClient } from 'telegram';
import { DEFAULT_LOCALE, formatBytes, type TelegramLocale } from '../i18n/telegram.js';
import { extractFileInfo, getDownloadableMedia, getEstimatedFileSize, isTelegramPhotoMedia } from '../utils/telegramMedia.js';
import { resolveTelegramCommentLink } from './telegramCommentLink.js';
import {
    expandTelegramMediaGroupMessages,
    shouldExpandTelegramMediaGroup,
    type TelegramMediaGroupExpandMode,
} from './telegramMediaGroup.js';

export type AlbumItemKind = 'video' | 'photo' | 'file';

export interface AlbumSelectableItem {
    id: number;
    name: string;
    size: number;
    duration?: number;
    kind: AlbumItemKind;
}

export interface AlbumSelectionSession<TContext = unknown> {
    token: string;
    scope: string;
    mode: 'choice' | 'select';
    resolvedSource: string;
    folderLabel: string;
    caption?: string;
    items: AlbumSelectableItem[];
    selectedIds: Set<number>;
    context: TContext;
    expiresAt: number;
}

const ALBUM_SELECTION_TTL_MS = 15 * 60_000;

function extractVideoDuration(message: Api.Message): number | undefined {
    const doc = (message.document || (message.media as any)?.document) as Api.Document | undefined;
    const attrs = Array.isArray(doc?.attributes) ? doc.attributes : [];
    const videoAttr = attrs.find((attr: any) => attr instanceof Api.DocumentAttributeVideo || attr?.className === 'DocumentAttributeVideo') as any;
    const duration = Number(videoAttr?.duration);
    return Number.isFinite(duration) && duration > 0 ? Math.round(duration) : undefined;
}

function formatDuration(seconds?: number): string {
    if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
    const total = Math.round(seconds);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function classifyAlbumItem(message: Api.Message, mimeType: string): AlbumItemKind {
    const media = getDownloadableMedia(message);
    if (isTelegramPhotoMedia(media)) return 'photo';
    const hasVideoAttr = message.document instanceof Api.Document
        && message.document.attributes.some(attr => attr instanceof Api.DocumentAttributeVideo);
    if (mimeType.startsWith('video/') || hasVideoAttr) return 'video';
    return 'file';
}

export async function scanAlbumItemsForLink(
    client: Pick<TelegramClient, 'getMessages' | 'invoke'>,
    source: string,
    messageId: number,
    commentId: number | undefined,
    mode: TelegramMediaGroupExpandMode,
): Promise<{ resolvedSource: string; items: AlbumSelectableItem[]; caption?: string } | null> {
    if (mode === 'none') return null;
    let resolvedSource = source.startsWith('@') || /^-?\d+$/.test(source) || /^https?:\/\//i.test(source)
        ? source
        : `@${source}`;
    let targetId = messageId;
    if (commentId !== undefined) {
        const resolved = await resolveTelegramCommentLink(client, resolvedSource, messageId, commentId);
        resolvedSource = resolved.source;
        targetId = resolved.messageId;
    }

    const fetched = await client.getMessages(resolvedSource as any, { ids: [targetId] });
    const seed = fetched.find(msg => msg instanceof Api.Message && msg.id === targetId);
    if (!seed || !shouldExpandTelegramMediaGroup(seed, mode)) return null;

    const expanded = await expandTelegramMediaGroupMessages(client, resolvedSource as any, seed, mode);
    const items: AlbumSelectableItem[] = [];
    for (const msg of expanded.messages) {
        const info = extractFileInfo(msg);
        if (!info) continue;
        const kind = classifyAlbumItem(msg, info.mimeType);
        const firstCaptionLine = msg.message?.split(/\r?\n/)[0]?.trim();
        const displayName = (info.generatedName && firstCaptionLine ? firstCaptionLine : info.fileName)
            .replace(/[\r\n\t]/g, ' ')
            .slice(0, 60);
        const duration = extractVideoDuration(msg);
        items.push({
            id: msg.id,
            name: displayName,
            size: getEstimatedFileSize(msg),
            ...(duration !== undefined ? { duration } : {}),
            kind,
        });
    }
    if (items.length <= 1) return null;
    return {
        resolvedSource,
        items,
        ...(expanded.sharedCaption ? { caption: expanded.sharedCaption } : {}),
    };
}

export class TelegramAlbumSelectionStore<TContext = unknown> {
    private sessions = new Map<string, AlbumSelectionSession<TContext>>();
    constructor(private now = Date.now) {}

    private prune(now: number) {
        for (const [token, session] of this.sessions) {
            if (session.expiresAt <= now) this.sessions.delete(token);
        }
    }

    create(input: {
        scope: string;
        resolvedSource: string;
        folderLabel: string;
        caption?: string;
        items: AlbumSelectableItem[];
        context: TContext;
    }): AlbumSelectionSession<TContext> {
        const now = this.now();
        this.prune(now);
        while (this.sessions.size >= 500) {
            this.sessions.delete(this.sessions.keys().next().value!);
        }
        const token = randomUUID().replaceAll('-', '').slice(0, 16);
        const session: AlbumSelectionSession<TContext> = {
            token,
            scope: input.scope,
            mode: 'choice',
            resolvedSource: input.resolvedSource,
            folderLabel: input.folderLabel,
            ...(input.caption ? { caption: input.caption } : {}),
            items: [...input.items],
            selectedIds: new Set<number>(),
            context: input.context,
            expiresAt: now + ALBUM_SELECTION_TTL_MS,
        };
        this.sessions.set(token, session);
        return session;
    }

    get(token: string, scope: string): AlbumSelectionSession<TContext> | null {
        const now = this.now();
        this.prune(now);
        const session = this.sessions.get(token);
        if (!session || session.scope !== scope || session.expiresAt <= now) return null;
        session.expiresAt = now + ALBUM_SELECTION_TTL_MS;
        return session;
    }

    consume(token: string, scope: string): AlbumSelectionSession<TContext> | null {
        const session = this.get(token, scope);
        if (!session) return null;
        this.sessions.delete(token);
        return session;
    }
}

function kindEmoji(kind: AlbumItemKind): string {
    if (kind === 'video') return '🎬';
    if (kind === 'photo') return '🖼';
    return '📄';
}

export function buildAlbumSelectionView(
    session: AlbumSelectionSession<any>,
    locale: TelegramLocale = DEFAULT_LOCALE,
): { message: string; parseMode: false; buttons: Api.ReplyInlineMarkup } {
    const isEn = locale === 'en';
    const videoCount = session.items.filter(item => item.kind === 'video').length;
    const captionPreview = session.caption
        ? session.caption.replace(/\s+/g, ' ').trim().slice(0, 80)
        : '';

    if (session.mode === 'choice') {
        const header = isEn
            ? `📦 Album detected (${session.items.length} files${videoCount > 0 ? `, ${videoCount} video(s)` : ''})`
            : `📦 发现多文件主题帖（共 ${session.items.length} 个文件${videoCount > 0 ? `，含 ${videoCount} 个视频` : ''}）`;
        const folderLine = isEn ? `📁 Save folder: ${session.folderLabel}` : `📁 保存目录：${session.folderLabel}`;
        const lines = [header, folderLine];
        if (captionPreview) lines.push(`📝 ${captionPreview}`);
        lines.push('', isEn ? 'Choose how to download:' : '请选择下载方式：');
        const rows = [
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({
                        text: isEn ? `⬇️ Download all (${session.items.length})` : `⬇️ 下载全部 (${session.items.length})`,
                        data: Buffer.from(`ag_${session.token}_all`),
                    }),
                    new Api.KeyboardButtonCallback({
                        text: isEn ? '📋 Select files' : '📋 选择部分下载',
                        data: Buffer.from(`ag_${session.token}_pick`),
                    }),
                ],
            }),
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({
                        text: isEn ? '❌ Cancel' : '❌ 取消',
                        data: Buffer.from(`ag_${session.token}_cancel`),
                    }),
                ],
            }),
        ];
        return { message: lines.join('\n'), parseMode: false as const, buttons: new Api.ReplyInlineMarkup({ rows }) };
    }

    const selectedCount = session.selectedIds.size;
    const header = isEn
        ? `📋 Select files to download (${selectedCount}/${session.items.length} selected)`
        : `📋 请选择要下载的文件（已选 ${selectedCount}/${session.items.length}）`;
    const folderLine = isEn ? `📁 Save folder: ${session.folderLabel}` : `📁 保存目录：${session.folderLabel}`;
    const lines = [header, folderLine, ''];
    session.items.forEach((item, index) => {
        const checked = session.selectedIds.has(item.id);
        const meta = [
            item.size > 0 ? formatBytes(item.size, locale) : '',
            formatDuration(item.duration),
        ].filter(Boolean).join(' · ');
        lines.push(`${index + 1}. ${checked ? '✅' : '⬜'} ${kindEmoji(item.kind)} ${item.name}${meta ? ` · ${meta}` : ''}`);
    });

    const rows: Api.KeyboardButtonRow[] = [];
    for (let start = 0; start < session.items.length; start += 5) {
        const chunk = session.items.slice(start, start + 5);
        rows.push(new Api.KeyboardButtonRow({
            buttons: chunk.map((item, offset) => {
                const idx = start + offset;
                const checked = session.selectedIds.has(item.id);
                return new Api.KeyboardButtonCallback({
                    text: `${checked ? '✅' : '⬜'} ${idx + 1}`,
                    data: Buffer.from(`ag_${session.token}_t_${idx}`),
                });
            }),
        }));
    }

    const quickButtons: Api.KeyboardButtonCallback[] = [];
    if (videoCount > 0 && videoCount < session.items.length) {
        quickButtons.push(new Api.KeyboardButtonCallback({
            text: isEn ? `🎬 Videos only (${videoCount})` : `🎬 仅选视频 (${videoCount})`,
            data: Buffer.from(`ag_${session.token}_videos`),
        }));
    }
    quickButtons.push(new Api.KeyboardButtonCallback({
        text: isEn ? '☑️ All' : '☑️ 全选',
        data: Buffer.from(`ag_${session.token}_selall`),
    }));
    quickButtons.push(new Api.KeyboardButtonCallback({
        text: isEn ? '⬜ Clear' : '⬜ 清空',
        data: Buffer.from(`ag_${session.token}_clear`),
    }));
    rows.push(new Api.KeyboardButtonRow({ buttons: quickButtons }));

    rows.push(new Api.KeyboardButtonRow({
        buttons: [
            new Api.KeyboardButtonCallback({
                text: isEn ? `✅ Download selected (${selectedCount})` : `✅ 下载已选 (${selectedCount})`,
                data: Buffer.from(`ag_${session.token}_confirm`),
            }),
            new Api.KeyboardButtonCallback({
                text: isEn ? '↩️ Back' : '↩️ 返回',
                data: Buffer.from(`ag_${session.token}_back`),
            }),
            new Api.KeyboardButtonCallback({
                text: isEn ? '❌ Cancel' : '❌ 取消',
                data: Buffer.from(`ag_${session.token}_cancel`),
            }),
        ],
    }));

    return { message: lines.join('\n'), parseMode: false as const, buttons: new Api.ReplyInlineMarkup({ rows }) };
}
