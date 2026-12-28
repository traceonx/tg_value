import assert from 'node:assert/strict';
import test from 'node:test';
import bigInt from 'big-integer';
import { Api } from 'telegram';
import {
    searchTelegramChannelVideosWithDeps,
    type TelegramGlobalSearchDeps,
} from './telegramGlobalSearch.js';
import type { TelegramUserAccountRecord } from './telegramAccountRepository.js';

function makeAccount(overrides: Partial<TelegramUserAccountRecord> & { id: string }): TelegramUserAccountRecord {
    return {
        id: overrides.id,
        displayName: overrides.displayName ?? `Account ${overrides.id}`,
        session: 'enc',
        telegramUserId: overrides.telegramUserId ?? '100',
        username: overrides.username ?? null,
        enabled: overrides.enabled ?? true,
        weight: overrides.weight ?? 100,
        priority: overrides.priority ?? 100,
        maxConnections: overrides.maxConnections ?? 2,
        healthState: overrides.healthState ?? 'healthy',
        cooldownUntil: overrides.cooldownUntil ?? null,
        lastError: overrides.lastError ?? null,
        isLegacy: overrides.isLegacy ?? false,
    };
}

function makeVideoMessage(id: number, channelId: number, date: number, fileName: string, size: number, duration: number, caption: string, animated = false): Api.Message {
    const attrs: any[] = [
        new Api.DocumentAttributeFilename({ fileName }),
        new Api.DocumentAttributeVideo({ duration, w: 1920, h: 1080 }),
    ];
    if (animated) attrs.push(new Api.DocumentAttributeAnimated());
    const doc = new Api.Document({
        id: bigInt(id * 10),
        accessHash: bigInt(1),
        fileReference: Buffer.from([]),
        date,
        mimeType: 'video/mp4',
        size: bigInt(size),
        dcId: 2,
        attributes: attrs,
    });
    return {
        id,
        date,
        message: caption,
        peerId: new Api.PeerChannel({ channelId: bigInt(channelId) }),
        media: new Api.MessageMediaDocument({ document: doc }),
        document: doc,
    } as unknown as Api.Message;
}

test('searchTelegramChannelVideosWithDeps merges, deduplicates, filters animated GIFs, and builds pagination cursors', async () => {
    const released: string[] = [];
    const seenRequests: Api.messages.SearchGlobal[] = [];
    const accounts = [
        makeAccount({ id: 'acc-1', displayName: '主号', username: 'main_user' }),
        makeAccount({ id: 'acc-2', displayName: '副号', username: 'sub_user' }),
    ];

    const deps: TelegramGlobalSearchDeps = {
        listEnabledAccounts: async () => accounts,
        acquireAccount: (accountId) => ({
            accountId,
            client: {
                invoke: async (req: Api.messages.SearchGlobal) => {
                    seenRequests.push(req);
                    if (accountId === 'acc-1') {
                        return {
                            nextRate: 1700000100,
                            chats: [
                                { id: bigInt(1001), title: '4K 航拍库', username: 'uhd_aerial', broadcast: true, accessHash: bigInt(9991) },
                                { id: bigInt(1002), title: '普通群聊', username: 'some_group', broadcast: false, accessHash: bigInt(9992) },
                            ],
                            messages: [
                                makeVideoMessage(50, 1001, 1700000500, 'Iceland.mp4', 1024, 120, '冰岛航拍'),
                                makeVideoMessage(49, 1001, 1700000400, 'sticker.mp4', 256, 2, 'gif', true),
                                makeVideoMessage(48, 1002, 1700000300, 'GroupVideo.mp4', 2048, 60, '群视频应被过滤'),
                            ],
                        };
                    }
                    return {
                        chats: [
                            { id: bigInt(1001), title: '4K 航拍库', username: 'uhd_aerial', broadcast: true, accessHash: bigInt(9991) },
                            { id: bigInt(2002), title: '私有频道', broadcast: true, accessHash: bigInt(8882) },
                        ],
                        messages: [
                            makeVideoMessage(50, 1001, 1700000500, 'Iceland.mp4', 1024, 120, '重复视频应去重'),
                            makeVideoMessage(77, 2002, 1700000600, 'Alps.mkv', 4096, 300, '阿尔卑斯私有频道'),
                        ],
                    };
                },
            },
            release: () => { released.push(accountId); },
        }),
        stopAccountForError: async () => undefined,
    };

    const result = await searchTelegramChannelVideosWithDeps({ query: '航拍', limit: 3 }, deps);
    assert.equal(seenRequests.length, 2);
    assert.equal(seenRequests[0].broadcastsOnly, true);
    assert.equal(seenRequests[0].filter?.className, 'InputMessagesFilterEmpty');
    assert.deepEqual(released, ['acc-1', 'acc-2']);
    assert.deepEqual(result.searchedAccountIds, ['acc-1', 'acc-2']);
    assert.equal(result.items.length, 2);
    assert.equal(result.items[0].source, '-1002002');
    assert.equal(result.items[0].link, 'https://t.me/c/2002/77');
    assert.equal(result.items[0].duration, 300);
    assert.equal(result.items[1].source, '@uhd_aerial');
    assert.equal(result.items[1].link, 'https://t.me/uhd_aerial/50');
    assert.equal(result.hasMore, true);
    assert.deepEqual(result.nextCursors['acc-1'], {
        offsetRate: 1700000100,
        offsetPeerChannelId: '1001',
        offsetPeerAccessHash: '9991',
        offsetId: 49,
    });
    assert.equal(result.nextCursors['acc-2'], undefined);
});

