import { t, type TelegramLocale } from '../i18n/telegram.js';

export function commandLabel(command: string, locale: TelegramLocale): string {
    return (menuLabels[locale] || menuLabels.zh)[command] || t(locale, `menu.${command}`);
}

export const menuPanels: Record<string, string[][]> = {
    download: [['tg_link'], ['tg_download']],
    files: [['list', 'find']],
    subscriptions: [['tg_sub', 'tg_subs']],
    settings: [
        ['storage', 'storage_switch'], ['target', 'path_rules'],
        ['download_workers', 'file_concurrency'], ['duplicate_mode', 'notifications'],
        ['status', 'update'], ['language', 'setup_2fa'], ['logout'],
    ],
};

export const menuLabels: Record<string, Record<string, string>> = {
    zh: { search: '频道搜索', download: '下载文件', files: '浏览和搜索文件', subscriptions: '频道订阅', settings: '设置' },
    en: { search: 'Channel search', download: 'Download files', files: 'Browse and search files', subscriptions: 'Channel subscriptions', settings: 'Settings' },
};

export const fileMenuNotes: Record<string, string> = {
    'zh-CN': '本地浏览显示磁盘上的实际文件；搜索和操作目前仅支持项目已登记的文件。',
    en: 'Local browsing shows files on disk. Search and actions currently support only files registered by the project.',
};
