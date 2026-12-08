import React, { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Folder, Settings, Menu, X, Star, LogOut, ListChecks, ListFilter, Monitor, Moon, Sun, UploadCloud, ExternalLink, Sparkles, LayoutDashboard, Search, Layers } from "lucide-react";
import { Button } from "../ui/Button";
import { cn } from "../../lib/utils";
import { useTranslation } from "react-i18next";
import { StorageWidget } from "../ui/StorageWidget";
import { LanguageToggle } from "../ui/LanguageToggle";
import { Tooltip, TooltipProvider } from "../ui/Tooltip";
import fileApi, { type StorageStats, type UpdateStatus } from "../../services/api";
import { useTheme } from "../../hooks/useTheme";

const HeaderThemeSwitch = () => {
    const { theme, setTheme } = useTheme();
    const { t } = useTranslation();
    const options = [
        { value: "light" as const, label: t('settings.general.themeLight'), icon: Sun },
        { value: "dark" as const, label: t('settings.general.themeDark'), icon: Moon },
        { value: "system" as const, label: t('settings.general.themeSystem'), icon: Monitor },
    ];
    return (
        <div data-testid="header-theme-switch" className="mp-glass-popup flex items-center gap-0.5 rounded-xl p-1" role="group" aria-label={t('settings.general.theme')}>
            {options.map(option => {
                const Icon = option.icon;
                const selected = theme === option.value;
                return (
                    <Tooltip key={option.value} content={option.label}>
                        <button
                            type="button"
                            className={cn(
                                "flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-all duration-[180ms] hover:bg-primary/[0.08] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                                selected && "bg-primary/15 text-primary shadow-sm dark:bg-primary/25 dark:text-primary-foreground",
                            )}
                            onClick={() => setTheme(option.value)}
                            aria-label={option.label}
                            aria-pressed={selected}
                        >
                            <Icon className="h-4 w-4" />
                        </button>
                    </Tooltip>
                );
            })}
        </div>
    );
};

const HeaderGlassToggle = () => {
    const { glass, setGlass } = useTheme();
    const { t } = useTranslation();
    const label = glass ? t('settings.general.liquidGlassOn') : t('settings.general.liquidGlassOff');
    return (
        <Tooltip content={label}>
            <button
                type="button"
                data-testid="header-glass-toggle"
                onClick={() => setGlass(!glass)}
                aria-label={label}
                aria-pressed={glass}
                className={cn(
                    "mp-glass-popup flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-[180ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                    glass
                        ? "text-primary ring-1 ring-primary/30"
                        : "text-muted-foreground hover:text-foreground",
                )}
            >
                <Layers className="h-4 w-4" />
            </button>
        </Tooltip>
    );
};

interface SidebarItemProps {
    icon: React.ElementType;
    label: string;
    isActive?: boolean;
    href: string;
    onNavigate?: () => void;
    collapsed?: boolean;
}

const SidebarItem = ({ icon: Icon, label, isActive, href, onNavigate, collapsed }: SidebarItemProps) => {
    return (
        <a
            href={href}
            aria-current={isActive ? 'page' : undefined}
            onClick={(event) => { if (onNavigate) { event.preventDefault(); onNavigate(); } }}
            className={cn(
                "group relative flex h-10 w-full items-center gap-3 rounded-[10px] text-[14px] transition-all duration-[180ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                collapsed ? "justify-center px-2" : "px-3.5",
                isActive
                    ? "mp-nav-active font-semibold"
                    : "text-foreground/80 hover:bg-primary/[0.06] hover:text-foreground",
            )}
        >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span className="flex-1 truncate text-left">{label}</span>}
        </a>
    );
};