test('searchTelegramChannelVideosWithDeps skips cooled-down or expired accounts and isolates FloodWait errors', async () => {
    const now = Date.parse('2026-12-07T12:00:00Z');
    const stopped: string[] = [];
    const accounts = [
        makeAccount({ id: 'expired-acc', displayName: '失效号', healthState: 'session_expired' }),
        makeAccount({ id: 'cool-acc', displayName: '冷却号', cooldownUntil: new Date(now + 45_000) }),
        makeAccount({ id: 'flood-acc', displayName: '限流号' }),
        makeAccount({ id: 'ok-acc', displayName: '正常号' }),
    ];

    const deps: TelegramGlobalSearchDeps = {
        now: () => now,
        listEnabledAccounts: async () => accounts,
        acquireAccount: (accountId) => ({
            accountId,
            client: {
                invoke: async () => {
                    if (accountId === 'flood-acc') {
                        throw Object.assign(new Error('Telegram FLOOD_WAIT_30'), { errorMessage: 'FLOOD_WAIT', seconds: 30 });
                    }
                    return {
                        chats: [{ id: bigInt(3003), title: '影视库', username: 'movies', broadcast: true }],
                        messages: [makeVideoMessage(12, 3003, 1700000900, 'Movie.mp4', 9999, 600, '测试影片')],
                    };
                },
            },
            release: () => undefined,
        }),
        stopAccountForError: async (accountId) => { stopped.push(accountId); },
    };

    const result = await searchTelegramChannelVideosWithDeps({ query: '影片' }, deps);
    assert.deepEqual(result.searchedAccountIds, ['ok-acc']);
    assert.equal(result.items.length, 1);
    assert.deepEqual(stopped, ['flood-acc']);
    assert.equal(result.warnings.length, 3);
    assert.deepEqual(result.warnings.map(w => w.reason), ['expired', 'cooldown', 'cooldown']);
});

