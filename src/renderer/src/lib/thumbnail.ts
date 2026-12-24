import { useEffect, useState } from 'react';

export type ThumbnailResult = { status: 'ready'; url: string; fallback: boolean } | { status: 'too-small' } | { status: 'error' };

const MAX_CACHE_ENTRIES = 240;
const MAX_CONCURRENT = 3;
const MIN_SOURCE_SIZE = 100;

const cache = new Map<string, ThumbnailResult>();
const inflight = new Map<string, Promise<ThumbnailResult>>();
const waitQueue: Array<() => void> = [];
let activeJobs = 0;

function cacheKey(src: string, width: number, height: number) {
    const dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1;
    return `${src}|${width}x${height}|${dpr}`;
}

export function resolveImageSrc(src: string, baseUrl?: string) {
    const trimmed = src.trim().replaceAll('&amp;', '&');
    if (!trimmed || trimmed.includes('{$')) return undefined;
    if (trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;

    try {
        const url = new URL(trimmed.startsWith('//') ? `https:${trimmed}` : trimmed, baseUrl);
        if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'data:' || url.protocol === 'blob:') return url.href;
    } catch {
        return undefined;
    }

    return undefined;
}

function remember(key: string, result: ThumbnailResult) {
    if (cache.has(key)) cache.delete(key);
    cache.set(key, result);

    while (cache.size > MAX_CACHE_ENTRIES) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey == null) break;
        const oldest = cache.get(oldestKey);
        cache.delete(oldestKey);
        if (oldest?.status === 'ready' && !oldest.fallback) URL.revokeObjectURL(oldest.url);
    }
}

function runLimited<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const start = () => {
            activeJobs += 1;
            task()
                .then(resolve, reject)
                .finally(() => {
                    activeJobs -= 1;
                    waitQueue.shift()?.();
                });
        };

        if (activeJobs < MAX_CONCURRENT) start();
        else waitQueue.push(start);
    });
}

function readUint16BE(view: DataView, offset: number) {
    return view.getUint16(offset, false);
}

function readUint16LE(view: DataView, offset: number) {
    return view.getUint16(offset, true);
}

function readSourceSize(buffer: ArrayBuffer): { width: number; height: number } | null {
    if (buffer.byteLength < 16) return null;
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);

    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && buffer.byteLength >= 24) {
        return { width: view.getUint32(16, false), height: view.getUint32(20, false) };
    }

    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && buffer.byteLength >= 10) {
        return { width: readUint16LE(view, 6), height: readUint16LE(view, 8) };
    }

    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
        let offset = 2;
        while (offset + 9 < buffer.byteLength) {
            if (bytes[offset] !== 0xff) {
                offset += 1;
                continue;
            }
            const marker = bytes[offset + 1];
            if (marker === 0xd8 || marker === 0xd9) {
                offset += 2;
                continue;
            }
            const size = readUint16BE(view, offset + 2);
            if (size < 2) break;
            const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
            if (isSof && offset + 8 < buffer.byteLength) {
                return { width: readUint16BE(view, offset + 7), height: readUint16BE(view, offset + 5) };
            }
            offset += 2 + size;
        }
    }

    if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
        if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x20 && buffer.byteLength >= 30) {
            return { width: readUint16LE(view, 26) & 0x3fff, height: readUint16LE(view, 28) & 0x3fff };
        }
        if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x4c && buffer.byteLength >= 25) {
            const bits = view.getUint32(21, true);
            return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
        }
        if (bytes[12] === 0x56 && bytes[13] === 0x50 && bytes[14] === 0x38 && bytes[15] === 0x58 && buffer.byteLength >= 30) {
            const width = 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16);
            const height = 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16);
            return { width, height };
        }
    }

    return null;
}

async function bitmapToObjectUrl(bitmap: ImageBitmap) {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas unavailable');
    ctx.drawImage(bitmap, 0, 0);

    const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(result => (result ? resolve(result) : reject(new Error('toBlob failed'))), 'image/webp', 0.82);
    });

    return URL.createObjectURL(blob);
}

