import assert from 'node:assert/strict';
import test from 'node:test';
import { TelegramUserClientPool } from './telegramUserClientPool.js';

test('restart does not reconnect an account before its persisted cooldown expires', async () => {
    const pool = createPool([account('a', { cooldownUntil: new Date(Date.now() + 60_000) })], () => {
        assert.fail('must not create a client during persisted cooldown');
    });
    await pool.initialize({ apiId: 1, apiHash: 'fake' });
    assert.equal(pool.getDefaultClient(), null);
});

test('cooldown and expired accounts cannot be selected by default, direct access or leases', async context => {
    context.mock.timers.enable({ apis: ['Date'], now: Date.now() });
    const rows = [account('a')];
    const pool = createPool(rows, () => ({
        connected: true, async connect() {}, async checkAuthorization() { return true; },
        async getMe() { return {}; }, async disconnect() {}, async destroy() {},
    }));
    await pool.initialize({ apiId: 1, apiHash: 'fake' });
    const lease = pool.acquireAccount('a');
    assert.ok(lease);
    lease.release(); lease.release();
    assert.equal(pool.getActiveConnections('a'), 0);
    pool.updateCooldown('a', new Date(Date.now() + 60_000), 'FLOOD_WAIT_60');
    assert.equal(pool.getDefaultClient(), null);
    assert.equal(pool.getAccountClient('a'), null);
    assert.equal(pool.acquireAccount('a'), null);
    assert.equal(await pool.select('@source'), null);
    pool.updateCooldown('a', new Date(Date.now() - 1), null);
    assert.equal(pool.getDefaultClient(), null, 'a shorter wait must not clear the existing cooldown');
    context.mock.timers.tick(60_001);
    assert.ok(pool.getDefaultClient());
    await pool.expireAccount('a');
    assert.equal(pool.getDefaultClient(), null);
});

function account(id: string, overrides: Record<string, unknown> = {}) {
    return {
        id, telegramUserId: id, username: null, displayName: null, session: `session-${id}`,
        enabled: true, healthState: 'healthy' as const, cooldownUntil: null,
        weight: 1, priority: 0, maxConnections: 2, lastError: null,
        ...overrides,
    };
}

function repository(rows: any[], overrides: Record<string, unknown> = {}): any {
    return {
        migrateLegacySystemSettings: async () => null,
        listEnabledAccounts: async () => rows,
        getAccount: async (id: string) => rows.find(row => row.id === id) || null,
        listSourceAccess: async () => [],
        updateSession: async () => true,
        recordHealthy: async () => true,
        recordFailure: async () => true,
        markSessionExpired: async () => true,
        ...overrides,
    };
}

function createPool(rows: any[], createClient: (session: string, credentials: any, accountId: string) => any, overrides: Record<string, unknown> = {}) {
    return new TelegramUserClientPool({
        repository: repository(rows, overrides),
        decryptSession: (value: string) => value,
        createClient,
    });
}

test('more than two waiting downloads acquire released slots without exceeding the account limit', async () => {
    const pool = createPool([account('a')], () => ({
        connected: true, async connect() {}, async getMe() { return {}; }, async disconnect() {}, async destroy() {},
    }));
    await pool.initialize({ apiId: 1, apiHash: 'fake' });
    const first = await pool.select('@source');
    const second = await pool.select('@source');
    assert.ok(first && second);
    assert.equal(await pool.select('@source'), null, 'non-waiting callers retain existing behavior');
    let finished = 0;
    const waiting = Array.from({ length: 4 }, async () => {
        const lease = await pool.select('@source', { waitForCapacity: true });
        assert.ok(lease);
        assert.ok(pool.getActiveConnections('a') <= 2);
        lease.release();
        finished++;
    });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(finished, 0);
    first.release(); second.release();
    await Promise.all(waiting);
    assert.equal(finished, 4);
    assert.equal(pool.getActiveConnections('a'), 0);
});

test('capacity waits are cancellable and do not wait for denied or disabled accounts', async () => {
    const rows = [account('a')];
    const pool = createPool(rows, () => ({
        connected: true, async connect() {}, async getMe() { return {}; }, async disconnect() {}, async destroy() {},
    }), { listSourceAccess: async (source: string) => source === '@denied' ? [{ accountId: 'a', accessState: 'denied' }] : [] });
    await pool.initialize({ apiId: 1, apiHash: 'fake' });
    const first = pool.acquireAccount('a')!;
    const second = pool.acquireAccount('a')!;
    assert.equal(await pool.select('@denied', { waitForCapacity: true }), null);
    assert.equal(await pool.select('@source', { waitForCapacity: true, excludeAccountIds: ['a'] }), null);
    const controller = new AbortController();
    const waiting = pool.select('@source', { waitForCapacity: true, signal: controller.signal });
    setTimeout(() => controller.abort(new Error('cancelled')), 10);
    await assert.rejects(waiting, /cancelled/);
    assert.equal(pool.getActiveConnections('a'), 2);
    first.release(); second.release();
    await pool.expireAccount('a');
    assert.equal(await pool.select('@source', { waitForCapacity: true }), null);
});

