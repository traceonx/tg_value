import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
    APP_UPDATE_RESTART_EXIT_CODE,
    applyGithubProxy,
    createAppUpdater,
    isCandidateNewer,
    normalizeGithubProxy,
    type AppUpdateConfig,
} from './appUpdater.js';

function memoryConfigStore(initial: Partial<AppUpdateConfig> | null = null) {
    let saved = initial;
    return {
        async load() { return saved; },
        async save(next: AppUpdateConfig) { saved = { ...next }; },
        get current() { return saved; },
    };
}

test('github proxy normalization and URL rewriting handle trailing slashes and path prefixes', () => {
    assert.equal(normalizeGithubProxy(''), '');
    assert.equal(normalizeGithubProxy('https://ghfast.top/'), 'https://ghfast.top');
    assert.equal(normalizeGithubProxy('https://mirror.example.com/gh/'), 'https://mirror.example.com/gh');
    assert.equal(
        applyGithubProxy('https://github.com/traceonx/tg_value/releases/download/latest/tg-vault-bundle.tar.gz', 'https://ghfast.top'),
        'https://ghfast.top/https://github.com/traceonx/tg_value/releases/download/latest/tg-vault-bundle.tar.gz',
    );
    assert.throws(() => normalizeGithubProxy('ftp://bad.example'));
});

test('version and revision comparison detects both semver bumps and rolling commit updates', () => {
    assert.equal(isCandidateNewer('2.4.3', 'aaaaaaa', '2.4.4', 'aaaaaaa'), true);
    assert.equal(isCandidateNewer('2.4.3', 'aaaaaaa', '2.4.2', 'bbbbbbb'), false);
    assert.equal(isCandidateNewer('2.4.3', 'aaaaaaa', '2.4.3', 'bbbbbbb'), true);
    assert.equal(isCandidateNewer('2.4.3', 'aaaaaaa', '2.4.3', 'aaaaaaa'), false);
});

test('V3 appUpdater checks release, downloads with SHA-256 verification, stages bundle, and exits with code 75 on restart', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-vault-updater-'));
    try {
        const bundleBytes = Buffer.from('fake-tar-gz-bundle-payload');
        const sha256 = crypto.createHash('sha256').update(bundleBytes).digest('hex');
        const exitCodes: number[] = [];

        const fakeFetch: typeof globalThis.fetch = (async (input: string | URL) => {
            const url = String(input);
            if (url.includes('/releases?per_page=10')) {
                return new Response(JSON.stringify([{
                    tag_name: 'v2.5.0',
                    name: 'TG Vault v2.5.0 (1234567)',
                    html_url: 'https://github.com/traceonx/tg_value/releases/tag/v2.5.0',
                    body: 'Release notes',
                    published_at: '2026-12-08T00:00:00Z',
                    assets: [
                        { name: 'tg-vault-bundle.tar.gz', browser_download_url: 'https://github.com/traceonx/tg_value/releases/download/v2.5.0/tg-vault-bundle.tar.gz', size: bundleBytes.length },
                        { name: 'tg-vault-bundle.tar.gz.sha256', browser_download_url: 'https://github.com/traceonx/tg_value/releases/download/v2.5.0/tg-vault-bundle.tar.gz.sha256' },
                    ],
                }]), { status: 200, headers: { 'Content-Type': 'application/json' } });
            }
            if (url.endsWith('.sha256')) {
                return new Response(`${sha256}  tg-vault-bundle.tar.gz\n`, { status: 200 });
            }
            if (url.endsWith('tg-vault-bundle.tar.gz')) {
                return new Response(bundleBytes, { status: 200, headers: { 'Content-Length': String(bundleBytes.length) } });
            }
            return new Response('not found', { status: 404 });
        }) as typeof globalThis.fetch;

        const updater = createAppUpdater({
            currentVersion: '2.4.3',
            currentRevision: 'aaaaaaa',
            imageRevision: 'aaaaaaa',
            updateDir: tmpDir,
            supported: true,
            fetch: fakeFetch,
            extractBundle: async (_archive, dest) => {
                fs.mkdirSync(path.join(dest, 'dist'), { recursive: true });
                fs.mkdirSync(path.join(dest, 'public'), { recursive: true });
                fs.writeFileSync(path.join(dest, 'dist', 'index.js'), 'console.log("v2.5.0");');
                fs.writeFileSync(path.join(dest, 'public', 'index.html'), '<html></html>');
            },
            exitProcess: code => exitCodes.push(code),
            restartDelayMs: 5,
            configStore: memoryConfigStore(),
            sleep: async () => undefined,
        });

        const checked = await updater.checkNow();
        assert.equal(checked.phase, 'available');
        assert.equal(checked.latestVersion, '2.5.0');
        assert.equal(checked.canDownload, true);
        assert.equal(checked.canInstall, false);

        const ready = await updater.downloadUpdate();
        assert.equal(ready.phase, 'ready');
        assert.equal(ready.progress, 100);
        assert.equal(ready.verifiedSha256, sha256);
        assert.equal(ready.canInstall, true);

        const restarting = await updater.restartAndApply();
        assert.equal(restarting.phase, 'restarting');
        assert.equal(fs.existsSync(path.join(tmpDir, 'apply.flag')), true);

        await new Promise(resolve => setTimeout(resolve, 25));
        assert.deepEqual(exitCodes, [APP_UPDATE_RESTART_EXIT_CODE]);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});

test('V3 appUpdater rejects corrupted bundle when SHA-256 mismatches and allows retry', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-vault-updater-bad-'));
    try {
        const fakeFetch: typeof globalThis.fetch = (async (input: string | URL) => {
            const url = String(input);
            if (url.includes('/releases?per_page=10')) {
                return new Response(JSON.stringify([{
                    tag_name: 'v2.5.0',
                    name: 'TG Vault v2.5.0',
                    html_url: 'https://github.com/traceonx/tg_value/releases/tag/v2.5.0',
                    assets: [
                        { name: 'tg-vault-bundle.tar.gz', browser_download_url: 'https://github.com/traceonx/tg_value/releases/download/v2.5.0/tg-vault-bundle.tar.gz' },
                        { name: 'tg-vault-bundle.tar.gz.sha256', browser_download_url: 'https://github.com/traceonx/tg_value/releases/download/v2.5.0/tg-vault-bundle.tar.gz.sha256' },
                    ],
                }]), { status: 200 });
            }
            if (url.endsWith('.sha256')) {
                return new Response(`${'0'.repeat(64)}  tg-vault-bundle.tar.gz\n`, { status: 200 });
            }
            return new Response(Buffer.from('corrupted'), { status: 200 });
        }) as typeof globalThis.fetch;

        const updater = createAppUpdater({
            currentVersion: '2.4.3',
            updateDir: tmpDir,
            supported: true,
            fetch: fakeFetch,
            configStore: memoryConfigStore(),
            sleep: async () => undefined,
        });

        await updater.checkNow();
        const failed = await updater.downloadUpdate();
        assert.equal(failed.phase, 'failed');
        assert.equal(failed.canInstall, false);
        assert.equal(failed.canRetry, true);
        assert.match(failed.lastError || '', /SHA-256/);
    } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
