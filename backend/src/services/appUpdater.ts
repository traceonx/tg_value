import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { getSetting, setSetting } from '../utils/settings.js';
import { APP_VERSION } from './appVersion.js';
import { compareVersions, DEFAULT_UPDATE_REPOSITORY, normalizeVersion } from './updateChecker.js';

const execFileAsync = promisify(execFile);

export const APP_UPDATE_RESTART_EXIT_CODE = 75;
export const APP_UPDATE_CONFIG_KEY = 'app_auto_update_config_v1';
export const ALLOWED_CHECK_INTERVAL_HOURS = [1, 6, 12, 24] as const;

const BUNDLE_ASSET_NAME = 'tg-vault-bundle.tar.gz';
const CHECKSUM_ASSET_NAME = 'tg-vault-bundle.tar.gz.sha256';
const MANIFEST_ASSET_NAME = 'bundle-manifest.json';
const REQUEST_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000;
const MAX_RETRIES = 3;

export type AppUpdatePhase =
    | 'idle'
    | 'checking'
    | 'available'
    | 'downloading'
    | 'ready'
    | 'restarting'
    | 'failed';

export interface AppUpdateConfig {
    autoCheckEnabled: boolean;
    checkIntervalHours: number;
    githubProxy: string;
}

export interface BundleReleaseCandidate {
    version: string;
    revision: string | null;
    tag: string;
    name: string;
    url: string;
    notes: string | null;
    publishedAt: string | null;
    bundleUrl: string;
    checksumUrl: string;
    manifestUrl: string | null;
    bundleSize: number | null;
}

export interface StagedBundleMetadata {
    version: string;
    revision: string | null;
    sha256: string;
    stagedAt: string;
}

export interface AppUpdateStatus {
    supported: boolean;
    phase: AppUpdatePhase;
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

export interface AppUpdaterConfigStore {
    load(): Promise<Partial<AppUpdateConfig> | null>;
    save(config: AppUpdateConfig): Promise<void>;
}

export interface AppUpdaterOptions {
    repository?: string;
    currentVersion?: string;
    currentRevision?: string | null;
    imageRevision?: string | null;
    updateDir?: string;
    supported?: boolean;
    defaultAutoCheckEnabled?: boolean;
    defaultGithubProxy?: string;
    fetch?: typeof globalThis.fetch;
    extractBundle?: (archivePath: string, destinationDir: string) => Promise<void>;
    exitProcess?: (code: number) => void;
    restartDelayMs?: number;
    configStore?: AppUpdaterConfigStore;
    now?: () => Date;
    sleep?: (ms: number) => Promise<void>;
}

export class AppUpdateError extends Error {
    constructor(public readonly status: number, public readonly code: string, message: string) {
        super(message);
        this.name = 'AppUpdateError';
    }
}

export function normalizeGithubProxy(raw: unknown): string {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return '';
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        throw new AppUpdateError(400, 'INVALID_GITHUB_PROXY', 'GitHub 代理地址格式无效，请输入完整的 http(s):// 地址');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new AppUpdateError(400, 'INVALID_GITHUB_PROXY', 'GitHub 代理地址仅支持 http 或 https 协议');
    }
    return trimmed.replace(/\/+$/, '');
}

export function applyGithubProxy(url: string, proxy: string): string {
    const normalized = proxy.trim().replace(/\/+$/, '');
    if (!normalized) return url;
    if (url.startsWith(`${normalized}/`)) return url;
    return `${normalized}/${url}`;
}

export function normalizeCheckIntervalHours(raw: unknown): number {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || !(ALLOWED_CHECK_INTERVAL_HOURS as readonly number[]).includes(parsed)) {
        throw new AppUpdateError(400, 'INVALID_INTERVAL', '检查间隔仅支持 1、6、12 或 24 小时');
    }
    return parsed;
}