test('restart during network failure retains persisted account and reconnects on the next initialization', async () => {
    let offline = true;
    const rows = [account('persisted')];
    const failures: string[] = [];
    const sessions: string[] = [];
    const pool = createPool(rows, session => {
        sessions.push(session);
        return {
            connected: true, async connect() {},
            async checkAuthorization() { assert.fail('boolean probe masks network failures'); },
            async getMe() { if (offline) throw new Error('Not connected'); return { id: 'persisted' }; },
            async disconnect() {}, async destroy() {},
        };
    }, {
        markSessionExpired: async () => assert.fail('network failure must not expire account'),
        recordFailure: async (_id: string, message: string) => failures.push(message),
    });
    await pool.initialize({ apiId: 1, apiHash: 'hash' });
    assert.equal(pool.getDefaultClient(), null);
    assert.deepEqual(failures, ['Not connected']);
    offline = false;
    await pool.initialize({ apiId: 1, apiHash: 'hash' });
    assert.ok(pool.getDefaultClient());
    assert.deepEqual(sessions, ['session-persisted', 'session-persisted']);
    assert.equal(rows[0].enabled, true);
});

test('old ambiguous expiry is revalidated but a known revoked or disabled account stays stopped', async () => {
    const rows = [
        account('ambiguous', { healthState: 'session_expired', lastError: 'SESSION_EXPIRED' }),
        account('revoked', { healthState: 'session_expired', lastError: 'SESSION_REVOKED' }),
        account('disabled', { enabled: false, healthState: 'session_expired', lastError: 'SESSION_EXPIRED' }),
    ];
    const validated: string[] = [];
    const pool = createPool(rows, (_session, _credentials, accountId) => ({
        connected: true, async connect() {}, async checkAuthorization() { return false; },
        async getMe() { validated.push(accountId); return { id: accountId }; },
        async disconnect() {}, async destroy() {},
    }));
    await pool.initialize({ apiId: 1, apiHash: 'hash' });
    assert.deepEqual(validated, ['ambiguous']);
    assert.deepEqual(pool.getReadyAccountIds(), ['ambiguous']);
});

test('pool lazily connects eligible accounts, schedules by source permission and releases connection load', async () => {
    const rows = [account('a'), account('b')];
    const access = [{ accountId: 'b', sourceKey: '@news', scope: 'download' as const, accessState: 'allowed' as const, lastError: null, checkedAt: null }];
    const clients = new Map<string, any>();
    const pool = createPool(rows, (session, _credentials, accountId) => {
        const client = {
            connected: false,
            async connect() { this.connected = true; },
            async checkAuthorization() { return true; },
            async getMe() { return { id: accountId }; },
            saveSession() { return session; },
            async disconnect() { this.connected = false; },
            async destroy() {},
        };
        clients.set(accountId, client);
        return client;
    }, { listSourceAccess: async () => access });
    await pool.initialize({ apiId: 1, apiHash: 'hash' });
    const selected = await pool.select('@news');
    assert.equal(selected?.accountId, 'b');
    assert.equal(selected?.client, clients.get('b'));
    assert.equal(pool.getActiveConnections('b'), 1);
    selected?.release();
    selected?.release();
    assert.equal(pool.getActiveConnections('b'), 0);
    assert.deepEqual(pool.getRuntimeState().map((state: { accountId: string; connected: boolean; activeConnections: number }) => Object.keys(state).sort()), [
        ['accountId', 'activeConnections', 'connected'],
        ['accountId', 'activeConnections', 'connected'],
    ]);
});

test('explicit activation connects only the requested account', async () => {
    const rows = [account('a'), account('b')];
    const connected: string[] = [];
    const pool = createPool(rows, (_session, _credentials, accountId) => ({
        connected: false,
        async connect() { this.connected = true; connected.push(accountId); },
        async checkAuthorization() { return true; },
        async getMe() { return { id: accountId }; },
        async disconnect() { this.connected = false; },
        async destroy() {},
    }));
    await assert.rejects(
        () => (pool as any).activateAccount('a', 'bot_startup', { apiId: 1, apiHash: 'hash' }),
        /TELEGRAM_USER_ACTIVATION_NOT_ALLOWED/,
    );
    assert.deepEqual(connected, []);
    await pool.activateAccount('b', 'login_complete', { apiId: 1, apiHash: 'hash' });
    assert.deepEqual(connected, ['b']);
    assert.deepEqual(pool.getReadyAccountIds(), ['b']);
});

