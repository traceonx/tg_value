import { Router, type Request, type Response } from 'express';
import { requireAuth } from './auth.js';
import { storageManager } from '../services/storage.js';
import { telegramAccountRepository } from '../services/telegramAccountRepository.js';
import { telegramUserClientPool } from '../services/telegramUserClientPool.js';
import {
    searchTelegramChannelVideos,
    type TelegramGlobalSearchCursor,
} from '../services/telegramGlobalSearch.js';
import { createChannelSearchDownloadJob } from '../services/telegramChannelJobs.js';
import { normalizeFolderPath } from '../utils/folderPath.js';
import { telegramMessageLinkFolderName } from '../services/telegramMessageLink.js';

const router = Router();

router.use((_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

function sanitizeCursors(raw: unknown): Record<string, TelegramGlobalSearchCursor> | undefined {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out: Record<string, TelegramGlobalSearchCursor> = {};
    for (const [accountId, value] of Object.entries(raw as Record<string, unknown>)) {
        if (!accountId || !value || typeof value !== 'object') continue;
        const entry = value as Record<string, unknown>;
        const offsetRate = Number(entry.offsetRate || 0);
        const offsetId = Number(entry.offsetId || 0);
        if (!Number.isFinite(offsetRate) || !Number.isFinite(offsetId)) continue;
        out[accountId] = {
            offsetRate: Math.max(0, Math.floor(offsetRate)),
            offsetId: Math.max(0, Math.floor(offsetId)),
            ...(typeof entry.offsetPeerChannelId === 'string' && /^\d+$/.test(entry.offsetPeerChannelId)
                ? { offsetPeerChannelId: entry.offsetPeerChannelId }
                : {}),
            ...(typeof entry.offsetPeerAccessHash === 'string' && /^-?\d+$/.test(entry.offsetPeerAccessHash)
                ? { offsetPeerAccessHash: entry.offsetPeerAccessHash }
                : {}),
        };
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

router.get('/telegram/accounts', requireAuth, async (_req: Request, res: Response) => {
    try {
        const accounts = await telegramAccountRepository.listEnabledAccounts();
        const runtimeById = new Map(telegramUserClientPool.getRuntimeState().map(row => [row.accountId, row]));
        res.json({
            accounts: accounts.map(account => {
                const runtime = runtimeById.get(account.id);
                const cooldownUntilMs = account.cooldownUntil ? new Date(account.cooldownUntil).getTime() : 0;
                const cooldownSeconds = cooldownUntilMs > Date.now()
                    ? Math.max(1, Math.ceil((cooldownUntilMs - Date.now()) / 1000))
                    : 0;
                return {
                    id: account.id,
                    label: account.displayName || (account.username ? `@${account.username}` : account.id.slice(0, 8)),
                    username: account.username,
                    healthState: account.healthState,
                    connected: Boolean(runtime?.connected),
                    cooldownSeconds,
                };
            }),
        });
    } catch (error) {
        console.error('获取 Telegram 搜索账号列表失败:', error);
        res.status(500).json({ error: '获取账号列表失败' });
    }
});

router.post('/telegram', requireAuth, async (req: Request, res: Response) => {
    const query = String(req.body?.query || '').trim();
    if (!query) {
        return res.status(400).json({ error: '请输入搜索关键词' });
    }
    if (query.length > 200) {
        return res.status(400).json({ error: '搜索关键词过长（最多 200 字）' });
    }
    const accountId = typeof req.body?.accountId === 'string' && req.body.accountId.trim()
        ? req.body.accountId.trim()
        : undefined;
    const limit = Math.max(1, Math.min(50, Math.floor(Number(req.body?.limit) || 20)));
    const cursors = sanitizeCursors(req.body?.cursors);

    try {
        const result = await searchTelegramChannelVideos({ query, accountId, limit, cursors });
        res.json(result);
    } catch (error) {
        console.error('Telegram 频道视频搜索失败:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : '搜索失败' });
    }
});

router.post('/telegram/download', requireAuth, async (req: Request, res: Response) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
        return res.status(400).json({ error: '请选择至少一个视频' });
    }
    if (rawItems.length > 50) {
        return res.status(400).json({ error: '单次最多同时提交 50 个视频' });
    }

    const rawFolder = typeof req.body?.folderName === 'string' ? req.body.folderName.trim() : '';
    let folderOverride: string;
    try {
        folderOverride = rawFolder
            ? normalizeFolderPath(rawFolder)
            : telegramMessageLinkFolderName({ source: '@search', messageId: 1 });
    } catch (error) {
        return res.status(400).json({ error: error instanceof Error ? error.message : '保存目录格式无效' });
    }

    const targetProvider = typeof req.body?.targetProvider === 'string' && req.body.targetProvider.trim()
        ? req.body.targetProvider.trim()
        : undefined;
    const targetAccountId = typeof req.body?.targetAccountId === 'string' && req.body.targetAccountId.trim()
        ? req.body.targetAccountId.trim()
        : null;

    let target;
    try {
        target = targetProvider
            ? storageManager.getTarget(targetProvider, targetAccountId)
            : storageManager.getActiveTarget();
    } catch (error) {
        return res.status(400).json({ error: error instanceof Error ? error.message : '目标存储不可用' });
    }

    // Group selected items by source channel (+ preferredAccountId) so each channel creates one clean background job.
    const grouped = new Map<string, { source: string; preferredAccountId?: string; messageIds: number[]; fileNames: Record<number, string> }>();
    for (const item of rawItems) {
        const source = typeof item?.source === 'string' ? item.source.trim() : '';
        const messageId = Number(item?.messageId);
        if (!source || !Number.isSafeInteger(messageId) || messageId <= 0) continue;
        const preferredAccountId = typeof item?.accountId === 'string' && item.accountId.trim()
            ? item.accountId.trim()
            : undefined;
        const requestedFileName = typeof item?.fileName === 'string' && item.fileName.trim()
            ? item.fileName.trim()
            : undefined;
        const key = `${source.toLowerCase()}::${preferredAccountId || ''}`;
        const bucket: { source: string; preferredAccountId?: string; messageIds: number[]; fileNames: Record<number, string> } =
            grouped.get(key) || { source, preferredAccountId, messageIds: [], fileNames: {} };
        bucket.messageIds.push(messageId);
        if (requestedFileName) bucket.fileNames[messageId] = requestedFileName;
        grouped.set(key, bucket);
    }

    if (grouped.size === 0) {
        return res.status(400).json({ error: '未提供有效的频道消息参数' });
    }

    const jobs: Array<{ jobId: string; source: string; totalCount: number }> = [];
    const errors: Array<{ source: string; error: string }> = [];

    for (const group of grouped.values()) {
        try {
            const created = await createChannelSearchDownloadJob({
                source: group.source,
                messageIds: group.messageIds,
                fileNames: Object.keys(group.fileNames).length > 0 ? group.fileNames : undefined,
                folderOverride,
                target,
                preferredAccountId: group.preferredAccountId,
            });
            jobs.push({ jobId: created.jobId, source: group.source, totalCount: created.totalCount });
        } catch (error) {
            errors.push({
                source: group.source,
                error: error instanceof Error ? error.message : String(error),
            });
        }
    }

    if (jobs.length === 0) {
        return res.status(502).json({ error: errors[0]?.error || '创建下载任务失败', errors });
    }

    res.json({
        jobs,
        totalJobs: jobs.length,
        totalItems: jobs.reduce((sum, job) => sum + job.totalCount, 0),
        folder: folderOverride,
        errors,
    });
});

export default router;
