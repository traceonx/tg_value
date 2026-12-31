import { TelegramClient, Api } from 'telegram';
import { installTelegramRequestGate, TelegramRequestGate } from './telegramRequestGate.js';
import { telegramAccountStopReason } from './telegramAccountSafety.js';
import { parseTelegramMessageLink, runTelegramMessageLinkDownload, telegramMessageLinkFolderName, telegramDownloadFileName } from './telegramMessageLink.js';
import { scanCommentVideos, CommentVideoChoices, commentVideoMenu, commentMessageScope, commentCallbackScope, collectAllCommentVideos, commentDownloadLink } from './telegramCommentVideos.js';
import { isTelegramSingleMediaLink, type TelegramMediaGroupExpandMode } from './telegramMediaGroup.js';
import {
    TelegramAlbumSelectionStore,
    buildAlbumSelectionView,
    scanAlbumItemsForLink,
} from './telegramAlbumSelection.js';
import { selectTelegramDownloadAccount, stopTelegramAccountForError } from './telegramMultiAccountRuntime.js';
import type { TelegramMessageLink } from './telegramMessageLink.js';
import { TelegramLinkFolderChoices, runTelegramLinkFolderChoice } from './telegramLinkFolderChoice.js';
import { searchTelegramChannelVideos, type TelegramChannelVideoSearchItem } from './telegramGlobalSearch.js';
import { getAiAssistantConfig } from './aiAssistantConfig.js';
import { aiConversationAgent } from './aiAgent.js';
import {
    BOT_SEARCH_PAGE_SIZE,
    TelegramBotSearchSessions,
    buildBotSearchPageView,
    buildBotSearchShortcutKeyboard,
    getBotSearchPageItems,
    isBotSearchShortcutText,
} from './telegramBotSearch.js';
import { createChannelSearchDownloadJob, listTelegramActiveTaskQueues } from './telegramChannelJobs.js';
import { claimResumableOrdinaryTransferTasks, type OrdinaryTaskResumeInfo } from './transferTasks.js';
import { joinFolderPath, normalizeFolderPath } from '../utils/folderPath.js';
import { handleTelegramFolderCallback } from './telegramCommands.js';
import { installTelegramPromptCopy } from './telegramPromptCopy.js';
import { resolveTelegramStorageFolderPersistent } from '../utils/telegramPathSettings.js';
import { downloadTelegramChannelRange } from './telegramUpload.js';
import { assertTelegramSourceAllowed } from './telegramChannelJobs.js';
import { TelegramSession } from './telegramSession.js';
import { NewMessage, NewMessageEvent } from 'telegram/events/index.js';
import { Raw } from 'telegram/events/index.js';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { storageManager, type StorageTargetSnapshot } from '../services/storage.js';
import { passwordInputState, isAuthenticatedAsync, loadAuthenticatedUsers, persistAuthenticatedUser, revokeAuthenticatedUser, reconcileTelegramAllowedUsers, userStates, TelegramUserState } from './telegramState.js';
import { is2FAEnabled, generateOTPAuthUrl, verifyTOTP, activate2FA } from '../utils/security.js';
import { handleStart, handleHelp, handleNotifications, handleNotificationsCallback, handleStatus, handleStorage, handleStorageSwitch, handleStorageSwitchCallback, handleTarget, handleTargetCallback, handleFind, handleList, handleDelete, handleDeleteConfirmCallback, handleTelegramFileBrowserCallback, applyPendingTelegramFileMutation, handleTasks, handleTaskCenterCallback, handleBulkTaskCancelCallback, handleStopTasks, handlePauseTasks, handleResumeTasks, handleCancelTask, handleChannelTaskQueueCallback, handleRetryFailedTasks, handleDownloadWorkers, handleDownloadWorkersCallback, handleFileConcurrency, handleFileConcurrencyCallback, handleStorageCleanupCallback, handlePathRules, handlePathOnce, handlePathSession, handlePathClear, handlePathRulesCallback, handleDuplicateMode, handleDuplicateModeCallback, handleCleanupSettings, handleCleanupSettingsCallback } from './telegramCommands.js';
import { handleFileUpload, handleCleanupCallback, pauseDownloadTasks, resumeDownloadTasks, resolveTaskChatIdForControl, refreshSilentProgress, cancelSilentTask, canControlTask, listFailedDownloadTaskDetails, retryFailedDownloadTasks, loadFileDownloadConcurrencySetting } from './telegramUpload.js';

import { enqueueTelegramNotification, flushTelegramNotificationDigest, listTelegramNotificationDigestScopes, resolveNotificationOwnerUserId } from './telegramNotificationDelivery.js';
import { DEFAULT_LOCALE, TELEGRAM_LOCALES, t, type TelegramLocale } from '../i18n/telegram.js';
import { getTelegramUserLocale, getTelegramUserLocaleOrDefault, setTelegramUserLocale } from './telegramLocalePreferences.js';
import {
    enqueueTelegramDateDownload,
    enqueueTelegramTagDownload,
    findTelegramSubscription,
    listTelegramSubscriptions,
    type TelegramJobProgressSummary,
    startTelegramJobRecoveryWorker,
    startTelegramSubscriptionWorker,
    stopTelegramBackgroundWorkers,
    subscribeTelegramChannel,
    unsubscribeTelegramChannel,
    updateTelegramSubscriptionFolder,
    setTelegramSubscriptionEnabled,
    updateTelegramSubscriptionTarget,
    setTelegramSubscriptionFromNow,
    requestTelegramSubscriptionSync,
    retryTelegramBackgroundJob,
} from './telegramChannelJobs.js';
import { MSG, buildStartPrompt, buildAuthSuccess, build2FASetupCaption } from '../utils/telegramMessages.js';
import { query } from '../db/index.js';
import { getConfiguredTelegramAllowedUsers, addTelegramAllowedUser, countAuthenticatedTelegramUsers, shouldAutoAllowFirstTelegramUser, verifyTelegramPin } from '../utils/authSettings.js';
import { assertPublicHttpUrl } from '../utils/networkSecurity.js';
import { consumeOrGetTelegramTargetState } from '../utils/telegramTargetStateStore.js';
import { getTelegramProxy } from './telegramProxy.js';
import { BOT_COMMANDS, buildBotCommandMenu, normalizeBotCommandText } from '../utils/telegramCommandRegistry.js';
import { buildCommandHomePage } from './telegramCommandDispatcher.js';
import { menuPanels, commandLabel, fileMenuNotes } from './telegramMenu.js';
import { callbackActorMessage } from './telegramCallbackMessage.js';
import { rememberRecentTelegramPathPersistent, buildPathPreviewLine, applyPendingTelegramPathInputPersistent, getPendingTelegramPathInput, clearPendingTelegramPathInput } from '../utils/telegramPathSettings.js';
import { isTelegramSubscriptionVisibleInManagement } from './telegramSubscriptionVisibility.js';
import { buildTelegramSubscriptionPage, buildSubscriptionOperations, parseTelegramSubscriptionCallback } from './telegramSubscriptionManagement.js';
import { parseDateOnlyStrict, parseTelegramDateRange } from './telegramDateRange.js';
import { TelegramInteractionStore } from './telegramInteractionState.js';
import { messageChatKey, callbackChatKey, telegramSubscriptionPeerKey } from '../bot/context.js';
import { buildSubscriptionDisplayLines, buildSubscriptionManagePanel as buildSubscriptionManagePanelText } from '../bot/presentation/subscription.js';
import {
    classifyTelegramBotStartupError,
    getTelegramBotStatus,
    markTelegramBotError,
    markTelegramBotReady,
    markTelegramBotStarting,
    resetTelegramBotStatus,
} from './telegramBotStatus.js';
import { getEffectiveTelegramBotConfig, setTelegramBotIdentity, type TelegramBotCredentials } from './telegramBotConfig.js';
import { getSetting, setSetting } from '../utils/settings.js';
import { withTelegramOperationDeadline } from './telegramOperationDeadline.js';
import { installTelegramConnectionWatchdog } from './telegramConnectionWatchdog.js';
import { getAppUpdater, type AppUpdateStatus } from './appUpdater.js';

const TELEGRAM_BOT_COMMAND_MENU_FINGERPRINT_SETTING = 'telegram_bot_command_menu_fingerprint';
const TELEGRAM_BOT_USER_ISOLATION_MIN_MS = 60_000;
const TELEGRAM_BOT_USER_ISOLATION_MAX_MS = 120_000;

let postStartupTimer: NodeJS.Timeout | null = null;
let postStartupGeneration = 0;

function cancelTelegramBotPostStartup(): void {
    postStartupGeneration += 1;
    if (postStartupTimer) clearTimeout(postStartupTimer);
    postStartupTimer = null;
}

function telegramBotPostStartupDelayMs(): number {
    const configured = Number.parseInt(process.env.TELEGRAM_BOT_USER_ISOLATION_MS || '', 10);
    if (Number.isFinite(configured) && configured >= TELEGRAM_BOT_USER_ISOLATION_MIN_MS) {
        return Math.min(10 * 60_000, configured);
    }
    return crypto.randomInt(TELEGRAM_BOT_USER_ISOLATION_MIN_MS, TELEGRAM_BOT_USER_ISOLATION_MAX_MS + 1);
}

export function scheduleTelegramBotPostStartup(restoreUserAccounts: () => Promise<void>): void {
    cancelTelegramBotPostStartup();
    const generation = postStartupGeneration;
    const activeClient = client;
    const delayMs = telegramBotPostStartupDelayMs();
    console.log(`🤖 Telegram 用户账号与后台任务将在 ${Math.ceil(delayMs / 1000)} 秒隔离窗口后恢复`);
    postStartupTimer = setTimeout(() => {
        postStartupTimer = null;
        void (async () => {
            if (generation !== postStartupGeneration) return;
            await restoreUserAccounts();
            if (generation !== postStartupGeneration || !activeClient || client !== activeClient || !activeClient.connected || getTelegramBotStatus().status !== 'ready') return;
            startTelegramSubscriptionWorker(activeClient);
            startTelegramJobRecoveryWorker(activeClient);
            void recoverResumableOrdinaryTasks(activeClient).catch(error => console.error('🤖 恢复重启中断的普通下载任务失败:', error));
            console.log('🤖 Telegram 用户账号及订阅后台任务已在隔离窗口后恢复');
        })().catch(error => console.error('🤖 Telegram 启动后运行时恢复失败:', error));
    }, delayMs);
    postStartupTimer.unref?.();
}

function buildBotStartKeyboard(locale: TelegramLocale = DEFAULT_LOCALE): Api.ReplyInlineMarkup {
    return homePageKeyboard(0, locale);
}

function homePageKeyboard(requestedPage: number, locale: TelegramLocale = DEFAULT_LOCALE): Api.ReplyInlineMarkup {
    const page = buildCommandHomePage(requestedPage);
    return new Api.ReplyInlineMarkup({
        rows: page.buttons.map(row => new Api.KeyboardButtonRow({
            buttons: row.map(button => {
                const command = button.data.match(/^home_open_(.+)$/)?.[1];
                const definition = command ? BOT_COMMANDS.find(item => item.command === command) : undefined;
                return new Api.KeyboardButtonCallback({ text: definition ? commandLabel(definition.command, locale) : button.text, data: Buffer.from(button.data) });
            }),
        })),
    });
}

async function showMenuPanel(message: Api.Message, panel: string, locale: TelegramLocale): Promise<void> {
    const rows = menuPanels[panel];
    if (!rows) {
        await message.reply({ message: homePageText(0, locale), buttons: homePageKeyboard(0, locale) });
        return;
    }
    await message.reply({
        message: `${commandLabel(panel, locale)}\n\n${t(locale, 'bot.home.hint')}${panel === 'files' ? `\n\n${fileMenuNotes[locale] || fileMenuNotes['zh-CN']}` : ''}`,
        buttons: new Api.ReplyInlineMarkup({ rows: [
            ...rows.map(commands => new Api.KeyboardButtonRow({ buttons: commands.map(command =>
                new Api.KeyboardButtonCallback({ text: commandLabel(command, locale), data: Buffer.from(`home_open_${command}`) })) })),
            new Api.KeyboardButtonRow({ buttons: [new Api.KeyboardButtonCallback({ text: '↩️', data: Buffer.from('home_page_0') })] }),
        ] }),
    });
}

function homePageText(requestedPage: number, locale: TelegramLocale = DEFAULT_LOCALE): string {
    const page = buildCommandHomePage(requestedPage);
    return [`☰ **${t(locale, `bot.home.category.${page.category}`)}**`, t(locale, 'bot.home.page', { page: page.page + 1, totalPages: page.totalPages }), '', t(locale, 'bot.home.hint')].join('\n');
}


async function handleBotHomeCallback(update: Api.UpdateBotCallbackQuery, data: string): Promise<void> {
    const userId = update.userId.toJSNumber();
    if (!(await isAuthenticatedAsync(userId))) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId }));
    const locale = await getTelegramUserLocaleOrDefault(userId);
    const currentMessage = async () => client!.getMessages(update.peer, { ids: Number(update.msgId) })
        .then(messages => callbackActorMessage(messages[0] as Api.Message, update.userId));
    if (data === 'home_tasks' || data === 'home_open_tasks') return handleTasks(await currentMessage(), locale);
    if (data === 'home_storage' || data === 'home_open_storage') return handleStorage(await currentMessage(), locale);
    if (data === 'home_upload') {
        await client!.editMessage(update.peer, { message: Number(update.msgId), text: t(locale, 'bot.home.uploadHint'), buttons: buildBotStartKeyboard(locale) });
        return;
    }
    const pageMatch = data.match(/^home_page_(\d+)$/);
    if (data === 'home_more' || pageMatch) {
        const page = pageMatch ? Number(pageMatch[1]) : 0;
        await client!.editMessage(update.peer, { message: Number(update.msgId), text: homePageText(page, locale), buttons: homePageKeyboard(page, locale) });
        return;
    }
    const openMatch = data.match(/^home_open_([a-z0-9_]+)$/);
    if (!openMatch) return;
    const command = openMatch[1];
    const message = await currentMessage();
    if (command === 'search') return promptGlobalChannelSearch(message, userId, locale);
    if (command === 'files') return handleList(message, [], locale);
    if (menuPanels[command]) return showMenuPanel(message, command, locale);
    if (command === 'start') return showMenuPanel(message, 'home', locale);
    if (command === 'language') {
        await message.reply({ message: languagePanel(locale), buttons: languageKeyboard() });
        return;
    }
    if (command === 'storage_switch') return handleStorageSwitch(message);
    if (command === 'target') return handleTarget(message, []);
    if (command === 'path_rules') return handlePathRules(message, locale);
    if (command === 'tg_download') return startTelegramWizard(message, userId, 'tg_download');
    if (command === 'tg_link') {
        await message.reply({ message: `${t(locale, 'bot.link.help')}\n\n${t(locale, 'bot.link.renameHelp')}`, parseMode: false });
        return;
    }
    if (command === 'ps') return handlePathSession(message, [], userId);
    if (command === 'tg_sub') return startTelegramWizard(message, userId, 'tg_sub_manage');
    if (command === 'tg_subs') {
        const rows = await listManageableTelegramSubscriptions(userId);
        const locale = await getTelegramUserLocaleOrDefault(userId);
        await message.reply({ message: buildSubscriptionManagePanel(rows, 0, locale), buttons: buildSubscriptionActionKeyboard(rows, 0, locale) });
        return;
    }
    if (command === 'list') return handleList(message, [], locale);
    if (command === 'find') return handleFind(message, [], locale);
    if (command === 'status') return handleStatus(message, locale);
    if (command === 'update') return handleUpdateCheck(message, locale);
    if (command === 'notifications') return handleNotifications(message, [], locale);
    if (command === 'tasks') return handleTasks(message, locale);
    if (command === 'task_pause') return handlePauseTasks(message, []);
    if (command === 'task_resume') return handleResumeTasks(message, []);
    if (command === 'stop_tasks') return handleStopTasks(message);
    if (command === 'tg_retry') return handleRetryFailedTasks(message, []);
    if (command === 'download_workers') return handleDownloadWorkers(message, locale);
    if (command === 'file_concurrency') return handleFileConcurrency(message, locale);
    if (command === 'pc') return handlePathClear(message);
    if (command === 'duplicate_mode') return handleDuplicateMode(message, locale);
    if (command === 'cleanup_settings') return handleCleanupSettings(message, locale);
    if (command === 'help') return handleHelp(message, homePageKeyboard(0, locale), locale);
    if (command === 'logout') {
        await client!.sendMessage(update.peer, { message: t(locale, 'bot.home.logoutHint') });
        return;
    }

    if (command === 'setup_2fa') {
        await client!.sendMessage(update.peer, { message: t(locale, 'bot.home.twoFactorHint') });
        return;
    }
    if (['p', 'ps', 'delete', 'task_cancel', 'tg_unsub'].includes(command)) {
        const prompts: Record<string, string> = {
            p: 'bot.home.prompt.oncePath', ps: 'bot.home.prompt.sessionPath', delete: 'bot.home.prompt.delete',
            task_cancel: 'bot.home.prompt.cancelTask', tg_unsub: 'bot.home.prompt.unsubscribe',
        };
        await client!.sendMessage(update.peer, { message: t(locale, prompts[command]) });
        return;
    }
    const definition = BOT_COMMANDS.find(item => item.command === command);
    await client!.sendMessage(update.peer, {
        message: definition ? t(locale, 'bot.home.followPrompt', { description: t(locale, `menu.${definition.command}`) }) : t(locale, 'bot.home.unavailable'),
    });
}

function buildAppUpdateBotView(status: AppUpdateStatus, locale: TelegramLocale): { text: string; buttons?: Api.ReplyInlineMarkup } {
    const isEn = locale === 'en';
    const rev = status.currentRevision ? ` (${status.currentRevision.slice(0, 7)})` : '';
    const latestRev = status.latestRevision ? ` (${status.latestRevision.slice(0, 7)})` : '';
    const lines = [
        isEn ? '🔄 **App Update**' : '🔄 **应用更新**',
        isEn ? `Current: v${status.currentVersion}${rev}` : `当前版本：v${status.currentVersion}${rev}`,
    ];
    const rows: Api.KeyboardButtonRow[] = [];
    const btn = (text: string, data: string) => new Api.KeyboardButtonCallback({ text, data: Buffer.from(data) });

    if (status.phase === 'restarting') {
        lines.push(isEn ? '🚀 Restarting to apply the verified update...' : '🚀 正在重启并应用已校验的更新，请稍候...');
    } else if (status.phase === 'downloading') {
        lines.push(isEn ? `⬇️ Downloading update package (${status.progress}%)...` : `⬇️ 正在下载并校验更新包（${status.progress}%）...`);
        rows.push(new Api.KeyboardButtonRow({ buttons: [btn(isEn ? '🔄 Refresh' : '🔄 刷新进度', 'upd_check')] }));
    } else if (status.canInstall && status.stagedVersion) {
        lines.push(isEn
            ? `✅ Ready to install: v${status.stagedVersion}${latestRev} (SHA-256 verified)`
            : `✅ 更新包已下载并完成 SHA-256 校验：v${status.stagedVersion}${latestRev}`);
        rows.push(new Api.KeyboardButtonRow({
            buttons: [
                btn(isEn ? '🔁 Restart now' : '🔁 立即重启生效', 'upd_restart'),
                btn(isEn ? '🔄 Check again' : '🔄 重新检查', 'upd_check'),
            ],
        }));
    } else if (status.updateAvailable && status.latestVersion) {
        lines.push(isEn
            ? `🆕 New release available: v${status.latestVersion}${latestRev}`
            : `🆕 发现新版本：v${status.latestVersion}${latestRev}`);
        if (status.supported) {
            rows.push(new Api.KeyboardButtonRow({
                buttons: [
                    btn(isEn ? '⬇️ Download update' : '⬇️ 下载更新包', 'upd_download'),
                    btn(isEn ? '🔄 Check again' : '🔄 重新检查', 'upd_check'),
                ],
            }));
        } else {
            lines.push(isEn ? '⚠️ In-app self-update is only enabled inside the NAS container.' : '⚠️ 当前环境未启用容器内自升级。');
        }
    } else if (status.phase === 'failed') {
        lines.push(isEn ? `❌ Update failed: ${status.lastError || 'unknown error'}` : `❌ 更新失败：${status.lastError || '未知错误'}`);
        rows.push(new Api.KeyboardButtonRow({ buttons: [btn(isEn ? '🔄 Retry check' : '🔄 重新检查', 'upd_check')] }));
    } else {
        lines.push(isEn ? '✅ Already up to date.' : '✅ 当前已是最新版本。');
        rows.push(new Api.KeyboardButtonRow({ buttons: [btn(isEn ? '🔄 Check again' : '🔄 重新检查', 'upd_check')] }));
    }

    return {
        text: lines.join('\n'),
        buttons: rows.length > 0 ? new Api.ReplyInlineMarkup({ rows }) : undefined,
    };
}

