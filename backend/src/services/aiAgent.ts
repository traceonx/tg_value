import { resolveAiRuntimeAuth, type ResolvedAiRuntimeAuth } from './aiAssistantConfig.js';
import type { TelegramChannelVideoSearchItem } from './telegramGlobalSearch.js';

export interface AiToolDefinition {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
}

export interface AiToolCall {
    id: string;
    name: string;
    argumentsJson: string;
}

export interface AiCompletionResult {
    text: string;
    toolCalls: AiToolCall[];
}

export interface AiChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    tool_call_id?: string;
    tool_calls?: Array<{
        id: string;
        type: 'function';
        function: { name: string; arguments: string };
    }>;
}

export interface AiAgentToolHandlers {
    searchChannelVideos(query: string, limit: number): Promise<{
        items: TelegramChannelVideoSearchItem[];
        warnings: string[];
    }>;
    downloadSearchItems(items: TelegramChannelVideoSearchItem[], folder?: string): Promise<{
        queuedCount: number;
        folder: string;
        details: string;
    }>;
    listActiveTasks(): Promise<string>;
}

export interface AiAgentTurnResult {
    reply: string;
    toolSteps: string[];
}

const CHATGPT_CODEX_RESPONSES_URL = 'https://chatgpt.com/backend-api/codex/responses';
const SESSION_TTL_MS = 15 * 60_000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_TOOL_ROUNDS = 4;

interface AiConversationSession {
    messages: AiChatMessage[];
    lastSearchItems: TelegramChannelVideoSearchItem[];
    expiresAt: number;
}

const AI_TOOLS: AiToolDefinition[] = [
    {
        name: 'search_channel_videos',
        description: '搜索已加入的 Telegram 频道中的视频、合集或带评论区的资源帖。返回带编号的结果列表，供用户查看或后续按序号下载。',
        parameters: {
            type: 'object',
            properties: {
                query: { type: 'string', description: '搜索关键词，例如片名、动漫名、标签' },
                limit: { type: 'number', description: '最多返回条数，默认 10，最大 20' },
            },
            required: ['query'],
        },
    },
    {
        name: 'download_search_results',
        description: '按编号下载最近一次搜索结果中的视频或资源帖（1 开始计数）。如果用户指定了保存目录，传入 folder。',
        parameters: {
            type: 'object',
            properties: {
                indices: {
                    type: 'array',
                    items: { type: 'number' },
                    description: '要下载的结果编号数组（从 1 开始），例如 [1, 2]',
                },
                folder: {
                    type: 'string',
                    description: '可选的相对保存目录名，例如 "动漫/H2O"',
                },
            },
            required: ['indices'],
        },
    },
    {
        name: 'list_active_tasks',
        description: '查看当前正在运行、等待或暂停的下载任务状态。',
        parameters: {
            type: 'object',
            properties: {},
        },
    },
];

function buildSystemPrompt(language: 'zh-CN' | 'en'): string {
    if (language === 'en') {
        return [
            'You are TG Vault AI Assistant for searching and downloading Telegram channel videos.',
            'Use tools directly when the user asks to search channels, download items, or check active tasks.',
            'When search returns multiple items and the user did not explicitly ask to download all of them, present a concise numbered list (index, title, channel, size) and ask which ones to download.',
            'When the user asks to download specific items (e.g. "download #1 and #3 to Anime/H2O"), call download_search_results with the 1-based indices and folder.',
            'Never fabricate search results or task statuses. Reply concisely in English.',
        ].join('\n');
    }
    return [
        '你是 TG Vault 智能助手，专门帮助用户在 Telegram 频道中对话式搜索和下载视频。',
        '当用户想搜视频、下载某几条结果、或查询当前下载任务时，请直接调用对应工具，不要编造结果。',
        '搜到结果后，如果用户没有明确要求“全部下载”或“直接下载第几个”，请用简洁的编号列表展示（编号、名称、频道、大小）并询问要下载哪几个以及是否指定目录。',
        '如果用户明确说“帮我搜 XXX 并下载”且只搜到 1 条高度匹配的结果，可以直接调用 download_search_results；若有多条，先列出编号让用户选或按用户要求下载。',
        '回复简洁清晰，始终使用简体中文。',
    ].join('\n');
}

