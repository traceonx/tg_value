import crypto from 'node:crypto';
import { deleteSettings, getSetting, setSettings } from '../utils/settings.js';

export type AiProviderType = 'chatgpt' | 'openai_compatible';
export type AiOutputLanguage = 'zh-CN' | 'en';

export interface AiAssistantPublicConfig {
    enabled: boolean;
    globalMode: boolean;
    verboseMode: boolean;
    provider: AiProviderType;
    baseUrl: string;
    model: string;
    outputLanguage: AiOutputLanguage;
    hasApiKey: boolean;
    oauthConnected: boolean;
    oauthEmail: string | null;
    oauthExpiresAt: string | null;
}

export interface AiAssistantUpdateInput {
    enabled?: boolean;
    globalMode?: boolean;
    verboseMode?: boolean;
    provider?: AiProviderType;
    baseUrl?: string;
    apiKey?: string;
    clearApiKey?: boolean;
    model?: string;
    outputLanguage?: AiOutputLanguage;
}

export type ResolvedAiRuntimeAuth =
    | {
        mode: 'chatgpt_oauth';
        accessToken: string;
        accountId: string | null;
        model: string;
        outputLanguage: AiOutputLanguage;
        verboseMode: boolean;
    }
    | {
        mode: 'openai_api';
        baseUrl: string;
        apiKey: string;
        model: string;
        outputLanguage: AiOutputLanguage;
        verboseMode: boolean;
    };

const OPENAI_OAUTH_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const OPENAI_OAUTH_AUTHORIZE_URL = 'https://auth.openai.com/oauth/authorize';
const OPENAI_OAUTH_TOKEN_URL = 'https://auth.openai.com/oauth/token';
const OPENAI_OAUTH_REDIRECT_URI = 'http://localhost:1455/auth/callback';
const OPENAI_DEVICE_USERCODE_URL = 'https://auth.openai.com/api/accounts/deviceauth/usercode';
const OPENAI_DEVICE_TOKEN_URL = 'https://auth.openai.com/api/accounts/deviceauth/token';
const OPENAI_DEVICE_VERIFY_URL = 'https://auth.openai.com/codex/device';
const OPENAI_DEVICE_REDIRECT_URI = 'https://auth.openai.com/deviceauth/callback';
const OPENAI_OAUTH_SCOPE = 'openid profile email offline_access';

const DEFAULT_CHATGPT_OAUTH_MODEL = 'gpt-5.3-codex';
const DEFAULT_OPENAI_API_MODEL = 'gpt-4o-mini';
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

interface PendingBrowserAuth {
    state: string;
    codeVerifier: string;
    expiresAt: number;
}

const pendingBrowserAuths = new Map<string, PendingBrowserAuth>();
const BROWSER_AUTH_TTL_MS = 10 * 60_000;

function prunePendingBrowserAuths(): void {
    const now = Date.now();
    for (const [state, item] of pendingBrowserAuths) {
        if (item.expiresAt <= now) pendingBrowserAuths.delete(state);
    }
}

export function decodeJwtPayload(token: string): Record<string, any> | null {
    try {
        const parts = token.split('.');
        if (parts.length < 2) return null;
        const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const json = Buffer.from(padded, 'base64').toString('utf8');
        const parsed = JSON.parse(json);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
        return null;
    }
}

export function extractChatGptOAuthProfile(tokens: { access_token?: string; id_token?: string }): {
    email: string | null;
    accountId: string | null;
} {
    const idPayload = tokens.id_token ? decodeJwtPayload(tokens.id_token) : null;
    const accessPayload = tokens.access_token ? decodeJwtPayload(tokens.access_token) : null;
    const email = (
        (typeof idPayload?.email === 'string' && idPayload.email.trim())
        || (typeof accessPayload?.['https://api.openai.com/profile']?.email === 'string' && accessPayload['https://api.openai.com/profile'].email.trim())
        || null
    );
    const authClaim = (
        accessPayload?.['https://api.openai.com/auth']
        || idPayload?.['https://api.openai.com/auth']
        || null
    );
    const accountId = typeof authClaim?.chatgpt_account_id === 'string' && authClaim.chatgpt_account_id.trim()
        ? authClaim.chatgpt_account_id.trim()
        : null;
    return { email, accountId };
}

function normalizeBaseUrl(raw: string | null | undefined): string {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    return trimmed || DEFAULT_OPENAI_BASE_URL;
}