async function handleUpdateCheck(message: Api.Message, locale: TelegramLocale): Promise<void> {
    const pending = await message.reply({ message: t(locale, 'bot.update.checking') });
    const status = await getAppUpdater().checkNow();
    const view = buildAppUpdateBotView(status, locale);
    if (pending && client) {
        await client.editMessage(pending.peerId, { message: pending.id, text: view.text, buttons: view.buttons });
    } else {
        await message.reply({ message: view.text, buttons: view.buttons });
    }
}

async function handleUpdateCallback(update: Api.UpdateBotCallbackQuery, data: string): Promise<void> {
    const userId = update.userId.toJSNumber();
    if (!(await isAuthenticatedAsync(userId))) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const locale = await getTelegramUserLocaleOrDefault(userId);
    const isEn = locale === 'en';
    const updater = getAppUpdater();
    const show = (status: AppUpdateStatus) => {
        const view = buildAppUpdateBotView(status, locale);
        return client!.editMessage(update.peer, { message: Number(update.msgId), text: view.text, buttons: view.buttons });
    };

    if (data === 'upd_check') {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.update.checking') })).catch(() => undefined);
        await show(await updater.checkNow());
        return;
    }
    if (data === 'upd_download') {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: isEn ? 'Downloading update...' : '正在下载更新包...' })).catch(() => undefined);
        try {
            await show(await updater.downloadUpdate());
        } catch {
            await show(await updater.getStatus());
        }
        return;
    }
    if (data === 'upd_restart') {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: isEn ? 'Restarting...' : '正在重启生效...' })).catch(() => undefined);
        try {
            await show(await updater.restartAndApply());
        } catch {
            await show(await updater.getStatus());
        }
        return;
    }
    await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
}

// GramJS Client
let client: TelegramClient | null = null;
const linkFolderChoices = new TelegramLinkFolderChoices<Api.Message>();
const commentVideoChoices = new CommentVideoChoices<{ message: Api.Message; link: TelegramMessageLink }>();
const albumSelectionStore = new TelegramAlbumSelectionStore<{
    message: Api.Message;
    link: TelegramMessageLink;
    destination?: { target: StorageTargetSnapshot; baseFolder: string | null };
}>();
const botSearchSessions = new TelegramBotSearchSessions();

async function promptGlobalChannelSearch(message: Api.Message, senderId: number, locale: TelegramLocale) {
    const scope = `${messageChatKey(message, senderId)}:${senderId}`;
    botSearchSessions.setPendingSearchQuery(scope);
    const isEn = locale === 'en';
    await message.reply({
        message: isEn
            ? '🔎 Send a keyword to search videos across all joined channels (e.g. 4K drone), or send "cancel".'
            : '🔎 请直接发送要搜索的视频关键词（例如：4K 航拍），发送“取消”退出。',
        parseMode: false,
        buttons: new Api.ReplyKeyboardHide({}),
    });
}

async function applyPendingBotSearchQueryInput(message: Api.Message, senderId: number, text: string): Promise<boolean> {
    const scope = `${messageChatKey(message, senderId)}:${senderId}`;
    if (!botSearchSessions.consumePendingSearchQuery(scope)) return false;
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const isEn = locale === 'en';
    if (isCancelInput(text)) {
        await message.reply({
            message: isEn ? 'Search cancelled.' : '已取消搜索。',
            parseMode: false,
            buttons: new Api.ReplyKeyboardHide({}),
        });
        return true;
    }
    await handleGlobalChannelSearch(message, senderId, text, locale);
    return true;
}

async function handleAiAssistantMessage(message: Api.Message, senderId: number, promptText: string, locale: TelegramLocale): Promise<void> {
    const queryText = promptText.trim();
    if (!queryText) {
        await message.reply({ message: locale === 'en' ? '🤖 Please enter what you want to search or download.' : '🤖 请直接输入你想搜索或下载的内容，例如：“帮我搜一下 好奇的心情”。', parseMode: false });
        return;
    }
    const thinking = await message.reply({
        message: locale === 'en' ? '🤖 Thinking...' : '🤖 正在思考并检索...',
        parseMode: false,
    });
    const chatIdStr = messageChatKey(message, senderId);
    const scope = `${chatIdStr}:${senderId}`;
    try {
        const result = await aiConversationAgent.chat(scope, queryText, {
            searchChannelVideos: async (query, limit) => {
                const res = await searchTelegramChannelVideos({ query, limit });
                return {
                    items: res.items,
                    warnings: res.warnings.map(w => `${w.accountLabel}: ${w.message}`),
                };
            },
            downloadSearchItems: async (items, requestedFolder) => {
                const baseFolder = await resolveTelegramStorageFolderPersistent(chatIdStr, null);
                const folderName = requestedFolder ? normalizeFolderPath(requestedFolder) : undefined;
                const folderOverride = folderName ? joinFolderPath(baseFolder, folderName) : (baseFolder || telegramMessageLinkFolderName({ source: '@search', messageId: 1 }));
                const selectedTarget = await consumeOrGetTelegramTargetState(chatIdStr);
                const storageTarget = selectedTarget
                    ? storageManager.getTarget(selectedTarget.provider, selectedTarget.accountId)
                    : storageManager.getActiveTarget();

                const directItems = items.filter(item => item.size > 0);
                const postItems = items.filter(item => item.size <= 0);
                let queuedCount = 0;

                const grouped = new Map<string, { source: string; accountId?: string; ids: number[] }>();
                for (const item of directItems) {
                    const key = `${item.source.toLowerCase()}::${item.accountId}`;
                    const bucket = grouped.get(key) || { source: item.source, accountId: item.accountId, ids: [] };
                    bucket.ids.push(item.messageId);
                    grouped.set(key, bucket);
                }
                for (const group of grouped.values()) {
                    const created = await createChannelSearchDownloadJob({
                        userId: senderId,
                        chatId: Number(chatIdStr) || null,
                        source: group.source,
                        messageIds: group.ids,
                        folderOverride,
                        target: storageTarget,
                        preferredAccountId: group.accountId,
                        locale,
                    });
                    queuedCount += created.totalCount;
                }
                for (const post of postItems) {
                    await downloadMessageLink(
                        message,
                        senderId,
                        { source: post.source, messageId: post.messageId, ...(folderName ? { folderName } : {}) },
                        locale,
                        true,
                        { target: storageTarget, baseFolder },
                    );
                    queuedCount += 1;
                }
                return {
                    queuedCount,
                    folder: folderOverride,
                    details: `已提交 ${queuedCount} 项到 ${folderOverride}`,
                };
            },
            listActiveTasks: async () => {
                const activeJobs = await listTelegramActiveTaskQueues(senderId, 20);
                return activeJobs.length > 0
                    ? activeJobs.map((j: any) => `${j.source} (${j.status}, 完成 ${j.success_count}/${j.total_count})`).join('; ')
                    : '当前没有进行中的后台频道任务';
            },
        });
        const replyText = result.reply.slice(0, 3900);
        if (thinking?.id && client) {
            await client.editMessage(message.peerId, { message: Number(thinking.id), text: replyText, parseMode: false }).catch(async () => {
                await message.reply({ message: replyText, parseMode: false });
            });
        } else {
            await message.reply({ message: replyText, parseMode: false });
        }
    } catch (error) {
        const errText = `❌ AI 助手处理失败：${error instanceof Error ? error.message : String(error)}`;
        if (thinking?.id && client) {
            await client.editMessage(message.peerId, { message: Number(thinking.id), text: errText, parseMode: false }).catch(async () => {
                await message.reply({ message: errText, parseMode: false });
            });
        } else {
            await message.reply({ message: errText, parseMode: false });
        }
    }
}

async function handleGlobalChannelSearch(message: Api.Message, senderId: number, rawQuery: string, locale: TelegramLocale) {
    const query = rawQuery.trim();
    const isEn = locale === 'en';
    if (!query) {
        await promptGlobalChannelSearch(message, senderId, locale);
        return;
    }
    const searchingMsg = await message.reply({
        message: isEn ? `🔎 Searching channel videos for "${query}"...` : `🔎 正在跨频道搜索「${query}」...`,
        parseMode: false,
    });
    try {
        const result = await searchTelegramChannelVideos({ query, limit: 15 });
        const scope = `${messageChatKey(message, senderId)}:${senderId}`;
        const queryFolder = query.replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
        const autoFolder = linkFolderChoices.recentFolder(scope)
            || (queryFolder ? normalizeFolderPath(queryFolder) : telegramMessageLinkFolderName({ source: '@search', messageId: 1 }));
        const session = botSearchSessions.create({
            scope,
            query: result.query,
            folder: autoFolder,
            items: result.items,
            nextCursors: result.nextCursors,
            hasMore: result.hasMore,
            warnings: result.warnings,
        });
        const view = buildBotSearchPageView(session, locale);
        if (searchingMsg?.id && client) {
            session.messageId = Number(searchingMsg.id);
            session.peer = message.peerId;
            await client.editMessage(message.peerId, {
                message: Number(searchingMsg.id),
                text: view.message,
                parseMode: false,
                buttons: view.buttons,
            }).catch(async () => {
                const sent = await message.reply({ message: view.message, parseMode: false, buttons: view.buttons });
                if (sent?.id) { session.messageId = Number(sent.id); session.peer = message.peerId; }
            });
        } else {
            const sent = await message.reply({ message: view.message, parseMode: false, buttons: view.buttons });
            if (sent?.id) { session.messageId = Number(sent.id); session.peer = message.peerId; }
        }
    } catch (error) {
        const errText = isEn
            ? `❌ Search failed: ${error instanceof Error ? error.message : String(error)}`
            : `❌ 频道搜索失败：${error instanceof Error ? error.message : String(error)}`;
        await message.reply({ message: errText, parseMode: false });
    }
}

async function applyPendingBotSearchFolderInput(message: Api.Message, senderId: number, text: string): Promise<boolean> {
    const scope = `${messageChatKey(message, senderId)}:${senderId}`;
    const session = botSearchSessions.consumePendingFolderInput(scope);
    if (!session) return false;
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const isEn = locale === 'en';
    if (isCancelInput(text)) {
        await message.reply({
            message: isEn ? `Kept save folder: ${session.folder}` : `已保持保存目录：${session.folder}`,
            parseMode: false,
        });
        return true;
    }
    try {
        const raw = text.trim();
        if (!raw || raw.startsWith('/') || raw.endsWith('/')) {
            throw new Error(isEn ? 'Folder must be a relative path.' : '目录必须是相对路径且不能以 / 开头或结尾');
        }
        const normalized = normalizeFolderPath(raw);
        session.folder = normalized;
        linkFolderChoices.rememberFolder(scope, normalized);
        if (client && session.peer && session.messageId) {
            const view = buildBotSearchPageView(session, locale);
            await client.editMessage(session.peer, {
                message: session.messageId,
                text: view.message,
                parseMode: false,
                buttons: view.buttons,
            }).catch(() => undefined);
        }
        await message.reply({
            message: isEn ? `📁 Save folder updated to: ${normalized}` : `📁 保存目录已修改为：${normalized}`,
            parseMode: false,
        });
        return true;
    } catch (error) {
        botSearchSessions.setPendingFolderInput(scope, session.token);
        await message.reply({
            message: isEn
                ? `❌ Invalid folder: ${error instanceof Error ? error.message : String(error)}\nSend a folder name again or "cancel".`
                : `❌ 目录无效：${error instanceof Error ? error.message : String(error)}\n请重新发送目录名，或发送“取消”。`,
            parseMode: false,
        });
        return true;
    }
}

async function applyPendingBotSearchFileNameInput(message: Api.Message, senderId: number, text: string): Promise<boolean> {
    const scope = `${messageChatKey(message, senderId)}:${senderId}`;
    const session = botSearchSessions.consumePendingFileNameInput(scope);
    if (!session) return false;
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const isEn = locale === 'en';
    const raw = text.trim();
    if (isCancelInput(raw)) {
        await message.reply({
            message: isEn ? 'Kept current file naming.' : '已保持当前文件命名设置。',
            parseMode: false,
        });
        return true;
    }
    try {
        if (/^(?:默认|原文件名|default|reset)$/i.test(raw)) {
            session.customFileName = undefined;
        } else {
            telegramDownloadFileName(raw, '');
            session.customFileName = raw;
        }
        if (client && session.peer && session.messageId) {
            const view = buildBotSearchPageView(session, locale);
            await client.editMessage(session.peer, {
                message: session.messageId,
                text: view.message,
                parseMode: false,
                buttons: view.buttons,
            }).catch(() => undefined);
        }
        await message.reply({
            message: session.customFileName
                ? (isEn ? `✏️ Custom filename set to: ${session.customFileName}` : `✏️ 文件命名已设置为：${session.customFileName}`)
                : (isEn ? '✏️ Reset to original filenames.' : '✏️ 已恢复为保留原文件名。'),
            parseMode: false,
        });
        return true;
    } catch (error) {
        botSearchSessions.setPendingFileNameInput(scope, session.token);
        await message.reply({
            message: isEn
                ? `❌ Invalid filename: ${error instanceof Error ? error.message : String(error)}\nSend a valid name, "default", or "cancel".`
                : `❌ 文件名无效：${error instanceof Error ? error.message : String(error)}\n请重新发送文件名（不能包含 / 或 \\），或发送“默认”/“取消”。`,
            parseMode: false,
        });
        return true;
    }
}