export function parseCodexResponsesSse(sseText: string): AiCompletionResult {
    let text = '';
    const toolCallsById = new Map<string, AiToolCall>();
    const argBuffers = new Map<string, string>();
    const itemIdToCallId = new Map<string, string>();

    for (const rawLine of sseText.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === '[DONE]') continue;
        let event: any;
        try {
            event = JSON.parse(payload);
        } catch {
            continue;
        }
        const type = String(event?.type || '');
        if (type === 'response.output_text.delta' && typeof event.delta === 'string') {
            text += event.delta;
        } else if (type === 'response.output_item.added' && event.item?.type === 'function_call') {
            const callId = String(event.item.call_id || event.item.id || `call_${toolCallsById.size + 1}`);
            if (event.item.id) itemIdToCallId.set(String(event.item.id), callId);
            toolCallsById.set(callId, {
                id: callId,
                name: String(event.item.name || ''),
                argumentsJson: typeof event.item.arguments === 'string' ? event.item.arguments : '',
            });
        } else if (type === 'response.function_call_arguments.delta' && typeof event.delta === 'string') {
            const callId = itemIdToCallId.get(String(event.item_id || '')) || String(event.call_id || event.item_id || '');
            if (callId) {
                argBuffers.set(callId, (argBuffers.get(callId) || '') + event.delta);
            }
        } else if (type === 'response.output_item.done' && event.item?.type === 'function_call') {
            const callId = String(event.item.call_id || event.item.id || `call_${toolCallsById.size + 1}`);
            const args = typeof event.item.arguments === 'string' && event.item.arguments
                ? event.item.arguments
                : (argBuffers.get(callId) || '{}');
            toolCallsById.set(callId, {
                id: callId,
                name: String(event.item.name || toolCallsById.get(callId)?.name || ''),
                argumentsJson: args,
            });
        } else if (type === 'response.completed' && Array.isArray(event.response?.output)) {
            if (!text) {
                for (const item of event.response.output) {
                    if (item?.type === 'message' && Array.isArray(item.content)) {
                        for (const part of item.content) {
                            if (typeof part?.text === 'string') text += part.text;
                        }
                    }
                }
            }
            for (const item of event.response.output) {
                if (item?.type === 'function_call') {
                    const callId = String(item.call_id || item.id || `call_${toolCallsById.size + 1}`);
                    if (!toolCallsById.has(callId)) {
                        toolCallsById.set(callId, {
                            id: callId,
                            name: String(item.name || ''),
                            argumentsJson: typeof item.arguments === 'string' ? item.arguments : '{}',
                        });
                    }
                }
            }
        }
    }

    for (const [callId, buffered] of argBuffers) {
        const existing = toolCallsById.get(callId);
        if (existing && !existing.argumentsJson) {
            existing.argumentsJson = buffered;
        }
    }

    return {
        text: text.trim(),
        toolCalls: [...toolCallsById.values()].filter(call => Boolean(call.name)),
    };
}

