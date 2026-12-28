import assert from 'node:assert/strict';
import test from 'node:test';
import bigInt from 'big-integer';
import { Api } from 'telegram';
import {
    expandTelegramMediaGroupMessages,
    isTelegramSingleMediaLink,
    shouldExpandTelegramMediaGroup,
} from './telegramMediaGroup.js';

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

function videoMedia(name = 'clip.mp4') {
    return new Api.MessageMediaDocument({
        document: new Api.Document({
            id: bigInt(11),
            accessHash: bigInt(21),
            fileReference: Buffer.alloc(0),
            date: 0,
            mimeType: 'video/mp4',
            size: bigInt(2048),
            dcId: 1,
            attributes: [
                new Api.DocumentAttributeFilename({ fileName: name }),
                new Api.DocumentAttributeVideo({ duration: 60, w: 1280, h: 720 }),
            ],
        }),
    });
}

test('detects ?single query parameter on Telegram links', () => {
    assert.equal(isTelegramSingleMediaLink('https://t.me/lspyanxi/14161?comment=257794&single'), true);
    assert.equal(isTelegramSingleMediaLink('https://t.me/lspyanxi/14162?single'), true);
    assert.equal(isTelegramSingleMediaLink('/tg_link https://t.me/lspyanxi/14162?single 视频'), true);
    assert.equal(isTelegramSingleMediaLink('[video](https://t.me/lspyanxi/14162?single)'), true);
    assert.equal(isTelegramSingleMediaLink('https://t.me/lspyanxi/14161'), false);
    assert.equal(isTelegramSingleMediaLink('https://t.me/lspyanxi/14161?comment=257794'), false);
    assert.equal(isTelegramSingleMediaLink('not a link'), false);
});

test('photo_only mode expands cover photos in albums but keeps single videos single', () => {
    const cover = new Api.Message({
        id: 14161,
        peerId: channel,
        date: 0,
        message: '「共13部视频 附封面」',
        groupedId: bigInt(99999),
        media: photoMedia(),
    });
    const video = new Api.Message({
        id: 14162,
        peerId: channel,
        date: 0,
        message: '',
        groupedId: bigInt(99999),
        media: videoMedia(),
    });
    assert.equal(shouldExpandTelegramMediaGroup(cover, 'always'), true);
    assert.equal(shouldExpandTelegramMediaGroup(cover, 'photo_only'), true);
    assert.equal(shouldExpandTelegramMediaGroup(cover, 'none'), false);
    assert.equal(shouldExpandTelegramMediaGroup(video, 'always'), true);
    assert.equal(shouldExpandTelegramMediaGroup(video, 'photo_only'), false);
    assert.equal(shouldExpandTelegramMediaGroup(video, 'none'), false);
});

test('expands all sibling messages sharing groupedId and extracts shared caption', async () => {
    const cover = new Api.Message({
        id: 14161,
        peerId: channel,
        date: 0,
        message: '「共13部视频 附封面」',
        groupedId: bigInt(99999),
        media: photoMedia(),
    });
    const video1 = new Api.Message({
        id: 14162,
        peerId: channel,
        date: 0,
        message: '',
        groupedId: bigInt(99999),
        media: videoMedia('1.mp4'),
    });
    const video2 = new Api.Message({
        id: 14163,
        peerId: channel,
        date: 0,
        message: '',
        groupedId: bigInt(99999),
        media: videoMedia('2.mp4'),
    });
    const unrelated = new Api.Message({
        id: 14164,
        peerId: channel,
        date: 0,
        message: 'other post',
        groupedId: bigInt(88888),
        media: videoMedia('other.mp4'),
    });

    let requestedIds: number[] = [];
    const client = {
        async getMessages(_source: any, options: { ids: number[] }) {
            requestedIds = options.ids;
            return [video2, unrelated, video1];
        },
    } as unknown as Parameters<typeof expandTelegramMediaGroupMessages>[0];

    const expanded = await expandTelegramMediaGroupMessages(client, '@lspyanxi', cover, 'photo_only');
    assert.ok(requestedIds.includes(14162));
    assert.ok(!requestedIds.includes(14161));
    assert.equal(expanded.groupedId, '99999');
    assert.equal(expanded.sharedCaption, '「共13部视频 附封面」');
    assert.deepEqual(expanded.messages.map(m => m.id), [14161, 14162, 14163]);
});

test('non-grouped messages do not make extra Telegram API calls', async () => {
    const single = new Api.Message({
        id: 500,
        peerId: channel,
        date: 0,
        message: 'solo',
        media: videoMedia(),
    });
    const client = {
        async getMessages() {
            assert.fail('should not query neighbors for non-grouped message');
        },
    } as unknown as Parameters<typeof expandTelegramMediaGroupMessages>[0];

    const expanded = await expandTelegramMediaGroupMessages(client, '@lspyanxi', single, 'always');
    assert.deepEqual(expanded.messages.map(m => m.id), [500]);
    assert.equal(expanded.groupedId, undefined);
});