async function handleGlobalSearchCallback(update: Api.UpdateBotCallbackQuery, data: string) {
    const senderId = update.userId.toJSNumber();
    if (!(await isAuthenticatedAsync(senderId))) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const isEn = locale === 'en';
    const match = /^gsearch_([a-f0-9]{16})_(dl_(\d+)|toggle_(\d+)|all|prev|next|folder|rename|confirm|back)$/.exec(data);
    const scope = `${callbackChatKey(update, senderId)}:${senderId}`;
    const session = match ? botSearchSessions.get(match[1], scope) : null;
    if (!match || !session) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? 'Search session expired. Please run /search again.' : '搜索结果已过期，请重新发送 /search 关键词。',
            alert: true,
        })).catch(() => undefined);
        return;
    }

    session.messageId = Number(update.msgId);
    session.peer = update.peer;
    const action = match[2];
    const refreshMenu = async () => {
        const view = buildBotSearchPageView(session, locale);
        await client!.editMessage(update.peer, {
            message: Number(update.msgId),
            text: view.message,
            parseMode: false,
            buttons: view.buttons,
        }).catch(() => undefined);
    };

    if (action === 'folder') {
        botSearchSessions.setPendingFolderInput(scope, session.token);
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? 'Send the new folder name in chat' : '请直接发送新的保存目录名称',
        })).catch(() => undefined);
        await client!.sendMessage(update.peer, {
            message: isEn
                ? `📁 Current save folder: ${session.folder}\nReply with the new folder name (e.g. Clips/4K), or send "cancel" to keep it.`
                : `📁 当前保存目录：${session.folder}\n请直接发送新的保存目录名（例如：4K素材/航拍），发送“取消”保持不变。`,
            parseMode: false,
        }).catch(() => undefined);
        return;
    }

    if (action === 'rename') {
        botSearchSessions.setPendingFileNameInput(scope, session.token);
        const isBatch = (session.pendingDownload?.itemIds.length || 0) > 1;
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? 'Send the custom filename in chat' : '请直接发送自定义文件名',
        })).catch(() => undefined);
        await client!.sendMessage(update.peer, {
            message: isEn
                ? (isBatch
                    ? `✏️ Send a custom filename prefix (files will be numbered like prefix-01.mp4), send "default" to keep original names, or "cancel".`
                    : `✏️ Send a custom filename (original extension is kept), send "default" to keep original name, or "cancel".`)
                : (isBatch
                    ? `✏️ 请直接发送自定义文件名前缀（自动编号，例如发送「水冰月」将保存为 水冰月-01.mp4），发送“默认”恢复原文件名，发送“取消”保持不变。`
                    : `✏️ 请直接发送自定义文件名（自动保留原扩展名，例如发送「第1集」将保存为 第1集.mp4），发送“默认”恢复原文件名，发送“取消”保持不变。`),
            parseMode: false,
        }).catch(() => undefined);
        return;
    }

    if (action === 'back') {
        session.pendingDownload = undefined;
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshMenu();
        return;
    }

    if (action.startsWith('toggle_') && session.pendingDownload) {
        const idx = Number(match[4]);
        const byId = new Map(session.items.map(item => [item.id, item]));
        const candidates = session.pendingDownload.itemIds
            .map(id => byId.get(id))
            .filter((item): item is TelegramChannelVideoSearchItem => Boolean(item) && !session.queuedIds.has(item!.id));
        const toggled = candidates[idx];
        if (toggled) {
            const current = new Set(session.pendingDownload.selectedIds ?? candidates.map(item => item.id));
            if (current.has(toggled.id)) current.delete(toggled.id);
            else current.add(toggled.id);
            session.pendingDownload.selectedIds = [...current];
        }
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshMenu();
        return;
    }

    if (action === 'prev') {
        session.page = Math.max(0, session.page - 1);
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshMenu();
        return;
    }

    if (action === 'next') {
        const nextPageStart = (session.page + 1) * BOT_SEARCH_PAGE_SIZE;
        if (nextPageStart >= session.items.length && session.hasMore) {
            await client!.invoke(new Api.messages.SetBotCallbackAnswer({
                queryId: update.queryId,
                message: isEn ? 'Loading more...' : '正在加载下一页...',
            })).catch(() => undefined);
            try {
                const more = await searchTelegramChannelVideos({
                    query: session.query,
                    limit: 15,
                    cursors: session.nextCursors,
                });
                const added = botSearchSessions.appendPage(session, more.items, more.nextCursors, more.hasMore, more.warnings);
                if (added > 0 || nextPageStart < session.items.length) {
                    session.page += 1;
                }
            } catch (error) {
                console.warn('Bot search load more failed:', error);
            }
        } else if (nextPageStart < session.items.length) {
            session.page += 1;
            await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        } else {
            await client!.invoke(new Api.messages.SetBotCallbackAnswer({
                queryId: update.queryId,
                message: isEn ? 'No more results' : '已经是最后一页了',
            })).catch(() => undefined);
        }
        await refreshMenu();
        return;
    }

    const pageItems = getBotSearchPageItems(session);
    if (action !== 'confirm') {
        const candidateTargets = action === 'all'
            ? pageItems.filter(item => !session.queuedIds.has(item.id))
            : (() => {
                const idx = Number(match[3]);
                const picked = pageItems[idx];
                return picked && !session.queuedIds.has(picked.id) ? [picked] : [];
            })();

        if (candidateTargets.length === 0) {
            await client!.invoke(new Api.messages.SetBotCallbackAnswer({
                queryId: update.queryId,
                message: isEn ? 'Already queued for download' : '已在下载队列中',
            })).catch(() => undefined);
            return;
        }

        session.pendingDownload = {
            mode: action === 'all' ? 'all' : 'single',
            itemIds: candidateTargets.map(item => item.id),
            selectedIds: candidateTargets.map(item => item.id),
        };
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? 'Confirm folder & filename to start' : '请确认保存目录与文件名后开始下载',
        })).catch(() => undefined);
        await refreshMenu();
        return;
    }

    const byId = new Map(session.items.map(item => [item.id, item]));
    const selectedIdSet = new Set(session.pendingDownload?.selectedIds ?? session.pendingDownload?.itemIds ?? []);
    const targets = (session.pendingDownload?.itemIds || [])
        .filter(id => selectedIdSet.has(id))
        .map(id => byId.get(id))
        .filter((item): item is TelegramChannelVideoSearchItem => Boolean(item) && !session.queuedIds.has(item!.id));
    if (targets.length === 0) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? 'Please select at least one item first' : '请先勾选至少一项再开始下载',
            alert: true,
        })).catch(() => undefined);
        return;
    }
    session.pendingDownload = undefined;
    const customFileName = session.customFileName;
    session.customFileName = undefined;

    await client!.invoke(new Api.messages.SetBotCallbackAnswer({
        queryId: update.queryId,
        message: isEn ? `Queuing ${targets.length} video(s)...` : `正在加入下载队列（${targets.length} 个）...`,
    })).catch(() => undefined);

    const chatIdStr = callbackChatKey(update, senderId);
    const baseFolder = await resolveTelegramStorageFolderPersistent(chatIdStr, null);
    const folderOverride = joinFolderPath(baseFolder, session.folder);
    linkFolderChoices.rememberFolder(scope, session.folder);
    const selectedTarget = await consumeOrGetTelegramTargetState(chatIdStr);
    const storageTarget = selectedTarget
        ? storageManager.getTarget(selectedTarget.provider, selectedTarget.accountId)
        : storageManager.getActiveTarget();

    const syntheticMessage = {
        id: Number(update.msgId),
        chatId: chatIdStr,
        peerId: update.peer,
        senderId: update.userId,
        reply: async (params: any) => client!.sendMessage(update.peer, params),
    } as unknown as Api.Message;

    if (customFileName) {
        let queuedCount = 0;
        const errors: string[] = [];
        for (let idx = 0; idx < targets.length; idx += 1) {
            const item = targets[idx];
            const itemName = targets.length > 1
                ? `${customFileName}-${String(idx + 1).padStart(2, '0')}`
                : customFileName;
            try {
                await downloadMessageLink(
                    syntheticMessage,
                    senderId,
                    { source: item.source, messageId: item.messageId, folderName: session.folder, fileName: itemName },
                    locale,
                    item.size <= 0 && targets.length === 1,
                    { target: storageTarget, baseFolder },
                );
                session.queuedIds.add(item.id);
                queuedCount += 1;
            } catch (error) {
                errors.push(`${item.source}: ${error instanceof Error ? error.message : String(error)}`);
            }
        }
        await refreshMenu();
        if (queuedCount > 0) {
            await client!.sendMessage(update.peer, {
                message: isEn
                    ? `✅ Started ${queuedCount} download(s)\n📁 Folder: ${folderOverride}\n📝 Name: ${customFileName}`
                    : `✅ 已提交 ${queuedCount} 个下载任务\n📁 保存目录：${folderOverride}\n📝 文件命名：${customFileName}`,
                parseMode: false,
            }).catch(() => undefined);
        } else if (errors.length > 0) {
            await client!.sendMessage(update.peer, {
                message: isEn ? `❌ Failed to queue download: ${errors[0]}` : `❌ 加入下载队列失败：${errors[0]}`,
                parseMode: false,
            }).catch(() => undefined);
        }
        return;
    }

    const postCandidates = targets.filter(item => item.size <= 0);
    const directTargets = targets.filter(item => item.size > 0);

    if (postCandidates.length === 1 && directTargets.length === 0) {
        const post = postCandidates[0];
        session.queuedIds.add(post.id);
        await refreshMenu();
        await downloadMessageLink(
            syntheticMessage,
            senderId,
            { source: post.source, messageId: post.messageId, folderName: session.folder },
            locale,
            true,
            { target: storageTarget, baseFolder },
        );
        return;
    }

    const grouped = new Map<string, { source: string; accountId?: string; ids: number[]; itemIds: string[] }>();
    for (const item of directTargets) {
        const key = `${item.source.toLowerCase()}::${item.accountId}`;
        const bucket = grouped.get(key) || { source: item.source, accountId: item.accountId, ids: [], itemIds: [] };
        bucket.ids.push(item.messageId);
        bucket.itemIds.push(item.id);
        grouped.set(key, bucket);
    }

    let queuedCount = 0;
    const errors: string[] = [];
    for (const group of grouped.values()) {
        try {
            const created = await createChannelSearchDownloadJob({
                userId: senderId,
                chatId: Number(chatIdStr) || null,
                source: group.source,
                messageIds: group.ids,
                folderOverride,
                target: storageTarget,
                preferredAccountId: group.accountId,
                locale,
            });
            queuedCount += created.totalCount;
            group.itemIds.forEach(id => session.queuedIds.add(id));
        } catch (error) {
            errors.push(`${group.source}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }
    for (const post of postCandidates) {
        try {
            await downloadAllCommentVideos(
                syntheticMessage,
                senderId,
                { source: post.source, messageId: post.messageId, folderName: session.folder },
                locale,
            );
            session.queuedIds.add(post.id);
        } catch (error) {
            errors.push(`${post.source}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    await refreshMenu();
    if (queuedCount > 0) {
        await client!.sendMessage(update.peer, {
            message: isEn
                ? `✅ Queued ${queuedCount} video(s) into download tasks\n📁 Folder: ${folderOverride}`
                : `✅ 已加入后台下载队列（${queuedCount} 个视频）\n📁 保存目录：${folderOverride}`,
            parseMode: false,
        }).catch(() => undefined);
    } else if (errors.length > 0) {
        await client!.sendMessage(update.peer, {
            message: isEn ? `❌ Failed to queue download: ${errors[0]}` : `❌ 加入下载队列失败：${errors[0]}`,
            parseMode: false,
        }).catch(() => undefined);
    }
}

async function showCommentVideos(message: Api.Message, senderId: number, link: TelegramMessageLink, locale: TelegramLocale, offsetId = 0): Promise<boolean> {
    await assertTelegramSourceAllowed(link.source, [], locale);
    const folderName = telegramMessageLinkFolderName(link);
    if (link.fileName !== undefined) telegramDownloadFileName(link.fileName, '');
    const selected = await selectTelegramDownloadAccount(link.source, { waitForCapacity: true });
    if (!selected) throw new Error(t(locale, 'channels.errors.downloaderNotReady'));
    try {
        const page = await scanCommentVideos(selected.client, link.source, link.messageId, offsetId);
        if (!page) return false;
        const token = commentVideoChoices.create(commentMessageScope(message, senderId), { message, link: { ...link, folderName } }, page);
        await message.reply(commentVideoMenu(page, token, locale));
        return true;
    } catch (error) {
        await stopTelegramAccountForError(selected.accountId, error).catch(() => undefined);
        throw error;
    } finally { selected.release(); }
}

async function handleCommentVideoChoice(update: Api.UpdateBotCallbackQuery, data: string) {
    const senderId = update.userId.toJSNumber();
    if (!(await isAuthenticatedAsync(senderId))) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const match = /^cv_([a-f0-9]{32})_(next|post|cancel|all|[1-9]\d*)$/.exec(data);
    const choice = match ? commentVideoChoices.consume(match[1], commentCallbackScope(update), match[2]) : null;
    await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, ...(choice ? {} : { message: t(locale, 'bot.comments.expired'), alert: true }) }));
    if (!choice || !match) return;
    const action = match[2];
    await client!.editMessage(update.peer, { message: Number(update.msgId), text: t(locale, action === 'cancel' ? 'bot.comments.cancelled' : action === 'all' ? 'bot.comments.scanningAll' : action === 'next' ? 'bot.comments.loading' : 'bot.comments.selected'), parseMode: false, buttons: new Api.ReplyInlineMarkup({ rows: [] }) }).catch(error => console.warn('Comment menu edit failed:', error));
    if (action === 'cancel') return;
    const { message, link } = choice.context;
    if (action === 'all') {
        await downloadAllCommentVideos(message, senderId, link, locale);
        return;
    }
    if (action === 'next') {
        try {
            if (!(await showCommentVideos(message, senderId, link, locale, choice.page.nextOffset))) await message.reply({ message: t(locale, 'bot.comments.empty') });
        } catch (error) {
            await message.reply({ message: t(locale, 'bot.link.failed', { error: error instanceof Error ? error.message : String(error) }), parseMode: false });
        }
        return;
    }
    await downloadMessageLink(
        message,
        senderId,
        action === 'post' ? link : { ...link, commentId: Number(action) },
        locale,
        false,
        undefined,
        action === 'post' ? 'always' : 'none',
    );
}

async function downloadAllCommentVideos(message: Api.Message, senderId: number, link: TelegramMessageLink, locale: TelegramLocale) {
    try {
        await assertTelegramSourceAllowed(link.source, [], locale);
        const selected = await selectTelegramDownloadAccount(link.source, { waitForCapacity: true });
        if (!selected) throw new Error(t(locale, 'channels.errors.downloaderNotReady'));
        let videos;
        try {
            videos = await collectAllCommentVideos(offset => scanCommentVideos(selected.client, link.source, link.messageId, offset));
        } catch (error) {
            await stopTelegramAccountForError(selected.accountId, error).catch(() => undefined);
            throw error;
        } finally { selected.release(); }
        if (!videos.length) {
            await message.reply({ message: t(locale, 'bot.comments.noVideos') });
            return;
        }
        const chatId = message.chatId!.toString();
        const baseFolder = await resolveTelegramStorageFolderPersistent(chatId, null);
        const selectedTarget = await consumeOrGetTelegramTargetState(chatId);
        const target = selectedTarget ? storageManager.getTarget(selectedTarget.provider, selectedTarget.accountId) : storageManager.getActiveTarget();
        await message.reply({ message: t(locale, 'bot.comments.allStarted', { count: videos.length }), parseMode: false });
        let successful = 0, failed = 0, skipped = 0;
        for (const video of videos) {
            const result = await downloadMessageLink(message, senderId, commentDownloadLink(link, video.id, videos.length > 1), locale, false, { target, baseFolder }, 'none');
            successful += result?.successful || 0;
            failed += result?.failed || 0;
            if (!result?.successful && !result?.failed) skipped++;
        }
        await message.reply({ message: t(locale, 'bot.comments.allDone', { successful, failed, skipped }), parseMode: false });
    } catch (error) {
        await message.reply({ message: t(locale, 'bot.link.failed', { error: error instanceof Error ? error.message : String(error) }), parseMode: false });
    }
}

async function recoverResumableOrdinaryTasks(activeClient: TelegramClient): Promise<void> {
    const tasks = await claimResumableOrdinaryTransferTasks(10);
    if (tasks.length === 0) return;
    console.log(`♻️ 发现 ${tasks.length} 个重启中断的可恢复普通下载任务，开始自动续传...`);
    for (const task of tasks) {
        const resumeInfo = task.payload?.resumeInfo as OrdinaryTaskResumeInfo | undefined;
        if (!resumeInfo || typeof resumeInfo !== 'object') continue;
        const ownerUserId = task.ownerUserId ?? (task.chatId && /^\d+$/.test(task.chatId) ? Number(task.chatId) : 0);
        const targetChat = task.chatId || (ownerUserId > 0 ? String(ownerUserId) : '');
        if (!targetChat) continue;
        try {
            if (resumeInfo.kind === 'message_link') {
                const locale = ownerUserId > 0 ? await getTelegramUserLocaleOrDefault(ownerUserId) : DEFAULT_LOCALE;
                const syntheticMessage = {
                    id: 0,
                    chatId: targetChat,
                    senderId: ownerUserId > 0 ? { toJSNumber: () => ownerUserId } : undefined,
                    reply: async (params: any) => activeClient.sendMessage(targetChat as any, params),
                } as unknown as Api.Message;
                const target = task.targetProvider
                    ? storageManager.getTarget(task.targetProvider, task.targetAccountId ?? null)
                    : storageManager.getActiveTarget();
                await downloadMessageLink(
                    syntheticMessage,
                    ownerUserId,
                    {
                        source: resumeInfo.source,
                        messageId: resumeInfo.messageId,
                        ...(resumeInfo.commentId !== undefined ? { commentId: resumeInfo.commentId } : {}),
                        ...(resumeInfo.folderName !== undefined ? { folderName: resumeInfo.folderName } : {}),
                        ...(resumeInfo.fileName !== undefined ? { fileName: resumeInfo.fileName } : {}),
                    },
                    locale,
                    false,
                    { target, baseFolder: resumeInfo.baseFolder ?? task.targetFolder ?? null },
                    undefined,
                    false,
                );
            } else if (resumeInfo.kind === 'bot_messages' && Array.isArray(resumeInfo.messageIds) && resumeInfo.messageIds.length > 0) {
                const fetched = await activeClient.getMessages(resumeInfo.chatId as any, { ids: resumeInfo.messageIds });
                for (const msg of fetched) {
                    if (msg instanceof Api.Message) {
                        void handleFileUpload(activeClient, { message: msg } as NewMessageEvent).catch(err => console.error(`♻️ 恢复普通消息下载失败 (${msg.id}):`, err));
                    }
                }
            }
        } catch (error) {
            console.error(`♻️ 自动恢复下载任务失败 (${task.id}):`, error);
        }
    }
}

async function showAlbumSelection(
    message: Api.Message,
    senderId: number,
    link: TelegramMessageLink,
    locale: TelegramLocale,
    mediaGroupMode: TelegramMediaGroupExpandMode,
    destination?: { target: StorageTargetSnapshot; baseFolder: string | null },
): Promise<boolean> {
    if (mediaGroupMode === 'none') return false;
    await assertTelegramSourceAllowed(link.source, [], locale);
    const folderLabel = telegramMessageLinkFolderName(link);
    if (link.fileName !== undefined) telegramDownloadFileName(link.fileName, '');
    const selected = await selectTelegramDownloadAccount(link.source, { waitForCapacity: true });
    if (!selected) throw new Error(t(locale, 'channels.errors.downloaderNotReady'));
    try {
        const scanned = await scanAlbumItemsForLink(selected.client, link.source, link.messageId, link.commentId, mediaGroupMode);
        if (!scanned) return false;
        const session = albumSelectionStore.create({
            scope: commentMessageScope(message, senderId),
            resolvedSource: scanned.resolvedSource,
            folderLabel,
            caption: scanned.caption,
            items: scanned.items,
            context: { message, link: { ...link, folderName: folderLabel }, destination },
        });
        await message.reply(buildAlbumSelectionView(session, locale));
        return true;
    } catch (error) {
        await stopTelegramAccountForError(selected.accountId, error).catch(() => undefined);
        throw error;
    } finally {
        selected.release();
    }
}

async function handleAlbumSelectionChoice(update: Api.UpdateBotCallbackQuery, data: string) {
    const senderId = update.userId.toJSNumber();
    if (!(await isAuthenticatedAsync(senderId))) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const isEn = locale === 'en';
    const match = /^ag_([a-f0-9]{16})_(all|pick|back|videos|selall|clear|confirm|cancel|t_(\d+))$/.exec(data);
    const scope = commentCallbackScope(update);
    const session = match ? albumSelectionStore.get(match[1], scope) : null;
    if (!match || !session) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? 'Selection expired. Please send the link again.' : '选择已过期或已失效，请重新发送链接。',
            alert: true,
        })).catch(() => undefined);
        return;
    }

    const action = match[2];
    const refreshCard = async () => {
        const view = buildAlbumSelectionView(session, locale);
        await client!.editMessage(update.peer, {
            message: Number(update.msgId),
            text: view.message,
            parseMode: false,
            buttons: view.buttons,
        }).catch(() => undefined);
    };

    if (action === 'cancel') {
        albumSelectionStore.consume(session.token, scope);
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await client!.editMessage(update.peer, {
            message: Number(update.msgId),
            text: isEn ? 'Cancelled. No download started.' : '已取消本次选择，未开始下载。',
            parseMode: false,
            buttons: new Api.ReplyInlineMarkup({ rows: [] }),
        }).catch(() => undefined);
        return;
    }

    if (action === 'pick') {
        session.mode = 'select';
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshCard();
        return;
    }

    if (action === 'back') {
        session.mode = 'choice';
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshCard();
        return;
    }

    if (action.startsWith('t_')) {
        const idx = Number(match[3]);
        const target = session.items[idx];
        if (target) {
            if (session.selectedIds.has(target.id)) session.selectedIds.delete(target.id);
            else session.selectedIds.add(target.id);
        }
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshCard();
        return;
    }

    if (action === 'videos') {
        session.selectedIds.clear();
        for (const item of session.items) {
            if (item.kind === 'video') session.selectedIds.add(item.id);
        }
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? `Selected ${session.selectedIds.size} video(s)` : `已勾选 ${session.selectedIds.size} 个视频`,
        })).catch(() => undefined);
        await refreshCard();
        return;
    }

    if (action === 'selall') {
        for (const item of session.items) session.selectedIds.add(item.id);
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshCard();
        return;
    }

    if (action === 'clear') {
        session.selectedIds.clear();
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId })).catch(() => undefined);
        await refreshCard();
        return;
    }

    const chosenIds = action === 'all'
        ? session.items.map(item => item.id)
        : session.items.filter(item => session.selectedIds.has(item.id)).map(item => item.id);

    if (chosenIds.length === 0) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: isEn ? 'Please select at least one file first.' : '请先勾选至少一个文件',
            alert: true,
        })).catch(() => undefined);
        return;
    }

    albumSelectionStore.consume(session.token, scope);
    await client!.invoke(new Api.messages.SetBotCallbackAnswer({
        queryId: update.queryId,
        message: isEn ? `Starting download (${chosenIds.length} files)...` : `开始下载（${chosenIds.length} 个文件）...`,
    })).catch(() => undefined);
    await client!.editMessage(update.peer, {
        message: Number(update.msgId),
        text: isEn
            ? `✅ Submitting download for ${chosenIds.length} file(s)...\n📁 Save folder: ${session.folderLabel}`
            : `✅ 已提交下载任务（共 ${chosenIds.length} 个文件）\n📁 保存目录：${session.folderLabel}`,
        parseMode: false,
        buttons: new Api.ReplyInlineMarkup({ rows: [] }),
    }).catch(() => undefined);

    const { message, link, destination } = session.context;
    try {
        const chatId = message.chatId!;
        const baseFolder = destination ? destination.baseFolder : await resolveTelegramStorageFolderPersistent(chatId.toString(), null);
        const folder = joinFolderPath(baseFolder, session.folderLabel);
        const target = destination
            ? destination.target
            : (() => undefined)();
        const resolvedTarget = target ?? await (async () => {
            const selectedTarget = await consumeOrGetTelegramTargetState(chatId.toString());
            return selectedTarget ? storageManager.getTarget(selectedTarget.provider, selectedTarget.accountId) : storageManager.getActiveTarget();
        })();
        const result = await downloadTelegramChannelRange(
            client!,
            message,
            session.resolvedSource,
            chosenIds[0],
            chosenIds.length,
            'older',
            chosenIds,
            folder,
            undefined,
            undefined,
            undefined,
            undefined,
            undefined,
            senderId,
            resolvedTarget,
            undefined,
            link.fileName,
            undefined,
            'none',
        );
        if (!result.successful && !result.failed) {
            await message.reply({ message: t(locale, 'bot.link.empty') });
        }
    } catch (error) {
        await message.reply({ message: t(locale, 'bot.link.failed', { error: error instanceof Error ? error.message : String(error) }), parseMode: false });
    }
}

