import assert from 'node:assert/strict';
import test from 'node:test';
import {
    TelegramBotSearchSessions,
    buildBotSearchPageView,
    buildBotSearchShortcutKeyboard,
    getBotSearchPageItems,
    isBotSearchShortcutText,
} from './telegramBotSearch.js';
import type { TelegramChannelVideoSearchItem } from './telegramGlobalSearch.js';

function makeItem(index: number): TelegramChannelVideoSearchItem {
    return {
        id: `@demo:${index}`,
        source: '@demo',
        channelId: '100',
        channelTitle: '测试频道',
        channelUsername: 'demo',
        messageId: index,
        date: 1700000000 + index,
        fileName: `video_${index}.mp4`,
        mimeType: 'video/mp4',
        size: 10 * 1024 * 1024,
        duration: 125,
        caption: `视频简介 ${index}`,
        link: `https://t.me/demo/${index}`,
        accountId: 'acc-1',
        accountLabel: '主号',
    };
}

test('bot search sessions isolate scopes, paginate 5 per page, and mark queued buttons', () => {
    let now = 1_000_000;
    const store = new TelegramBotSearchSessions(() => now);
    const session = store.create({
        scope: 'chat:1',
        query: '航拍',
        folder: '4K素材',
        items: [1, 2, 3, 4, 5, 6].map(makeItem),
        nextCursors: {},
        hasMore: true,
        warnings: [],
    });

    assert.equal(store.get(session.token, 'chat:2'), null);
    assert.ok(store.get(session.token, 'chat:1'));
    assert.equal(getBotSearchPageItems(session).length, 5);

    session.queuedIds.add('@demo:1');
    const view = buildBotSearchPageView(session);
    assert.match(view.message, /频道视频搜索：「航拍」/);
    assert.match(view.message, /保存目录：4K素材/);
    assert.match(view.message, /video_1\.mp4 \(10\.0 MB · 02:05\)/);
    assert.ok(view.buttons);
    assert.equal(view.buttons.rows.length, 3);
    assert.equal((view.buttons.rows[0].buttons[0] as any).text, '✅ 1');
    assert.equal((view.buttons.rows[0].buttons[1] as any).text, '⬇ 2');
    assert.equal((view.buttons.rows[1].buttons[1] as any).text, '📁 修改目录');

    store.setPendingFolderInput('chat:1', session.token);
    assert.equal(store.consumePendingFolderInput('chat:1')?.token, session.token);
    assert.equal(store.consumePendingFolderInput('chat:1'), null);

    // Append deduplicates existing items
    const added = store.appendPage(session, [makeItem(6), makeItem(7)], {}, false, []);
    assert.equal(added, 1);
    assert.equal(session.items.length, 7);

    // Empty results must not emit an empty ReplyInlineMarkup (Telegram rejects it with REPLY_MARKUP_INVALID)
    const emptySession = store.create({
        scope: 'chat:1',
        query: '不存在的视频',
        folder: '4K素材',
        items: [],
        nextCursors: {},
        hasMore: false,
        warnings: [],
    });
    const emptyView = buildBotSearchPageView(emptySession);
    assert.equal(emptyView.buttons, undefined);

    // Persistent search shortcut button & pending query flow
    assert.equal(isBotSearchShortcutText('🔎 频道搜索'), true);
    assert.equal(isBotSearchShortcutText('🔎 Channel search'), true);
    assert.equal(isBotSearchShortcutText('普通消息'), false);
    const shortcutKb = buildBotSearchShortcutKeyboard('zh-CN');
    assert.equal(shortcutKb.resize, true);
    assert.equal(shortcutKb.persistent, true);
    assert.equal((shortcutKb.rows[0].buttons[0] as any).text, '🔎 频道搜索');

    store.setPendingSearchQuery('chat:1');
    assert.equal(store.consumePendingSearchQuery('chat:1'), true);
    assert.equal(store.consumePendingSearchQuery('chat:1'), false);

    // Confirmation view shows folder, filename rule, title/size/duration, and toggle/confirm/rename/back buttons
    session.pendingDownload = { mode: 'all', itemIds: ['@demo:2', '@demo:3'] };
    const confirmView = buildBotSearchPageView(session);
    assert.match(confirmView.message, /确认下载（已选 2\/2 项）/);
    assert.match(confirmView.message, /保存目录：4K素材/);
    assert.match(confirmView.message, /保留原文件名/);
    assert.match(confirmView.message, /视频简介 2 \(video_2\.mp4\) · 10\.0 MB · 02:05/);
    assert.equal(confirmView.buttons?.rows.length, 3);
    assert.equal((confirmView.buttons?.rows[0].buttons[0] as any).text, '✅ 1');
    assert.equal((confirmView.buttons?.rows[1].buttons[0] as any).text, '✅ 立即开始下载 (2)');
    assert.equal((confirmView.buttons?.rows[2].buttons[1] as any).text, '✏️ 自定义文件名');

    session.customFileName = '水冰月';
    const renamedView = buildBotSearchPageView(session);
    assert.match(renamedView.message, /自定义前缀「水冰月」/);

    store.setPendingFileNameInput('chat:1', session.token);
    assert.equal(store.consumePendingFileNameInput('chat:1')?.token, session.token);
    assert.equal(store.consumePendingFileNameInput('chat:1'), null);

    // Expires after 15 minutes
    now += 15 * 60_000;
    assert.equal(store.get(session.token, 'chat:1'), null);
});
