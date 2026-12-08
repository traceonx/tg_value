import type { UpdateStatus } from '../apiTypes';
import { apiRequest } from '../httpClient';
import { tr } from '../../i18n/runtime';
import { getApiHeaders } from './clientHeaders';

export interface AppUpdateConfig {
    autoCheckEnabled: boolean;
    checkIntervalHours: number;
    githubProxy: string;
}

export interface AppUpdateStatus {
    supported: boolean;
    phase: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'restarting' | 'failed';
    currentVersion: string;
    currentRevision: string | null;
    latestVersion: string | null;
    latestRevision: string | null;
    releaseTag: string | null;
    releaseName: string | null;
    releaseUrl: string | null;
    releaseNotes: string | null;
    publishedAt: string | null;
    updateAvailable: boolean;
    progress: number;
    downloadedBytes: number;
    totalBytes: number | null;
    stagedVersion: string | null;
    stagedRevision: string | null;
    verifiedSha256: string | null;
    canDownload: boolean;
    canInstall: boolean;
    canRetry: boolean;
    lastCheckedAt: string | null;
    lastError: string | null;
    config: AppUpdateConfig;
}

export class SystemClient {
    async getAppUpdate(signal?: AbortSignal): Promise<AppUpdateStatus> {
        const response = await apiRequest('/api/system/app-update', {
            cache: 'no-store',
            headers: getApiHeaders(),
            signal,
        });
        return response.json();
    }

    async checkAppUpdate(): Promise<AppUpdateStatus> {
        const response = await apiRequest('/api/system/app-update/check', {
            method: 'POST',
            cache: 'no-store',
            headers: getApiHeaders(),
            fallback: tr('updates.app.checkFailed'),
        });
        return response.json();
    }

    async downloadAppUpdate(): Promise<AppUpdateStatus> {
        const response = await apiRequest('/api/system/app-update/download', {
            method: 'POST',
            cache: 'no-store',
            headers: getApiHeaders(),
            fallback: tr('updates.app.downloadFailed'),
        });
        return response.json();
    }

    async restartAppUpdate(): Promise<AppUpdateStatus> {
        const response = await apiRequest('/api/system/app-update/restart', {
            method: 'POST',
            cache: 'no-store',
            headers: getApiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ confirm: true }),
            fallback: tr('updates.app.restartFailed'),
        });
        return response.json();
    }

    async setAppUpdateConfig(patch: Partial<AppUpdateConfig>): Promise<AppUpdateStatus> {
        const response = await apiRequest('/api/system/app-update/config', {
            method: 'PUT',
            cache: 'no-store',
            headers: getApiHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(patch),
            fallback: tr('updates.app.saveConfigFailed'),
        });
        return response.json();
    }

    async getUpdateStatus(): Promise<UpdateStatus> {
        const response = await apiRequest('/api/system/update-status', {
            credentials: 'include',
            cache: 'no-store',
            headers: getApiHeaders(),
        });
        if (!response.ok) throw new Error(tr('errors.services.system.getVersionFailed'));
        return response.json();
    }

    async checkForUpdates(): Promise<UpdateStatus> {
        const response = await apiRequest('/api/system/update-check', {
            method: 'POST',
            credentials: 'include',
            cache: 'no-store',
            headers: getApiHeaders(),
        });
        if (response.status === 429) throw new Error(tr('errors.services.system.updateCheckRateLimited'));
        if (!response.ok) throw new Error(tr('errors.services.system.checkVersionFailed'));
        return response.json();
    }

    async healthCheck(): Promise<{ status: string; timestamp: string }> {
        const response = await apiRequest('/health');
        if (!response.ok) throw new Error(tr('errors.services.system.healthCheckFailed'));
        return response.json();
    }
}

export const systemClient = new SystemClient();