export function isCandidateNewer(
    currentVersion: string,
    currentRevision: string | null,
    candidateVersion: string,
    candidateRevision: string | null,
): boolean {
    const curVer = normalizeVersion(currentVersion);
    const nextVer = normalizeVersion(candidateVersion);
    if (curVer && nextVer) {
        const cmp = compareVersions(nextVer, curVer);
        if (cmp > 0) return true;
        if (cmp < 0) return false;
    }
    const curRev = normalizeRevision(currentRevision);
    const nextRev = normalizeRevision(candidateRevision);
    if (curRev && nextRev && curRev !== nextRev) {
        return true;
    }
    return false;
}

export function normalizeRevision(raw: string | null | undefined): string | null {
    const trimmed = String(raw ?? '').trim().toLowerCase();
    if (!trimmed || trimmed === 'unknown' || trimmed === 'dev' || trimmed === 'worktree') return null;
    const match = trimmed.match(/^[a-f0-9]{7,40}$/);
    return match ? match[0].slice(0, 12) : null;
}

function parseSha256Text(raw: string): string | null {
    const match = raw.trim().match(/\b([a-fA-F0-9]{64})\b/);
    return match ? match[1].toLowerCase() : null;
}

function defaultConfigStore(): AppUpdaterConfigStore {
    return {
        async load() {
            const raw = await getSetting<string>(APP_UPDATE_CONFIG_KEY, '');
            if (!raw) return null;
            try {
                const parsed = JSON.parse(raw);
                return parsed && typeof parsed === 'object' ? parsed as Partial<AppUpdateConfig> : null;
            } catch {
                return null;
            }
        },
        async save(config) {
            await setSetting(APP_UPDATE_CONFIG_KEY, JSON.stringify(config));
        },
    };
}

async function defaultExtractBundle(archivePath: string, destinationDir: string): Promise<void> {
    fs.rmSync(destinationDir, { recursive: true, force: true });
    fs.mkdirSync(destinationDir, { recursive: true });
    await execFileAsync('tar', ['-xzf', archivePath, '-C', destinationDir]);
}

function readJsonFile<T>(filePath: string): T | null {
    try {
        if (!fs.existsSync(filePath)) return null;
        return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
    } catch {
        return null;
    }
}