async function decodeResizedBitmap(blob: Blob, maxWidth: number, maxHeight: number) {
    let bitmap = await createImageBitmap(blob, { resizeWidth: maxWidth, resizeQuality: 'low' });
    if (bitmap.height > maxHeight) {
        const resized = await createImageBitmap(bitmap, { resizeHeight: maxHeight, resizeQuality: 'low' });
        bitmap.close();
        bitmap = resized;
    }
    return bitmap;
}

async function decodeBlobThumbnail(blob: Blob, targetWidth: number, targetHeight: number): Promise<ThumbnailResult> {
    if (blob.type === 'image/svg+xml') return { status: 'ready', url: URL.createObjectURL(blob), fallback: false };

    const sourceSize = readSourceSize(await blob.slice(0, 256 * 1024).arrayBuffer());
    if (sourceSize && sourceSize.width < MIN_SOURCE_SIZE && sourceSize.height < MIN_SOURCE_SIZE) {
        return { status: 'too-small' };
    }

    const bitmap = await decodeResizedBitmap(blob, targetWidth, targetHeight);
    try {
        if (bitmap.width < MIN_SOURCE_SIZE && bitmap.height < MIN_SOURCE_SIZE && !sourceSize) {
            return { status: 'too-small' };
        }
        const url = await bitmapToObjectUrl(bitmap);
        return { status: 'ready', url, fallback: false };
    } finally {
        bitmap.close();
    }
}

async function createThumbnail(src: string, width: number, height: number): Promise<ThumbnailResult> {
    const dpr = window.devicePixelRatio || 1;
    const targetWidth = Math.max(1, Math.round(width * dpr));
    const targetHeight = Math.max(1, Math.round(height * dpr));

    if (src.startsWith('data:') || src.startsWith('blob:')) {
        const response = await fetch(src);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return decodeBlobThumbnail(await response.blob(), targetWidth, targetHeight);
    }

    const result = await window.electron.ipcRenderer.invoke('image-create-thumbnail', src, targetWidth, targetHeight);
    if (result.status === 'too-small') return result;
    if (result.status === 'error') return { status: 'ready', url: src, fallback: true };

    const bytes = result.data instanceof Uint8Array ? result.data : new Uint8Array(result.data);
    const blob = new Blob([bytes.slice()], { type: result.mime });
    if (result.resized) return { status: 'ready', url: URL.createObjectURL(blob), fallback: false };
    return decodeBlobThumbnail(blob, targetWidth, targetHeight);
}

export function peekThumbnail(src: string, width: number, height: number) {
    return cache.get(cacheKey(src, width, height));
}

export function loadThumbnail(src: string, width: number, height: number): Promise<ThumbnailResult> {
    const key = cacheKey(src, width, height);
    const cached = cache.get(key);
    if (cached) return Promise.resolve(cached);

    const pending = inflight.get(key);
    if (pending) return pending;

    const promise = runLimited(() => createThumbnail(src, width, height))
        .catch(() => ({ status: 'ready', url: src, fallback: true }) as const)
        .then(result => {
            remember(key, result);
            return result;
        })
        .finally(() => {
            inflight.delete(key);
        });

    inflight.set(key, promise);
    return promise;
}

export function useThumbnail(src: string | undefined, width: number, height: number) {
    const key = src ? cacheKey(src, width, height) : '';
    const cached = src ? peekThumbnail(src, width, height) : undefined;
    const [loaded, setLoaded] = useState<{ key: string; result: ThumbnailResult } | null>(null);

    useEffect(() => {
        if (!src || peekThumbnail(src, width, height)) return;

        let cancelled = false;
        void loadThumbnail(src, width, height).then(next => {
            if (!cancelled) setLoaded({ key: cacheKey(src, width, height), result: next });
        });

        return () => {
            cancelled = true;
        };
    }, [src, width, height]);

    if (!src) return undefined;
    if (cached) return cached;
    if (loaded?.key === key) return loaded.result;
    return undefined;
}