export async function getAiAssistantConfig(): Promise<AiAssistantPublicConfig> {
    const [
        enabled,
        globalMode,
        verboseMode,
        provider,
        baseUrl,
        apiKey,
        model,
        outputLanguage,
        oauthAccessToken,
        oauthRefreshToken,
        oauthEmail,
        oauthExpiresAt,
    ] = await Promise.all([
        getSetting('ai_enabled', 'false'),
        getSetting('ai_global_mode', 'true'),
        getSetting('ai_verbose_mode', 'false'),
        getSetting('ai_provider', 'chatgpt'),
        getSetting('ai_base_url', DEFAULT_OPENAI_BASE_URL),
        getSetting('ai_api_key', ''),
        getSetting('ai_model', ''),
        getSetting('ai_output_language', 'zh-CN'),
        getSetting('ai_oauth_access_token', ''),
        getSetting('ai_oauth_refresh_token', ''),
        getSetting('ai_oauth_account_email', ''),
        getSetting('ai_oauth_expires_at', ''),
    ]);

    const resolvedProvider: AiProviderType = provider === 'openai_compatible' ? 'openai_compatible' : 'chatgpt';
    const oauthConnected = Boolean((oauthAccessToken && oauthAccessToken.trim()) || (oauthRefreshToken && oauthRefreshToken.trim()));
    const defaultModel = resolvedProvider === 'chatgpt' && oauthConnected && !apiKey?.trim()
        ? DEFAULT_CHATGPT_OAUTH_MODEL
        : DEFAULT_OPENAI_API_MODEL;

    return {
        enabled: enabled === 'true',
        globalMode: globalMode !== 'false',
        verboseMode: verboseMode === 'true',
        provider: resolvedProvider,
        baseUrl: normalizeBaseUrl(baseUrl),
        model: (model && model.trim()) || defaultModel,
        outputLanguage: outputLanguage === 'en' ? 'en' : 'zh-CN',
        hasApiKey: Boolean(apiKey && apiKey.trim()),
        oauthConnected,
        oauthEmail: oauthEmail?.trim() || null,
        oauthExpiresAt: oauthExpiresAt?.trim() || null,
    };
}

export async function updateAiAssistantConfig(input: AiAssistantUpdateInput): Promise<AiAssistantPublicConfig> {
    const entries: Array<[string, string]> = [];
    if (typeof input.enabled === 'boolean') entries.push(['ai_enabled', String(input.enabled)]);
    if (typeof input.globalMode === 'boolean') entries.push(['ai_global_mode', String(input.globalMode)]);
    if (typeof input.verboseMode === 'boolean') entries.push(['ai_verbose_mode', String(input.verboseMode)]);
    if (input.provider === 'chatgpt' || input.provider === 'openai_compatible') {
        entries.push(['ai_provider', input.provider]);
    }
    if (typeof input.baseUrl === 'string') {
        const cleaned = input.baseUrl.trim();
        if (cleaned && !/^https?:\/\//i.test(cleaned)) {
            throw new Error('API Base URL 必须以 http:// 或 https:// 开头');
        }
        entries.push(['ai_base_url', cleaned ? cleaned.replace(/\/+$/, '') : DEFAULT_OPENAI_BASE_URL]);
    }
    if (typeof input.model === 'string') {
        entries.push(['ai_model', input.model.trim()]);
    }
    if (input.outputLanguage === 'zh-CN' || input.outputLanguage === 'en') {
        entries.push(['ai_output_language', input.outputLanguage]);
    }
    if (input.clearApiKey) {
        await deleteSettings(['ai_api_key']);
    } else if (typeof input.apiKey === 'string' && input.apiKey.trim()) {
        entries.push(['ai_api_key', input.apiKey.trim()]);
    }
    if (entries.length > 0) {
        await setSettings(entries);
    }
    return getAiAssistantConfig();
}

async function persistChatGptOAuthTokens(tokens: {
    access_token: string;
    refresh_token?: string;
    id_token?: string;
    expires_in?: number;
}): Promise<AiAssistantPublicConfig> {
    const profile = extractChatGptOAuthProfile(tokens);
    const expiresInSec = Number(tokens.expires_in) > 0 ? Number(tokens.expires_in) : 3600;
    const expiresAtIso = new Date(Date.now() + expiresInSec * 1000).toISOString();
    const entries: Array<[string, string]> = [
        ['ai_provider', 'chatgpt'],
        ['ai_oauth_access_token', tokens.access_token],
        ['ai_oauth_expires_at', expiresAtIso],
    ];
    if (tokens.refresh_token) entries.push(['ai_oauth_refresh_token', tokens.refresh_token]);
    if (profile.email) entries.push(['ai_oauth_account_email', profile.email]);
    if (profile.accountId) entries.push(['ai_oauth_account_id', profile.accountId]);
    await setSettings(entries);
    return getAiAssistantConfig();
}