test('re-login closes the previous account runtime before replacing its session', async () => {
    const row = account('same');
    const lifecycle: string[] = [];
    let generation = 0;
    const pool = createPool([row], (_session, _credentials, accountId) => {
        const id = ++generation;
        return {
            connected: false,
            async connect() { this.connected = true; lifecycle.push(`connect:${id}`); },
            async checkAuthorization() { return true; },
            async getMe() { return { id: accountId }; },
            async disconnect() { this.connected = false; lifecycle.push(`disconnect:${id}`); },
            async destroy() { lifecycle.push(`destroy:${id}`); },
        };
    });
    await pool.activateAccount('same', 'login_complete', { apiId: 1, apiHash: 'old' });
    await pool.activateAccount('same', 'login_complete', { apiId: 1, apiHash: 'new' });
    assert.deepEqual(lifecycle, ['connect:1', 'disconnect:1', 'destroy:1', 'connect:2']);
    assert.deepEqual(pool.getReadyAccountIds(), ['same']);
});

test('concurrent activate and deactivate operations leave no orphaned account client', async () => {
    const row = account('race');
    const lifecycle: string[] = [];
    let releaseConnect!: () => void;
    const connectGate = new Promise<void>(resolve => { releaseConnect = resolve; });
    const pool = createPool([row], () => ({
        connected: false,
        async connect() { await connectGate; this.connected = true; lifecycle.push('connect'); },
        async checkAuthorization() { return true; },
        async getMe() { return { id: 'race' }; },
        async disconnect() { this.connected = false; lifecycle.push('disconnect'); },
        async destroy() { lifecycle.push('destroy'); },
    }));
    const activating = pool.activateAccount('race', 'login_complete', { apiId: 1, apiHash: 'hash' });
    const deactivating = pool.deactivateAccount('race');
    releaseConnect();
    await Promise.all([activating, deactivating]);
    assert.deepEqual(lifecycle, ['connect', 'disconnect', 'destroy']);
    assert.deepEqual(pool.getReadyAccountIds(), []);
});

test('pool records authorization expiry per account and continues with healthy accounts', async () => {
    const expired = account('expired', { priority: 100 });
    const healthy = account('healthy');
    const expiredMarks: string[] = [];
    const pool = createPool([expired, healthy], (_session, _credentials, accountId) => ({
        connected: false,
        async connect() { this.connected = true; },
        async checkAuthorization() { return accountId !== 'expired'; },
        async getMe() {
            if (accountId === 'expired') throw new Error('AUTH_KEY_UNREGISTERED');
            return { id: accountId };
        },
        async disconnect() { this.connected = false; },
        async destroy() {},
    }), { markSessionExpired: async (id: string) => { expiredMarks.push(id); return true; } });
    await pool.initialize({ apiId: 1, apiHash: 'hash' });
    assert.deepEqual(expiredMarks, ['expired']);
    assert.equal((await pool.select('@any'))?.accountId, 'healthy');
});

test('initialization connects enabled accounts in parallel', async () => {
    const rows = [account('a'), account('b')];
    let active = 0;
    let peak = 0;
    const pool = createPool(rows, (_session, _credentials, accountId) => ({
        connected: false,
        async connect() {
            active += 1;
            peak = Math.max(peak, active);
            await new Promise(resolve => setTimeout(resolve, 5));
            active -= 1;
            this.connected = true;
        },
        async checkAuthorization() { return true; },
        async getMe() { return { id: accountId }; },
        async disconnect() { this.connected = false; },
        async destroy() {},
    }));
    await pool.initialize({ apiId: 1, apiHash: 'hash' });
    assert.equal(peak, 2);
});

test('ensureAccountConnected waits for in-flight initialization and reconnects previously failed accounts on demand', async () => {
    let failFirst = true;
    let connectCalls = 0;
    let releaseInit!: () => void;
    const initGate = new Promise<void>(resolve => { releaseInit = resolve; });
    const rows = [account('acc-1')];
    const pool = createPool(rows, (_session, _credentials, accountId) => ({
        connected: false,
        async connect() {
            connectCalls += 1;
            if (connectCalls === 1) await initGate;
            this.connected = true;
        },
        async checkAuthorization() { return true; },
        async getMe() {
            if (failFirst) {
                failFirst = false;
                throw new Error('TEMPORARY_NETWORK_ERROR');
            }
            return { id: accountId };
        },
        async disconnect() { this.connected = false; },
        async destroy() {},
    }));

    const initPromise = pool.initialize({ apiId: 1, apiHash: 'hash' });
    // Calling ensureAccountConnected while initialization is still in flight should wait, then reconnect on demand.
    const ensurePromise = pool.ensureAccountConnected('acc-1', 5_000);
    releaseInit();
    await initPromise;
    const client = await ensurePromise;
    assert.ok(client);
    assert.equal(connectCalls, 2);
    assert.equal(pool.getAccountClient('acc-1'), client);
});
