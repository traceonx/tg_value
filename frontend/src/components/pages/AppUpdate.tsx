import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, ExternalLink, Globe, RefreshCw, RotateCw, ShieldCheck } from 'lucide-react';
import { Button } from '../ui/Button';
import { Chip, type Tone } from '../ui/Chip';
import { Dialog } from '../ui/Dialog';
import { IndeterminateSpinner } from '../ui/IndeterminateSpinner';
import { Switch } from '../ui/Switch';
import { Select } from '../ui/Select';
import { FIELD_CLASS } from '../ui/Tabs';
import { systemClient, type AppUpdateStatus } from '../../services/clients/systemClient';

const INTERVAL_HOURS = [1, 6, 12, 24] as const;

export function AppUpdate() {
    const { t, i18n } = useTranslation();
    const [status, setStatus] = useState<AppUpdateStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [busyAction, setBusyAction] = useState<'check' | 'download' | 'restart' | 'config' | null>(null);
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [reconnecting, setReconnecting] = useState(false);
    const [proxyInput, setProxyInput] = useState('');
    const [error, setError] = useState<string | null>(null);

    const loadStatus = useCallback(async (signal?: AbortSignal) => {
        try {
            const next = await systemClient.getAppUpdate(signal);
            setStatus(next);
            setProxyInput(prev => (prev === '' && next.config.githubProxy ? next.config.githubProxy : prev));
            setError(null);
        } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError') return;
            if (reconnecting) return;
            setError(err instanceof Error ? err.message : t('updates.app.loadFailed'));
        } finally {
            setLoading(false);
        }
    }, [reconnecting, t]);

    useEffect(() => {
        const controller = new AbortController();
        void loadStatus(controller.signal);
        return () => controller.abort();
    }, [loadStatus]);

    useEffect(() => {
        if (!status) return;
        const active = status.phase === 'downloading' || status.phase === 'restarting' || reconnecting;
        if (!active) return;
        const startedAt = Date.now();
        const timer = window.setInterval(async () => {
            if (reconnecting && Date.now() - startedAt < 2_000) return;
            try {
                const next = await systemClient.getAppUpdate();
                setStatus(next);
                if (reconnecting && next.phase !== 'restarting') {
                    setReconnecting(false);
                    window.location.reload();
                }
            } catch {
                // During restart the server is briefly unreachable; keep polling.
            }
        }, 2_000);
        return () => window.clearInterval(timer);
    }, [status, reconnecting]);

    const handleCheck = async () => {
        setBusyAction('check');
        setError(null);
        try {
            const next = await systemClient.checkAppUpdate();
            setStatus(next);
        } catch (err) {
            setError(err instanceof Error ? err.message : t('updates.app.checkFailed'));
        } finally {
            setBusyAction(null);
        }
    };

    const handleDownload = async () => {
        setBusyAction('download');
        setError(null);
        try {
            const next = await systemClient.downloadAppUpdate();
            setStatus(next);
        } catch (err) {
            setError(err instanceof Error ? err.message : t('updates.app.downloadFailed'));
        } finally {
            setBusyAction(null);
        }
    };

    const handleRestart = async () => {
        setConfirmOpen(false);
        setBusyAction('restart');
        setError(null);
        try {
            const next = await systemClient.restartAppUpdate();
            setStatus(next);
            setReconnecting(true);
        } catch (err) {
            setError(err instanceof Error ? err.message : t('updates.app.restartFailed'));
        } finally {
            setBusyAction(null);
        }
    };

    const handleConfigChange = async (patch: { autoCheckEnabled?: boolean; checkIntervalHours?: number; githubProxy?: string }) => {
        setBusyAction('config');
        setError(null);
        try {
            const next = await systemClient.setAppUpdateConfig(patch);
            setStatus(next);
            setProxyInput(next.config.githubProxy);
        } catch (err) {
            setError(err instanceof Error ? err.message : t('updates.app.saveConfigFailed'));
        } finally {
            setBusyAction(null);
        }
    };

    const statusBadge = (): { label: string; tone: Tone } | null => {
        if (loading) return null;
        if (reconnecting || status?.phase === 'restarting') return { label: t('updates.app.restarting'), tone: 'info' };
        if (status?.phase === 'downloading') return { label: `${status.progress}%`, tone: 'primary' };
        if (status?.canInstall) return { label: t('updates.app.restartButton'), tone: 'success' };
        if (status?.updateAvailable && status.latestVersion) {
            return { label: t('updates.latest', { version: status.latestVersion }), tone: 'info' };
        }
        if (status?.phase === 'failed') return { label: t('updates.checkFailed'), tone: 'danger' };
        if (status) return { label: t('updates.upToDate'), tone: 'neutral' };
        return null;
    };

    const describeState = (): string => {
        if (loading) return t('updates.app.loading');
        if (reconnecting || status?.phase === 'restarting') return t('updates.app.reconnecting');
        if (!status) return error || t('updates.app.loadFailed');
        if (!status.supported) return t('updates.app.unsupported');
        if (status.phase === 'downloading') {
            return t('updates.app.downloading', { percent: status.progress });
        }
        if (status.canInstall && status.stagedVersion) {
            return t('updates.app.readyToRestart', {
                version: status.stagedVersion,
                sha: (status.verifiedSha256 || '').slice(0, 10),
            });
        }
        if (status.updateAvailable && status.latestVersion) {
            return t('updates.app.available', {
                version: status.latestVersion,
                rev: status.latestRevision ? ` (${status.latestRevision.slice(0, 7)})` : '',
            });
        }
        if (status.phase === 'failed') {
            return status.lastError || t('updates.app.failed');
        }
        return t('updates.app.upToDate', {
            version: status.currentVersion,
            rev: status.currentRevision ? ` (${status.currentRevision.slice(0, 7)})` : '',
        });
    };

    const isDownloading = status?.phase === 'downloading' || busyAction === 'download';
    const isRestarting = status?.phase === 'restarting' || reconnecting || busyAction === 'restart';
    const badge = statusBadge();
    const versionText = status
        ? `${t('updates.current', { version: status.currentVersion })}${status.currentRevision ? ` (${status.currentRevision.slice(0, 7)})` : ''}`
        : '';

    return (
        <div className="divide-y divide-border/70">
            {/* Unified version & in-app self-update row */}
            <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <span className="text-sm font-semibold text-foreground">TG Vault</span>
                        {versionText && (
                            <span className="text-xs text-muted-foreground tabular-nums">{versionText}</span>
                        )}
                        {badge && <Chip tone={badge.tone}>{badge.label}</Chip>}
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground sm:pl-10">{describeState()}</p>
                    {status?.lastCheckedAt && (
                        <p className="text-[11px] text-muted-foreground/80 sm:pl-10 tabular-nums">
                            {t('updates.lastChecked', { time: new Date(status.lastCheckedAt).toLocaleString(i18n.resolvedLanguage || i18n.language) })}
                        </p>
                    )}
                    {isDownloading && status && (
                        <div className="pt-1 sm:pl-10">
                            <div className="h-1.5 w-full max-w-xs overflow-hidden rounded-full bg-muted">
                                <div
                                    className="h-full rounded-full bg-primary transition-all duration-300"
                                    style={{ width: `${Math.max(4, status.progress)}%` }}
                                />
                            </div>
                        </div>
                    )}
                    {error && (
                        <p className="text-xs text-destructive sm:pl-10">{error}</p>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                    {status?.releaseUrl && (
                        <a
                            href={status.releaseUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex h-9 items-center gap-1 rounded-[8px] border border-input bg-card/80 px-3 text-xs font-medium text-foreground transition-colors hover:bg-primary/[0.06]"
                        >
                            {t('updates.releaseNotes')} <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                    )}
                    <Button
                        size="sm"
                        variant="outline"
                        disabled={loading || busyAction !== null || isDownloading || isRestarting}
                        onClick={() => void handleCheck()}
                    >
                        {busyAction === 'check' ? (
                            <IndeterminateSpinner label={t('updates.app.checking')} size="sm" />
                        ) : (
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                        )}
                        {t('updates.app.checkButton')}
                    </Button>

                    {status?.canDownload && (
                        <Button
                            size="sm"
                            disabled={busyAction !== null || isDownloading || isRestarting}
                            onClick={() => void handleDownload()}
                        >
                            {isDownloading ? (
                                <IndeterminateSpinner label={t('updates.app.downloadingShort')} size="sm" />
                            ) : (
                                <Download className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            {t('updates.app.downloadButton')}
                        </Button>
                    )}

                    {status?.canInstall && (
                        <Button
                            size="sm"
                            disabled={busyAction !== null || isRestarting}
                            onClick={() => setConfirmOpen(true)}
                        >
                            {isRestarting ? (
                                <IndeterminateSpinner label={t('updates.app.restarting')} size="sm" />
                            ) : (
                                <RotateCw className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            {t('updates.app.restartButton')}
                        </Button>
                    )}
                </div>
            </div>

            {/* Auto-check schedule & GitHub Proxy settings */}
            {status && (
                <div className="space-y-3 px-5 py-4">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0">
                            <div className="text-sm font-medium text-foreground">{t('updates.app.autoCheckTitle')}</div>
                            <p className="mt-0.5 text-xs text-muted-foreground">{t('updates.app.autoCheckDescription')}</p>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                            <Select
                                ariaLabel={t('updates.app.intervalLabel')}
                                value={String(status.config.checkIntervalHours)}
                                disabled={busyAction === 'config'}
                                onValueChange={val => void handleConfigChange({ checkIntervalHours: Number(val) })}
                                options={INTERVAL_HOURS.map(hours => ({
                                    value: String(hours),
                                    label: t('updates.app.intervalHours', { count: hours }),
                                }))}
                                className="w-32"
                            />
                            <Switch
                                checked={status.config.autoCheckEnabled}
                                disabled={busyAction === 'config'}
                                label={t('updates.app.autoCheckTitle')}
                                onChange={next => void handleConfigChange({ autoCheckEnabled: next })}
                            />
                        </div>
                    </div>

                    <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-2 min-w-0">
                            <Globe className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <div className="min-w-0">
                                <div className="text-xs font-medium text-foreground">{t('updates.app.proxyLabel')}</div>
                                <p className="text-[11px] text-muted-foreground">{t('updates.app.proxyHint')}</p>
                            </div>
                        </div>
                        <div className="flex items-center gap-2 sm:w-80">
                            <input
                                type="url"
                                value={proxyInput}
                                onChange={event => setProxyInput(event.target.value)}
                                placeholder={t('updates.app.proxyPlaceholder')}
                                className={`${FIELD_CLASS} flex-1 text-xs`}
                            />
                            <Button
                                size="sm"
                                variant="outline"
                                disabled={busyAction === 'config' || proxyInput.trim().replace(/\/+$/, '') === status.config.githubProxy}
                                onClick={() => void handleConfigChange({ githubProxy: proxyInput.trim() })}
                            >
                                {t('updates.app.saveProxy')}
                            </Button>
                        </div>
                    </div>
                </div>
            )}

            <Dialog
                open={confirmOpen}
                onClose={() => setConfirmOpen(false)}
                labelledBy="app-update-restart-title"
                describedBy="app-update-restart-desc"
                className="w-full max-w-md p-6"
            >
                <h3 id="app-update-restart-title" className="text-base font-semibold text-foreground">
                    {t('updates.app.confirmTitle')}
                </h3>
                <p id="app-update-restart-desc" className="mt-2.5 text-sm leading-6 text-muted-foreground">
                    {t('updates.app.confirmDescription', { version: status?.stagedVersion || '' })}
                </p>
                <div className="mt-5 flex justify-end gap-2">
                    <Button variant="outline" onClick={() => setConfirmOpen(false)}>
                        {t('app.cancel')}
                    </Button>
                    <Button onClick={() => void handleRestart()}>
                        {t('updates.app.restartButton')}
                    </Button>
                </div>
            </Dialog>
        </div>
    );
}
