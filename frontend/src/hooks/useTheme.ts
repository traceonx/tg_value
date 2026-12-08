import { useEffect, useState } from "react";

export type Theme = "dark" | "light" | "system";

const THEME_KEY = "theme";
const GLASS_KEY = "tgvault:glass";
const APPEARANCE_EVENT = "tgvault:appearance-change";

function readStoredTheme(): Theme {
    if (typeof window !== "undefined" && window.localStorage) {
        const stored = window.localStorage.getItem(THEME_KEY);
        if (stored === "dark" || stored === "light" || stored === "system") {
            return stored;
        }
    }
    return "system";
}

function readStoredGlass(): boolean {
    if (typeof window !== "undefined" && window.localStorage) {
        const stored = window.localStorage.getItem(GLASS_KEY);
        if (stored === "off" || stored === "false") return false;
        if (stored === "on" || stored === "true") return true;
    }
    return true;
}

function applyAppearanceToDocument(theme: Theme, glass: boolean) {
    if (typeof window === "undefined") return;
    const root = window.document.documentElement;
    const resolvedTheme: "dark" | "light" =
        theme === "system"
            ? (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light")
            : theme;

    root.classList.remove("light", "dark");
    root.classList.add(resolvedTheme);
    root.setAttribute("data-theme", resolvedTheme);
    root.setAttribute("data-glass", glass ? "on" : "off");
    root.classList.toggle("glass-enabled", glass);
}

export function useTheme() {
    const [theme, setTheme] = useState<Theme>(readStoredTheme);
    const [glass, setGlass] = useState<boolean>(readStoredGlass);

    useEffect(() => {
        applyAppearanceToDocument(theme, glass);
    }, [theme, glass]);

    useEffect(() => {
        if (typeof window === "undefined") return;
        const onSync = () => {
            setTheme(readStoredTheme());
            setGlass(readStoredGlass());
        };
        const media = window.matchMedia?.("(prefers-color-scheme: dark)");
        const onMediaChange = () => {
            if (readStoredTheme() === "system") {
                applyAppearanceToDocument("system", readStoredGlass());
            }
        };
        window.addEventListener(APPEARANCE_EVENT, onSync);
        media?.addEventListener?.("change", onMediaChange);
        return () => {
            window.removeEventListener(APPEARANCE_EVENT, onSync);
            media?.removeEventListener?.("change", onMediaChange);
        };
    }, []);

    const setThemeAndStore = (next: Theme) => {
        setTheme(next);
        try { window.localStorage.setItem(THEME_KEY, next); } catch { /* ignore */ }
        applyAppearanceToDocument(next, glass);
        window.dispatchEvent(new Event(APPEARANCE_EVENT));
    };

    const setGlassAndStore = (next: boolean) => {
        setGlass(next);
        try { window.localStorage.setItem(GLASS_KEY, next ? "on" : "off"); } catch { /* ignore */ }
        applyAppearanceToDocument(theme, next);
        window.dispatchEvent(new Event(APPEARANCE_EVENT));
    };

    return {
        theme,
        setTheme: setThemeAndStore,
        glass,
        setGlass: setGlassAndStore,
    };
}
