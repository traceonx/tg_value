import assert from 'node:assert/strict';
import test from 'node:test';
import { extractChatGptOAuthProfile } from './aiAssistantConfig.js';
import { AiConversationAgent, parseCodexResponsesSse } from './aiAgent.js';
import type { TelegramChannelVideoSearchItem } from './telegramGlobalSearch.js';

function makeJwt(payload: Record<string, unknown>): string {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${header}.${body}.sig`;
}

function makeSearchItem(index: number): TelegramChannelVideoSearchItem {
    return {
        id: `@anime:${index}`,
        source: '@anime',
        channelId: '1001',
        channelTitle: '动漫库',
        channelUsername: 'anime',
        messageId: 100 + index,
        date: 1700000000 + index,
        fileName: `H2O_EP0${index}.mp4`,
        mimeType: 'video/mp4',
        size: 120 * 1024 * 1024,
        caption: `H2O沙中足迹 第${index}集`,
        link: `https://t.me/anime/${100 + index}`,
        accountId: 'acc-1',
        accountLabel: '主号',
    };
}

test('extractChatGptOAuthProfile reads email and chatgpt_account_id from JWT claims', () => {
    const idToken = makeJwt({ email: 'user@example.com' });
    const accessToken = makeJwt({
        'https://api.openai.com/auth': { chatgpt_account_id: 'acct_12345' },
    });
    const profile = extractChatGptOAuthProfile({ id_token: idToken, access_token: accessToken });
    assert.equal(profile.email, 'user@example.com');
    assert.equal(profile.accountId, 'acct_12345');
});

test('parseCodexResponsesSse parses streamed text and function_call deltas', () => {
    const sse = [
        'event: response.output_item.added',
        'data: {"type":"response.output_item.added","item":{"id":"fc_1","call_id":"call_abc","type":"function_call","name":"search_channel_videos","arguments":""}}',
        '',
        'event: response.function_call_arguments.delta',
        'data: {"type":"response.function_call_arguments.delta","item_id":"fc_1","delta":"{\\"query\\":\\"H2O\\"}"}',
        '',
        'event: response.output_item.done',
        'data: {"type":"response.output_item.done","item":{"id":"fc_1","call_id":"call_abc","type":"function_call","name":"search_channel_videos","arguments":"{\\"query\\":\\"H2O\\"}"}}',
        '',
        'event: response.output_text.delta',
        'data: {"type":"response.output_text.delta","delta":"正在为你搜索"}',
        '',
        'data: [DONE]',
    ].join('\n');

    const parsed = parseCodexResponsesSse(sse);
    assert.equal(parsed.text, '正在为你搜索');
    assert.equal(parsed.toolCalls.length, 1);
    assert.equal(parsed.toolCalls[0].id, 'call_abc');
    assert.equal(parsed.toolCalls[0].name, 'search_channel_videos');
    assert.deepEqual(JSON.parse(parsed.toolCalls[0].argumentsJson), { query: 'H2O' });
});

test('AiConversationAgent supports multi-turn search then numbered download with verbose trace', async () => {
    let fetchStep = 0;
    const downloadedBatches: Array<{ ids: number[]; folder?: string }> = [];
    const mockFetch = (async () => {
        fetchStep += 1;
        if (fetchStep === 1) {
            return new Response(JSON.stringify({
                choices: [{
                    message: {
                        content: '',
                        tool_calls: [{
                            id: 'call_1',
                            type: 'function',
                            function: { name: 'search_channel_videos', arguments: JSON.stringify({ query: 'H2O' }) },
                        }],
                    },
                }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (fetchStep === 2) {
            return new Response(JSON.stringify({
                choices: [{ message: { content: '找到 2 条 H2O 结果：1. H2O_EP01.mp4 2. H2O_EP02.mp4' } }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (fetchStep === 3) {
            return new Response(JSON.stringify({
                choices: [{
                    message: {
                        content: '',
                        tool_calls: [{
                            id: 'call_2',
                            type: 'function',
                            function: {
                                name: 'download_search_results',
                                arguments: JSON.stringify({ indices: [1, 2], folder: '动漫/H2O' }),
                            },
                        }],
                    },
                }],
            }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({
            choices: [{ message: { content: '已为你把第 1、2 集加入下载队列，保存到 动漫/H2O。' } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as unknown as typeof fetch;

    const agent = new AiConversationAgent(
        async () => ({
            mode: 'openai_api',
            baseUrl: 'https://api.example.com/v1',
            apiKey: 'sk-test',
            model: 'gpt-4o-mini',
            outputLanguage: 'zh-CN',
            verboseMode: true,
        }),
        mockFetch,
    );

    const handlers = {
        searchChannelVideos: async () => ({ items: [makeSearchItem(1), makeSearchItem(2)], warnings: [] }),
        downloadSearchItems: async (items: TelegramChannelVideoSearchItem[], folder?: string) => {
            downloadedBatches.push({ ids: items.map(i => i.messageId), folder });
            return { queuedCount: items.length, folder: folder || '默认目录', details: 'ok' };
        },
        listActiveTasks: async () => '0 tasks',
    };

    const turn1 = await agent.chat('chat1:user1', '帮我搜一下 H2O', handlers);
    assert.match(turn1.reply, /search_channel_videos\("H2O"\)/);
    assert.match(turn1.reply, /找到 2 条 H2O 结果/);

    const turn2 = await agent.chat('chat1:user1', '把第1和第2个下到 动漫/H2O', handlers);
    assert.deepEqual(downloadedBatches, [{ ids: [101, 102], folder: '动漫/H2O' }]);
    assert.match(turn2.reply, /动漫\/H2O/);
});
