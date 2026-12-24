import type { ThumbnailIpcResult } from '@shared/types/ipc';
import { nativeImage, net, session } from 'electron';

import { ipcMain } from '@/lib/utils';

const MIN_SOURCE_SIZE = 100;
const IMAGE_ACCEPT = 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8';

function normalizeImageUrl(src: string) {
    const trimmed = src.trim().replaceAll('&amp;', '&');
    if (!trimmed || trimmed.includes('{$')) return null;

    try {
        const url = new URL(trimmed.startsWith('//') ? `https:${trimmed}` : trimmed);
        if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
    } catch {
        return null;
    }

    return null;
}

function getBrowserUserAgent() {
    return session.defaultSession.getUserAgent().replace(/\sElectron\/\S+/gi, '');
}

function fitSize(sourceWidth: number, sourceHeight: number, maxWidth: number, maxHeight: number) {
    const scale = Math.min(maxWidth / sourceWidth, maxHeight / sourceHeight, 1);
    return {
        width: Math.max(1, Math.round(sourceWidth * scale)),
        height: Math.max(1, Math.round(sourceHeight * scale)),
        scaled: scale < 1,
    };
}

ipcMain.handle('image-create-thumbnail', async (_event, src, width, height): Promise<ThumbnailIpcResult> => {
    try {
        const url = normalizeImageUrl(src);
        if (!url) return { status: 'error' };

        const response = await net.fetch(url, {
            headers: {
                Accept: IMAGE_ACCEPT,
                'User-Agent': getBrowserUserAgent(),
            },
            referrerPolicy: 'strict-origin-when-cross-origin',
        });
        if (!response.ok) return { status: 'error' };

        const mime = response.headers.get('content-type')?.split(';')[0]?.trim() || 'application/octet-stream';
        const buffer = Buffer.from(await response.arrayBuffer());
        const image = nativeImage.createFromBuffer(buffer);

        if (image.isEmpty()) {
            return { status: 'ready', mime, data: new Uint8Array(buffer), resized: false };
        }

        const sourceSize = image.getSize();
        if (sourceSize.width < MIN_SOURCE_SIZE && sourceSize.height < MIN_SOURCE_SIZE) {
            return { status: 'too-small' };
        }

        const target = fitSize(sourceSize.width, sourceSize.height, Math.max(1, width), Math.max(1, height));
        const output = target.scaled ? image.resize({ width: target.width, height: target.height, quality: 'good' }) : image;
        const jpeg = output.toJPEG(82);

        return { status: 'ready', mime: 'image/jpeg', data: new Uint8Array(jpeg), resized: true };
    } catch {
        return { status: 'error' };
    }
});
