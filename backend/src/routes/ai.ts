import { Router, type Request, type Response } from 'express';
import { requireAuth } from './auth.js';
import {
    completeChatGptBrowserAuth,
    disconnectChatGptOAuth,
    getAiAssistantConfig,
    pollChatGptDeviceAuth,
    startChatGptBrowserAuth,
    startChatGptDeviceAuth,
    updateAiAssistantConfig,
} from '../services/aiAssistantConfig.js';
import { testAiAssistantConnection } from '../services/aiAgent.js';

const router = Router();

router.use((_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
});

router.get('/config', requireAuth, async (_req: Request, res: Response) => {
    try {
        const config = await getAiAssistantConfig();
        res.json(config);
    } catch (error) {
        console.error('获取 AI 助手配置失败:', error);
        res.status(500).json({ error: error instanceof Error ? error.message : '获取配置失败' });
    }
});

router.put('/config', requireAuth, async (req: Request, res: Response) => {
    try {
        const config = await updateAiAssistantConfig(req.body || {});
        res.json(config);
    } catch (error) {
        console.error('更新 AI 助手配置失败:', error);
        res.status(400).json({ error: error instanceof Error ? error.message : '保存配置失败' });
    }
});

router.post('/test', requireAuth, async (_req: Request, res: Response) => {
    try {
        const result = await testAiAssistantConnection();
        res.json(result);
    } catch (error) {
        console.error('测试 AI 助手连接失败:', error);
        res.status(502).json({ error: error instanceof Error ? error.message : '连接测试失败' });
    }
});

router.post('/oauth/chatgpt/browser/start', requireAuth, async (_req: Request, res: Response) => {
    try {
        res.json(startChatGptBrowserAuth());
    } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : '发起浏览器授权失败' });
    }
});

router.post('/oauth/chatgpt/browser/complete', requireAuth, async (req: Request, res: Response) => {
    try {
        const callbackUrl = String(req.body?.callbackUrl || '').trim();
        const state = typeof req.body?.state === 'string' ? req.body.state : undefined;
        const config = await completeChatGptBrowserAuth(callbackUrl, state);
        res.json({ ok: true, config });
    } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : '完成浏览器授权失败' });
    }
});

router.post('/oauth/chatgpt/device/start', requireAuth, async (_req: Request, res: Response) => {
    try {
        const result = await startChatGptDeviceAuth();
        res.json(result);
    } catch (error) {
        res.status(502).json({ error: error instanceof Error ? error.message : '获取设备码失败' });
    }
});

router.post('/oauth/chatgpt/device/poll', requireAuth, async (req: Request, res: Response) => {
    try {
        const deviceAuthId = String(req.body?.deviceAuthId || '').trim();
        const userCode = String(req.body?.userCode || '').trim();
        if (!deviceAuthId || !userCode) {
            return res.status(400).json({ error: '缺少设备码参数' });
        }
        const result = await pollChatGptDeviceAuth(deviceAuthId, userCode);
        res.json(result);
    } catch (error) {
        res.status(502).json({ error: error instanceof Error ? error.message : '设备码轮询失败' });
    }
});

router.post('/oauth/chatgpt/disconnect', requireAuth, async (_req: Request, res: Response) => {
    try {
        const config = await disconnectChatGptOAuth();
        res.json({ ok: true, config });
    } catch (error) {
        res.status(500).json({ error: error instanceof Error ? error.message : '断开授权失败' });
    }
});

export default router;