export function startChatGptBrowserAuth(): { state: string; authorizeUrl: string; redirectUri: string } {
    prunePendingBrowserAuths();
    const state = crypto.randomBytes(16).toString('hex');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    pendingBrowserAuths.set(state, {
        state,
        codeVerifier,
        expiresAt: Date.now() + BROWSER_AUTH_TTL_MS,
    });
    const params = new URLSearchParams({
        response_type: 'code',
        client_id: OPENAI_OAUTH_CLIENT_ID,
        redirect_uri: OPENAI_OAUTH_REDIRECT_URI,
        scope: OPENAI_OAUTH_SCOPE,
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        state,
        id_token_add_organizations: 'true',
        codex_cli_simplified_flow: 'true',
        originator: 'codex_cli_rs',
    });
    return {
        state,
        authorizeUrl: `${OPENAI_OAUTH_AUTHORIZE_URL}?${params.toString()}`,
        redirectUri: OPENAI_OAUTH_REDIRECT_URI,
    };
}

export async function completeChatGptBrowserAuth(callbackUrlOrCode: string, expectedState?: string): Promise<AiAssistantPublicConfig> {
    prunePendingBrowserAuths();
    const raw = String(callbackUrlOrCode || '').trim();
    if (!raw) throw new Error('请粘贴浏览器跳转后的回调链接或授权码');

    let code = raw;
    let parsedState = expectedState?.trim() || '';
    if (/^https?:\/\//i.test(raw) || raw.includes('code=')) {
        try {
            const url = new URL(/^https?:\/\//i.test(raw) ? raw : `http://localhost/?${raw.replace(/^\?/, '')}`);
            const err = url.searchParams.get('error_description') || url.searchParams.get('error');
            if (err) throw new Error(`授权失败：${err}`);
            code = url.searchParams.get('code') || '';
            const urlState = url.searchParams.get('state') || '';
            if (urlState) parsedState = urlState;
        } catch (error) {
            if (error instanceof Error && error.message.startsWith('授权失败')) throw error;
            throw new Error('回调链接格式无效，请完整复制浏览器地址栏中的回调 URL');
        }
    }
    if (!code) throw new Error('未在回调链接中找到 code 参数');

    const pending = parsedState ? pendingBrowserAuths.get(parsedState) : undefined;
    if (!pending) {
        throw new Error('授权会话已过期或 state 不匹配，请重新点击「浏览器授权」');
    }
    pendingBrowserAuths.delete(parsedState);

    const body = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: OPENAI_OAUTH_CLIENT_ID,
        code,
        code_verifier: pending.codeVerifier,
        redirect_uri: OPENAI_OAUTH_REDIRECT_URI,
    });
    const resp = await fetch(OPENAI_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(20_000),
    });
    const data = await resp.json().catch(() => ({})) as Record<string, any>;
    if (!resp.ok || !data.access_token) {
        throw new Error(`换取授权令牌失败 (${resp.status}): ${data.error_description || data.error || '未知错误'}`);
    }
    return persistChatGptOAuthTokens({
        access_token: String(data.access_token),
        refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
        id_token: typeof data.id_token === 'string' ? data.id_token : undefined,
        expires_in: Number(data.expires_in) || 3600,
    });
}

export async function startChatGptDeviceAuth(): Promise<{
    deviceAuthId: string;
    userCode: string;
    verificationUrl: string;
    intervalSeconds: number;
}> {
    const resp = await fetch(OPENAI_DEVICE_USERCODE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ client_id: OPENAI_OAUTH_CLIENT_ID }),
        signal: AbortSignal.timeout(20_000),
    });
    const data = await resp.json().catch(() => ({})) as Record<string, any>;
    if (!resp.ok || !data.device_auth_id || !data.user_code) {
        throw new Error(`获取设备码失败 (${resp.status}): ${data.error_description || data.error || '请检查网络或代理'}`);
    }
    return {
        deviceAuthId: String(data.device_auth_id),
        userCode: String(data.user_code),
        verificationUrl: OPENAI_DEVICE_VERIFY_URL,
        intervalSeconds: Math.max(3, Math.min(15, Number(data.interval) || 5)),
    };
}

export async function pollChatGptDeviceAuth(deviceAuthId: string, userCode: string): Promise<
    | { status: 'pending' }
    | { status: 'connected'; config: AiAssistantPublicConfig }
