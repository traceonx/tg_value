import { Api, type TelegramClient } from 'telegram';
import { extractFileInfo, getDownloadableMedia, isTelegramPhotoMedia } from '../utils/telegramMedia.js';

export type TelegramMediaGroupExpandMode = 'always' | 'photo_only' | 'none';

export const TELEGRAM_MEDIA_GROUP_SCAN_RADIUS = 12;

export function isTelegramSingleMediaLink(input: string): boolean {
    const trimmed = input.trim().replace(/^\/tg_link(?:@\w+)?(?:\s+|$)/i, '');
    const markdown = trimmed.match(/^\[[^\]]*\]\((https?:\/\/[^\s)]+)\)/i);
    const plain = trimmed.match(/^(\S+)/);
    const raw = markdown?.[1] || plain?.[1] || '';
    if (!raw || !/^(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\//i.test(raw)) return false;
    try {
        const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
        return url.searchParams.has('single');
    } catch {
        return false;
    }
}

export function shouldExpandTelegramMediaGroup(message: Api.Message, mode: TelegramMediaGroupExpandMode): boolean {
    if (mode === 'none') return false;
    const groupedId = (message as any).groupedId?.toString();
    if (!groupedId) return false;
    if (mode === 'always') return true;
    const media = getDownloadableMedia(message);
    if (!media) return true;
    if (isTelegramPhotoMedia(media)) return true;
    const info = extractFileInfo(message);
    return !info;
}

export async function expandTelegramMediaGroupMessages(
    client: Pick<TelegramClient, 'getMessages'>,
    sourceEntity: any,
    seedMessage: Api.Message,
    mode: TelegramMediaGroupExpandMode = 'always',
): Promise<{ messages: Api.Message[]; groupedId?: string; sharedCaption?: string }> {
    const groupedId = (seedMessage as any).groupedId?.toString();
    if (!groupedId || !shouldExpandTelegramMediaGroup(seedMessage, mode)) {
        return { messages: [seedMessage] };
    }
    const candidateIds: number[] = [];
    const start = Math.max(1, seedMessage.id - TELEGRAM_MEDIA_GROUP_SCAN_RADIUS);
    const end = seedMessage.id + TELEGRAM_MEDIA_GROUP_SCAN_RADIUS;
    for (let id = start; id <= end; id += 1) {
        if (id !== seedMessage.id) candidateIds.push(id);
    }
    const byId = new Map<number, Api.Message>([[seedMessage.id, seedMessage]]);
    if (candidateIds.length > 0) {
        const neighbors = await client.getMessages(sourceEntity, { ids: candidateIds });
        for (const msg of neighbors) {
            if (!(msg instanceof Api.Message)) continue;
            if ((msg as any).groupedId?.toString() !== groupedId) continue;
            byId.set(msg.id, msg);
        }
    }
    const messages = [...byId.values()].sort((a, b) => a.id - b.id);
    const sharedCaption = messages.map(m => m.message?.trim()).find(Boolean);
    return {
        messages,
        groupedId,
        ...(sharedCaption ? { sharedCaption } : {}),
    };
}