export function createAppUpdater(options: AppUpdaterOptions = {}) {
    const repository = options.repository || process.env.UPDATE_CHECK_REPO || DEFAULT_UPDATE_REPOSITORY;
    const updateDir = options.updateDir || process.env.TG_VAULT_UPDATE_DIR || '/data/updates';
    const supported = options.supported ?? (process.env.TG_VAULT_IN_APP_UPDATE === 'true');
    const currentVersion = normalizeVersion(options.currentVersion || process.env.TG_VAULT_APP_VERSION || APP_VERSION) || APP_VERSION;
    const currentRevision = normalizeRevision(options.currentRevision ?? process.env.TG_VAULT_APP_REVISION ?? process.env.SOURCE_REVISION);
    const imageRevision = normalizeRevision(options.imageRevision ?? process.env.TG_VAULT_IMAGE_REVISION ?? process.env.SOURCE_REVISION);
    const request = options.fetch || globalThis.fetch;
    const extractBundle = options.extractBundle || defaultExtractBundle;
    const exitProcess = options.exitProcess || ((code: number) => process.exit(code));
    const restartDelayMs = options.restartDelayMs ?? 400;
    const configStore = options.configStore || defaultConfigStore();
    const now = options.now || (() => new Date());
    const sleep = options.sleep || ((ms: number) => new Promise(resolve => setTimeout(resolve, ms)));

    const defaultConfig: AppUpdateConfig = {
        autoCheckEnabled: options.defaultAutoCheckEnabled ?? (process.env.APP_AUTO_UPDATE === 'true'),
        checkIntervalHours: 6,
        githubProxy: (options.defaultGithubProxy ?? process.env.GITHUB_PROXY ?? '').trim().replace(/\/+$/, ''),
    };

    const stagedDir = path.join(updateDir, 'staged');
    const stagedExtractedDir = path.join(stagedDir, 'extracted');
    const stagedManifestPath = path.join(stagedDir, 'manifest.json');
    const applyFlagPath = path.join(updateDir, 'apply.flag');

    let configLoaded = false;
    let config: AppUpdateConfig = { ...defaultConfig };
    let phase: AppUpdatePhase = 'idle';
    let candidate: BundleReleaseCandidate | null = null;
    let staged: StagedBundleMetadata | null = null;
    let progress = 0;
    let downloadedBytes = 0;
    let totalBytes: number | null = null;
    let lastCheckedAt: string | null = null;
    let lastError: string | null = null;
    let checkInFlight: Promise<AppUpdateStatus> | null = null;
    let downloadInFlight: Promise<AppUpdateStatus> | null = null;
    let timer: NodeJS.Timeout | null = null;

    function hydrateStagedFromDisk() {
        const meta = readJsonFile<StagedBundleMetadata>(stagedManifestPath);
        if (!meta || !meta.version || !meta.sha256) {
            staged = null;
            return;
        }
        const entryExists = fs.existsSync(path.join(stagedExtractedDir, 'dist', 'index.js'));
        const publicExists = fs.existsSync(path.join(stagedExtractedDir, 'public', 'index.html'));
        if (!entryExists || !publicExists) {
            staged = null;
            return;
        }
        if (!isCandidateNewer(currentVersion, currentRevision, meta.version, meta.revision)) {
            staged = null;
            return;
        }
        staged = meta;
        if (phase === 'idle') {
            phase = 'ready';
            progress = 100;
        }
    }

    async function ensureConfigLoaded(): Promise<AppUpdateConfig> {
        if (configLoaded) return config;
        configLoaded = true;
        const stored = await configStore.load().catch(() => null);
        if (stored) {
            const interval = (ALLOWED_CHECK_INTERVAL_HOURS as readonly number[]).includes(Number(stored.checkIntervalHours))
                ? Number(stored.checkIntervalHours)
                : defaultConfig.checkIntervalHours;
            let proxy = defaultConfig.githubProxy;
            if (typeof stored.githubProxy === 'string') {
                try { proxy = normalizeGithubProxy(stored.githubProxy); } catch { /* fallback */ }
            }
            config = {
                autoCheckEnabled: typeof stored.autoCheckEnabled === 'boolean' ? stored.autoCheckEnabled : defaultConfig.autoCheckEnabled,
                checkIntervalHours: interval,
                githubProxy: proxy,
            };
        }
        hydrateStagedFromDisk();
        return config;
    }

    function buildStatus(): AppUpdateStatus {
        const updateAvailable = Boolean(
            candidate && isCandidateNewer(currentVersion, currentRevision, candidate.version, candidate.revision),
        );
        const hasValidStaged = Boolean(
            staged && isCandidateNewer(currentVersion, currentRevision, staged.version, staged.revision),
        );
        const canInstall = supported && hasValidStaged && phase !== 'downloading' && phase !== 'restarting';
        const canDownload = supported && updateAvailable && phase !== 'downloading' && phase !== 'restarting' && (
            !hasValidStaged
            || staged?.version !== candidate?.version
            || (candidate?.revision && staged?.revision !== candidate.revision)
        );
        const canRetry = supported && phase === 'failed';

        return {
            supported,
            phase: hasValidStaged && phase === 'idle' ? 'ready' : phase,
            currentVersion,
            currentRevision,
            latestVersion: candidate?.version ?? staged?.version ?? null,
            latestRevision: candidate?.revision ?? staged?.revision ?? null,
            releaseTag: candidate?.tag ?? null,
            releaseName: candidate?.name ?? null,
            releaseUrl: candidate?.url ?? null,
            releaseNotes: candidate?.notes ?? null,
            publishedAt: candidate?.publishedAt ?? null,
            updateAvailable: updateAvailable || hasValidStaged,
            progress: phase === 'ready' || (hasValidStaged && phase === 'idle') ? 100 : progress,
            downloadedBytes,
            totalBytes,
            stagedVersion: hasValidStaged ? staged!.version : null,
            stagedRevision: hasValidStaged ? staged!.revision : null,
            verifiedSha256: hasValidStaged ? staged!.sha256 : null,
            canDownload: Boolean(canDownload),
            canInstall,
            canRetry,
            lastCheckedAt,
            lastError,
            config: { ...config },
        };
    }

    async function fetchWithRetry(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
        let lastErr: unknown;
        for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), timeoutMs);
            try {
                const res = await request(url, { ...init, signal: controller.signal });
                if (res.status >= 500 || res.status === 429) {
                    throw new Error(`HTTP ${res.status}`);
                }
                return res;
            } catch (error) {
                lastErr = error;
                if (attempt < MAX_RETRIES) {
                    await sleep(attempt * 1_000);
                }
            } finally {
                clearTimeout(timeout);
            }
        }
        throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
    }

    async function fetchLatestReleaseCandidate(): Promise<BundleReleaseCandidate | null> {
        const headers = {
            Accept: 'application/vnd.github+json',
            'User-Agent': `tg-vault/${currentVersion}`,
        };

        // Check GitHub releases list so both standard vX.Y.Z releases and rolling `latest` releases work.
        const apiUrl = `https://api.github.com/repos/${repository}/releases?per_page=10`;
        const response = await fetchWithRetry(apiUrl, { headers }, REQUEST_TIMEOUT_MS);
        if (!response.ok) {
            throw new Error(`检查更新失败（GitHub API HTTP ${response.status}）`);
        }
        const releases = await response.json();
        if (!Array.isArray(releases)) return null;

        let best: BundleReleaseCandidate | null = null;
        for (const rel of releases) {
            if (!rel || rel.draft === true) continue;
            const assets = Array.isArray(rel.assets) ? rel.assets : [];
            const bundleAsset = assets.find((a: any) => a?.name === BUNDLE_ASSET_NAME && typeof a?.browser_download_url === 'string');
            const checksumAsset = assets.find((a: any) => a?.name === CHECKSUM_ASSET_NAME && typeof a?.browser_download_url === 'string');
            if (!bundleAsset || !checksumAsset) continue;

            const manifestAsset = assets.find((a: any) => a?.name === MANIFEST_ASSET_NAME && typeof a?.browser_download_url === 'string');
            let manifestVersion: string | null = null;
            let manifestRevision: string | null = null;

            if (manifestAsset?.browser_download_url) {
                try {
                    const manifestRes = await fetchWithRetry(
                        applyGithubProxy(manifestAsset.browser_download_url, config.githubProxy),
                        { headers: { 'User-Agent': `tg-vault/${currentVersion}` } },
                        REQUEST_TIMEOUT_MS,
                    );
                    if (manifestRes.ok) {
                        const manifestJson = await manifestRes.json() as any;
                        manifestVersion = normalizeVersion(manifestJson?.version);
                        manifestRevision = normalizeRevision(manifestJson?.revision);
                    }
                } catch {
                    // Fallback to release tag/name parsing below.
                }
            }

            const tagVersion = normalizeVersion(rel.tag_name)
                || normalizeVersion(String(rel.name || '').match(/v?\d+\.\d+\.\d+/)?.[0])
                || manifestVersion;
            if (!tagVersion) continue;

            const revisionFromName = normalizeRevision(String(rel.name || '').match(/\(([a-f0-9]{7,40})\)/i)?.[1]);
            const resolvedRevision = manifestRevision || revisionFromName || normalizeRevision(rel.target_commitish);

            const item: BundleReleaseCandidate = {
                version: tagVersion,
                revision: resolvedRevision,
                tag: String(rel.tag_name || ''),
                name: String(rel.name || `TG Vault v${tagVersion}`).trim().slice(0, 160),
                url: String(rel.html_url || `https://github.com/${repository}/releases`),
                notes: typeof rel.body === 'string' && rel.body.trim() ? rel.body.trim().slice(0, 800) : null,
                publishedAt: typeof rel.published_at === 'string' ? rel.published_at : null,
                bundleUrl: bundleAsset.browser_download_url,
                checksumUrl: checksumAsset.browser_download_url,
                manifestUrl: manifestAsset?.browser_download_url ?? null,
                bundleSize: Number.isFinite(Number(bundleAsset.size)) ? Number(bundleAsset.size) : null,
            };

            if (!best) {
                best = item;
            } else {
                const cmp = compareVersions(item.version, best.version);
                if (cmp > 0) {
                    best = item;
                } else if (cmp === 0 && (item.publishedAt || '') > (best.publishedAt || '')) {
                    best = item;
                }
            }
        }
        return best;
    }

    async function checkNow(): Promise<AppUpdateStatus> {
        await ensureConfigLoaded();
        if (phase === 'downloading' || phase === 'restarting') {
            return buildStatus();
        }
        if (checkInFlight) return checkInFlight;

        const prevPhase = phase;
        phase = 'checking';
        lastError = null;

        checkInFlight = (async () => {
            try {
                const found = await fetchLatestReleaseCandidate();
                lastCheckedAt = now().toISOString();
                if (found) {
                    candidate = found;
                }
                hydrateStagedFromDisk();
                const hasNewer = Boolean(found && isCandidateNewer(currentVersion, currentRevision, found.version, found.revision));
                if (staged && (!hasNewer || (staged.version === found?.version && (!found?.revision || staged.revision === found.revision)))) {
                    phase = 'ready';
                } else if (hasNewer) {
                    phase = 'available';
                } else {
                    phase = staged ? 'ready' : 'idle';
                }
            } catch (error) {
                lastError = `检查阶段失败：${error instanceof Error ? error.message : String(error)}`;
                // Preserve already-staged bundle on check failure (MoviePilot V3 rule).
                phase = staged ? 'ready' : (prevPhase === 'available' ? 'available' : 'failed');
            } finally {
                checkInFlight = null;
            }
            return buildStatus();
        })();

        return checkInFlight;
    }

    async function downloadUpdate(): Promise<AppUpdateStatus> {
        await ensureConfigLoaded();
        if (!supported) {
            throw new AppUpdateError(403, 'APP_UPDATE_UNSUPPORTED', '当前运行环境未启用容器内自升级（请使用单容器 NAS 镜像运行）');
        }
        if (phase === 'restarting') {
            throw new AppUpdateError(409, 'APP_UPDATE_RESTARTING', '服务正在重启应用更新');
        }
        if (downloadInFlight) return downloadInFlight;

        // Refresh release metadata once before downloading so we never download a stale target.
        if (!candidate) {
            await checkNow();
        }
        if (!candidate || !isCandidateNewer(currentVersion, currentRevision, candidate.version, candidate.revision)) {
            throw new AppUpdateError(409, 'NO_UPDATE_AVAILABLE', '当前已是最新版本，无需下载');
        }

        const target = { ...candidate };
        phase = 'downloading';
        progress = 0;
        downloadedBytes = 0;
        totalBytes = target.bundleSize;
        lastError = null;

        downloadInFlight = (async () => {
            const stagingDir = path.join(updateDir, 'staging');
            const tmpArchive = path.join(stagingDir, 'bundle.tar.gz.tmp');
            const tmpExtract = path.join(stagingDir, 'extracted');

            try {
                fs.mkdirSync(stagingDir, { recursive: true });
                fs.mkdirSync(stagedDir, { recursive: true });

                // 1. Download SHA-256 checksum file first.
                const checksumRes = await fetchWithRetry(
                    applyGithubProxy(target.checksumUrl, config.githubProxy),
                    { headers: { 'User-Agent': `tg-vault/${currentVersion}` } },
                    REQUEST_TIMEOUT_MS,
                );
                if (!checksumRes.ok) {
                    throw new Error(`下载校验文件失败（HTTP ${checksumRes.status}）`);
                }
                const expectedSha256 = parseSha256Text(await checksumRes.text());
                if (!expectedSha256) {
                    throw new Error('校验文件格式无效（缺少 SHA-256 摘要）');
                }

                // 2. Download bundle archive with retry & streaming SHA-256 verification.
                let actualSha256 = '';
                for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
                    fs.rmSync(tmpArchive, { force: true });
                    downloadedBytes = 0;
                    progress = 0;
                    try {
                        const controller = new AbortController();
                        const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
                        try {
                            const bundleRes = await request(
                                applyGithubProxy(target.bundleUrl, config.githubProxy),
                                { headers: { 'User-Agent': `tg-vault/${currentVersion}` }, signal: controller.signal },
                            );
                            if (!bundleRes.ok || !bundleRes.body) {
                                throw new Error(`下载更新包失败（HTTP ${bundleRes.status}）`);
                            }
                            const contentLength = Number(bundleRes.headers.get('content-length'));
                            if (Number.isFinite(contentLength) && contentLength > 0) {
                                totalBytes = contentLength;
                            }

                            const hash = crypto.createHash('sha256');
                            const out = fs.createWriteStream(tmpArchive);
                            const reader = bundleRes.body.getReader();

                            await new Promise<void>((resolve, reject) => {
                                out.on('error', reject);
                                (async () => {
                                    try {
                                        while (true) {
                                            const { done, value } = await reader.read();
                                            if (done) break;
                                            if (!value) continue;
                                            hash.update(value);
                                            downloadedBytes += value.byteLength;
                                            if (totalBytes && totalBytes > 0) {
                                                progress = Math.min(95, Math.floor((downloadedBytes / totalBytes) * 95));
                                            }
                                            if (!out.write(value)) {
                                                await new Promise<void>(r => out.once('drain', r));
                                            }
                                        }
                                        out.end(() => resolve());
                                    } catch (err) {
                                        out.destroy();
                                        reject(err);
                                    }
                                })();
                            });

                            actualSha256 = hash.digest('hex').toLowerCase();
                            break;
                        } finally {
                            clearTimeout(timeout);
                        }
                    } catch (error) {
                        if (attempt >= MAX_RETRIES) throw error;
                        await sleep(attempt * 1_000);
                    }
                }

                // 3. Verify SHA-256 checksum strictly before extracting.
                if (actualSha256 !== expectedSha256) {
                    throw new Error(`SHA-256 校验不通过（期望 ${expectedSha256.slice(0, 12)}，实际 ${actualSha256.slice(0, 12)}）`);
                }

                // 4. Extract and validate bundle structure before promoting to staged.
                await extractBundle(tmpArchive, tmpExtract);
                const hasBackend = fs.existsSync(path.join(tmpExtract, 'dist', 'index.js'));
                const hasFrontend = fs.existsSync(path.join(tmpExtract, 'public', 'index.html'));
                if (!hasBackend || !hasFrontend) {
                    throw new Error('更新包结构不完整（缺少 dist/index.js 或 public/index.html）');
                }

                fs.rmSync(stagedExtractedDir, { recursive: true, force: true });
                fs.renameSync(tmpExtract, stagedExtractedDir);

                const metadata: StagedBundleMetadata = {
                    version: target.version,
                    revision: target.revision,
                    sha256: actualSha256,
                    stagedAt: now().toISOString(),
                };
                fs.writeFileSync(stagedManifestPath, JSON.stringify(metadata, null, 2), 'utf8');
                fs.rmSync(tmpArchive, { force: true });

                staged = metadata;
                progress = 100;
                phase = 'ready';
                lastError = null;
            } catch (error) {
                fs.rmSync(tmpArchive, { force: true });
                fs.rmSync(tmpExtract, { recursive: true, force: true });
                lastError = `下载阶段失败：${error instanceof Error ? error.message : String(error)}`;
                phase = 'failed';
            } finally {
                downloadInFlight = null;
            }
            return buildStatus();
        })();

        return downloadInFlight;
    }

    async function restartAndApply(): Promise<AppUpdateStatus> {
        await ensureConfigLoaded();
        hydrateStagedFromDisk();
        if (!supported) {
            throw new AppUpdateError(403, 'APP_UPDATE_UNSUPPORTED', '当前运行环境未启用容器内自升级');
        }
        if (phase === 'downloading') {
            throw new AppUpdateError(409, 'APP_UPDATE_BUSY', '更新包正在下载中，请等待校验完成后再重启');
        }
        if (!staged || !isCandidateNewer(currentVersion, currentRevision, staged.version, staged.revision)) {
            throw new AppUpdateError(409, 'NO_STAGED_UPDATE', '尚未下载并通过校验的更新包，请先下载更新');
        }

        fs.mkdirSync(updateDir, { recursive: true });
        fs.writeFileSync(applyFlagPath, JSON.stringify({
            version: staged.version,
            revision: staged.revision,
            sha256: staged.sha256,
            imageRevision,
            requestedAt: now().toISOString(),
        }, null, 2), 'utf8');

        phase = 'restarting';
        lastError = null;

        const exitTimer = setTimeout(() => {
            exitProcess(APP_UPDATE_RESTART_EXIT_CODE);
        }, restartDelayMs);
        exitTimer.unref?.();

        return buildStatus();
    }

    function applySchedule() {
        if (timer) {
            clearInterval(timer);
            timer = null;
        }
        if (!config.autoCheckEnabled) return;
        const intervalMs = config.checkIntervalHours * 60 * 60 * 1000;
        timer = setInterval(() => {
            void checkNow().catch(() => undefined);
        }, intervalMs);
        timer.unref?.();
    }

    async function updateConfig(patch: Partial<AppUpdateConfig>): Promise<AppUpdateStatus> {
        await ensureConfigLoaded();
        const next: AppUpdateConfig = {
            autoCheckEnabled: patch.autoCheckEnabled !== undefined ? Boolean(patch.autoCheckEnabled) : config.autoCheckEnabled,
            checkIntervalHours: patch.checkIntervalHours !== undefined
                ? normalizeCheckIntervalHours(patch.checkIntervalHours)
                : config.checkIntervalHours,
            githubProxy: patch.githubProxy !== undefined
                ? normalizeGithubProxy(patch.githubProxy)
                : config.githubProxy,
        };
        await configStore.save(next);
        config = next;
        applySchedule();
        return buildStatus();
    }

    async function getStatus(): Promise<AppUpdateStatus> {
        await ensureConfigLoaded();
        hydrateStagedFromDisk();
        return buildStatus();
    }

    async function startScheduler(): Promise<void> {
        await ensureConfigLoaded();
        applySchedule();
    }

    function stopScheduler(): void {
        if (timer) {
            clearInterval(timer);
            timer = null;
        }
    }

    return {
        getStatus,
        checkNow,
        downloadUpdate,
        restartAndApply,
        updateConfig,
        startScheduler,
        stopScheduler,
    };
}

export type AppUpdater = ReturnType<typeof createAppUpdater>;

let runtimeAppUpdater: AppUpdater | undefined;

export function getAppUpdater(): AppUpdater {
    runtimeAppUpdater ??= createAppUpdater();
    return runtimeAppUpdater;
}
