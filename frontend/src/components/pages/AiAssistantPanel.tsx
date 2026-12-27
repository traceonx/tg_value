import { useEffect, useRef, useState } from 'react';
import { Bot, CheckCircle2, ExternalLink, KeyRound, Link2, Loader2, Unlink, Zap } from 'lucide-react';
import { Button } from '../ui/Button';
import { Switch } from '../ui/Switch';
import { Select } from '../ui/Select';
import { apiRequest } from '../../services/httpClient';
import { getApiHeaders } from '../../services/clients/clientHeaders';

interface AiAssistantConfig {
    enabled: boolean;
    globalMode: boolean;
    verboseMode: boolean;
    provider: 'chatgpt' | 'openai_compatible';
    baseUrl: string;
    model: string;
    outputLanguage: 'zh-CN' | 'en';
    hasApiKey: boolean;
    oauthConnected: boolean;
    oauthEmail: string | null;
    oauthExpiresAt: string | null;
}

interface AiAssistantPanelProps {
    onNotice?: (message: string, title?: string, tone?: 'success' | 'error' | 'info' | 'warning') => Promise<void> | void;
}

export function AiAssistantPanel({ onNotice }: AiAssistantPanelProps) {
    const [config, setConfig] = useState<AiAssistantConfig | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [apiKeyInput, setApiKeyInput] = useState('');

    // Browser OAuth state
    const [browserAuth, setBrowserAuth] = useState<{ state: string; authorizeUrl: string } | null>(null);
    const [callbackUrlInput, setCallbackUrlInput] = useState('');
    const [completingBrowser, setCompletingBrowser] = useState(false);

    // Device Code OAuth state
    const [deviceAuth, setDeviceAuth] = useState<{
        deviceAuthId: string;
        userCode: string;
        verificationUrl: string;
        intervalSeconds: number;
    } | null>(null);
    const pollTimerRef = useRef<number | null>(null);

    const stopDevicePolling = () => {
        if (pollTimerRef.current !== null) {
            window.clearInterval(pollTimerRef.current);
            pollTimerRef.current = null;
        }
    };

    const loadConfig = async () => {
        setLoading(true);
        try {
            const resp = await apiRequest('/api/ai/config', {
                cache: 'no-store',
                headers: getApiHeaders(),
            });
            const data = await resp.json() as AiAssistantConfig;
            setConfig(data);
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : '加载 AI 助手配置失败', '加载失败', 'error');
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void loadConfig();
        return () => stopDevicePolling();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const saveConfig = async (patch?: Partial<AiAssistantConfig> & { apiKey?: string; clearApiKey?: boolean }) => {
        if (!config) return;
        setSaving(true);
        try {
            const payload = {
                enabled: patch?.enabled ?? config.enabled,
                globalMode: patch?.globalMode ?? config.globalMode,
                verboseMode: patch?.verboseMode ?? config.verboseMode,
                provider: patch?.provider ?? config.provider,
                baseUrl: patch?.baseUrl ?? config.baseUrl,
                model: patch?.model ?? config.model,
                outputLanguage: patch?.outputLanguage ?? config.outputLanguage,
                ...(patch?.clearApiKey ? { clearApiKey: true } : {}),
                ...(patch?.apiKey !== undefined ? { apiKey: patch.apiKey } : apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
            };
            const resp = await apiRequest('/api/ai/config', {
                method: 'PUT',
                headers: getApiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify(payload),
            });
            const updated = await resp.json() as AiAssistantConfig;
            setConfig(updated);
            setApiKeyInput('');
            onNotice?.('AI 助手配置已保存', '保存成功', 'success');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : '保存失败', '保存失败', 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleTestConnection = async () => {
        setTesting(true);
        try {
            const resp = await apiRequest('/api/ai/test', {
                method: 'POST',
                headers: getApiHeaders(),
            });
            const data = await resp.json() as { model: string; mode: string; reply: string };
            onNotice?.(`连接成功（模型：${data.model}，模式：${data.mode === 'chatgpt_oauth' ? 'ChatGPT 授权' : 'API Key'}）`, '测试成功', 'success');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : '连接测试失败', '测试失败', 'error');
        } finally {
            setTesting(false);
        }
    };

    const handleStartBrowserAuth = async () => {
        stopDevicePolling();
        setDeviceAuth(null);
        try {
            const resp = await apiRequest('/api/ai/oauth/chatgpt/browser/start', {
                method: 'POST',
                headers: getApiHeaders(),
            });
            const data = await resp.json() as { state: string; authorizeUrl: string };
            setBrowserAuth(data);
            setCallbackUrlInput('');
            window.open(data.authorizeUrl, '_blank', 'noopener,noreferrer');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : '发起浏览器授权失败', '授权失败', 'error');
        }
    };

    const handleCompleteBrowserAuth = async () => {
        if (!browserAuth || !callbackUrlInput.trim()) return;
        setCompletingBrowser(true);
        try {
            const resp = await apiRequest('/api/ai/oauth/chatgpt/browser/complete', {
                method: 'POST',
                headers: getApiHeaders({ 'Content-Type': 'application/json' }),
                body: JSON.stringify({
                    callbackUrl: callbackUrlInput.trim(),
                    state: browserAuth.state,
                }),
            });
            const data = await resp.json() as { config: AiAssistantConfig };
            setConfig(data.config);
            setBrowserAuth(null);
            setCallbackUrlInput('');
            onNotice?.(`ChatGPT 浏览器授权成功${data.config.oauthEmail ? `（${data.config.oauthEmail}）` : ''}`, '授权成功', 'success');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : '完成浏览器授权失败', '授权失败', 'error');
        } finally {
            setCompletingBrowser(false);
        }
    };

    const handleStartDeviceAuth = async () => {
        stopDevicePolling();
        setBrowserAuth(null);
        try {
            const resp = await apiRequest('/api/ai/oauth/chatgpt/device/start', {
                method: 'POST',
                headers: getApiHeaders(),
            });
            const data = await resp.json() as {
                deviceAuthId: string;
                userCode: string;
                verificationUrl: string;
                intervalSeconds: number;
            };
            setDeviceAuth(data);
            pollTimerRef.current = window.setInterval(async () => {
                try {
                    const pollResp = await apiRequest('/api/ai/oauth/chatgpt/device/poll', {
                        method: 'POST',
                        headers: getApiHeaders({ 'Content-Type': 'application/json' }),
                        body: JSON.stringify({
                            deviceAuthId: data.deviceAuthId,
                            userCode: data.userCode,
                        }),
                    });
                    const pollData = await pollResp.json() as { status: 'pending' | 'connected'; config?: AiAssistantConfig };
                    if (pollData.status === 'connected' && pollData.config) {
                        stopDevicePolling();
                        setDeviceAuth(null);
                        setConfig(pollData.config);
                        onNotice?.(`ChatGPT 设备码授权成功${pollData.config.oauthEmail ? `（${pollData.config.oauthEmail}）` : ''}`, '授权成功', 'success');
                    }
                } catch {
                    // Keep polling until user cancels or succeeds
                }
            }, Math.max(3000, data.intervalSeconds * 1000));
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : '获取设备码失败', '授权失败', 'error');
        }
    };

    const handleDisconnectOAuth = async () => {
        stopDevicePolling();
        setDeviceAuth(null);
        setBrowserAuth(null);
        try {
            const resp = await apiRequest('/api/ai/oauth/chatgpt/disconnect', {
                method: 'POST',
                headers: getApiHeaders(),
            });
            const data = await resp.json() as { config: AiAssistantConfig };
            setConfig(data.config);
            onNotice?.('已断开 ChatGPT 授权', '已断开', 'info');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : '断开授权失败', '操作失败', 'error');
        }
    };

    if (loading || !config) {
        return (
            <div className="mx-4 my-4 p-4 rounded-xl border border-border/60 bg-card/50 flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                正在加载智能助手配置...
            </div>
        );
    }

    return (
        <div className="mx-4 my-4 p-4 rounded-xl border border-border/60 bg-card/50 space-y-4">
            <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-primary/10 text-primary">
                        <Bot className="h-5 w-5" />
                    </div>
                    <div>
                        <div className="flex items-center gap-2">
                            <h3 className="text-sm font-semibold">智能助手配置（对话式搜索与下载）</h3>
                            {config.enabled && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                    <CheckCircle2 className="h-3 w-3" /> 已启用
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            启用后可在 Telegram Bot 中直接发自然语言进行频道搜索、选集下载和任务查询。
                        </p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/50 bg-background/60">
                    <div>
                        <div className="text-xs font-medium">启用智能助手</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">启用后可使用 AI 对话式搜索与下载</div>
                    </div>
                    <Switch
                        checked={config.enabled}
                        label="启用智能助手"
                        onChange={(checked) => {
                            setConfig({ ...config, enabled: checked });
                            void saveConfig({ enabled: checked });
                        }}
                    />
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/50 bg-background/60">
                    <div>
                        <div className="text-xs font-medium">全局智能助手</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">开启：直接发文本走 AI（/noai 临时关闭）；关闭：用 /ai 唤起</div>
                    </div>
                    <Switch
                        checked={config.globalMode}
                        label="全局智能助手"
                        onChange={(checked) => {
                            setConfig({ ...config, globalMode: checked });
                            void saveConfig({ globalMode: checked });
                        }}
                    />
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/50 bg-background/60">
                    <div>
                        <div className="text-xs font-medium">啰嗦模式</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">开启后在回复顶部显示搜索/入队等工具调用过程</div>
                    </div>
                    <Switch
                        checked={config.verboseMode}
                        label="啰嗦模式"
                        onChange={(checked) => {
                            setConfig({ ...config, verboseMode: checked });
                            void saveConfig({ verboseMode: checked });
                        }}
                    />
                </div>

                <div className="p-3 rounded-lg border border-border/50 bg-background/60 space-y-1.5">
                    <label className="text-xs font-medium block">助手输出语言</label>
                    <Select
                        value={config.outputLanguage}
                        onValueChange={(value) => setConfig({ ...config, outputLanguage: value === 'en' ? 'en' : 'zh-CN' })}
                        options={[
                            { value: 'zh-CN', label: '简体中文' },
                            { value: 'en', label: 'English' },
                        ]}
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                    <label className="text-xs font-medium block">LLM 提供商</label>
                    <Select
                        value={config.provider}
                        onValueChange={(value) => setConfig({
                            ...config,
                            provider: value === 'openai_compatible' ? 'openai_compatible' : 'chatgpt',
                        })}
                        options={[
                            { value: 'chatgpt', label: 'ChatGPT（Plus/Pro 授权或 OpenAI API Key）' },
                            { value: 'openai_compatible', label: 'OpenAI 兼容接口（DeepSeek / 中转 / Ollama）' },
                        ]}
                    />
                </div>

                <div className="space-y-1.5">
                    <label className="text-xs font-medium block">LLM 模型名称</label>
                    <input
                        type="text"
                        value={config.model}
                        onChange={(e) => setConfig({ ...config, model: e.target.value })}
                        placeholder={config.provider === 'chatgpt' ? 'gpt-5.3-codex 或 gpt-4o-mini' : 'deepseek-chat / gpt-4o-mini'}
                        className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                </div>

                {config.provider === 'openai_compatible' && (
                    <div className="space-y-1.5">
                        <label className="text-xs font-medium block">API Base URL</label>
                        <input
                            type="text"
                            value={config.baseUrl}
                            onChange={(e) => setConfig({ ...config, baseUrl: e.target.value })}
                            placeholder="https://api.openai.com/v1"
                            className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                )}

                <div className="space-y-1.5">
                    <label className="text-xs font-medium flex items-center justify-between">
                        <span>API Key</span>
                        {config.hasApiKey && (
                            <button
                                type="button"
                                className="text-[11px] text-destructive hover:underline"
                                onClick={() => void saveConfig({ clearApiKey: true })}
                            >
                                清除已保存 Key
                            </button>
                        )}
                    </label>
                    <div className="relative">
                        <KeyRound className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="password"
                            value={apiKeyInput}
                            onChange={(e) => setApiKeyInput(e.target.value)}
                            placeholder={config.hasApiKey ? '已保存加密 Key（留空保持不变）' : '可直接填 API Key，或下方用 ChatGPT 授权'}
                            className="w-full h-9 pl-8 pr-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                </div>
            </div>

            {config.provider === 'chatgpt' && (
                <div className="p-3.5 rounded-xl border border-blue-500/25 bg-blue-500/5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                            <div className="text-xs font-semibold text-foreground">提供商授权</div>
                            <div className="text-[11px] text-muted-foreground">
                                支持 ChatGPT Plus/Pro 鉴权或 OpenAI 官方 API Key。
                                {config.oauthConnected
                                    ? ` 当前已连接：${config.oauthEmail || 'ChatGPT 账号'}`
                                    : ' 当前未连接授权账号'}
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button type="button" size="sm" variant="secondary" onClick={handleStartBrowserAuth}>
                                <Link2 className="h-3.5 w-3.5 mr-1" /> 浏览器授权
                            </Button>
                            <Button type="button" size="sm" variant="secondary" onClick={handleStartDeviceAuth}>
                                <ExternalLink className="h-3.5 w-3.5 mr-1" /> 设备码授权
                            </Button>
                            {config.oauthConnected && (
                                <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={handleDisconnectOAuth}>
                                    <Unlink className="h-3.5 w-3.5 mr-1" /> 断开授权
                                </Button>
                            )}
                        </div>
                    </div>

                    {browserAuth && (
                        <div className="p-3 rounded-lg border border-border bg-background space-y-2 text-xs">
                            <div className="text-muted-foreground">
                                1. 在新窗口登录 ChatGPT 并同意授权（<a href={browserAuth.authorizeUrl} target="_blank" rel="noreferrer" className="text-primary underline">重新打开授权页</a>）。
                                <br />
                                2. 跳转后页面若提示无法访问 localhost，请完整复制浏览器地址栏中的回调链接并粘贴到下方：
                            </div>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={callbackUrlInput}
                                    onChange={(e) => setCallbackUrlInput(e.target.value)}
                                    placeholder="粘贴 http://localhost:1455/auth/callback?code=... 完整链接"
                                    className="flex-1 h-8 px-2.5 rounded-md border border-border bg-background text-xs"
                                />
                                <Button type="button" size="sm" disabled={completingBrowser || !callbackUrlInput.trim()} onClick={handleCompleteBrowserAuth}>
                                    {completingBrowser ? '验证中...' : '完成授权'}
                                </Button>
                            </div>
                        </div>
                    )}

                    {deviceAuth && (
                        <div className="p-3 rounded-lg border border-border bg-background space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    请打开{' '}
                                    <a href={deviceAuth.verificationUrl} target="_blank" rel="noreferrer" className="text-primary font-medium underline">
                                        {deviceAuth.verificationUrl}
                                    </a>{' '}
                                    并输入设备码：
                                    <span className="ml-2 px-2 py-0.5 rounded bg-primary/15 text-primary font-mono font-bold tracking-wider">
                                        {deviceAuth.userCode}
                                    </span>
                                </div>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => { stopDevicePolling(); setDeviceAuth(null); }}
                                >
                                    取消
                                </Button>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                正在等待浏览器确认授权（完成后自动连接）...
                            </div>
                        </div>
                    )}
                </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
                <Button type="button" size="sm" variant="secondary" disabled={testing} onClick={handleTestConnection}>
                    {testing ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Zap className="h-3.5 w-3.5 mr-1" />}
                    测试连接
                </Button>
                <Button type="button" size="sm" disabled={saving} onClick={() => void saveConfig()}>
                    {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                    保存配置
                </Button>
            </div>
        </div>
    );
}