export const AppLayout = ({ children, activeCategory, onCategoryChange, storageStats, onLogout }: { children: React.ReactNode; activeCategory: string; onCategoryChange?: (category: string) => void; storageStats?: StorageStats | null; onLogout?: () => void | Promise<void> }) => {
    const [isSidebarOpen, setIsSidebarOpen] = useState(true);
    const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
    const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
    const [dismissedRelease, setDismissedRelease] = useState<string | null>(null);

    useEffect(() => {
        let active = true;
        const applyStatus = (status: UpdateStatus) => {
            if (!active) return;
            setUpdateStatus(status);
            if (!status.latestVersion) {
                setDismissedRelease(null);
                return;
            }
            try {
                setDismissedRelease(window.localStorage.getItem(`tgvault:update-dismissed:${status.latestVersion}`));
            } catch {
                setDismissedRelease(null);
            }
        };
        const loadStatus = () => { void fileApi.getUpdateStatus().then(applyStatus).catch(() => undefined); };
        const handleStatusEvent = (event: Event) => {
            const status = (event as CustomEvent<UpdateStatus>).detail;
            if (status) applyStatus(status);
        };
        const handleVisibility = () => { if (document.visibilityState === 'visible') loadStatus(); };
        loadStatus();
        const timer = window.setInterval(loadStatus, 15 * 60 * 1000);
        window.addEventListener('tgvault:update-status', handleStatusEvent);
        document.addEventListener('visibilitychange', handleVisibility);
        return () => {
            active = false;
            window.clearInterval(timer);
            window.removeEventListener('tgvault:update-status', handleStatusEvent);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, []);

    const dismissUpdate = () => {
        if (!updateStatus?.latestVersion) return;
        const key = `tgvault:update-dismissed:${updateStatus.latestVersion}`;
        try { window.localStorage.setItem(key, 'true'); } catch { /* memory-only dismissal remains available */ }
        setDismissedRelease('true');
    };
    const showUpdateBanner = Boolean(updateStatus?.updateAvailable && updateStatus.latestVersion && updateStatus.releaseUrl && dismissedRelease !== 'true');

    const { t } = useTranslation();

    const handleTabClick = (id: string) => {
        onCategoryChange?.(id);
        setIsMobileMenuOpen(false); // Close mobile menu on selection
    };

    const navGroups = [
        { id: "overview", label: t("sidebar.groups.overview"), items: [
            { id: "dashboard", href: "/dashboard", icon: LayoutDashboard, label: t("sidebar.dashboard") },
        ] },
        { id: "transfer", label: t("sidebar.groups.transfer"), items: [
            { id: "upload", href: "/", icon: UploadCloud, label: t("sidebar.uploadCenter") },
            { id: "tasks", href: "/tasks", icon: ListChecks, label: t("sidebar.tasks") },
            { id: "subscriptions", href: "/subscriptions", icon: ListFilter, label: t('sidebar.subscriptions') },
            { id: "search", href: "/search", icon: Search, label: t('sidebar.channelSearch') },
        ] },
        { id: "files", label: t("sidebar.groups.files"), items: [
            { id: "all", href: "/files", icon: Folder, label: t("sidebar.files") },
            { id: "favorites", href: "/files/favorites", icon: Star, label: t("sidebar.favorites") },
        ] },
        { id: "system", label: t("sidebar.groups.system"), items: [
            { id: "settings", href: "/settings/general", icon: Settings, label: t("sidebar.settings") },
        ] },
    ];
    const categories = navGroups.flatMap(group => group.items);
    // Phone bottom bar keeps the four most used destinations; the rest stay in the drawer.
    const bottomNavIds = ["dashboard", "all", "tasks", "settings"];

    const renderSidebarContent = (mobile = false) => {
        const collapsed = !mobile && !isSidebarOpen;

        return (
            <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
                <nav aria-label={t('sidebar.navigation')} className={cn("flex-1 overflow-y-auto scrollbar-hide", mobile ? "" : "px-4 py-4")}>
                    {navGroups.map((group, index) => (
                        <div key={group.id} className={cn("space-y-1", index > 0 && "mt-5")}>
                            {collapsed
                                ? index > 0 && <div className="mx-3 mb-3 border-t border-border" aria-hidden="true" />
                                : <p className="px-4 pb-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{group.label}</p>}
                            {group.items.map(cat => (
                                <SidebarItem
                                    key={cat.id}
                                    icon={cat.icon}
                                    label={cat.label}
                                    href={cat.href}
                                    isActive={activeCategory === cat.id}
                                    onNavigate={() => handleTabClick(cat.id)}
                                    collapsed={collapsed}
                                />
                            ))}
                        </div>
                    ))}
                </nav>

                {!collapsed && (
                    <div className={cn("shrink-0 border-t border-border", mobile ? "mt-auto pt-4 space-y-4" : "p-4 space-y-4")}>
                        <StorageWidget stats={storageStats} />
                        <div className="flex items-center justify-between">
                            <LanguageToggle />
                            {!mobile && (
                                <Button variant="ghost" size="icon" className="h-8 w-8 ml-auto text-muted-foreground" onClick={() => setIsSidebarOpen(false)} aria-label={t('sidebar.collapse')} title={t('sidebar.collapse')}>
                                    <Menu className="h-4 w-4" />
                                </Button>
                            )}
                        </div>
                        <Button
                            variant="ghost"
                            className="w-full justify-start gap-2 text-muted-foreground hover:text-destructive"
                            onClick={() => void onLogout?.()}
                        >
                            <LogOut className="h-4 w-4" />
                            {t("sidebar.logout")}
                        </Button>
                    </div>
                )}
            </div>
        );
    };

    return (
        <TooltipProvider delayDuration={250}>
        <div className="flex h-screen w-full overflow-hidden bg-transparent font-sans">
            {/* Sidebar - Desktop (MoviePilot V3 Floating Inset Navigation: 8px inset, 16px radius) */}
            <motion.aside
                initial={false}
                animate={{ width: isSidebarOpen ? 256 : 76 }}
                className="mp-glass-nav hidden md:flex m-2 mr-0 h-[calc(100%-1rem)] shrink-0 flex-col rounded-[16px] overflow-hidden transition-all duration-300 ease-[cubic-bezier(0.2,0.8,0.2,1)]"
            >
                <div className="flex h-[68px] items-center px-4 gap-3 justify-between shrink-0">
                    <div className={cn("flex items-center gap-3 overflow-hidden", !isSidebarOpen && "justify-center w-full")}>
                        <img src="/logo-80.webp?v=tg-vault" alt="TG Vault" width="38" height="38" decoding="async" className="h-9 w-9 rounded-xl object-contain shadow-sm" />
                        {isSidebarOpen && (
                            <motion.span
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                className="font-semibold tracking-tight text-lg truncate"
                            >
                                {t("app.title")}
                            </motion.span>
                        )}
                    </div>
                </div>

                {renderSidebarContent(false)}

                {!isSidebarOpen && (
                    <div className="flex flex-col items-center py-4 gap-3 border-t border-border/60">
                        <LanguageToggle compact className="w-14 px-1 [&_svg]:hidden [&_select]:w-full" />
                        <Button variant="ghost" size="icon" onClick={() => setIsSidebarOpen(true)} aria-label={t('sidebar.expand')} title={t('sidebar.expand')}>
                            <Menu className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" title={t("sidebar.logout")} aria-label={t("sidebar.logout")} onClick={() => void onLogout?.()}>
                            <LogOut className="h-4 w-4" />
                        </Button>
                    </div>
                )}
            </motion.aside>

            {/* Mobile Menu Drawer */}
            <AnimatePresence>
                {isMobileMenuOpen && (
                    <>
                        <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setIsMobileMenuOpen(false)}
                            className="mp-glass-scrim fixed inset-0 z-40 md:hidden"
                        />
                        <motion.div
                            initial={{ x: "100%" }}
                            animate={{ x: 0 }}
                            exit={{ x: "100%" }}
                            transition={{ type: "spring", damping: 24, stiffness: 300 }}
                            className="mp-glass-nav fixed inset-y-2 right-2 z-50 w-4/5 max-w-xs rounded-[20px] p-5 shadow-2xl md:hidden flex flex-col"
                        >
                            <div className="flex items-center justify-between mb-6">
                                <div className="flex items-center gap-2.5">
                                    <img src="/logo-80.webp?v=tg-vault" alt="TG Vault" width="38" height="38" decoding="async" className="h-9 w-9 rounded-xl object-contain shadow-sm" />
                                    <span className="font-semibold text-lg">{t("app.title")}</span>
                                </div>
                                <Button size="icon" variant="ghost" onClick={() => setIsMobileMenuOpen(false)} aria-label={t('sidebar.closeNavigation')} title={t('sidebar.closeNavigation')}>
                                    <X className="h-5 w-5" />
                                </Button>
                            </div>

                            {renderSidebarContent(true)}
                        </motion.div>
                    </>
                )}
            </AnimatePresence>

            {/* Main Content */}
            <main className="flex-1 flex flex-col h-full min-h-0 overflow-hidden relative bg-transparent">
                <header data-testid="app-header" className="h-[68px] min-w-0 px-4 sm:px-6 flex items-center justify-between bg-transparent max-md:mp-glass-nav max-md:m-2 max-md:mb-0 max-md:rounded-[16px] transition-all">
                    <div data-testid="mobile-brand" className="flex min-w-0 items-center gap-2.5 md:hidden">
                        <img src="/logo-80.webp?v=tg-vault" alt="TG Vault" width="36" height="36" decoding="async" className="h-9 w-9 shrink-0 rounded-xl object-contain shadow-sm" />
                        <div className="flex min-w-0 flex-col justify-center">
                            <h1 className="text-base font-semibold tracking-tight text-foreground leading-tight">{t("app.title")}</h1>
                            <p className="text-xs text-muted-foreground truncate">{categories.find(c => c.id === activeCategory)?.label || activeCategory}</p>
                        </div>
                    </div>

                    <div data-testid="header-actions" className="ml-auto flex shrink-0 items-center gap-2">
                        <LanguageToggle compact className="max-[420px]:w-[84px] max-[420px]:px-2 max-[420px]:[&_svg]:hidden max-[420px]:[&_select]:w-full max-[420px]:[&_select]:max-w-none" />
                        <div className="max-[420px]:hidden"><HeaderGlassToggle /></div>
                        <div className="max-[420px]:hidden"><HeaderThemeSwitch /></div>
                        <div className="md:hidden">
                            <Button size="icon" variant="ghost" onClick={() => setIsMobileMenuOpen(true)} aria-label={t('sidebar.openNavigation')} title={t('sidebar.openNavigation')}>
                                <Menu className="h-5 w-5" />
                            </Button>
                        </div>
                    </div>
                </header>
                {showUpdateBanner && updateStatus && (
                    <div className="mp-glass-popup mx-4 mt-1 rounded-xl border-[#007AFF]/25 px-4 py-2.5 text-foreground sm:mx-6" role="status">
                        <div className="mx-auto flex max-w-7xl items-start gap-3 sm:items-center">
                            <span className="mt-0.5 rounded-full bg-[#007AFF]/12 p-1.5 text-[#007AFF] dark:bg-[#7C9CC4]/20 dark:text-[#A8C4E6] sm:mt-0"><Sparkles className="h-4 w-4" /></span>
                            <p className="min-w-0 flex-1 text-sm leading-5">
                                <span className="font-semibold">{t('updates.bannerTitle', { latest: updateStatus.latestVersion })}</span>
                                <span className="ml-1 text-muted-foreground">{t('updates.bannerCurrent', { current: updateStatus.currentVersion })}</span>
                            </p>
                            <a href={updateStatus.releaseUrl || '#'} target="_blank" rel="noopener noreferrer" className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold text-[#007AFF] transition-colors hover:bg-[#007AFF]/10 dark:text-[#A8C4E6] dark:hover:bg-[#7C9CC4]/15">
                                {t('updates.viewRelease')} <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                            <button type="button" onClick={dismissUpdate} className="shrink-0 rounded-lg p-1 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground" aria-label={t('updates.dismiss')} title={t('updates.dismiss')}>
                                <X className="h-4 w-4" />
                            </button>
                        </div>
                    </div>
                )}
                <div className="flex-1 overflow-auto p-4 pb-24 sm:px-6 sm:py-5 md:pb-8 scroll-smooth will-change-transform">
                    {children}
                </div>
                <nav data-testid="bottom-nav" aria-label={t('sidebar.navigation')} className="mp-glass-nav fixed inset-x-2 bottom-2 z-30 grid h-16 grid-cols-4 rounded-[16px] pb-[env(safe-area-inset-bottom)] md:hidden">
                    {categories.filter(cat => bottomNavIds.includes(cat.id)).map(cat => {
                        const Icon = cat.icon;
                        const active = activeCategory === cat.id;
                        return (
                            <a
                                key={cat.id}
                                href={cat.href}
                                aria-current={active ? 'page' : undefined}
                                onClick={(event) => { event.preventDefault(); handleTabClick(cat.id); }}
                                className={cn("flex min-w-0 flex-col items-center justify-center gap-1 text-xs transition-colors duration-[180ms] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring", active ? "font-semibold text-primary" : "text-muted-foreground")}
                            >
                                <Icon className="h-5 w-5" />
                                <span className="max-w-full truncate px-1">{cat.label}</span>
                            </a>
                        );
                    })}
                </nav>
            </main>
        </div>
        </TooltipProvider>
    );
};
