import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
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
    const { t } = useTranslation();
    const [config, setConfig] = useState<AiAssistantConfig | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [testing, setTesting] = useState(false);
    const [apiKeyInput, setApiKeyInput] = useState('');

    const [browserAuth, setBrowserAuth] = useState<{ state: string; authorizeUrl: string } | null>(null);
    const [callbackUrlInput, setCallbackUrlInput] = useState('');
    const [completingBrowser, setCompletingBrowser] = useState(false);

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
            onNotice?.(error instanceof Error ? error.message : t('aiAssistant.loadFailed'), t('aiAssistant.loadFailedTitle'), 'error');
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
            onNotice?.(t('aiAssistant.savedMessage'), t('aiAssistant.savedTitle'), 'success');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : t('aiAssistant.saveFailed'), t('aiAssistant.saveFailed'), 'error');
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
            const modeLabel = data.mode === 'chatgpt_oauth' ? t('aiAssistant.modeOAuth') : t('aiAssistant.modeApiKey');
            onNotice?.(t('aiAssistant.testSuccess', { model: data.model, mode: modeLabel }), t('aiAssistant.testSuccessTitle'), 'success');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : t('aiAssistant.testFailed'), t('aiAssistant.testFailedTitle'), 'error');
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
            onNotice?.(error instanceof Error ? error.message : t('aiAssistant.browserAuthStartFailed'), t('aiAssistant.authFailedTitle'), 'error');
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
            const emailSuffix = data.config.oauthEmail ? ` (${data.config.oauthEmail})` : '';
            onNotice?.(t('aiAssistant.browserAuthSuccess', { email: emailSuffix }), t('aiAssistant.authSuccessTitle'), 'success');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : t('aiAssistant.browserAuthFailed'), t('aiAssistant.authFailedTitle'), 'error');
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
                        const emailSuffix = pollData.config.oauthEmail ? ` (${pollData.config.oauthEmail})` : '';
                        onNotice?.(t('aiAssistant.deviceAuthSuccess', { email: emailSuffix }), t('aiAssistant.authSuccessTitle'), 'success');
                    }
                } catch {
                    // Keep polling until user cancels or succeeds
                }
            }, Math.max(3000, data.intervalSeconds * 1000));
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : t('aiAssistant.deviceAuthStartFailed'), t('aiAssistant.authFailedTitle'), 'error');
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
            onNotice?.(t('aiAssistant.disconnectedMessage'), t('aiAssistant.disconnectedTitle'), 'info');
        } catch (error) {
            onNotice?.(error instanceof Error ? error.message : t('aiAssistant.disconnectFailed'), t('aiAssistant.actionFailedTitle'), 'error');
        }
    };

    if (loading || !config) {
        return (
            <div className="mx-4 my-4 p-4 rounded-xl border border-border/60 bg-card/50 flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('aiAssistant.loading')}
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
                            <h3 className="text-sm font-semibold">{t('aiAssistant.title')}</h3>
                            {config.enabled && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                    <CheckCircle2 className="h-3 w-3" /> {t('aiAssistant.enabledBadge')}
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                            {t('aiAssistant.subtitle')}
                        </p>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/50 bg-background/60">
                    <div>
                        <div className="text-xs font-medium">{t('aiAssistant.enableLabel')}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">{t('aiAssistant.enableDesc')}</div>
                    </div>
                    <Switch
                        checked={config.enabled}
                        label={t('aiAssistant.enableLabel')}
                        onChange={(checked) => {
                            setConfig({ ...config, enabled: checked });
                            void saveConfig({ enabled: checked });
                        }}
                    />
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/50 bg-background/60">
                    <div>
                        <div className="text-xs font-medium">{t('aiAssistant.globalLabel')}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">{t('aiAssistant.globalDesc')}</div>
                    </div>
                    <Switch
                        checked={config.globalMode}
                        label={t('aiAssistant.globalLabel')}
                        onChange={(checked) => {
                            setConfig({ ...config, globalMode: checked });
                            void saveConfig({ globalMode: checked });
                        }}
                    />
                </div>

                <div className="flex items-center justify-between gap-3 p-3 rounded-lg border border-border/50 bg-background/60">
                    <div>
                        <div className="text-xs font-medium">{t('aiAssistant.verboseLabel')}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">{t('aiAssistant.verboseDesc')}</div>
                    </div>
                    <Switch
                        checked={config.verboseMode}
                        label={t('aiAssistant.verboseLabel')}
                        onChange={(checked) => {
                            setConfig({ ...config, verboseMode: checked });
                            void saveConfig({ verboseMode: checked });
                        }}
                    />
                </div>

                <div className="p-3 rounded-lg border border-border/50 bg-background/60 space-y-1.5">
                    <label className="text-xs font-medium block">{t('aiAssistant.languageLabel')}</label>
                    <Select
                        value={config.outputLanguage}
                        onValueChange={(value) => setConfig({ ...config, outputLanguage: value === 'en' ? 'en' : 'zh-CN' })}
                        options={[
                            { value: 'zh-CN', label: t('aiAssistant.langZh') },
                            { value: 'en', label: t('aiAssistant.langEn') },
                        ]}
                    />
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                    <label className="text-xs font-medium block">{t('aiAssistant.providerLabel')}</label>
                    <Select
                        value={config.provider}
                        onValueChange={(value) => setConfig({
                            ...config,
                            provider: value === 'openai_compatible' ? 'openai_compatible' : 'chatgpt',
                        })}
                        options={[
                            { value: 'chatgpt', label: t('aiAssistant.providerChatGpt') },
                            { value: 'openai_compatible', label: t('aiAssistant.providerOpenAiCompat') },
                        ]}
                    />
                </div>

                <div className="space-y-1.5">
                    <label className="text-xs font-medium block">{t('aiAssistant.modelLabel')}</label>
                    <input
                        type="text"
                        value={config.model}
                        onChange={(e) => setConfig({ ...config, model: e.target.value })}
                        placeholder={config.provider === 'chatgpt' ? t('aiAssistant.modelPlaceholderChatGpt') : t('aiAssistant.modelPlaceholderCompat')}
                        className="w-full h-9 px-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                </div>

                {config.provider === 'openai_compatible' && (
                    <div className="space-y-1.5">
                        <label className="text-xs font-medium block">{t('aiAssistant.baseUrlLabel')}</label>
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
                        <span>{t('aiAssistant.apiKeyLabel')}</span>
                        {config.hasApiKey && (
                            <button
                                type="button"
                                className="text-[11px] text-destructive hover:underline"
                                onClick={() => void saveConfig({ clearApiKey: true })}
                            >
                                {t('aiAssistant.clearApiKey')}
                            </button>
                        )}
                    </label>
                    <div className="relative">
                        <KeyRound className="h-3.5 w-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="password"
                            value={apiKeyInput}
                            onChange={(e) => setApiKeyInput(e.target.value)}
                            placeholder={config.hasApiKey ? t('aiAssistant.apiKeySavedPlaceholder') : t('aiAssistant.apiKeyPlaceholder')}
                            className="w-full h-9 pl-8 pr-3 rounded-lg border border-border bg-background text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>
                </div>
            </div>

            {config.provider === 'chatgpt' && (
                <div className="p-3.5 rounded-xl border border-blue-500/25 bg-blue-500/5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="space-y-0.5">
                            <div className="text-xs font-semibold text-foreground">{t('aiAssistant.oauthTitle')}</div>
                            <div className="text-[11px] text-muted-foreground">
                                {t('aiAssistant.oauthDesc')}
                                {config.oauthConnected
                                    ? t('aiAssistant.oauthConnected', { account: config.oauthEmail || t('aiAssistant.oauthDefaultAccount') })
                                    : t('aiAssistant.oauthDisconnected')}
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button type="button" size="sm" variant="secondary" onClick={handleStartBrowserAuth}>
                                <Link2 className="h-3.5 w-3.5 mr-1" /> {t('aiAssistant.browserAuthBtn')}
                            </Button>
                            <Button type="button" size="sm" variant="secondary" onClick={handleStartDeviceAuth}>
                                <ExternalLink className="h-3.5 w-3.5 mr-1" /> {t('aiAssistant.deviceAuthBtn')}
                            </Button>
                            {config.oauthConnected && (
                                <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={handleDisconnectOAuth}>
                                    <Unlink className="h-3.5 w-3.5 mr-1" /> {t('aiAssistant.disconnectBtn')}
                                </Button>
                            )}
                        </div>
                    </div>

                    {browserAuth && (
                        <div className="p-3 rounded-lg border border-border bg-background space-y-2 text-xs">
                            <div className="text-muted-foreground">
                                {t('aiAssistant.browserStep1Prefix')}
                                <a href={browserAuth.authorizeUrl} target="_blank" rel="noreferrer" className="text-primary underline">
                                    {t('aiAssistant.browserReopenLink')}
                                </a>
                                {t('aiAssistant.browserStep1Suffix')}
                                <br />
                                {t('aiAssistant.browserStep2')}
                            </div>
                            <div className="flex gap-2">
                                <input
                                    type="text"
                                    value={callbackUrlInput}
                                    onChange={(e) => setCallbackUrlInput(e.target.value)}
                                    placeholder={t('aiAssistant.browserCallbackPlaceholder')}
                                    className="flex-1 h-8 px-2.5 rounded-md border border-border bg-background text-xs"
                                />
                                <Button type="button" size="sm" disabled={completingBrowser || !callbackUrlInput.trim()} onClick={handleCompleteBrowserAuth}>
                                    {completingBrowser ? t('aiAssistant.verifying') : t('aiAssistant.completeAuthBtn')}
                                </Button>
                            </div>
                        </div>
                    )}

                    {deviceAuth && (
                        <div className="p-3 rounded-lg border border-border bg-background space-y-2 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                <div>
                                    {t('aiAssistant.devicePromptPrefix')}
                                    <a href={deviceAuth.verificationUrl} target="_blank" rel="noreferrer" className="text-primary font-medium underline">
                                        {deviceAuth.verificationUrl}
                                    </a>
                                    {t('aiAssistant.devicePromptMid')}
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
                                    {t('aiAssistant.cancelBtn')}
                                </Button>
                            </div>
                            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                                <Loader2 className="h-3 w-3 animate-spin" />
                                {t('aiAssistant.deviceWaiting')}
                            </div>
                        </div>
                    )}
                </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
                <Button type="button" size="sm" variant="secondary" disabled={testing} onClick={handleTestConnection}>
                    {testing ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Zap className="h-3.5 w-3.5 mr-1" />}
                    {t('aiAssistant.testBtn')}
                </Button>
                <Button type="button" size="sm" disabled={saving} onClick={() => void saveConfig()}>
                    {saving ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
                    {t('aiAssistant.saveBtn')}
                </Button>
            </div>
        </div>
    );
}