> {
    const resp = await fetch(OPENAI_DEVICE_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            device_auth_id: deviceAuthId,
            user_code: userCode,
        }),
        signal: AbortSignal.timeout(20_000),
    });
    if (resp.status === 403 || resp.status === 404 || resp.status === 400) {
        return { status: 'pending' };
    }
    const data = await resp.json().catch(() => ({})) as Record<string, any>;
    if (!resp.ok) {
        throw new Error(`设备码授权轮询失败 (${resp.status}): ${data.error_description || data.error || '未知错误'}`);
    }
    if (!data.authorization_code || !data.code_verifier) {
        return { status: 'pending' };
    }

    const tokenBody = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: OPENAI_OAUTH_CLIENT_ID,
        code: String(data.authorization_code),
        code_verifier: String(data.code_verifier),
        redirect_uri: OPENAI_DEVICE_REDIRECT_URI,
    });
    const tokenResp = await fetch(OPENAI_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
        signal: AbortSignal.timeout(20_000),
    });
    const tokenData = await tokenResp.json().catch(() => ({})) as Record<string, any>;
    if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(`设备码换取令牌失败 (${tokenResp.status}): ${tokenData.error_description || tokenData.error || '未知错误'}`);
    }
    const config = await persistChatGptOAuthTokens({
        access_token: String(tokenData.access_token),
        refresh_token: typeof tokenData.refresh_token === 'string' ? tokenData.refresh_token : undefined,
        id_token: typeof tokenData.id_token === 'string' ? tokenData.id_token : undefined,
        expires_in: Number(tokenData.expires_in) || 3600,
    });
    return { status: 'connected', config };
}

export async function disconnectChatGptOAuth(): Promise<AiAssistantPublicConfig> {
    await deleteSettings([
        'ai_oauth_access_token',
        'ai_oauth_refresh_token',
        'ai_oauth_expires_at',
        'ai_oauth_account_email',
        'ai_oauth_account_id',
    ]);
    return getAiAssistantConfig();
}

async function refreshChatGptOAuthToken(refreshToken: string): Promise<{ accessToken: string; accountId: string | null }> {
    const body = new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: OPENAI_OAUTH_CLIENT_ID,
        refresh_token: refreshToken,
    });
    const resp = await fetch(OPENAI_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(20_000),
    });
    const data = await resp.json().catch(() => ({})) as Record<string, any>;
    if (!resp.ok || !data.access_token) {
        throw new Error(`ChatGPT 授权刷新失败 (${resp.status})，请在设置页重新授权`);
    }
    await persistChatGptOAuthTokens({
        access_token: String(data.access_token),
        refresh_token: typeof data.refresh_token === 'string' ? data.refresh_token : refreshToken,
        id_token: typeof data.id_token === 'string' ? data.id_token : undefined,
        expires_in: Number(data.expires_in) || 3600,
    });
    const profile = extractChatGptOAuthProfile({
        access_token: String(data.access_token),
        id_token: typeof data.id_token === 'string' ? data.id_token : undefined,
    });
    const storedAccountId = await getSetting('ai_oauth_account_id', '');
    return {
        accessToken: String(data.access_token),
        accountId: profile.accountId || storedAccountId?.trim() || null,
    };
}

export async function resolveAiRuntimeAuth(): Promise<ResolvedAiRuntimeAuth> {
    const config = await getAiAssistantConfig();
    const [apiKey, oauthAccess, oauthRefresh, oauthAccountId] = await Promise.all([
        getSetting('ai_api_key', ''),
        getSetting('ai_oauth_access_token', ''),
        getSetting('ai_oauth_refresh_token', ''),
        getSetting('ai_oauth_account_id', ''),
    ]);

    const trimmedKey = apiKey?.trim() || '';
    if (config.provider === 'chatgpt' && !trimmedKey) {
        let accessToken = oauthAccess?.trim() || '';
        let accountId = oauthAccountId?.trim() || null;
        const expiresMs = config.oauthExpiresAt ? Date.parse(config.oauthExpiresAt) : 0;
        const needsRefresh = !accessToken || (Number.isFinite(expiresMs) && expiresMs > 0 && expiresMs - Date.now() < 60_000);
        if (needsRefresh) {
            if (!oauthRefresh?.trim()) {
                throw new Error('ChatGPT 尚未授权或授权已过期，请在网页设置页点击「设备码授权」或填写 API Key');
            }
            const refreshed = await refreshChatGptOAuthToken(oauthRefresh.trim());
            accessToken = refreshed.accessToken;
            accountId = refreshed.accountId;
        }
        return {
            mode: 'chatgpt_oauth',
            accessToken,
            accountId,
            model: config.model || DEFAULT_CHATGPT_OAUTH_MODEL,
            outputLanguage: config.outputLanguage,
            verboseMode: config.verboseMode,
        };
    }

    if (!trimmedKey) {
        throw new Error('未配置 AI API Key，请在网页设置页填写 API Key 或完成 ChatGPT 授权');
    }

    return {
        mode: 'openai_api',
        baseUrl: config.provider === 'chatgpt' ? DEFAULT_OPENAI_BASE_URL : config.baseUrl,
        apiKey: trimmedKey,
        model: config.model || DEFAULT_OPENAI_API_MODEL,
        outputLanguage: config.outputLanguage,
        verboseMode: config.verboseMode,
    };
}
