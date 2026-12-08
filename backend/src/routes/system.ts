import { Router, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { requireAuth } from './auth.js';
import type { UpdateChecker } from '../services/updateChecker.js';
import { AppUpdateError, getAppUpdater } from '../services/appUpdater.js';

export function createSystemRouter(checker: UpdateChecker): Router {
    const router = Router();
    const appUpdater = getAppUpdater();
    const manualCheckLimiter = rateLimit({
        windowMs: 60_000,
        max: 6,
        message: { error: '版本检查请求过于频繁，请稍后再试' },
        standardHeaders: true,
        legacyHeaders: false,
    });
    const noStore = (res: Response) => res.setHeader('Cache-Control', 'no-store');

    router.get('/update-status', requireAuth, async (_req: Request, res: Response) => {
        noStore(res);
        try {
            res.json(await checker.getStatus());
        } catch (error) {
            console.error('读取版本状态失败:', error);
            res.status(500).json({ error: '读取版本状态失败' });
        }
    });

    router.post('/update-check', requireAuth, manualCheckLimiter, async (_req: Request, res: Response) => {
        noStore(res);
        try {
            res.json(await checker.checkNow());
        } catch (error) {
            console.error('手动检查版本失败:', error);
            res.status(500).json({ error: '检查版本失败' });
        }
    });

    // MoviePilot V3-style in-app self-update endpoints (zero Docker socket / Watchtower)
    router.get('/app-update', requireAuth, async (_req: Request, res: Response) => {
        noStore(res);
        try {
            res.json(await appUpdater.getStatus());
        } catch (error) {
            console.error('读取应用更新状态失败:', error);
            res.status(500).json({ error: '读取应用更新状态失败' });
        }
    });

    router.post('/app-update/check', requireAuth, manualCheckLimiter, async (_req: Request, res: Response) => {
        noStore(res);
        try {
            res.json(await appUpdater.checkNow());
        } catch (error) {
            console.error('检查应用更新失败:', error);
            res.status(500).json({ error: '检查应用更新失败' });
        }
    });

    router.post('/app-update/download', requireAuth, manualCheckLimiter, async (_req: Request, res: Response) => {
        noStore(res);
        try {
            res.status(202).json(await appUpdater.downloadUpdate());
        } catch (error) {
            const status = error instanceof AppUpdateError ? error.status : 500;
            res.status(status).json({
                code: error instanceof AppUpdateError ? error.code : 'APP_UPDATE_DOWNLOAD_FAILED',
                error: error instanceof Error ? error.message : '下载更新包失败',
            });
        }
    });

    router.post('/app-update/restart', requireAuth, manualCheckLimiter, async (req: Request, res: Response) => {
        noStore(res);
        if (!req.is('application/json') || req.body?.confirm !== true) {
            return res.status(400).json({ code: 'APP_UPDATE_CONFIRM_REQUIRED', error: '请确认后再重启应用更新' });
        }
        try {
            res.status(202).json(await appUpdater.restartAndApply());
        } catch (error) {
            const status = error instanceof AppUpdateError ? error.status : 500;
            res.status(status).json({
                code: error instanceof AppUpdateError ? error.code : 'APP_UPDATE_RESTART_FAILED',
                error: error instanceof Error ? error.message : '触发重启失败',
            });
        }
    });

    router.put('/app-update/config', requireAuth, async (req: Request, res: Response) => {
        noStore(res);
        if (!req.is('application/json')) {
            return res.status(400).json({ code: 'APP_UPDATE_CONFIG_INVALID', error: '无效的配置请求' });
        }
        try {
            res.json(await appUpdater.updateConfig({
                autoCheckEnabled: req.body?.autoCheckEnabled,
                checkIntervalHours: req.body?.checkIntervalHours,
                githubProxy: req.body?.githubProxy,
            }));
        } catch (error) {
            const status = error instanceof AppUpdateError ? error.status : 400;
            res.status(status).json({
                code: error instanceof AppUpdateError ? error.code : 'APP_UPDATE_CONFIG_INVALID',
                error: error instanceof Error ? error.message : String(error),
            });
        }
    });

    return router;
}

export default createSystemRouter;
