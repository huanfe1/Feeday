export const DEFAULT_UI_FONT = 'default';
export const FOLLOW_UI_FONT = 'follow';
export const UI_FONT_STORAGE_KEY = 'feeday-ui-font';
export const BODY_FONT_STORAGE_KEY = 'feeday-body-font';

export const DEFAULT_FONT_STACK = `'Inter Variable', 'HarmonyOS Sans SC', 'PingFang SC', sans-serif`;
const FALLBACK_FONT_STACK = `'HarmonyOS Sans SC', 'PingFang SC', sans-serif`;

const FONT_FAMILY_PATTERN = /[^a-zA-Z0-9\u00C0-\u024F\u4e00-\u9fff\u3400-\u4dbf _.-]/g;

type LocalFontData = {
    family: string;
};

declare global {
    interface Window {
        queryLocalFonts?: () => Promise<LocalFontData[]>;
    }
}

export function sanitizeFontFamily(value: string) {
    return value.replace(FONT_FAMILY_PATTERN, '').replace(/\s+/g, ' ').trim();
}

export function isReservedFontValue(value: string) {
    return value === DEFAULT_UI_FONT || value === FOLLOW_UI_FONT;
}

export function normalizeUiFontValue(value: string | null | undefined) {
    if (!value || value === DEFAULT_UI_FONT) return DEFAULT_UI_FONT;
    const sanitized = sanitizeFontFamily(value);
    return sanitized || DEFAULT_UI_FONT;
}

export function normalizeBodyFontValue(value: string | null | undefined) {
    if (!value || value === FOLLOW_UI_FONT) return FOLLOW_UI_FONT;
    if (value === DEFAULT_UI_FONT) return DEFAULT_UI_FONT;
    const sanitized = sanitizeFontFamily(value);
    return sanitized || FOLLOW_UI_FONT;
}

function quoteFontFamily(name: string) {
    return `'${name.replace(/'/g, '')}'`;
}

export function resolveFontStack(value: string) {
    if (!value || value === DEFAULT_UI_FONT || value === FOLLOW_UI_FONT) {
        return DEFAULT_FONT_STACK;
    }

    const sanitized = sanitizeFontFamily(value);
    if (!sanitized) return DEFAULT_FONT_STACK;
    return `${quoteFontFamily(sanitized)}, ${FALLBACK_FONT_STACK}`;
}

function readStoredFont(key: string) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

export function getStoredUiFont() {
    return normalizeUiFontValue(readStoredFont(UI_FONT_STORAGE_KEY));
}

export function getStoredBodyFont() {
    return normalizeBodyFontValue(readStoredFont(BODY_FONT_STORAGE_KEY));
}

export function applyFonts(uiFont = getStoredUiFont(), bodyFont = getStoredBodyFont()) {
    const uiStack = resolveFontStack(uiFont);
    const bodyStack = bodyFont === FOLLOW_UI_FONT ? uiStack : resolveFontStack(bodyFont);
    const root = document.documentElement;

    root.style.setProperty('--font-ui', uiStack);
    root.style.setProperty('--font-sans', uiStack);
    root.style.setProperty('--font-heading', uiStack);
    root.style.setProperty('--font-custom', uiStack);
    root.style.setProperty('--font-body', bodyStack);
}

function uniqueSorted(fonts: string[]) {
    return [...new Set(fonts.map(font => font.trim()).filter(Boolean))].toSorted((a, b) => a.localeCompare(b, 'zh-CN'));
}

let availableFontsPromise: Promise<string[]> | null = null;

async function loadAvailableFonts() {
    try {
        if (typeof window.queryLocalFonts === 'function') {
            const fonts = await window.queryLocalFonts();
            const families = uniqueSorted(fonts.map(font => font.family));
            if (families.length > 0) return families;
        }
    } catch {
        // Fall back to the main-process font list when Local Font Access is unavailable.
    }

    try {
        const fonts = await window.electron.ipcRenderer.invoke('fonts-list');
        return uniqueSorted(fonts);
    } catch {
        return [];
    }
}

export function listAvailableFonts() {
    availableFontsPromise ??= loadAvailableFonts();
    return availableFontsPromise;
}
