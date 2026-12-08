import { randomUUID } from 'node:crypto';
import { telegramMessageLinkFolderName, type TelegramMessageLink } from './telegramMessageLink.js';

const TTL = 10 * 60_000;
export async function runTelegramLinkFolderChoice<T>(
    store: TelegramLinkFolderChoices<T>, token: string, scope: string, reuse: boolean,
    effects: {
        answer: (accepted: boolean, folder?: string) => Promise<unknown>;
        update: (folder: string) => Promise<unknown>;
        download: (context: T, link: TelegramMessageLink) => Promise<unknown>;
        feedbackError: (error: unknown) => void;
    },
): Promise<boolean> {
    const choice = store.consume(token, scope, reuse);
    if (!choice) {
        const resolved = store.resolvedFolder(token, scope);
        await effects.answer(Boolean(resolved), resolved ?? undefined).catch(effects.feedbackError);
        if (resolved) await effects.update(resolved).catch(effects.feedbackError);
        return false;
    }
    await effects.answer(true, choice.link.folderName).catch(effects.feedbackError);
    await effects.update(choice.link.folderName).catch(effects.feedbackError);
    await effects.download(choice.context, choice.link);
    return true;
}

export class TelegramLinkFolderChoices<T> {
    private recent = new Map<string, { folder: string; at: number }>();
    private pending = new Map<string, { scope: string; link: TelegramMessageLink; context: T; folder: string; dateFolder: string; expires: number }>();
    private resolved = new Map<string, { scope: string; folder: string; expires: number }>();
    constructor(private now = Date.now) {}
    private prune(now: number) {
        for (const [key, row] of this.recent) if (now - row.at >= TTL) this.recent.delete(key);
        for (const [key, row] of this.pending) if (row.expires <= now) this.pending.delete(key);
        for (const [key, row] of this.resolved) if (row.expires <= now) this.resolved.delete(key);
    }
    prepare(scope: string, link: TelegramMessageLink, context: T) {
        const now = this.now();
        this.prune(now);
        if (link.folderName) {
            this.recent.set(scope, { folder: telegramMessageLinkFolderName(link), at: now });
            return null;
        }
        const recent = this.recent.get(scope);
        if (!recent) return null;
        const token = randomUUID().replaceAll('-', '');
        const dateFolder = telegramMessageLinkFolderName(link, new Date(now));
        this.pending.set(token, { scope, link, context, folder: recent.folder, dateFolder, expires: now + TTL });
        return { token, folder: recent.folder, dateFolder };
    }
    consume(token: string, scope: string, reuse: boolean) {
        const now = this.now();
        this.prune(now);
        const pending = this.pending.get(token);
        if (!pending || pending.scope !== scope) return null;
        this.pending.delete(token);
        if (pending.expires <= now) return null;
        const folderName = reuse ? pending.folder : pending.dateFolder;
        this.resolved.set(token, { scope, folder: folderName, expires: now + TTL });
        return { context: pending.context, link: { ...pending.link, folderName } };
    }
    resolvedFolder(token: string, scope: string): string | null {
        const now = this.now();
        this.prune(now);
        const resolved = this.resolved.get(token);
        if (!resolved || resolved.scope !== scope || resolved.expires <= now) return null;
        return resolved.folder;
    }
    recentFolder(scope: string): string | null {
        const now = this.now();
        this.prune(now);
        return this.recent.get(scope)?.folder ?? null;
    }
    rememberFolder(scope: string, folder: string): void {
        const now = this.now();
        this.prune(now);
        const normalized = folder.trim();
        if (normalized) this.recent.set(scope, { folder: normalized, at: now });
    }
}