export async function callLlmProvider(
    auth: ResolvedAiRuntimeAuth,
    systemPrompt: string,
    messages: AiChatMessage[],
    tools: AiToolDefinition[],
    fetchImpl: typeof fetch = fetch,
): Promise<AiCompletionResult> {
    if (auth.mode === 'chatgpt_oauth') {
        const input: any[] = [];
        for (const msg of messages) {
            if (msg.role === 'user') {
                input.push({ role: 'user', content: msg.content });
            } else if (msg.role === 'assistant') {
                if (msg.content) {
                    input.push({ role: 'assistant', content: msg.content });
                }
                if (msg.tool_calls?.length) {
                    for (const call of msg.tool_calls) {
                        input.push({
                            type: 'function_call',
                            call_id: call.id,
                            name: call.function.name,
                            arguments: call.function.arguments,
                        });
                    }
                }
            } else if (msg.role === 'tool' && msg.tool_call_id) {
                input.push({
                    type: 'function_call_output',
                    call_id: msg.tool_call_id,
                    output: msg.content,
                });
            }
        }

        const headers: Record<string, string> = {
            Authorization: `Bearer ${auth.accessToken}`,
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
            originator: 'codex_cli_rs',
        };
        if (auth.accountId) headers['chatgpt-account-id'] = auth.accountId;

        const resp = await fetchImpl(CHATGPT_CODEX_RESPONSES_URL, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model: auth.model,
                instructions: systemPrompt,
                input,
                tools: tools.map(tool => ({
                    type: 'function',
                    name: tool.name,
                    description: tool.description,
                    parameters: tool.parameters,
                })),
                store: false,
                stream: true,
            }),
            signal: AbortSignal.timeout(45_000),
        });
        const bodyText = await resp.text();
        if (!resp.ok) {
            throw new Error(`ChatGPT 请求失败 (${resp.status}): ${bodyText.slice(0, 200)}`);
        }
        return parseCodexResponsesSse(bodyText);
    }

    const resp = await fetchImpl(`${auth.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${auth.apiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model: auth.model,
            messages: [
                { role: 'system', content: systemPrompt },
                ...messages,
            ],
            tools: tools.map(tool => ({
                type: 'function',
                function: {
                    name: tool.name,
                    description: tool.description,
                    parameters: tool.parameters,
                },
            })),
            tool_choice: 'auto',
        }),
        signal: AbortSignal.timeout(45_000),
    });
    const data = await resp.json().catch(() => ({})) as Record<string, any>;
    if (!resp.ok) {
        throw new Error(`LLM 请求失败 (${resp.status}): ${data?.error?.message || data?.message || '未知错误'}`);
    }
    const msg = data?.choices?.[0]?.message || {};
    const toolCalls: AiToolCall[] = Array.isArray(msg.tool_calls)
        ? msg.tool_calls.map((call: any, idx: number) => ({
            id: String(call.id || `call_${idx + 1}`),
            name: String(call.function?.name || ''),
            argumentsJson: typeof call.function?.arguments === 'string'
                ? call.function.arguments
                : JSON.stringify(call.function?.arguments || {}),
        })).filter((call: AiToolCall) => Boolean(call.name))
        : [];
    return {
        text: typeof msg.content === 'string' ? msg.content.trim() : '',
        toolCalls,
    };
}

export class AiConversationAgent {
    private readonly sessions = new Map<string, AiConversationSession>();

    constructor(
        private readonly resolveAuth: () => Promise<ResolvedAiRuntimeAuth> = resolveAiRuntimeAuth,
        private readonly fetchImpl: typeof fetch = fetch,
        private readonly now: () => number = Date.now,
    ) {}

    private getSession(scope: string): AiConversationSession {
        const currentNow = this.now();
        for (const [key, session] of this.sessions) {
            if (session.expiresAt <= currentNow) this.sessions.delete(key);
        }
        let session = this.sessions.get(scope);
        if (!session) {
            session = { messages: [], lastSearchItems: [], expiresAt: currentNow + SESSION_TTL_MS };
            this.sessions.set(scope, session);
        } else {
            session.expiresAt = currentNow + SESSION_TTL_MS;
        }
        return session;
    }

    clearSession(scope: string): void {
        this.sessions.delete(scope);
    }

    async chat(scope: string, userText: string, handlers: AiAgentToolHandlers): Promise<AiAgentTurnResult> {
        const auth = await this.resolveAuth();
        const session = this.getSession(scope);
        const systemPrompt = buildSystemPrompt(auth.outputLanguage);
        const toolSteps: string[] = [];

        session.messages.push({ role: 'user', content: userText.trim() });
        if (session.messages.length > MAX_HISTORY_MESSAGES) {
            session.messages = session.messages.slice(-MAX_HISTORY_MESSAGES);
        }

        let finalReply = '';
        for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
            const completion = await callLlmProvider(auth, systemPrompt, session.messages, AI_TOOLS, this.fetchImpl);
            if (completion.toolCalls.length === 0) {
                finalReply = completion.text || (auth.outputLanguage === 'en' ? 'Done.' : '已处理完成。');
                session.messages.push({ role: 'assistant', content: finalReply });
                break;
            }

            session.messages.push({
                role: 'assistant',
                content: completion.text || '',
                tool_calls: completion.toolCalls.map(call => ({
                    id: call.id,
                    type: 'function',
                    function: { name: call.name, arguments: call.argumentsJson || '{}' },
                })),
            });

            for (const call of completion.toolCalls) {
                let args: Record<string, any> = {};
                try {
                    const parsed = JSON.parse(call.argumentsJson || '{}');
                    if (parsed && typeof parsed === 'object') args = parsed;
                } catch {
                    args = {};
                }
                const toolOutput = await this.executeTool(call.name, args, session, handlers, toolSteps);
                session.messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    content: toolOutput,
                });
            }
        }

        if (!finalReply) {
            finalReply = auth.outputLanguage === 'en'
                ? 'Operation finished, please check the results above.'
                : '操作已执行完成。';
        }

        const reply = auth.verboseMode && toolSteps.length > 0
            ? `🔧 ${toolSteps.join('\n🔧 ')}\n\n${finalReply}`
            : finalReply;

        return { reply, toolSteps };
    }

    private async executeTool(
        name: string,
        args: Record<string, any>,
        session: AiConversationSession,
        handlers: AiAgentToolHandlers,
        toolSteps: string[],
    ): Promise<string> {
        try {
            if (name === 'search_channel_videos') {
                const query = String(args.query || '').trim();
                const limit = Math.max(1, Math.min(20, Math.floor(Number(args.limit) || 10)));
                if (!query) return JSON.stringify({ error: 'query 不能为空' });
                const result = await handlers.searchChannelVideos(query, limit);
                session.lastSearchItems = result.items;
                toolSteps.push(`search_channel_videos("${query}") → 找到 ${result.items.length} 条`);
                return JSON.stringify({
                    total: result.items.length,
                    warnings: result.warnings,
                    items: result.items.map((item, idx) => ({
                        index: idx + 1,
                        title: item.fileName,
                        channel: item.channelTitle,
                        sizeMB: item.size > 0 ? Number((item.size / (1024 * 1024)).toFixed(1)) : 0,
                        isCoverOrCommentPost: item.size <= 0,
                        caption: item.caption.slice(0, 80),
                    })),
                });
            }

            if (name === 'download_search_results') {
                const rawIndices = Array.isArray(args.indices) ? args.indices : [];
                const folder = typeof args.folder === 'string' && args.folder.trim() ? args.folder.trim() : undefined;
                const picked: TelegramChannelVideoSearchItem[] = [];
                const seen = new Set<number>();
                for (const raw of rawIndices) {
                    const idx = Math.floor(Number(raw));
                    if (!Number.isFinite(idx) || idx < 1 || idx > session.lastSearchItems.length || seen.has(idx)) continue;
                    seen.add(idx);
                    picked.push(session.lastSearchItems[idx - 1]);
                }
                if (picked.length === 0) {
                    return JSON.stringify({ error: '未找到对应编号的搜索结果，请先搜索或确认编号范围' });
                }
                const outcome = await handlers.downloadSearchItems(picked, folder);
                toolSteps.push(`download_search_results([${[...seen].join(',')}], "${outcome.folder}") → 已入队 ${outcome.queuedCount} 项`);
                return JSON.stringify(outcome);
            }

            if (name === 'list_active_tasks') {
                const summary = await handlers.listActiveTasks();
                toolSteps.push('list_active_tasks()');
                return JSON.stringify({ summary });
            }

            return JSON.stringify({ error: `未知工具: ${name}` });
        } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            toolSteps.push(`${name} 失败: ${msg}`);
            return JSON.stringify({ error: msg });
        }
    }
}

export const aiConversationAgent = new AiConversationAgent();

export async function testAiAssistantConnection(): Promise<{ ok: true; model: string; mode: string; reply: string }> {
    const auth = await resolveAiRuntimeAuth();
    const res = await callLlmProvider(
        auth,
        'Reply with "OK" in one word.',
        [{ role: 'user', content: 'ping' }],
        [],
    );
    return {
        ok: true,
        model: auth.model,
        mode: auth.mode,
        reply: res.text || 'OK',
    };
}