async function downloadMessageLink(
    message: Api.Message,
    senderId: number,
    link: TelegramMessageLink,
    locale: TelegramLocale,
    inspectDiscussion = true,
    destination?: { target: StorageTargetSnapshot; baseFolder: string | null },
    mediaGroupMode?: TelegramMediaGroupExpandMode,
    inspectAlbum = true,
) {
    try {
        if (inspectDiscussion && link.commentId === undefined && await showCommentVideos(message, senderId, link, locale)) return;
        const resolvedMediaGroupMode: TelegramMediaGroupExpandMode = mediaGroupMode
            ?? (isTelegramSingleMediaLink(message.message || '') ? 'photo_only' : 'always');
        if (inspectAlbum && resolvedMediaGroupMode !== 'none' && await showAlbumSelection(message, senderId, link, locale, resolvedMediaGroupMode, destination)) return;
        const chatId = message.chatId!;
        const result = await runTelegramMessageLinkDownload(link, {
            scopeKey: `${chatId}:${senderId}`,
            targetKey: target => JSON.stringify([target.providerKey, target.accountId]),
            assertSourceAllowed: source => assertTelegramSourceAllowed(source, [], locale),
            getBaseFolder: () => destination ? Promise.resolve(destination.baseFolder) : resolveTelegramStorageFolderPersistent(chatId.toString(), null),
            getTarget: async () => {
                if (destination) return destination.target;
                const selected = await consumeOrGetTelegramTargetState(chatId.toString());
                return selected ? storageManager.getTarget(selected.provider, selected.accountId) : storageManager.getActiveTarget();
            },
            download: (source, ids, target, folder, fileName, commentId) => downloadTelegramChannelRange(
                client!, message, source, ids[0], 1, 'older', ids,
                folder, undefined, undefined, undefined, undefined, undefined, senderId, target, undefined, fileName, commentId, resolvedMediaGroupMode,
            ),
        });
        if (!result.successful && !result.failed) await message.reply({ message: t(locale, 'bot.link.empty') });
        return result;
    } catch (error) {
        await message.reply({ message: t(locale, 'bot.link.failed', { error: error instanceof Error ? error.message : String(error) }), parseMode: false });
        return { successful: 0, failed: 1 };
    }
}

async function editLinkFolderChoiceMessage(peer: Api.TypePeer, msgId: number, text: string, allowCooldownRetry = true): Promise<void> {
    const activeClient = client;
    if (!activeClient) return;
    try {
        await activeClient.editMessage(peer, { message: msgId, text, parseMode: false });
    } catch (error: any) {
        if (error?.errorMessage === 'MESSAGE_NOT_MODIFIED' || error?.message?.includes?.('MESSAGE_NOT_MODIFIED')) return;
        const reason = telegramAccountStopReason(error);
        if (allowCooldownRetry && reason?.kind === 'cooldown') {
            const delayMs = Math.min(Math.max(reason.seconds, 1), 60) * 1000 + 250;
            const timer = setTimeout(() => {
                if (client !== activeClient) return;
                void editLinkFolderChoiceMessage(peer, msgId, text, false).catch(() => undefined);
            }, delayMs);
            timer.unref?.();
        }
        throw error;
    }
}

async function handleLinkFolderChoice(update: Api.UpdateBotCallbackQuery, data: string) {
    const senderId = update.userId.toJSNumber();
    if (!(await isAuthenticatedAsync(senderId))) {
        await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const match = /^linkfolder_([a-f0-9]{32})_(yes|no)$/.exec(data);
    await runTelegramLinkFolderChoice(linkFolderChoices, match?.[1] || '', `${callbackChatKey(update, senderId)}:${senderId}`, match?.[2] === 'yes', {
        answer: (accepted, folder) => client!.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            ...(accepted
                ? (folder ? { message: t(locale, 'bot.link.folderSelected', { folder }) } : {})
                : { message: t(locale, 'bot.link.folderExpired'), alert: true }),
        })),
        update: folder => editLinkFolderChoiceMessage(update.peer, Number(update.msgId), t(locale, 'bot.link.folderSelected', { folder })),
        download: (message, link) => downloadMessageLink(message, senderId, link, locale),
        feedbackError: error => console.warn('Telegram folder choice feedback failed:', error),
    });
}
let digestTimer: NodeJS.Timeout | null = null;
let botLifecycle: Promise<void> = Promise.resolve();
let botGeneration = 0;

type TelegramWizardKind = 'tg_sub_manage' | 'tg_download' | 'tg_date' | 'tg_tag';
type TelegramWizardStep = 'mode' | 'source' | 'path' | 'start_date' | 'end_date' | 'tag' | 'confirm';

interface TelegramWizardState {
    kind: TelegramWizardKind;
    step: TelegramWizardStep;
    source?: string;
    startDate?: string;
    tag?: string;
    endDate?: string;
    dayCount?: number;
    requiresLargeRangeConfirmation?: boolean;
    target?: StorageTargetSnapshot;
    targetProvider?: string;
    targetAccountId?: string | null;
    targetAccountName?: string;
    customFolder?: string;
    subscriptionId?: string;
    subscriptionTitle?: string;
    subscriptionSource?: string;
}

function buildTelegramDownloadModeKeyboard(locale: TelegramLocale = DEFAULT_LOCALE): Api.ReplyInlineMarkup {
    return new Api.ReplyInlineMarkup({
        rows: [
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.dateMode'), data: Buffer.from('tgd_mode_date') }),
                    new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.tagMode'), data: Buffer.from('tgd_mode_tag') }),
                ],
            }),
            new Api.KeyboardButtonRow({
                buttons: [new Api.KeyboardButtonCallback({ text: t(locale, 'common.cancel'), data: Buffer.from('tgd_cancel') })],
            }),
        ],
    });
}

const TELEGRAM_INTERACTION_TTL_MS = Math.max(60_000, parseInt(process.env.TELEGRAM_INTERACTION_TTL_MS || '900000', 10) || 900_000);
const TELEGRAM_INTERACTION_MAX_ENTRIES = Math.max(10, parseInt(process.env.TELEGRAM_INTERACTION_MAX_ENTRIES || '1000', 10) || 1_000);
const telegramWizardStates = new TelegramInteractionStore<TelegramWizardState>({
    ttlMs: TELEGRAM_INTERACTION_TTL_MS,
    maxEntries: TELEGRAM_INTERACTION_MAX_ENTRIES,
});


function putTelegramWizardState(
    userId: number,
    chatKey: string,
    state: TelegramWizardState,
    originMessageId?: number,
): void {
    telegramWizardStates.set({
        userId,
        chatKey,
        kind: state.kind,
        step: state.step,
        originMessageId,
        value: state,
    });
}
function refreshTelegramWizardState(
    userId: number,
    chatKey: string,
    state: TelegramWizardState,
    originMessageId?: number,
): void {
    telegramWizardStates.update(userId, chatKey, {
        kind: state.kind,
        step: state.step,
        value: state,
        originMessageId,
    });
}

const pendingSubscriptionCancels = new Map<string, {
    userId: number;
    peerKey: string;
    messageId: number;
    subscriptionId: string;
    page: number;
    expiresAt: number;
}>();
const TELEGRAM_SUBSCRIPTION_CONFIRM_TTL_MS = 2 * 60 * 1000;

interface RateBucket {
    windowStartedAt: number;
    count: number;
}

const telegramRateBuckets = new Map<string, RateBucket>();
const TELEGRAM_MESSAGE_RATE_WINDOW_MS = Math.max(10_000, parseInt(process.env.TELEGRAM_RATE_WINDOW_MS || '60000', 10) || 60_000);
const TELEGRAM_MESSAGE_RATE_MAX = Math.max(5, parseInt(process.env.TELEGRAM_RATE_MAX || '30', 10) || 30);
const TELEGRAM_HEAVY_RATE_WINDOW_MS = Math.max(60_000, parseInt(process.env.TELEGRAM_HEAVY_RATE_WINDOW_MS || '600000', 10) || 600_000);
const TELEGRAM_HEAVY_RATE_MAX = Math.max(1, parseInt(process.env.TELEGRAM_HEAVY_RATE_MAX || '5', 10) || 5);
const TELEGRAM_HEAVY_COMMANDS = new Set(['/cleanup_settings']);

interface PinFailureState {
    windowStartedAt: number;
    failed: number;
    lockedUntil?: number;
}

const pinFailureState = new Map<number, PinFailureState>();
const TELEGRAM_PIN_FAIL_WINDOW_MS = Math.max(60_000, parseInt(process.env.TELEGRAM_PIN_FAIL_WINDOW_MS || '900000', 10) || 900_000);
const TELEGRAM_PIN_FAIL_MAX = Math.max(3, parseInt(process.env.TELEGRAM_PIN_FAIL_MAX || '5', 10) || 5);
const TELEGRAM_PIN_LOCK_MS = Math.max(60_000, parseInt(process.env.TELEGRAM_PIN_LOCK_MS || '900000', 10) || 900_000);
const TELEGRAM_PIN_REQUIRED_LENGTH = 4;

function getPinLockSeconds(userId: number): number {
    const state = pinFailureState.get(userId);
    if (!state?.lockedUntil) return 0;
    const remaining = state.lockedUntil - Date.now();
    if (remaining <= 0) {
        pinFailureState.delete(userId);
        return 0;
    }
    return Math.ceil(remaining / 1000);
}

function recordPinFailure(userId: number): { locked: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const current = pinFailureState.get(userId);
    const state: PinFailureState = !current || now - current.windowStartedAt >= TELEGRAM_PIN_FAIL_WINDOW_MS
        ? { windowStartedAt: now, failed: 0 }
        : current;
    state.failed += 1;
    if (state.failed >= TELEGRAM_PIN_FAIL_MAX) {
        state.lockedUntil = now + TELEGRAM_PIN_LOCK_MS;
    }
    pinFailureState.set(userId, state);
    return { locked: Boolean(state.lockedUntil && state.lockedUntil > now), retryAfterSeconds: state.lockedUntil ? Math.ceil((state.lockedUntil - now) / 1000) : 0 };
}

function clearPinFailures(userId: number): void {
    pinFailureState.delete(userId);
}


function consumeTelegramRateLimit(userId: number, text: string): { limited: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    const normalized = text.trim().split(/\s+/, 1)[0].replace(/@\w+$/, '').toLowerCase();
    // Download admission has no application-imposed cooldown. Server FloodWait
    // remains enforced by the account request gate while executing the task.
    if (parseTelegramMessageLink(text) || ['/tg_link', '/tg_download', '/tg_date', '/tg_tag'].includes(normalized)) {
        return { limited: false, retryAfterSeconds: 0 };
    }
    const checks = [
        { key: `${userId}:all`, windowMs: TELEGRAM_MESSAGE_RATE_WINDOW_MS, max: TELEGRAM_MESSAGE_RATE_MAX },
    ];

    if (TELEGRAM_HEAVY_COMMANDS.has(normalized)) {
        checks.push({ key: `${userId}:heavy:${normalized}`, windowMs: TELEGRAM_HEAVY_RATE_WINDOW_MS, max: TELEGRAM_HEAVY_RATE_MAX });
    }

    let longestRetryAfter = 0;
    for (const check of checks) {
        const bucket = telegramRateBuckets.get(check.key);
        if (!bucket || now - bucket.windowStartedAt >= check.windowMs) {
            telegramRateBuckets.set(check.key, { windowStartedAt: now, count: 1 });
            continue;
        }
        if (bucket.count >= check.max) {
            longestRetryAfter = Math.max(longestRetryAfter, Math.ceil((check.windowMs - (now - bucket.windowStartedAt)) / 1000));
            continue;
        }
        bucket.count += 1;
    }

    // Opportunistic cleanup to avoid unbounded growth in long-running bots.
    for (const [key, bucket] of telegramRateBuckets) {
        if (now - bucket.windowStartedAt > Math.max(TELEGRAM_MESSAGE_RATE_WINDOW_MS, TELEGRAM_HEAVY_RATE_WINDOW_MS) * 2) {
            telegramRateBuckets.delete(key);
        }
    }

    return { limited: longestRetryAfter > 0, retryAfterSeconds: longestRetryAfter };
}

function isCancelInput(text: string): boolean {
    return /^(取消|cancel|退出|stop|отмена)$/i.test(text.trim());
}

function buildTelegramWizardPrompt(state: TelegramWizardState, locale: TelegramLocale = DEFAULT_LOCALE): string {
    const title = state.kind === 'tg_sub_manage'
        ? t(locale, 'bot.wizard.title.subscription')
        : state.kind === 'tg_tag'
            ? t(locale, 'bot.wizard.title.tag')
            : state.kind === 'tg_date'
                ? t(locale, 'bot.wizard.title.date')
                : t(locale, 'bot.wizard.title.download');

    if (state.step === 'mode') {
        return t(locale, 'bot.wizard.mode', { title });
    }

    if (state.step === 'source') {
        return t(locale, 'bot.wizard.source', { title });
    }

    if (state.step === 'path') {
        const scope = state.kind === 'tg_sub_manage'
            ? t(locale, state.subscriptionId ? 'bot.wizard.scope.subscription' : 'bot.wizard.scope.newSubscription')
            : t(locale, 'bot.wizard.scope.download');
        return t(locale, 'bot.wizard.path', { title, source: state.subscriptionSource || state.source, scope });
    }

    if (state.step === 'confirm') {
        const range = state.kind === 'tg_tag'
            ? t(locale, 'bot.wizard.confirmTagRange', { tag: state.tag })
            : t(locale, 'bot.wizard.confirmDateRange', { startDate: state.startDate, endDate: state.endDate });
        const dateRangeLines = state.kind === 'tg_date'
            ? [
                t(locale, 'bot.wizard.confirmDays', { days: state.dayCount || 0 }),
                state.requiresLargeRangeConfirmation ? t(locale, 'bot.wizard.confirmLargeRange') : null,
            ]
            : [];
        return [title, '', t(locale, 'bot.wizard.confirmTitle'), t(locale, 'bot.wizard.confirmSource', { source: state.source }), `🔎 ${range}`,
            ...dateRangeLines,
            t(locale, 'bot.wizard.confirmFolder', { folder: state.customFolder || t(locale, 'bot.wizard.folder.defaultValue') }),
            t(locale, 'bot.wizard.confirmStorage', { provider: state.targetProvider || t(locale, 'bot.wizard.storage.current'), account: state.targetAccountName || state.targetAccountId || t(locale, 'bot.wizard.storage.currentAccount') }),
            '', t(locale, 'bot.wizard.confirmNote'),
            t(locale, 'bot.wizard.confirmInput')].join('\n');
    }

    if (state.step === 'tag') {
        return t(locale, 'bot.wizard.tag', { title, source: state.subscriptionSource || state.source });
    }

    if (state.step === 'start_date') {
        return t(locale, 'bot.wizard.startDate', { title, source: state.subscriptionSource || state.source });
    }

    return t(locale, 'bot.wizard.endDate', { title, source: state.source, startDate: state.startDate });
}

function isDateOnly(text: string): boolean {
    try {
        parseDateOnlyStrict(text.trim());
        return true;
    } catch {
        return false;
    }
}


interface TelegramDownloadScanSummary {
    source: string;
    mode: 'date' | 'tag';
    channelMessagesScanned: number;
    channelMediaFound: number;
    totalMediaFound: number;
}

export function buildLegacyJobProgressPresentation(summary: TelegramJobProgressSummary, locale: TelegramLocale = DEFAULT_LOCALE): string {
    const totalDone = summary.completed + summary.failed + summary.skipped;
    const cooldownIsFloodWait = summary.status === 'cooling' && /floodwait/i.test((summary as TelegramJobProgressSummary & { error?: string }).error || '');
    const title = summary.status === 'paused'
        ? t(locale, 'bot.legacy.pausedTitle')
        : summary.status === 'cooling'
            ? (cooldownIsFloodWait ? t(locale, 'bot.legacy.floodWaitTitle') : t(locale, 'bot.legacy.storageCooldownTitle'))
            : summary.status === 'cancelled'
                ? t(locale, 'bot.legacy.cancelledTitle')
                : totalDone >= summary.totalMediaFound && summary.scanStatus === 'done'
                    ? t(locale, 'bot.legacy.completedTitle')
                    : t(locale, 'bot.legacy.runningTitle');
    const controls = summary.status === 'paused'
        ? t(locale, 'bot.legacy.controlsPaused')
        : summary.status === 'cooling' || summary.status === 'cancelled'
            ? ''
            : t(locale, 'bot.legacy.controlsActive');
    return [
        title,
        t(locale, 'bot.legacy.job', { jobId: summary.jobId.slice(0, 12) }),
        t(locale, 'bot.legacy.source', { source: summary.source || t(locale, 'status.state.unknown') }),
        ``,
        t(locale, 'bot.legacy.scan', { status: summary.scanStatus || 'pending' }),
        t(locale, 'bot.legacy.channelScan', { scanned: summary.channelMessagesScanned || 0, found: summary.channelMediaFound || 0 }),
        ``,
        t(locale, 'bot.legacy.download', { status: summary.downloadStatus }),
        t(locale, 'bot.legacy.counts', { completed: summary.completed || 0, pending: summary.pending || 0, downloading: summary.downloading || 0, failed: summary.failed || 0, skipped: summary.skipped || 0 }),
        summary.cooldownUntil ? t(locale, cooldownIsFloodWait ? 'bot.legacy.floodWait' : 'bot.legacy.storageCooldown', { until: summary.cooldownUntil }) : '',
        controls,
    ].filter(Boolean).join('\n');
}

async function updateJobProgressMessage(statusMessage: Api.Message, summary: TelegramJobProgressSummary, locale: TelegramLocale = DEFAULT_LOCALE): Promise<void> {
    await statusMessage.edit({ text: buildLegacyJobProgressPresentation(summary, locale) }).catch(() => undefined);
}

async function updateScanStatusMessage(statusMessage: Api.Message, summary: TelegramDownloadScanSummary, locale: TelegramLocale = DEFAULT_LOCALE): Promise<void> {
    const lines = [
        t(locale, 'bot.legacy.scanComplete'),
        t(locale, 'bot.legacy.source', { source: summary.source }),
        ``,
        t(locale, 'bot.legacy.channelScanned', { scanned: summary.channelMessagesScanned, found: summary.channelMediaFound }),
        t(locale, 'bot.legacy.pending', { count: summary.totalMediaFound }),
        ``,
        t(locale, 'bot.legacy.queueing'),
    ];
    await statusMessage.edit({ text: lines.join('\n') }).catch(() => undefined);
}