test('searchTelegramChannelVideosWithDeps matches album cover posts and discussion-comment posts while filtering plain text', async () => {
    const accounts = [makeAccount({ id: 'acc-1', displayName: '主号', username: 'main_user' })];
    const coverPost = {
        id: 101,
        date: 1700001000,
        message: '《H2O沙中足迹》（2008日）【全12集】\n#H2O沙中足迹',
        peerId: new Api.PeerChannel({ channelId: bigInt(4004) }),
        replies: { comments: true, replies: 12 },
    } as unknown as Api.Message;
    const albumPost = {
        id: 102,
        date: 1700001100,
        message: '《夏日合集》',
        peerId: new Api.PeerChannel({ channelId: bigInt(4004) }),
        groupedId: bigInt(987654321),
    } as unknown as Api.Message;
    const plainTextPost = {
        id: 103,
        date: 1700001200,
        message: '纯文字公告 H2O沙中足迹',
        peerId: new Api.PeerChannel({ channelId: bigInt(4004) }),
    } as unknown as Api.Message;

    const deps: TelegramGlobalSearchDeps = {
        listEnabledAccounts: async () => accounts,
        acquireAccount: (accountId) => ({
            accountId,
            client: {
                invoke: async () => ({
                    chats: [{ id: bigInt(4004), title: '动漫资源库', username: 'anime_hub', broadcast: true }],
                    messages: [coverPost, albumPost, plainTextPost],
                }),
            },
            release: () => undefined,
        }),
        stopAccountForError: async () => undefined,
    };

    const result = await searchTelegramChannelVideosWithDeps({ query: 'H2O沙中足迹' }, deps);
    assert.equal(result.items.length, 2);
    assert.deepEqual(result.items.map(i => i.messageId), [102, 101]);
    assert.equal(result.items[0].fileName, '《夏日合集》');
    assert.equal(result.items[1].fileName, '《H2O沙中足迹》（2008日）【全12集】');
    assert.equal(result.items[1].size, 0);
});

test('searchTelegramChannelVideosWithDeps falls back to per-channel messages.Search when SearchGlobal returns empty', async () => {
    const accounts = [makeAccount({ id: 'acc-1', displayName: '主号', username: 'main_user' })];
    const perChannelCalls: any[] = [];
    const channelEntity = {
        className: 'Channel',
        id: bigInt(5005),
        title: '动漫二次元管理局',
        username: 'anime_admin',
        broadcast: true,
    };
    const fallbackVideo = makeVideoMessage(201, 5005, 1700002000, 'Curiosity_EP04.mp4', 50000, 1041, '好奇的心情 4 经典老片');

    const deps: TelegramGlobalSearchDeps = {
        listEnabledAccounts: async () => accounts,
        acquireAccount: (accountId) => ({
            accountId,
            client: {
                getDialogs: async () => [
                    { entity: channelEntity, inputEntity: new Api.InputPeerChannel({ channelId: bigInt(5005), accessHash: bigInt(1) }) },
                ],
                invoke: async (req: any) => {
                    if (req.className === 'messages.SearchGlobal') {
                        return { chats: [], messages: [] };
                    }
                    perChannelCalls.push(req);
                    return { chats: [channelEntity], messages: [fallbackVideo] };
                },
            },
            release: () => undefined,
        }),
        stopAccountForError: async () => undefined,
    };

    const result = await searchTelegramChannelVideosWithDeps({ query: '好奇的心情', limit: 15 }, deps);
    assert.equal(perChannelCalls.length, 1);
    assert.equal(perChannelCalls[0].className, 'messages.Search');
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].fileName, 'Curiosity_EP04.mp4');
    assert.equal(result.items[0].channelTitle, '动漫二次元管理局');
});

test('searchTelegramChannelVideosWithDeps supports async acquireAccount (waiting for account reconnect)', async () => {
    const accounts = [makeAccount({ id: 'acc-1', displayName: '主号', username: 'main_user' })];
    const result = await searchTelegramChannelVideosWithDeps({ query: '水冰月' }, {
        listEnabledAccounts: async () => accounts,
        acquireAccount: async (accountId) => {
            await new Promise(resolve => setTimeout(resolve, 5));
            return {
                accountId,
                client: {
                    invoke: async () => ({
                        chats: [{ id: bigInt(6006), title: '资源频道', username: 'lspyanxi', broadcast: true }],
                        messages: [makeVideoMessage(14162, 6006, 1700003000, 'video.mp4', 4096, 120, '#水冰月')],
                    }),
                },
                release: () => undefined,
            };
        },
        stopAccountForError: async () => undefined,
    });
    assert.equal(result.warnings.length, 0);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].source, '@lspyanxi');
});
