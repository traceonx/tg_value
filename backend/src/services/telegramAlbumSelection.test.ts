import assert from 'node:assert/strict';
import test from 'node:test';
import bigInt from 'big-integer';
import { Api } from 'telegram';
import {
    TelegramAlbumSelectionStore,
    buildAlbumSelectionView,
    scanAlbumItemsForLink,
} from './telegramAlbumSelection.js';

const channel = new Api.PeerChannel({ channelId: bigInt(123) });

function photoMedia() {
    return new Api.MessageMediaPhoto({
        photo: new Api.Photo({
            id: bigInt(10),
            accessHash: bigInt(20),
            fileReference: Buffer.alloc(0),
            date: 0,
            sizes: [new Api.PhotoSizeEmpty({ type: 's' })],
            dcId: 1,
        }),
    });
}

function videoMedia(name: string, size = 10 * 1024 * 1024) {
    return new Api.MessageMediaDocument({
        document: new Api.Document({
            id: bigInt(11),
            accessHash: bigInt(21),
            fileReference: Buffer.alloc(0),
            date: 0,
            mimeType: 'video/mp4',
            size: bigInt(size),
            dcId: 1,
            attributes: [
                new Api.DocumentAttributeFilename({ fileName: name }),
                new Api.DocumentAttributeVideo({ duration: 60, w: 1280, h: 720 }),
            ],
        }),
    });
}

test('scanAlbumItemsForLink expands multi-item albums and classifies cover photo vs videos', async () => {
    const cover = new Api.Message({
        id: 14161,
        peerId: channel,
        date: 0,
        message: '「共13部视频 附封面」【第二部分】',
        groupedId: bigInt(99999),
        media: photoMedia(),
    });
    const video1 = new Api.Message({
        id: 14162,
        peerId: channel,
        date: 0,
        message: '',
        groupedId: bigInt(99999),
        media: videoMedia('1.mp4', 20 * 1024 * 1024),
    });
    const video2 = new Api.Message({
        id: 14163,
        peerId: channel,
        date: 0,
        message: '',
        groupedId: bigInt(99999),
        media: videoMedia('2.mp4', 30 * 1024 * 1024),
    });

    const client = {
        async getMessages(_source: any, options: { ids: number[] }) {
            if (options.ids.length === 1 && options.ids[0] === 14161) return [cover];
            return [video1, video2];
        },
        async invoke() {
            assert.fail('should not call invoke for non-comment post');
        },
    } as unknown as Parameters<typeof scanAlbumItemsForLink>[0];

    const scanned = await scanAlbumItemsForLink(client, '@lspyanxi', 14161, undefined, 'always');
    assert.ok(scanned);
    assert.equal(scanned.resolvedSource, '@lspyanxi');
    assert.equal(scanned.caption, '「共13部视频 附封面」【第二部分】');
    assert.deepEqual(scanned.items.map(i => ({ id: i.id, kind: i.kind })), [
        { id: 14161, kind: 'photo' },
        { id: 14162, kind: 'video' },
        { id: 14163, kind: 'video' },
    ]);

    // Single-video link with photo_only (?single) should bypass album menu
    const singleVideoClient = {
        async getMessages() { return [video1]; },
        async invoke() { assert.fail('unused'); },
    } as unknown as Parameters<typeof scanAlbumItemsForLink>[0];
    assert.equal(await scanAlbumItemsForLink(singleVideoClient, '@lspyanxi', 14162, undefined, 'photo_only'), null);
});

test('album selection store and view render choice mode and interactive multi-select mode', () => {
    let now = 1_000_000;
    const store = new TelegramAlbumSelectionStore<string>(() => now);
    const session = store.create({
        scope: 'chat:1',
        resolvedSource: '@lspyanxi',
        folderLabel: '2026-12-31',
        caption: '「共13部视频 附封面」',
        items: [
            { id: 14161, name: 'image_14161.jpg', size: 0, kind: 'photo' },
            { id: 14162, name: '1.mp4', size: 20 * 1024 * 1024, duration: 2590, kind: 'video' },
            { id: 14163, name: '2.mp4', size: 30 * 1024 * 1024, duration: 1445, kind: 'video' },
        ],
        context: 'ctx',
    });

    assert.equal(store.get(session.token, 'chat:2'), null);
    const choiceView = buildAlbumSelectionView(session, 'zh-CN');
    assert.match(choiceView.message, /共 3 个文件，含 2 个视频/);
    const choiceButtons = choiceView.buttons.rows.flatMap(r => r.buttons) as Api.KeyboardButtonCallback[];
    assert.deepEqual(choiceButtons.map(b => b.data.toString()), [
        `ag_${session.token}_all`,
        `ag_${session.token}_pick`,
        `ag_${session.token}_cancel`,
    ]);

    session.mode = 'select';
    session.selectedIds.add(14162);
    const selectView = buildAlbumSelectionView(session, 'zh-CN');
    assert.match(selectView.message, /已选 1\/3/);
    assert.match(selectView.message, /1\. ⬜ 🖼 image_14161\.jpg/);
    assert.match(selectView.message, /2\. ✅ 🎬 1\.mp4 · 20 MB · 43:10/);
    const selectButtons = selectView.buttons.rows.flatMap(r => r.buttons) as Api.KeyboardButtonCallback[];
    assert.ok(selectButtons.every(b => b.data.length <= 64));
    assert.ok(selectButtons.some(b => b.text === '✅ 2'));
    assert.ok(selectButtons.some(b => b.text === '🎬 仅选视频 (2)'));
    assert.ok(selectButtons.some(b => b.text === '✅ 下载已选 (1)'));

    assert.equal(store.consume(session.token, 'chat:1')?.context, 'ctx');
    assert.equal(store.get(session.token, 'chat:1'), null);
});