async function replyWithJobResult(statusMessage: Api.Message, fallbackMessage: Api.Message, promise: Promise<any>, kind: 'date' | 'tag', locale: TelegramLocale = DEFAULT_LOCALE): Promise<void> {
    promise
        .then(result => {
            const cancelled = Boolean(result.cancelled);
            const emptyResult = !cancelled && Number(result.found || 0) === 0 && Number(result.skipped || 0) === 0 && Number(result.failed || 0) === 0;
            const text = emptyResult
                ? t(locale, 'bot.legacy.emptyResult')
                : cancelled
                ? t(locale, 'bot.legacy.cancelledResult', { mode: t(locale, kind === 'tag' ? 'bot.wizard.modeTag' : 'bot.wizard.modeDate'), jobId: String(result.jobId).slice(0, 12), successful: result.successful || 0, skipped: result.skipped || 0 })
                : kind === 'tag'
                    ? t(locale, 'bot.legacy.tagResult', { tag: result.tag, jobId: String(result.jobId).slice(0, 12), found: result.found, skipped: result.skipped, failed: result.failed })
                    : t(locale, 'bot.legacy.dateResult', { jobId: String(result.jobId).slice(0, 12), found: result.found, skipped: result.skipped, failed: result.failed });
            statusMessage.edit({ text }).catch(() => fallbackMessage.reply({ message: text }).catch(() => undefined));
        })
        .catch(error => {
            const text = t(locale, 'bot.legacy.failed', { mode: kind === 'tag' ? t(locale, 'bot.wizard.modeTag') : t(locale, 'bot.wizard.modeDate'), error: error instanceof Error ? error.message : String(error) });
            statusMessage.edit({ text }).catch(() => fallbackMessage.reply({ message: text }).catch(() => undefined));
        });
}

async function startTelegramWizard(message: Api.Message, senderId: number, kind: TelegramWizardKind): Promise<void> {
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const state: TelegramWizardState = { kind, step: kind === 'tg_download' ? 'mode' : 'source' };
    const chatKey = messageChatKey(message, senderId);
    let originMessageId: number | undefined;
    if (kind === 'tg_sub_manage') {
        const rows = await listManageableTelegramSubscriptions(senderId);
        const locale = await getTelegramUserLocaleOrDefault(senderId);
        const reply = await message.reply({ message: buildSubscriptionManagePanel(rows, 0, locale), buttons: buildSubscriptionActionKeyboard(rows, 0, locale) });
        originMessageId = (reply as Api.Message).id;
        putTelegramWizardState(senderId, chatKey, state, originMessageId);
        return;
    }
    const reply = await message.reply({
        message: buildTelegramWizardPrompt(state, locale),
        buttons: kind === 'tg_download' ? buildTelegramDownloadModeKeyboard(locale) : undefined,
    });
    originMessageId = (reply as Api.Message).id;
    putTelegramWizardState(senderId, chatKey, state, originMessageId);
}

async function handleTelegramWizardMessage(message: Api.Message, senderId: number, text: string): Promise<boolean> {
    const locale = await getTelegramUserLocaleOrDefault(senderId);
    const chatKey = messageChatKey(message, senderId);
    const lookup = telegramWizardStates.lookup(senderId, chatKey);
    if (lookup.status === 'expired') {
        await message.reply({ message: t(locale, 'bot.wizard.expired') });
        return true;
    }
    if (lookup.status === 'missing') return false;
    const state = lookup.record.value;

    const input = text.trim();
    if (!input) return true;
    refreshTelegramWizardState(senderId, chatKey, state, lookup.record.originMessageId);
    if (isCancelInput(input)) {
        telegramWizardStates.delete(senderId, chatKey);
        await message.reply({ message: t(locale, 'bot.wizard.cancelled') });
        return true;
    }

    if (state.step === 'mode') {
        const normalizedMode = input.toLowerCase();
        if (['date', '日期', '按日期'].includes(normalizedMode)) {
            state.kind = 'tg_date';
            state.step = 'source';
        } else if (['tag', '标签', '按标签'].includes(normalizedMode)) {
            state.kind = 'tg_tag';
            state.step = 'source';
        } else {
            await message.reply({ message: t(locale, 'bot.wizard.invalidMode') });
            return true;
        }
        await message.reply({ message: buildTelegramWizardPrompt(state, locale) });
        return true;
    }

    if (state.step === 'source') {
        const sourceParts = input.split(/\s+/).filter(Boolean);
        state.source = sourceParts.join(' ') || input;
        if (state.kind === 'tg_sub_manage') {
            if (/^\d+$/.test(input)) {
                const rows = await listManageableTelegramSubscriptions(senderId);
                const index = parseInt(input, 10) - 1;
                const target = rows[index];
                if (!target) {
                    await message.reply({ message: t(locale, 'bot.wizard.subscriptionIndexInvalid') });
                    return true;
                }
                telegramWizardStates.delete(senderId, chatKey);
                await sendSubscriptionCancelConfirmation(message, senderId, target, 0);
                return true;
            }

            if (!input.startsWith('@') && !/^https?:\/\/t\.me\//i.test(input) && !/^-?\d+$/.test(input)) {
                await message.reply({ message: t(locale, 'bot.wizard.subscriptionInputInvalid') });
                return true;
            }

            state.step = 'path';
            await message.reply({ message: buildTelegramWizardPrompt(state, locale) });
            return true;
        }
        state.step = 'path';
        await message.reply({ message: buildTelegramWizardPrompt(state, locale) });
        return true;
    }

    if (state.step === 'path') {
        const skipPath = /^(跳过|skip|默认|default|无|不用|不指定)$/i.test(input);
        if (skipPath) {
            delete state.customFolder;
        } else {
            try {
                state.customFolder = await rememberRecentTelegramPathPersistent(message.chatId?.toString() || 'unknown', input, locale);
            } catch (error) {
                await message.reply({ message: t(locale, 'bot.wizard.pathInvalid', { error: (error as Error).message }) });
                return true;
            }
        }

        if (state.kind === 'tg_sub_manage') {
            telegramWizardStates.delete(senderId, chatKey);
            try {
                if (state.subscriptionId) {
                    const sub = await updateTelegramSubscriptionFolder(senderId, state.subscriptionId, state.customFolder || null);
                    const rowsAfterUpdate = await listManageableTelegramSubscriptions(senderId);
                    await message.reply({
                        message: [
                            sub ? t(locale, 'bot.wizard.subscriptionUpdated', { source: sub.title || sub.source }) : t(locale, 'bot.wizard.subscriptionNotFound'),
                            sub && state.customFolder ? t(locale, 'bot.wizard.subscriptionFolder', { folder: state.customFolder, preview: buildPathPreviewLine(state.customFolder, locale) }) : t(locale, 'bot.wizard.defaultFolder'),
                            '',
                            buildSubscriptionManagePanel(rowsAfterUpdate, 0, locale),
                        ].filter(Boolean).join('\n'),
                        buttons: buildSubscriptionActionKeyboard(rowsAfterUpdate, 0, locale),
                    });
                } else {
                    const sub = await subscribeTelegramChannel(senderId, message.chatId?.toString(), state.source!, state.customFolder);
                    await message.reply({
                        message: [
                            t(locale, 'bot.wizard.subscribed', { source: sub.title || sub.source }),
                            `📍 ${sub.source}`,
                            state.customFolder ? t(locale, 'bot.wizard.subscriptionFolderLabel', { folder: state.customFolder, preview: buildPathPreviewLine(state.customFolder, locale) }) : t(locale, 'bot.wizard.subscriptionDefaultLabel'),
                            t(locale, 'bot.wizard.subscriptionStart', { messageId: sub.last_message_id || 0 }),
                        ].join('\n')
                    });
                }
            } catch (error) {
                await message.reply({ message: t(locale, 'bot.wizard.subscriptionFailed', { error: error instanceof Error ? error.message : String(error) }) });
            }
            return true;
        }

        if (state.kind === 'tg_tag' || state.kind === 'tg_date') {
            state.step = state.kind === 'tg_tag' ? 'tag' : 'start_date';
            const reply = await message.reply({ message: buildTelegramWizardPrompt(state, locale) });
            refreshTelegramWizardState(senderId, chatKey, state, (reply as Api.Message).id);
            return true;
        }
        return true;

    }

    if (state.step === 'confirm') {
        if (!/^(确认|confirm|yes|y)$/i.test(input)) {
            await message.reply({ message: t(locale, 'bot.wizard.confirmInput') });
            return true;
        }
        telegramWizardStates.delete(senderId, chatKey);
        try {
            if (state.kind === 'tg_tag') {
                const queuedMsg = await message.reply({ message: t(locale, 'bot.legacy.confirmTag', { source: state.source, tag: state.tag?.startsWith('#') ? state.tag : `#${state.tag}` }) });
                await replyWithJobResult(queuedMsg as Api.Message, message, enqueueTelegramTagDownload(client!, message, senderId, state.source!, state.tag!, state.customFolder, {
                    onScanComplete: summary => updateScanStatusMessage(queuedMsg as Api.Message, summary, locale), onProgress: summary => updateJobProgressMessage(queuedMsg as Api.Message, summary, locale),
                    target: state.target,
                }), 'tag', locale);
            } else {
                const queuedMsg = await message.reply({ message: t(locale, 'bot.legacy.confirmDate', { source: state.source, startDate: state.startDate, endDate: state.endDate }) });
                await replyWithJobResult(queuedMsg as Api.Message, message, enqueueTelegramDateDownload(client!, message, senderId, state.source!, state.startDate!, state.endDate!, state.customFolder, {
                    onScanComplete: summary => updateScanStatusMessage(queuedMsg as Api.Message, summary, locale), onProgress: summary => updateJobProgressMessage(queuedMsg as Api.Message, summary, locale),
                    target: state.target,
                }), 'date', locale);
            }
        } catch (error) {
            await message.reply({ message: t(locale, 'bot.legacy.submitFailed', { error: error instanceof Error ? error.message : String(error) }) });
        }
        return true;
    }

    if (state.step === 'tag') {
        state.tag = input;
        const selectedTarget = await consumeOrGetTelegramTargetState(chatKey);
        const target = selectedTarget
            ? storageManager.getTarget(selectedTarget.provider, selectedTarget.accountId)
            : storageManager.getActiveTarget();
        const accounts = await storageManager.getAccounts();
        state.target = target;
        state.targetProvider = target.provider.name;
        state.targetAccountId = target.accountId;
        state.targetAccountName = accounts.find(account => String(account.id) === String(target.accountId || ''))?.name || (target.provider.name === 'local' ? '服务器本地目录' : undefined);
        state.step = 'confirm';
        await message.reply({ message: buildTelegramWizardPrompt(state, locale) });
        return true;
    }

    if (state.step === 'start_date') {
        if (!isDateOnly(input)) {
            await message.reply({ message: t(locale, 'bot.wizard.invalidDate', { example: '2026-06-01' }) });
            return true;
        }
        state.startDate = input;
        state.step = 'end_date';
        await message.reply({ message: buildTelegramWizardPrompt(state, locale) });
        return true;
    }

    if (!isDateOnly(input)) {
        await message.reply({ message: t(locale, 'bot.wizard.invalidDate', { example: '2026-06-27' }) });
        return true;
    }

    let dateRange;
    try {
        dateRange = parseTelegramDateRange(state.startDate!, input);
    } catch (error) {
        await message.reply({ message: `❌ ${error instanceof Error ? error.message : t(locale, 'bot.wizard.invalidRange')}` });
        return true;
    }

    state.endDate = input;
    state.dayCount = dateRange.dayCount;
    state.requiresLargeRangeConfirmation = dateRange.requiresLargeRangeConfirmation;
    const selectedTarget = await consumeOrGetTelegramTargetState(chatKey);
    const target = selectedTarget
        ? storageManager.getTarget(selectedTarget.provider, selectedTarget.accountId)
        : storageManager.getActiveTarget();
    const accounts = await storageManager.getAccounts();
    state.target = target;
    state.targetProvider = target.provider.name;
    state.targetAccountId = target.accountId;
    state.targetAccountName = accounts.find(account => String(account.id) === String(target.accountId || ''))?.name || (target.provider.name === 'local' ? '服务器本地目录' : undefined);
    state.step = 'confirm';
    await message.reply({ message: buildTelegramWizardPrompt(state, locale) });
    return true;
}

async function listManageableTelegramSubscriptions(userId: number): Promise<any[]> {
    const rows = await listTelegramSubscriptions(userId, true);
    return rows.filter(isTelegramSubscriptionVisibleInManagement);
}

function buildSubscriptionActionKeyboard(rows: any[], requestedPage = 0, locale: TelegramLocale = DEFAULT_LOCALE): Api.ReplyInlineMarkup {
    const page = buildTelegramSubscriptionPage(rows, requestedPage);
    const actionRows = page.visibleRows.flatMap((row, localIndex) => [
        new Api.KeyboardButtonRow({
            buttons: [new Api.KeyboardButtonCallback({ text: `${page.startIndex + localIndex + 1}. ${row.title || row.source}`, data: Buffer.from(`tsub_view_${row.id}_${page.page}`) })],
        }),
        ...[0, 2, 5].map((start, index, starts) => new Api.KeyboardButtonRow({
            buttons: buildSubscriptionOperations(row, locale).slice(start, starts[index + 1]).map(operation => new Api.KeyboardButtonCallback({
                text: operation.label,
                data: Buffer.from(`tsub_${operation.action}_${row.id}_${page.page}`),
            })),
        })),
        new Api.KeyboardButtonRow({
            buttons: [
                new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.editFolder'), data: Buffer.from(`tsub_folder_${row.id}_${page.page}`) }),
                new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.clearFolder'), data: Buffer.from(`tsub_clear_${row.id}_${page.page}`) }),
                new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.unsubscribe'), data: Buffer.from(`tsub_cancel_${row.id}_${page.page}`) }),
            ],
        }),
    ]);
    const navigation: Api.TypeKeyboardButton[] = [];
    if (page.page > 0) navigation.push(new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.previous'), data: Buffer.from(`tsub_page_${page.page - 1}`) }));
    navigation.push(new Api.KeyboardButtonCallback({ text: `🔄 ${t(locale, 'common.refresh')}`, data: Buffer.from(`tsub_page_${page.page}`) }));
    if (page.page + 1 < page.totalPages) navigation.push(new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.next'), data: Buffer.from(`tsub_page_${page.page + 1}`) }));
    return new Api.ReplyInlineMarkup({
        rows: [
            ...actionRows,
            new Api.KeyboardButtonRow({
                buttons: [new Api.KeyboardButtonCallback({ text: t(locale, 'bot.button.addSubscription'), data: Buffer.from('tsub_add') })],
            }),
            new Api.KeyboardButtonRow({ buttons: navigation }),
        ],
    });
}

function buildSubscriptionManagePanel(rows: any[], requestedPage = 0, locale: TelegramLocale = DEFAULT_LOCALE): string {
    return buildSubscriptionManagePanelText(rows, buildTelegramSubscriptionPage(rows, requestedPage), locale);
}

function buildSubscriptionCancelConfirm(target: any, token: string, locale: TelegramLocale = DEFAULT_LOCALE): { text: string; buttons: Api.ReplyInlineMarkup } {
    return {
        text: [
            t(locale, 'bot.subscription.confirmTitle'),
            '',
            `📌 ${target.title || target.source_original || target.source}`,
            t(locale, 'bot.subscription.source', { source: target.source_original || target.source }),
            target.folder_override ? t(locale, 'bot.subscription.folder', { folder: target.folder_override }) : t(locale, 'bot.subscription.defaultFolder'),
            t(locale, 'bot.subscription.position', { messageId: target.last_message_id || 0 }),
            '',
            t(locale, 'bot.subscription.confirmBody'),
        ].join('\n'),
        buttons: new Api.ReplyInlineMarkup({
            rows: [new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({ text: t(locale, 'bot.subscription.confirmButton'), data: Buffer.from(`tsub_confirm_${token}`) }),
                    new Api.KeyboardButtonCallback({ text: t(locale, 'bot.subscription.backButton'), data: Buffer.from(`tsub_back_${token}`) }),
                ],
            })],
        }),
    };
}

async function sendSubscriptionCancelConfirmation(message: Api.Message, userId: number, target: any, page: number): Promise<void> {
    const token = crypto.randomBytes(12).toString('base64url');
    const locale = await getTelegramUserLocaleOrDefault(userId);
    const confirm = buildSubscriptionCancelConfirm(target, token, locale);
    const sent = await message.reply({ message: confirm.text, buttons: confirm.buttons }) as Api.Message;
    const messageId = Number(sent.id);
    pendingSubscriptionCancels.set(token, {
        userId,
        peerKey: telegramSubscriptionPeerKey(sent.peerId || message.peerId),
        messageId,
        subscriptionId: String(target.id),
        page,
        expiresAt: Date.now() + TELEGRAM_SUBSCRIPTION_CONFIRM_TTL_MS,
    });
}

async function editSubscriptionCancelConfirmation(update: Api.UpdateBotCallbackQuery, userId: number, target: any, page: number): Promise<void> {
    const token = crypto.randomBytes(12).toString('base64url');
    pendingSubscriptionCancels.set(token, {
        userId,
        peerKey: telegramSubscriptionPeerKey(update.peer),
        messageId: Number(update.msgId),
        subscriptionId: String(target.id),
        page,
        expiresAt: Date.now() + TELEGRAM_SUBSCRIPTION_CONFIRM_TTL_MS,
    });
    const locale = await getTelegramUserLocaleOrDefault(userId);
    const confirm = buildSubscriptionCancelConfirm(target, token, locale);
    await client!.editMessage(update.peer, { message: Number(update.msgId), text: confirm.text, buttons: confirm.buttons });
}

function getPendingSubscriptionCancel(update: Api.UpdateBotCallbackQuery, token: string, userId: number) {
    const pending = pendingSubscriptionCancels.get(token);
    if (!pending) return null;
    if (pending.expiresAt < Date.now()) {
        pendingSubscriptionCancels.delete(token);
        return null;
    }
    if (pending.userId !== userId || pending.peerKey !== telegramSubscriptionPeerKey(update.peer) || pending.messageId !== Number(update.msgId)) return null;
    return pending;
}

// Generate Password Keyboard
function generatePasswordKeyboard(currentLength: number, locale: TelegramLocale = DEFAULT_LOCALE): Api.ReplyInlineMarkup {
    const display = '●'.repeat(currentLength) + '-'.repeat(Math.max(0, 4 - currentLength));
    const displayWithSpaces = display.split('').join(' ');

    return new Api.ReplyInlineMarkup({
        rows: [
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({ text: `🔒  ${displayWithSpaces}`, data: Buffer.from('pwd_display') })
                ]
            }),
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({ text: '1', data: Buffer.from('pwd_1') }),
                    new Api.KeyboardButtonCallback({ text: '2', data: Buffer.from('pwd_2') }),
                    new Api.KeyboardButtonCallback({ text: '3', data: Buffer.from('pwd_3') }),
                ]
            }),
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({ text: '4', data: Buffer.from('pwd_4') }),
                    new Api.KeyboardButtonCallback({ text: '5', data: Buffer.from('pwd_5') }),
                    new Api.KeyboardButtonCallback({ text: '6', data: Buffer.from('pwd_6') }),
                ]
            }),
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({ text: '7', data: Buffer.from('pwd_7') }),
                    new Api.KeyboardButtonCallback({ text: '8', data: Buffer.from('pwd_8') }),
                    new Api.KeyboardButtonCallback({ text: '9', data: Buffer.from('pwd_9') }),
                ]
            }),
            new Api.KeyboardButtonRow({
                buttons: [
                    new Api.KeyboardButtonCallback({ text: t(locale, 'keyboard.cancel'), data: Buffer.from('pwd_clear') }),
                    new Api.KeyboardButtonCallback({ text: '0', data: Buffer.from('pwd_0') }),
                    new Api.KeyboardButtonCallback({ text: '⌫', data: Buffer.from('pwd_backspace') }),
                ]
            }),
        ],
    });
}



