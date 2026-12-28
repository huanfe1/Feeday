import { spawn, spawnSync } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { access, mkdir, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

if (!process.env.ELECTRON_MIRROR) {
    process.env.ELECTRON_MIRROR = 'https://npmmirror.com/mirrors/electron/';
}

if (!process.env.ELECTRON_BUILDER_BINARIES_MIRROR) {
    process.env.ELECTRON_BUILDER_BINARIES_MIRROR = 'https://npmmirror.com/mirrors/electron-builder-binaries/';
}

function resolve7zaPath() {
    for (const name of ['builder-util', 'app-builder-lib', 'electron-builder']) {
        try {
            const pkgJson = require.resolve(`${name}/package.json`, { paths: [projectRoot] });
            return createRequire(pkgJson)('7zip-bin').path7za;
        } catch {
            // pnpm may not hoist these packages to the project root
        }
    }

    const electronBuilderRequire = createRequire(require.resolve('electron-builder/package.json', { paths: [projectRoot] }));
    const appBuilderLibRequire = createRequire(electronBuilderRequire.resolve('app-builder-lib/package.json'));
    const builderUtilRequire = createRequire(appBuilderLibRequire.resolve('builder-util/package.json'));
    return builderUtilRequire('7zip-bin').path7za;
}

function getElectronBuilderCacheDir() {
    if (process.env.ELECTRON_BUILDER_CACHE) {
        return path.resolve(process.env.ELECTRON_BUILDER_CACHE);
    }

    if (process.platform === 'win32') {
        return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'electron-builder', 'Cache');
    }

    if (process.platform === 'darwin') {
        return path.join(os.homedir(), 'Library', 'Caches', 'electron-builder');
    }

    return path.join(os.homedir(), '.cache', 'electron-builder');
}

async function pathExists(target) {
    try {
        await access(target);
        return true;
    } catch {
        return false;
    }
}

async function downloadFile(url, dest) {
    const response = await fetch(url, { redirect: 'follow' });
    if (!response.ok || !response.body) {
        throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
    }

    await pipeline(response.body, createWriteStream(dest));
}

async function ensureWinCodeSignCache() {
    if (process.platform !== 'win32') {
        return;
    }

    const cacheDir = path.join(getElectronBuilderCacheDir(), 'winCodeSign');
    const vendorDir = path.join(cacheDir, 'winCodeSign-2.6.0');
    const rceditPath = path.join(vendorDir, 'rcedit-x64.exe');
    if (await pathExists(rceditPath)) {
        return;
    }

    await mkdir(cacheDir, { recursive: true });
    const archivePath = path.join(cacheDir, 'winCodeSign-2.6.0.7z');
    const mirror = process.env.ELECTRON_BUILDER_BINARIES_MIRROR.replace(/\/?$/, '/');
    const url = `${mirror}winCodeSign-2.6.0/winCodeSign-2.6.0.7z`;

    console.log(`  • preparing winCodeSign cache from ${url}`);
    await downloadFile(url, archivePath);

    await rm(vendorDir, { recursive: true, force: true });
    await mkdir(vendorDir, { recursive: true });

    // The archive contains macOS dylib symlinks that Windows cannot create without extra privileges.
    const result = spawnSync(resolve7zaPath(), ['x', '-bd', '-y', `-o${vendorDir}`, archivePath, '-x!darwin', '-x!darwin/*'], {
        stdio: 'inherit',
    });
    if (result.status !== 0) {
        throw new Error(`Failed to extract winCodeSign cache (exit ${result.status ?? 'unknown'})`);
    }

    if (!(await pathExists(rceditPath))) {
        throw new Error(`winCodeSign cache is missing ${rceditPath}`);
    }
}

await ensureWinCodeSignCache();

const cli = require.resolve('electron-builder/cli.js');
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: process.env,
});

child.on('error', error => {
    console.error(error);
    process.exit(1);
});

child.on('exit', (code, signal) => {
    if (signal) {
        process.kill(process.pid, signal);
        return;
    }
    process.exit(code ?? 1);
});