export function canTelegramUserAuthenticate(userId: number, allowedUsers: number[]): boolean {
    return allowedUsers.length > 0 && allowedUsers.includes(userId);
}

export function languageKeyboard(locale: TelegramLocale = DEFAULT_LOCALE): Api.ReplyInlineMarkup {
    return new Api.ReplyInlineMarkup({ rows: [new Api.KeyboardButtonRow({ buttons: [
        new Api.KeyboardButtonCallback({ text: t(locale, 'language.chinese'), data: Buffer.from('lang_zh-CN') }),
        new Api.KeyboardButtonCallback({ text: t(locale, 'language.english'), data: Buffer.from('lang_en') }),
        new Api.KeyboardButtonCallback({ text: t(locale, 'language.russian'), data: Buffer.from('lang_ru') }),
    ] })] });
}

function languagePanel(locale: TelegramLocale): string {
    return [t(locale, 'language.title'), '', t(locale, 'language.current', { language: TELEGRAM_LOCALES[locale].nativeName }), t(locale, 'language.hint')].join('\n');
}

async function renderStartAfterLocale(update: Api.UpdateBotCallbackQuery, userId: number, locale: TelegramLocale): Promise<void> {
    const authenticated = await isAuthenticatedAsync(userId);
    await client!.editMessage(update.peer, {
        message: Number(update.msgId),
        text: authenticated ? t(locale, 'auth.welcomeBack') : t(locale, 'auth.startPrompt'),
        buttons: authenticated ? buildBotStartKeyboard(locale) : generatePasswordKeyboard(0, locale),
    });
}

async function handleLanguageSelection(update: Api.UpdateBotCallbackQuery, data: string): Promise<void> {
    const userId = update.userId.toJSNumber();
    const locale: TelegramLocale = data === 'lang_en' ? 'en' : 'zh-CN';
    await getTelegramUserLocale(userId);
    await setTelegramUserLocale(userId, locale);
    await renderStartAfterLocale(update, userId, locale);
    await client!.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'language.changed') }));
}

async function handlePasswordCallback(update: Api.UpdateBotCallbackQuery): Promise<void> {
    if (!client) return;

    const userId = update.userId.toJSNumber();
    const locale = await getTelegramUserLocaleOrDefault(userId);
    const data = Buffer.from(update.data || []).toString('utf-8');

    if (!data.startsWith('pwd_')) return;

    const lockSeconds = getPinLockSeconds(userId);
    if (lockSeconds > 0) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: `密码错误次数过多，请 ${lockSeconds} 秒后再试`,
            alert: true,
        }));
        return;
    }

    let state = passwordInputState.get(userId);
    if (!state) {
        state = { password: '' };
        passwordInputState.set(userId, state);
    }

    try {
        if (data === 'pwd_display') {
            await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId }));
            return;
        }

        if (data === 'pwd_backspace') {
            state.password = state.password.slice(0, -1);
        } else if (data === 'pwd_clear') {
            state.password = '';
            passwordInputState.delete(userId);
            await client.editMessage(update.peer, {
                message: update.msgId,
                text: MSG.AUTH_CANCELLED,
            });
            await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId }));
            return;
        } else {
            const digit = data.replace('pwd_', '');
            if (/^[0-9]$/.test(digit)) {
                state.password = (state.password + digit).slice(0, TELEGRAM_PIN_REQUIRED_LENGTH);

                if (state.password.length >= TELEGRAM_PIN_REQUIRED_LENGTH) {
                    const pinOk = await verifyTelegramPin(state.password);
                    if (!pinOk) {
                        state.password = '';
                        const failure = recordPinFailure(userId);
                        const text = failure.locked
                            ? `❌ 密码错误次数过多，已临时锁定 ${failure.retryAfterSeconds} 秒。`
                            : MSG.AUTH_WRONG;
                        await client.editMessage(update.peer, {
                            message: update.msgId,
                            text,
                            buttons: generatePasswordKeyboard(0),
                        });
                        await client.invoke(new Api.messages.SetBotCallbackAnswer({
                            queryId: update.queryId,
                            message: failure.locked ? '已临时锁定' : '密码错误',
                            alert: failure.locked,
                        }));
                        return;
                    }

                    let allowedUsers = await getConfiguredTelegramAllowedUsers();
                    if (!canTelegramUserAuthenticate(userId, allowedUsers)) {
                        const authenticatedUserCount = await countAuthenticatedTelegramUsers();
                        if (shouldAutoAllowFirstTelegramUser(allowedUsers, authenticatedUserCount)) {
                            allowedUsers = await addTelegramAllowedUser(userId);
                        }
                    }

                    if (!canTelegramUserAuthenticate(userId, allowedUsers)) {
                        state.password = '';
                        const locale = await getTelegramUserLocaleOrDefault(userId);
                        await client.editMessage(update.peer, {
                            message: update.msgId,
                            text: t(locale, 'bot.auth.notAllowed'),
                            buttons: generatePasswordKeyboard(0, locale),
                        });
                        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.auth.notAllowedShort'), alert: true }));
                        return;
                    }
                    passwordInputState.delete(userId);

                    if (await is2FAEnabled()) {
                        userStates.set(userId, {
                            state: TelegramUserState.WAITING_2FA_LOGIN,
                            promptMessageId: update.msgId
                        });
                        await client.editMessage(update.peer, {
                            message: update.msgId,
                            text: MSG.AUTH_2FA_PROMPT,
                        });
                        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_2FA_TOAST }));
                        return;
                    }

                    await persistAuthenticatedUser(userId);
                    await client.editMessage(update.peer, {
                        message: update.msgId,
                        text: buildAuthSuccess(),
                    });
                    await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_SUCCESS }));
                    return;
                }
            }
        }

        await client.editMessage(update.peer, {
            message: update.msgId,
            text: MSG.AUTH_INPUT_PROMPT,
            buttons: generatePasswordKeyboard(state.password.length),
        });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId }));
    } catch (error) {
        console.error('🤖 处理密码回调失败:', error);
        try {
            await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId }));
        } catch (e) { /* ignore */ }
    }
}

// Handle Cleanup Button Callback
async function handleCleanupButtonCallback(update: Api.UpdateBotCallbackQuery, cleanupId: string): Promise<void> {
    if (!client) return;
    const userId = update.userId.toJSNumber();
    const locale = await getTelegramUserLocaleOrDefault(userId);
    if (!(await isAuthenticatedAsync(userId))) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }

    try {
        const result = await handleCleanupCallback(cleanupId);

        // 更新原消息显示清理结果
        try {
            await client.editMessage(update.peer, {
                message: update.msgId,
                text: result.message,
            });
        } catch (e) {
            console.error('🤖 更新清理结果消息失败:', e);
        }

        // 发送回调应答
        await client.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: result.success ? t(locale, 'bot.callback.cleanupSuccess') : t(locale, 'bot.callback.cleanupFailed')
        }));
    } catch (error) {
        console.error('🤖 处理清理回调失败:', error);
        try {
            await client.invoke(new Api.messages.SetBotCallbackAnswer({
                queryId: update.queryId,
                message: t(locale, 'bot.callback.cleanupFailed')
            }));
        } catch (e) { /* ignore */ }
    }
}

async function handleUploadReceiptCallback(update: Api.UpdateBotCallbackQuery, data: string): Promise<void> {
    if (!client) return;
    const userId = update.userId.toJSNumber();
    const locale = await getTelegramUserLocaleOrDefault(userId);
    if (!(await isAuthenticatedAsync(userId))) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const match = data.match(/^receipt_(retry|failures)_([A-Za-z0-9_-]+)$/);
    if (!match) return;
    const [, action, taskId] = match;
    const chatId = resolveTaskChatIdForControl(taskId);
    const callbackChatId = callbackChatKey(update, userId);
    if (!chatId || callbackChatId !== messageChatKey(({ chatId } as unknown) as Api.Message, userId) || !canControlTask(taskId, chatId, userId)) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.callback.taskCardInvalid'), alert: true }));
        return;
    }
    if (action === 'retry') {
        const result = await retryFailedDownloadTasks(50, taskId, chatId, userId);
        await refreshSilentProgress(client, update.peer, userId);
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: result.retried > 0 ? t(locale, 'bot.callback.retryCount', { count: result.retried }) : t(locale, 'bot.callback.noRetry') }));
        return;
    }
    const details = listFailedDownloadTaskDetails(taskId, chatId, userId);
    await client.sendMessage(update.peer, { message: [t(locale, 'bot.callback.failureDetailsTitle'), '', ...(details.length ? details.slice(0, 30).map(item => `• ${item}`) : [t(locale, 'bot.callback.failureDetailsEmpty')])].join('\n') });
    await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.callback.failureDetailsSent') }));
}

async function handleTaskQueueCallback(update: Api.UpdateBotCallbackQuery, data: string): Promise<void> {
    if (!client) return;
    const userId = update.userId.toJSNumber();
    const locale = await getTelegramUserLocaleOrDefault(userId);
    if (!(await isAuthenticatedAsync(userId))) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: MSG.AUTH_REQUIRED,
            alert: true,
        }));
        return;
    }

    const match = data.match(/^tq_(pause|resume|cancel)_(.+)$/);
    if (!match) return;
    const [, action, taskId] = match;
    const controlChatId = resolveTaskChatIdForControl(taskId);
    const callbackChatId = (() => {
        const peer: any = update.peer as any;
        const value = peer?.userId || peer?.chatId || peer?.channelId;
        if (value && typeof value.toString === 'function') return value.toString().replace(/^-100/, '').replace(/^-/, '');
        return String(value || '');
    })();
    const canonicalControlChatId = String(controlChatId || '').replace(/^-100/, '').replace(/^-/, '');
    if (!controlChatId || callbackChatId !== canonicalControlChatId || !canControlTask(taskId, controlChatId, userId)) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: t(locale, 'bot.callback.taskUnavailable'),
            alert: true,
        }));
        return;
    }
    try {
        if (action === 'pause') {
            const result = pauseDownloadTasks(taskId);
            await refreshSilentProgress(client, update.peer, userId);
            await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: result.total > 0 ? t(locale, 'bot.callback.queuePaused') : t(locale, 'bot.callback.noPausableTasks') }));
            return;
        }
        if (action === 'resume') {
            const result = resumeDownloadTasks(taskId);
            await refreshSilentProgress(client, update.peer, userId);
            await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: result.total > 0 ? t(locale, 'bot.callback.queueResumed') : t(locale, 'bot.callback.noWaitingTasks') }));
            return;
        }
        await cancelSilentTask(client, update.peer, taskId, update.msgId, userId);
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.callback.backgroundCancelled'), alert: true }));
    } catch (error) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: t(locale, 'bot.callback.operationFailed', { error: (error as Error).message }),
            alert: true,
        }));
    }
}

async function handleTelegramDownloadModeCallback(update: Api.UpdateBotCallbackQuery, data: string): Promise<void> {
    if (!client) return;
    const userId = update.userId.toJSNumber();
    const locale = await getTelegramUserLocaleOrDefault(userId);
    if (!(await isAuthenticatedAsync(userId))) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const chatKey = callbackChatKey(update, userId);
    const action = data.replace(/^tgd_/, '');
    const validation = telegramWizardStates.validateCallback({
        userId,
        chatKey,
        messageId: Number(update.msgId),
        action,
        allowedActions: ['cancel', 'mode_date', 'mode_tag'],
    });
    if (!validation.ok) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.wizard.callbackExpired'), alert: true }));
        return;
    }
    const record = telegramWizardStates.get(userId, chatKey)!;
    const state = record.value;
    if (data === 'tgd_cancel') {
        telegramWizardStates.delete(userId, chatKey);
        await client.editMessage(update.peer, { message: update.msgId, text: t(locale, 'bot.wizard.downloadCancelled') });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.callback.cancelled') }));
        return;
    }
    if (data === 'tgd_mode_date') {
        state.kind = 'tg_date';
        state.step = 'source';
        putTelegramWizardState(userId, chatKey, state, record.originMessageId);
        await client.editMessage(update.peer, { message: update.msgId, text: buildTelegramWizardPrompt(state, locale) });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.wizard.modeDate') }));
        return;
    }
    if (data === 'tgd_mode_tag') {
        state.kind = 'tg_tag';
        state.step = 'source';
        putTelegramWizardState(userId, chatKey, state, record.originMessageId);
        await client.editMessage(update.peer, { message: update.msgId, text: buildTelegramWizardPrompt(state, locale) });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: t(locale, 'bot.wizard.modeTag') }));
        return;
    }

}

async function handleTelegramSubscriptionCallback(update: Api.UpdateBotCallbackQuery, data: string): Promise<void> {
    if (!client) return;
    const userId = update.userId.toJSNumber();
    const locale = await getTelegramUserLocaleOrDefault(userId);
    if (!(await isAuthenticatedAsync(userId))) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: MSG.AUTH_REQUIRED, alert: true }));
        return;
    }
    const parsed = parseTelegramSubscriptionCallback(data);
    if (data === 'tsub_add') {
        const state: TelegramWizardState = { kind: 'tg_sub_manage', step: 'source' };
        putTelegramWizardState(userId, callbackChatKey(update, userId), state, Number(update.msgId));
        await client.editMessage(update.peer, {
            message: update.msgId,
            text: buildTelegramWizardPrompt(state, locale),
        });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '请发送频道' }));
        return;
    }
    if (!parsed) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '订阅按钮无效或已过期', alert: true }));
        return;
    }
    const rows = await listManageableTelegramSubscriptions(userId);

    if (parsed.kind === 'page') {
        const page = buildTelegramSubscriptionPage(rows, parsed.page);
        await client.editMessage(update.peer, {
            message: update.msgId,
            text: buildSubscriptionManagePanel(rows, page.page, await getTelegramUserLocaleOrDefault(userId)),
            buttons: buildSubscriptionActionKeyboard(rows, page.page, await getTelegramUserLocaleOrDefault(userId)),
        });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '订阅列表已刷新' }));
        return;
    }

    if (parsed.kind === 'confirm' || parsed.kind === 'back') {
        const pending = getPendingSubscriptionCancel(update, parsed.token, userId);
        if (!pending) {
            await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '取消确认无效或已过期，请刷新订阅列表', alert: true }));
            return;
        }
        pendingSubscriptionCancels.delete(parsed.token);
        if (parsed.kind === 'confirm') {
            const target = rows.find(row => String(row.id) === pending.subscriptionId);
            const sub = target ? await unsubscribeTelegramChannel(userId, pending.subscriptionId) : null;
            const rowsAfterCancel = await listManageableTelegramSubscriptions(userId);
            const page = buildTelegramSubscriptionPage(rowsAfterCancel, pending.page);
            await client.editMessage(update.peer, {
                message: update.msgId,
                text: [
                    sub ? `✅ 已取消订阅 ${sub.title || sub.source}` : '❌ 订阅不存在或已经取消',
                    '',
                    buildSubscriptionManagePanel(rowsAfterCancel, page.page, locale),
                ].join('\n'),
                buttons: buildSubscriptionActionKeyboard(rowsAfterCancel, page.page, locale),
            });
            await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: sub ? '已取消订阅' : '订阅不存在或已经取消', alert: true }));
            return;
        }
        const page = buildTelegramSubscriptionPage(rows, pending.page);
        await client.editMessage(update.peer, {
            message: update.msgId,
            text: buildSubscriptionManagePanel(rows, page.page, await getTelegramUserLocaleOrDefault(userId)),
            buttons: buildSubscriptionActionKeyboard(rows, page.page, await getTelegramUserLocaleOrDefault(userId)),
        });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '已返回订阅列表' }));
        return;
    }

    if (parsed.kind !== 'action') {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '订阅按钮无效或已过期', alert: true }));
        return;
    }

    const target = rows.find(row => String(row.id) === parsed.id);
    if (!target) {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '订阅不存在或已取消', alert: true }));
        return;
    }

    if (parsed.action === 'sync') {
        await requestTelegramSubscriptionSync(userId, parsed.id);
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '已请求立即同步' }));
        return;
    }
    if (parsed.action === 'pause' || parsed.action === 'resume') {
        await setTelegramSubscriptionEnabled(userId, parsed.id, parsed.action === 'resume');
        const refreshed = await listManageableTelegramSubscriptions(userId);
        await client.editMessage(update.peer, { message: update.msgId, text: buildSubscriptionManagePanel(refreshed, parsed.page, locale), buttons: buildSubscriptionActionKeyboard(refreshed, parsed.page, locale) });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: parsed.action === 'resume' ? '已恢复订阅' : '已暂停订阅' }));
        return;
    }
    if (parsed.action === 'from_now') {
        await setTelegramSubscriptionFromNow(userId, parsed.id);
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '游标已更新为当前最新消息' }));
        return;
    }
    if (parsed.action === 'target') {
        const current = target.target_mode === 'fixed';
        await updateTelegramSubscriptionTarget(userId, parsed.id, current
            ? { mode: 'follow_global' }
            : { mode: 'fixed', provider: storageManager.getActiveTarget().provider.name, accountId: storageManager.getActiveTarget().accountId });
        const refreshed = await listManageableTelegramSubscriptions(userId);
        await client.editMessage(update.peer, { message: update.msgId, text: buildSubscriptionManagePanel(refreshed, parsed.page, locale), buttons: buildSubscriptionActionKeyboard(refreshed, parsed.page, locale) });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: current ? '已改为跟随全局' : '已固定为当前目标' }));
        return;
    }
    if (parsed.action === 'result') {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: target.last_result ? JSON.stringify(target.last_result).slice(0, 180) : '暂无运行结果', alert: true }));
        return;
    }
    if (parsed.action === 'retry') {
        const failed = await query(`SELECT id FROM telegram_background_jobs WHERE kind = 'subscription_sync' AND params->>'subscriptionId' = $1 AND status IN ('failed','completed_with_errors') ORDER BY updated_at DESC LIMIT 1`, [String(target.id)]);
        const retried = failed.rows[0] ? await retryTelegramBackgroundJob(userId, String(failed.rows[0].id), target.chat_id?.toString()) : null;
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: retried ? '已重试最近失败项' : '没有可重试失败项' }));
        return;
    }
    if (parsed.action === 'backfill') {
        const state: TelegramWizardState = { kind: 'tg_date', step: 'start_date', source: target.source };
        const sent = await client.sendMessage(update.peer, { message: buildTelegramWizardPrompt(state, locale) });
        putTelegramWizardState(userId, callbackChatKey(update, userId), state, sent.id);
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '请输入补抓开始日期' }));
        return;
    }

    if (parsed.action === 'view') {
        await client.invoke(new Api.messages.SetBotCallbackAnswer({
            queryId: update.queryId,
            message: target.folder_override ? `专属目录：${target.folder_override}` : '当前使用默认保存路径',
            alert: true,
        }));
        return;
    }

    if (parsed.action === 'folder') {
        const state: TelegramWizardState = {
            kind: 'tg_sub_manage',
            step: 'path',
            source: target.source,
            subscriptionId: target.id,
            subscriptionTitle: target.title,
            subscriptionSource: target.source,
        };
        const sent = await client.sendMessage(update.peer, { message: buildTelegramWizardPrompt(state, locale) });
        putTelegramWizardState(userId, callbackChatKey(update, userId), state, sent.id);
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '请发送新的专属目录' }));
        return;
    }

    if (parsed.action === 'clear') {
        await updateTelegramSubscriptionFolder(userId, parsed.id, null);
        const rowsAfterClear = await listManageableTelegramSubscriptions(userId);
        const page = buildTelegramSubscriptionPage(rowsAfterClear, parsed.page);
        await client.editMessage(update.peer, {
            message: update.msgId,
            text: buildSubscriptionManagePanel(rowsAfterClear, page.page, locale),
            buttons: buildSubscriptionActionKeyboard(rowsAfterClear, page.page, locale),
        });
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '已清除专属目录' }));
        return;
    }

    if (parsed.action === 'cancel') {
        await editSubscriptionCancelConfirmation(update, userId, target, parsed.page);
        await client.invoke(new Api.messages.SetBotCallbackAnswer({ queryId: update.queryId, message: '请确认是否取消订阅' }));
    }
}

export async function initTelegramBot(credentialsOverride?: TelegramBotCredentials): Promise<void> {
    const effective = credentialsOverride ? null : await getEffectiveTelegramBotConfig();
    const credentials = credentialsOverride || effective?.credentials || null;
    const apiId = credentials?.apiId || 0;
    const apiHash = credentials?.apiHash || '';
    const botToken = credentials?.botToken || '';

    if (!credentials || (!credentialsOverride && effective && !effective.enabled)) {
        resetTelegramBotStatus(false);
        console.log('⚠️ Telegram Bot 未配置或已停用');
        return;
    }
    markTelegramBotStarting();

    // Bot session is intentionally not read here. TELEGRAM_SESSION_FILE is a
    // legacy/operational setting; fresh token startup prevents stale DC sessions.
    const configuredStartupTimeoutMs = Number.parseInt(process.env.TELEGRAM_BOT_STARTUP_TIMEOUT_MS || '', 10);
    const startupTimeoutMs = Number.isFinite(configuredStartupTimeoutMs) && configuredStartupTimeoutMs >= 5_000
        ? Math.min(configuredStartupTimeoutMs, 120_000)
        : 30_000;
    console.log(`🤖 Telegram Bot 应用级启动超时: ${startupTimeoutMs}ms`);

    try {
        console.log('🤖 Telegram Bot 正在同步存储配置...');
        await storageManager.init();
        const provider = storageManager.getProvider();
        console.log(`🤖 Telegram Bot 当前存储提供商: ${provider.name}`);
    } catch (e) {
        console.error('🤖 Telegram Bot 同步存储配置失败:', e);
    }

    try {
        client = new TelegramClient(new TelegramSession(''), apiId, apiHash, {
            proxy: getTelegramProxy(),
            connectionRetries: 5,
            // Keep GramJS' default (unlimited): a finite cap strands the receive
            // loop after a burst of failed reconnects (see telegramRecvLoopGuard).
            retryDelay: 1000,
            autoReconnect: true,
            useWSS: false,
            deviceModel: 'TG Vault Bot',
            systemVersion: '1.0.0',
            appVersion: '1.0.0',
            floodSleepThreshold: 0,
        });

        installTelegramPromptCopy(client);
        const cooldownKey = `telegram_bot_cooldown_${crypto.createHash('sha256').update(botToken).digest('hex').slice(0, 24)}`;
        let cooldownUntil = Number(await getSetting(cooldownKey, '0')) || 0;
        const requestGate = new TelegramRequestGate();
        requestGate.deferUntil(cooldownUntil);
        installTelegramRequestGate(client, requestGate, async error => {
            const reason = telegramAccountStopReason(error);
            if (reason?.kind !== 'cooldown') return;
            cooldownUntil = Math.max(cooldownUntil, Date.now() + reason.seconds * 1000);
            await setSetting(cooldownKey, String(cooldownUntil));
        }, { freshSession: true });

        console.log('🤖 Telegram Bot 正在启动...');
        await withTelegramOperationDeadline(client.start({ botAuthToken: botToken }), startupTimeoutMs, 'Telegram Bot 启动超时，请稍后重试');
        await withTelegramOperationDeadline(client.getMe(), 10_000, 'Telegram Bot 身份读取超时，请稍后重试');

        console.log('🤖 Telegram Bot 已连接!');
        // GramJS may stay disconnected forever after a failed reconnect; keep the
        // Bot reachable without restarting the process.
        installTelegramConnectionWatchdog(client as any, {
            label: 'Telegram Bot',
            probe: {
                isIgnorable: error => telegramAccountStopReason(error)?.kind === 'cooldown',
                onStuck: () => { void rebuildStuckTelegramBot(); },
            },
        });

        // Ensure database table exists
        try {
            await query(`
                CREATE TABLE IF NOT EXISTS telegram_auth (
                    user_id BIGINT PRIMARY KEY,
                    authenticated_at TIMESTAMPTZ DEFAULT NOW()
                )
            `);
            await loadAuthenticatedUsers();
        } catch (e) {
            console.error('🤖 初始化 Telegram 认证表失败:', e);
        }

        // Keep command registration out of the critical readiness path and do
        // it only when this Bot identity or the menu content changes.
        try {
            const menuLocales: Array<{ locale: TelegramLocale; langCode: string }> = [
                { locale: DEFAULT_LOCALE, langCode: '' },
                { locale: 'zh-CN', langCode: 'zh' },
                { locale: 'en', langCode: 'en' },
            ];
            const commandMenuFingerprint = crypto.createHash('sha256').update(JSON.stringify({
                tokenOwner: botToken.split(':', 1)[0],
                menus: menuLocales.map(({ locale, langCode }) => ({ langCode, commands: buildBotCommandMenu(locale) })),
            })).digest('hex');
            const savedFingerprint = await getSetting<string>(TELEGRAM_BOT_COMMAND_MENU_FINGERPRINT_SETTING, '');
            if (savedFingerprint !== commandMenuFingerprint) {
                for (const { locale, langCode } of menuLocales) {
                    const commands = buildBotCommandMenu(locale).map(command => new Api.BotCommand(command));
                    await withTelegramClientDeadline(client.invoke(new Api.bots.SetBotCommands({
                        scope: new Api.BotCommandScopeDefault(), langCode, commands,
                    })), 10_000, 'Telegram Bot 命令菜单注册超时，请稍后重试');
                }
                // Remove the retired language menu so Telegram falls back to the default.
                await withTelegramClientDeadline(client.invoke(new Api.bots.ResetBotCommands({
                    scope: new Api.BotCommandScopeDefault(), langCode: 'ru',
                })), 10_000, 'Telegram Bot legacy command menu cleanup timed out');
                await setSetting(TELEGRAM_BOT_COMMAND_MENU_FINGERPRINT_SETTING, commandMenuFingerprint);
                console.log('🤖 Bot 命令菜单已更新');
            } else {
                console.log('🤖 Bot 命令菜单未变化，跳过重复注册');
            }
        } catch (error) {
            console.warn('🤖 Bot 命令菜单同步失败，Bot 继续运行:', error);
        }

        try {
            const fileConcurrency = await loadFileDownloadConcurrencySetting();
            console.log(`🤖 Telegram 文件级并发: ${fileConcurrency}`);
        } catch (e) {
            console.warn('🤖 读取文件级并发设置失败，使用环境变量默认值:', e);
        }

        // 后台任务由应用级编排显式启动；Bot 凭证绑定只安装交互处理器，
        // 避免仅保存凭证就触发订阅扫描、任务恢复或主动消息。

        // Handle Messages
        client.addEventHandler(async (event: NewMessageEvent) => {
            if (!client) return;

            try {
                const message = event.message;
                if (message.out) return; // 忽略 Bot 自己发送的消息，防止递归响应

                if (!message.text && !message.media) return;

                const senderId = message.senderId?.toJSNumber();
                if (!senderId) return;

                // 忽略过旧的消息，防止 Bot 重启时重复处理 pending updates
                const messageAge = Date.now() / 1000 - message.date;
                if (messageAge > 300) { // 超过 5 分钟的消息直接跳过
                    console.log(`🤖 跳过过旧消息 (${Math.round(messageAge)}s ago, id=${message.id})`);
                    return;
                }

                let text = message.text || '';
                text = normalizeBotCommandText(text);
                const chatId = message.chatId;

                if (!chatId) return;

                const rateLimit = consumeTelegramRateLimit(senderId, text);
                if (rateLimit.limited) {
                    await message.reply({ message: `⏳ 操作过于频繁，请 ${rateLimit.retryAfterSeconds} 秒后再试。` });
                    return;
                }

                const commandName = text.trim().split(/\s+/, 1)[0].replace(/@\w+$/, '') || 'text';
                console.log(`🤖 Received Telegram message from ${senderId}: command=${commandName} messageId=${message.id}`);

                // Commands
                if (text === '/start') {
                    const savedLocale = await getTelegramUserLocale(senderId);
                    if (!savedLocale) {
                        await message.reply({ message: t(DEFAULT_LOCALE, 'language.choose'), buttons: languageKeyboard(DEFAULT_LOCALE) });
                        return;
                    }
                    await handleStart(message, senderId, buildBotStartKeyboard(savedLocale), savedLocale);
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({
                            message: buildStartPrompt(savedLocale),
                            buttons: generatePasswordKeyboard(0, savedLocale),
                        });
                    } else {
                        await message.reply({
                            message: savedLocale === 'en'
                                ? '🔎 Tap "🔎 Channel search" below anytime to search videos across your channels.'
                                : '🔎 可随时从菜单顶部点击 /search 进行频道视频搜索。',
                            parseMode: false,
                            buttons: new Api.ReplyKeyboardHide({}),
                        });
                    }
                    return;
                }
                if (text === '/language' || text === '/lang') {
                    const locale = await getTelegramUserLocaleOrDefault(senderId);
                    await message.reply({ message: languagePanel(locale), buttons: languageKeyboard() });
                    return;
                }
                // 处理 /setup-2fa 命令
                if (text === '/setup_2fa' || text === '/setup-2fa') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    let tempPath: string | null = null;
                    try {
                        if (await is2FAEnabled()) {
                            await message.reply({ message: '🔐 双重验证已启用。为保护现有密钥，Bot 不会再次显示二维码。' });
                            return;
                        }
                        const qrDataUrl = await generateOTPAuthUrl();
                        const base64Data = qrDataUrl.replace(/^data:image\/png;base64,/, "");
                        const buffer = Buffer.from(base64Data, 'base64');
                        tempPath = path.join(process.cwd(), `temp_qr_${senderId}_${Date.now()}_${crypto.randomBytes(8).toString('hex')}.png`);
                        fs.writeFileSync(tempPath, buffer, { mode: 0o600 });

                        const qrMessage = await client.sendFile(chatId, {
                            file: tempPath,
                            caption: build2FASetupCaption()
                        });

                        userStates.set(senderId, {
                            state: TelegramUserState.WAITING_2FA_SETUP,
                            qrMessageId: qrMessage.id
                        });
                    } catch (e) {
                        console.error('生成 2FA 二维码失败:', e);
                        await client.sendMessage(chatId, { message: MSG.AUTH_2FA_QR_FAIL });
                    } finally {
                        if (tempPath && fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
                    }
                    return;
                }

                if (menuPanels[text.slice(1)] && text.startsWith('/')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    if (text === '/files') await handleList(message, [], await getTelegramUserLocaleOrDefault(senderId));
                    else await showMenuPanel(message, text.slice(1), await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/help') {
                    await handleHelp(message, homePageKeyboard(0, await getTelegramUserLocaleOrDefault(senderId)), await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/logout') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    try {
                        await revokeAuthenticatedUser(senderId);
                        passwordInputState.delete(senderId);
                        userStates.delete(senderId);
                        telegramWizardStates.delete(senderId, messageChatKey(message, senderId));
                        await message.reply({ message: '✅ 当前 Telegram 用户的 Bot 认证已撤销。发送 /start 可重新认证。' });
                    } catch (error) {
                        const operationId = crypto.randomUUID().slice(0, 8);
                        console.error(`🤖 撤销 Telegram 认证失败 operationId=${operationId}:`, error);
                        await message.reply({ message: `❌ 退出失败，请稍后重试。\n操作 ID：${operationId}` });
                    }
                    return;
                }


                if (text === '/tg_sub' || text === '/tg_subscribe') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await startTelegramWizard(message, senderId, 'tg_sub_manage');
                    return;
                }

                if (/^\/tg_link(?:\s|$)/.test(text) && !parseTelegramMessageLink(text)) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const locale = await getTelegramUserLocaleOrDefault(senderId);
                    await message.reply({ message: `${t(locale, 'bot.link.help')}\n\n${t(locale, 'bot.link.renameHelp')}`, parseMode: false });
                    return;
                }

                if (text === '/tg_download' || text === '/tg_dl') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await startTelegramWizard(message, senderId, 'tg_download');
                    return;
                }

                // 兼容旧命令，但不再展示在 Telegram 菜单中
                if (text === '/tg_date') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await startTelegramWizard(message, senderId, 'tg_date');
                    return;
                }

                if (text === '/tg_tag') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await startTelegramWizard(message, senderId, 'tg_tag');
                    return;
                }

                const messageLink = parseTelegramMessageLink(text);
                if (messageLink) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED_UPLOAD });
                        return;
                    }
                    telegramWizardStates.delete(senderId, messageChatKey(message, senderId));
                    clearPendingTelegramPathInput(chatId.toString(), senderId);
                    const locale = await getTelegramUserLocaleOrDefault(senderId);
                    try {
                        const choice = linkFolderChoices.prepare(`${messageChatKey(message, senderId)}:${senderId}`, messageLink, message);
                        if (choice) {
                            await message.reply({ message: t(locale, 'bot.link.reuseFolder', { folder: choice.folder, date: choice.dateFolder }), parseMode: false,
                                buttons: new Api.ReplyInlineMarkup({ rows: [new Api.KeyboardButtonRow({ buttons: [
                                    new Api.KeyboardButtonCallback({ text: t(locale, 'bot.link.folderYes'), data: Buffer.from(`linkfolder_${choice.token}_yes`) }),
                                    new Api.KeyboardButtonCallback({ text: t(locale, 'bot.link.folderNo'), data: Buffer.from(`linkfolder_${choice.token}_no`) }),
                                ] })] }),
                            });
                            return;
                        }
                        await downloadMessageLink(message, senderId, messageLink, locale);
                    } catch (error) {
                        await message.reply({ message: t(locale, 'bot.link.failed', { error: error instanceof Error ? error.message : String(error) }), parseMode: false });
                    }
                    return;
                }

                if (!text.startsWith('/')) {

                    if (isBotSearchShortcutText(text)) {
                        if (!(await isAuthenticatedAsync(senderId))) {
                            await message.reply({ message: MSG.AUTH_REQUIRED });
                            return;
                        }
                        await promptGlobalChannelSearch(message, senderId, await getTelegramUserLocaleOrDefault(senderId));
                        return;
                    }
                    if (await applyPendingBotSearchQueryInput(message, senderId, text)) return;
                    if (await applyPendingBotSearchFolderInput(message, senderId, text)) return;
                    if (await applyPendingBotSearchFileNameInput(message, senderId, text)) return;
                    try {
                        if (await applyPendingTelegramFileMutation(message, senderId, text)) return;
                    } catch (error) {
                        await message.reply({ message: `❌ 文件操作失败：${(error as Error).message}\n请重新输入或发送“取消”。` });
                        return;
                    }
                    if (isCancelInput(text)) {
                        const pendingMode = getPendingTelegramPathInput(chatId.toString(), senderId);
                        if (pendingMode) {
                            clearPendingTelegramPathInput(chatId.toString(), senderId);
                            const locale = await getTelegramUserLocaleOrDefault(senderId);
                            await message.reply({ message: t(locale, 'path.toast.cancelled') });
                            return;
                        }
                    } else {
                        try {
                            const appliedPath = await applyPendingTelegramPathInputPersistent(chatId.toString(), senderId, text);
                            if (appliedPath) {
                                await message.reply({
                                    message: appliedPath.mode === 'once'
                                        ? `📌 已设置下一次下载目录：\`${appliedPath.folder}\`\n${buildPathPreviewLine(appliedPath.folder)}\n\n此设置会在下一次成功进入下载流程时自动失效。`
                                        : `📍 已设置本会话下载目录：\`${appliedPath.folder}\`\n${buildPathPreviewLine(appliedPath.folder)}\n\n后续此聊天中的下载会优先保存到该目录，发送 /pc 可清除。`,
                                });
                                return;
                            }
                        } catch (error) {
                            await message.reply({ message: `❌ 路径无效：${(error as Error).message}\n\n请重新发送目录，或发送“取消”退出本次设置。` });
                            return;
                        }
                    }

                    const handledTelegramWizard = await handleTelegramWizardMessage(message, senderId, text);
                    if (handledTelegramWizard) return;
                }

                if (text === '/tg_subs' || text === '/tg_subscriptions') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const rows = await listManageableTelegramSubscriptions(senderId);
                    await message.reply({
                        message: buildSubscriptionManagePanel(rows, 0, await getTelegramUserLocaleOrDefault(senderId)),
                        buttons: buildSubscriptionActionKeyboard(rows, 0, await getTelegramUserLocaleOrDefault(senderId)),
                    });
                    return;
                }

                if (text.startsWith('/tg_sub ') || text.startsWith('/tg_subscribe ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const source = text.split(/\s+/).slice(1).join(' ').trim();
                    if (!source) {
                        await startTelegramWizard(message, senderId, 'tg_sub_manage');
                        return;
                    }
                    try {
                        const sub = await subscribeTelegramChannel(senderId, chatId.toString(), source, null);
                        await message.reply({ message: `✅ 已订阅 ${sub.title || sub.source}\n📍 ${sub.source}\n从当前最新消息 ID ${sub.last_message_id || 0} 之后开始自动同步。` });
                    } catch (error) {
                        await message.reply({ message: `❌ 订阅失败: ${error instanceof Error ? error.message : String(error)}` });
                    }
                    return;
                }

                if (text.startsWith('/tg_unsub ') || text.startsWith('/tg_unsubscribe ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const selector = text.split(/\s+/).slice(1).join(' ').trim();
                    if (!selector) {
                        await message.reply({ message: '请从频道订阅面板选择要取消的订阅。' });
                        return;
                    }
                    const target = await findTelegramSubscription(senderId, selector);
                    if (!target || !isTelegramSubscriptionVisibleInManagement(target)) {
                        await message.reply({ message: '❌ 未找到该订阅' });
                        return;
                    }
                    await sendSubscriptionCancelConfirmation(message, senderId, target, 0);
                    return;
                }

                if (text.startsWith('/tg_download ') || text.startsWith('/tg_dl ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const parts = text.split(/\s+/).slice(1);
                    const mode = (parts.shift() || '').toLowerCase();
                    const locale = await getTelegramUserLocaleOrDefault(senderId);
                    if (mode === 'date' || mode === '日期') {
                        if (parts.length !== 3) {
                            await startTelegramWizard(message, senderId, 'tg_download');
                            return;
                        }
                        try {
                            const queuedMsg = await message.reply({ message: t(locale, 'bot.legacy.confirmDate', { source: parts[0], startDate: parts[1], endDate: parts[2] }) });
                            await replyWithJobResult(queuedMsg as Api.Message, message, enqueueTelegramDateDownload(client, message, senderId, parts[0], parts[1], parts[2]), 'date', locale);
                        } catch (error) {
                            await message.reply({ message: t(locale, 'bot.legacy.failed', { mode: t(locale, 'bot.wizard.modeDate'), error: error instanceof Error ? error.message : String(error) }) });
                        }
                        return;
                    }
                    if (mode === 'tag' || mode === '标签') {
                        if (parts.length !== 2) {
                            await startTelegramWizard(message, senderId, 'tg_download');
                            return;
                        }
                        try {
                            const queuedMsg = await message.reply({ message: t(locale, 'bot.legacy.confirmTag', { source: parts[0], tag: parts[1].startsWith('#') ? parts[1] : `#${parts[1]}` }) });
                            await replyWithJobResult(queuedMsg as Api.Message, message, enqueueTelegramTagDownload(client, message, senderId, parts[0], parts[1]), 'tag', locale);
                        } catch (error) {
                            await message.reply({ message: t(locale, 'bot.legacy.failed', { mode: t(locale, 'bot.wizard.modeTag'), error: error instanceof Error ? error.message : String(error) }) });
                        }
                        return;
                    }
                    await startTelegramWizard(message, senderId, 'tg_download');
                    return;
                }

                if (text.startsWith('/tg_date ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const parts = text.split(/\s+/).slice(1);
                    const locale = await getTelegramUserLocaleOrDefault(senderId);
                    if (parts.length !== 3) {
                        await message.reply({ message: t(locale, 'bot.legacy.usageDate') });
                        return;
                    }
                    try {
                        const queuedMsg = await message.reply({ message: t(locale, 'bot.legacy.confirmDate', { source: parts[0], startDate: parts[1], endDate: parts[2] }) });
                            await replyWithJobResult(queuedMsg as Api.Message, message, enqueueTelegramDateDownload(client, message, senderId, parts[0], parts[1], parts[2]), 'date', locale);
                    } catch (error) {
                        await message.reply({ message: t(locale, 'bot.legacy.failed', { mode: t(locale, 'bot.wizard.modeDate'), error: error instanceof Error ? error.message : String(error) }) });
                    }
                    return;
                }

                if (text.startsWith('/tg_tag ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const parts = text.split(/\s+/).slice(1);
                    const locale = await getTelegramUserLocaleOrDefault(senderId);
                    if (parts.length !== 2) {
                        await message.reply({ message: t(locale, 'bot.legacy.usageTag') });
                        return;
                    }
                    try {
                        const queuedMsg = await message.reply({ message: t(locale, 'bot.legacy.confirmTag', { source: parts[0], tag: parts[1].startsWith('#') ? parts[1] : `#${parts[1]}` }) });
                            await replyWithJobResult(queuedMsg as Api.Message, message, enqueueTelegramTagDownload(client, message, senderId, parts[0], parts[1]), 'tag', locale);
                    } catch (error) {
                        await message.reply({ message: t(locale, 'bot.legacy.failed', { mode: t(locale, 'bot.wizard.modeTag'), error: error instanceof Error ? error.message : String(error) }) });
                    }
                    return;
                }

                if (text === '/storage') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleStorage(message, await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/storage_switch' || text === '/switch_storage' || text === '/storage_source') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleStorageSwitch(message);
                    return;
                }

                if (text === '/target' || text.startsWith('/target ')) {
                    await handleTarget(message, text.split(/\s+/).slice(1));
                    return;
                }

                if (text === '/find' || text.startsWith('/find ')) {
                    await handleFind(message, text.split(/\s+/).slice(1), await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/search' || text.startsWith('/search ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleGlobalChannelSearch(message, senderId, text.slice('/search'.length), await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/list' || text.startsWith('/list ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleList(message, text.split(/\s+/).slice(1), await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text.startsWith('/delete ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    const args = text.split(' ').slice(1);
                    await handleDelete(message, args);
                    return;
                }

                if (text === '/notifications' || text.startsWith('/notifications ')) {
                    try {
                        await handleNotifications(message, text.split(/\s+/).slice(1), await getTelegramUserLocaleOrDefault(senderId));
                    } catch (error) {
                        await message.reply({ message: `❌ 通知设置失败：${(error as Error).message}` });
                    }
                    return;
                }

                if (text === '/status') {
                    await handleStatus(message, await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/update' || text === '/upgrade') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleUpdateCheck(message, await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/tasks' || text === '/task') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleTasks(message, await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/task_pause' || text.startsWith('/task_pause ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handlePauseTasks(message, text.split(/\s+/).slice(1));
                    return;
                }

                if (text === '/task_resume' || text.startsWith('/task_resume ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleResumeTasks(message, text.split(/\s+/).slice(1));
                    return;
                }

                if (text === '/task_cancel' || text.startsWith('/task_cancel ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleCancelTask(message, text.split(/\s+/).slice(1));
                    return;
                }

                if (text === '/tg_retry' || text.startsWith('/tg_retry ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleRetryFailedTasks(message, text.split(/\s+/).slice(1));
                    return;
                }

                if (text === '/stop_tasks' || text === '/stop' || text === '/cancel_tasks') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleStopTasks(message);
                    return;
                }

                if (text === '/download_workers' || text === '/workers') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleDownloadWorkers(message);
                    return;
                }

                if (text === '/file_concurrency' || text === '/file_workers' || text === '/download_files') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleFileConcurrency(message);
                    return;
                }

                if (text === '/path_rules' || text === '/path' || text === '/save_rules') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handlePathRules(message, await getTelegramUserLocaleOrDefault(senderId));
                    return;
                }

                if (text === '/pc') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handlePathClear(message);
                    return;
                }

                if (text.startsWith('/p ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handlePathOnce(message, text.split(/\s+/).slice(1));
                    return;
                }

                if (text === '/ps' || text.startsWith('/ps ')) {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handlePathSession(message, text.split(/\s+/).slice(1));
                    return;
                }

                if (text === '/duplicate_mode' || text === '/duplicate' || text === '/dup') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleDuplicateMode(message);
                    return;
                }

                if (text === '/cleanup_settings' || text === '/cleanup') {
                    if (!(await isAuthenticatedAsync(senderId))) {
                        await message.reply({ message: MSG.AUTH_REQUIRED });
                        return;
                    }
                    await handleCleanupSettings(message);
                    return;
                }

                // Handle 2FA Verification (Setup or Login)
                const userState = userStates.get(senderId);
                if (userState && (userState.state === TelegramUserState.WAITING_2FA_SETUP || userState.state === TelegramUserState.WAITING_2FA_LOGIN)) {
                    // Try to extract 6 digit code from text (allow spaces or dashes)
                    const cleanText = text.replace(/[\s-]/g, '');
                    if (/^\d{6}$/.test(cleanText)) {
                        const verified = await verifyTOTP(cleanText);

                        if (verified) {
                            if (userState.state === TelegramUserState.WAITING_2FA_SETUP) {
                                if (!(await isAuthenticatedAsync(senderId))) {
                                    userStates.delete(senderId);
                                    await message.reply({ message: MSG.AUTH_REQUIRED });
                                    return;
                                }
                                await activate2FA();
                                await message.reply({ message: MSG.AUTH_2FA_ACTIVATED });
                            } else {
                                await persistAuthenticatedUser(senderId);
                                await message.reply({ message: MSG.AUTH_2FA_LOGIN_OK });
                            }

                            // Clean up sensitive messages
                            try {
                                const messagesToDelete = [message.id]; // User's code message
                                if (userState.qrMessageId) messagesToDelete.push(userState.qrMessageId);
                                if (userState.promptMessageId) messagesToDelete.push(userState.promptMessageId);

                                await client.deleteMessages(chatId, messagesToDelete, { revoke: true });
                            } catch (e) {
                                console.error('🤖 删除 2FA 相关消息失败:', e);
                            }

                            userStates.delete(senderId);
                            return;
                        } else {
                            const errorMsg = await message.reply({ message: MSG.AUTH_2FA_WRONG });

                            // Delete invalid code message and error message potentially? 
                            // Let's at least delete user message
                            try {
                                await client.deleteMessages(chatId, [message.id], { revoke: true });
                            } catch (e) { }
                            return;
                        }
                    }
                }

                // File Handling
                if (message.media) {
                    // 处理文件上传
                    await handleFileUpload(client, event);
                    return;
                }

                // AI Assistant conversational search & download
                if (text && (await isAuthenticatedAsync(senderId))) {
                    const aiConfig = await getAiAssistantConfig();
                    if (aiConfig.enabled) {
                        const locale = await getTelegramUserLocaleOrDefault(senderId);
                        if (text === '/ai' || text.startsWith('/ai ')) {
                            await handleAiAssistantMessage(message, senderId, text.slice('/ai'.length), locale);
                            return;
                        }
                        if (text.startsWith('/noai ')) {
                            await handleGlobalChannelSearch(message, senderId, text.slice('/noai '.length), locale);
                            return;
                        }
                        if (aiConfig.globalMode && !text.startsWith('/')) {
                            await handleAiAssistantMessage(message, senderId, text, locale);
                            return;
                        }
                    }
                }

                // Unauthenticated User Text
                if (!(await isAuthenticatedAsync(senderId)) && text && !text.startsWith('/')) {
                    await message.reply({ message: MSG.UNKNOWN_TEXT });
                }
            } catch (error) {
                console.error('🤖 处理消息时发生意外错误:', error);
            }
        }, new NewMessage({ incoming: true }));

        // Handle Callbacks
        client.addEventHandler(async (update: Api.TypeUpdate) => {
            if (update.className === 'UpdateBotCallbackQuery') {
                if (!client) return;
                const activeClient = client;
                const callbackUpdate = update as Api.UpdateBotCallbackQuery;
                const data = Buffer.from(callbackUpdate.data || []).toString('utf-8');

                if (data.startsWith('cv_')) {
                    await handleCommentVideoChoice(callbackUpdate, data);
                    return;
                }

                if (data.startsWith('ag_')) {
                    await handleAlbumSelectionChoice(callbackUpdate, data);
                    return;
                }

                if (data.startsWith('folders_')) {
                    await handleTelegramFolderCallback(activeClient, callbackUpdate, data);
                    return;
                }

                if (data.startsWith('linkfolder_')) {
                    await handleLinkFolderChoice(callbackUpdate, data);
                    return;
                }

                if (data.startsWith('gsearch_')) {
                    await handleGlobalSearchCallback(callbackUpdate, data);
                    return;
                }

                if (data.startsWith('lang_')) {
                    await handleLanguageSelection(callbackUpdate, data);
                    return;
                }

                if (data.startsWith('home_')) {
                    await handleBotHomeCallback(callbackUpdate, data);
                    return;
                }

                if (data.startsWith('upd_')) {
                    await handleUpdateCallback(callbackUpdate, data);
                    return;
                }

                // 处理密码回调
                if (data.startsWith('pwd_')) {
                    await handlePasswordCallback(callbackUpdate);
                    return;
                }


                // 处理垃圾缓存清理回调
                if (data.startsWith('cleanup_')) {
                    await handleCleanupButtonCallback(callbackUpdate, data);
                    return;
                }

                // 处理并发下载 worker 设置回调
                if (data.startsWith('dw_')) {
                    await handleDownloadWorkersCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理文件级并发设置回调
                if (data.startsWith('fc_')) {
                    await handleFileConcurrencyCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理存储统计/本地文件清理/存储源切换回调
                if (data.startsWith('storage_switch_')) {
                    await handleStorageSwitchCallback(activeClient, callbackUpdate, data);
                    return;
                }

                if (data.startsWith('storage_')) {
                    await handleStorageCleanupCallback(activeClient, callbackUpdate, data);
                    return;
                }
                // 处理文件详情和操作卡回调
                if (data.startsWith('fb_')) {
                    await handleTelegramFileBrowserCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理文件删除二次确认回调
                if (data.startsWith('del_')) {
                    await handleDeleteConfirmCallback(activeClient, callbackUpdate, data);
                    return;
                }


                // 处理当前聊天存储目标快捷按钮
                if (data.startsWith('target_')) {
                    await handleTargetCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理通知偏好快捷按钮
                if (data.startsWith('nt_')) {
                    await handleNotificationsCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理保存路径规则回调
                if (data.startsWith('pr_')) {
                    await handlePathRulesCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理重复文件策略回调
                if (data.startsWith('dm_')) {
                    await handleDuplicateModeCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理频道下载模式选择回调
                if (data.startsWith('tgd_')) {
                    await handleTelegramDownloadModeCallback(callbackUpdate, data);
                    return;
                }

                // 处理频道订阅管理回调
                if (data.startsWith('tsub_')) {
                    await handleTelegramSubscriptionCallback(callbackUpdate, data);
                    return;
                }

                // 处理新版 /tasks 任务中心导航与控制
                if (data.startsWith('tc_')) {
                    await handleTaskCenterCallback(activeClient, callbackUpdate, data);
                    return;
                }

                if (data.startsWith('bulk_task_')) {
                    await handleBulkTaskCancelCallback(activeClient, callbackUpdate, data);
                    return;
                }

                // 处理旧版 /tasks 频道任务队列按钮（兼容历史消息）
                if (data.startsWith('ctq_')) {
                    await handleChannelTaskQueueCallback(activeClient, callbackUpdate, data);
                    return;
                }

                if (data.startsWith('receipt_')) {
                    await handleUploadReceiptCallback(callbackUpdate, data);
                    return;
                }

                // 处理任务队列控制回调
                if (data.startsWith('tq_')) {
                    await handleTaskQueueCallback(callbackUpdate, data);
                    return;
                }

                // 处理自动清理设置回调
                if (data.startsWith('cs_')) {
                    await handleCleanupSettingsCallback(activeClient, callbackUpdate, data);
                    return;
                }
            }
        }, new Raw({}));

        const me: any = await withTelegramClientDeadline(
            client.getMe(),
            10_000,
            'Telegram Bot 身份读取超时，请稍后重试',
        );
        setTelegramBotIdentity({
            username: me?.username ? String(me.username) : null,
            displayName: [me?.firstName, me?.lastName].filter(Boolean).join(' ') || null,
        });
        markTelegramBotReady();

        digestTimer = setInterval(() => {
            if (!client) return;
            void listTelegramNotificationDigestScopes().then(scopes => Promise.all(scopes.map(scope =>
                flushTelegramNotificationDigest(scope.userId, scope.chatId, {
                    send: async (chatId, message) => { await client!.sendMessage(chatId, { message }); },
                }).catch(() => 0),
            ))).catch(() => undefined);
        }, 60_000);
        digestTimer.unref?.();
        console.log('🤖 Telegram Bot 启动成功! (最大 2GB，账号级下载器不受此限制)');

    } catch (error) {
        if (digestTimer) clearInterval(digestTimer);
        digestTimer = null;

        const failedClient = client;
        client = null;
        if (failedClient) {
            await failedClient.disconnect().catch(() => undefined);
            await failedClient.destroy().catch(() => undefined);
        }
        const status = classifyTelegramBotStartupError(error);
        const message = error instanceof Error ? error.message : String(error);
        markTelegramBotError(
            status,
            message,
            status === 'auth_failed' ? 'Telegram Bot Token 已失效，请在网页端更换凭证' : '检查网络与后端日志后重试',
        );
        console.error('🤖 Telegram Bot 启动失败:', error);
        throw error;
    }
}

async function withTelegramClientDeadline<T>(operation: Promise<T>, timeoutMs: number, message: string): Promise<T> {
    return withTelegramOperationDeadline(operation, timeoutMs, message);
}

async function stopTelegramBotInternal(): Promise<void> {
    cancelTelegramBotPostStartup();
    const activeClient = client;
    if (digestTimer) clearInterval(digestTimer);
    digestTimer = null;

    await stopTelegramBackgroundWorkers();
    client = null;
    if (activeClient) {
        await activeClient.disconnect().catch(() => undefined);
        await activeClient.destroy().catch(() => undefined);
    }
    resetTelegramBotStatus(false);
}

export interface TelegramBotLifecycleControls {
    stop(): Promise<void>;
    restart(credentialsOverride?: TelegramBotCredentials): Promise<void>;
}

export function withTelegramBotLifecycle<T>(operation: (controls: TelegramBotLifecycleControls) => Promise<T>): Promise<T> {
    const controls: TelegramBotLifecycleControls = {
        stop: () => stopTelegramBotInternal(),
        restart: async (credentialsOverride?: TelegramBotCredentials) => {
            // Explicit Web/API replacement restarts only the Bot. Existing user
            // downloader sessions are left untouched. Background workers resume
            // only after the same isolation window, without reconnecting users.
            await stopTelegramBotInternal();
            await initTelegramBot(credentialsOverride);
            scheduleTelegramBotPostStartup(async () => undefined);
        },
    };
    botGeneration += 1;
    const result = botLifecycle.catch(() => undefined).then(() => operation(controls));
    botLifecycle = result.then(() => undefined, () => undefined);
    return result;
}

let stuckRebuildRunning = false;
/**
 * Rebuild a Bot client that is connected but gets no replies. A rebuild during
 * an outage fails, so retry until it succeeds or someone else stops/replaces
 * the Bot (the generation check), instead of leaving the Bot offline.
 */
async function rebuildStuckTelegramBot(): Promise<void> {
    if (stuckRebuildRunning) return;
    stuckRebuildRunning = true;
    try {
        for (let attempt = 1; attempt <= 30; attempt++) {
            const generation = botGeneration;
            try {
                console.warn(`🤖 Telegram Bot 已连接但无响应，正在重建客户端（第 ${attempt} 次）`);
                await restartTelegramBot();
                console.log('🤖 Telegram Bot 客户端已重建');
                return;
            } catch (error) {
                console.error('🤖 Telegram Bot 重建失败，稍后重试:', error instanceof Error ? error.message : error);
            }
            await new Promise(resolve => setTimeout(resolve, 60_000).unref?.());
            // Someone restarted or stopped the Bot meanwhile: their choice wins.
            if (botGeneration !== generation + 1 || client) return;
        }
    } finally {
        stuckRebuildRunning = false;
    }
}

export async function stopTelegramBot(): Promise<void> {
    return withTelegramBotLifecycle(controls => controls.stop());
}

export async function restartTelegramBot(credentialsOverride?: TelegramBotCredentials): Promise<void> {
    return withTelegramBotLifecycle(controls => controls.restart(credentialsOverride));
}

export async function sendUpdateNotificationToUser(userId: number, message: string): Promise<void> {
    if (!client || !client.connected || getTelegramBotStatus().status !== 'ready') {
        throw new Error('Telegram Bot 当前离线');
    }
    const locale = await getTelegramUserLocaleOrDefault(userId);
    await client.sendMessage(userId, { message: t(locale, 'bot.notification.passthrough', { message }) });
}

// 发送安全通知给所有已认证用户
export async function sendSecurityNotification(message: string): Promise<void> {
    if (!client || !client.connected) {
        console.warn('⚠️ Telegram Client 未连接，无法发送安全通知');
        return;
    }

    const allowedUsers = await getConfiguredTelegramAllowedUsers();
    if (allowedUsers.length === 0) return;
    const { recipients } = await reconcileTelegramAllowedUsers(allowedUsers);
    for (const userId of recipients) {
        try {
            const locale = await getTelegramUserLocaleOrDefault(userId);
            await client.sendMessage(userId, { message: t(locale, 'bot.notification.securityLogin', { message }) });
        } catch (e) {
            console.error(`🤖 向用户 ${userId} 发送通知失败:`, e);
        }
    }
}

export default { initTelegramBot, restartTelegramBot, stopTelegramBot, sendSecurityNotification, sendUpdateNotificationToUser };
