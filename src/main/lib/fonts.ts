import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

let cachedFonts: string[] | null = null;

function uniqueSorted(fonts: string[]) {
    return [...new Set(fonts.map(font => font.trim()).filter(Boolean))].toSorted((a, b) => a.localeCompare(b, 'zh-CN'));
}

const WINDOWS_STYLE_SUFFIX = /\s+(ExtraBold|ExtraLight|SemiBold|Semibold|SemiLight|Semilight|Bold|Italic|Light|Medium|Thin|Regular)$/i;

function stripWindowsStyleSuffix(name: string) {
    let next = name.trim();
    while (WINDOWS_STYLE_SUFFIX.test(next)) {
        next = next.replace(WINDOWS_STYLE_SUFFIX, '').trim();
    }
    return next;
}

function normalizeWindowsFontName(name: string) {
    if (!/\((TrueType|OpenType)\)\s*$/i.test(name)) return [];

    return name
        .replace(/\s+\((TrueType|OpenType)\)\s*$/i, '')
        .split('&')
        .map(part => stripWindowsStyleSuffix(part))
        .filter(Boolean);
}

async function listWindowsFonts() {
    const script = `
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$paths = @(
  'HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts',
  'HKCU:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\\Fonts'
)
$names = foreach ($path in $paths) {
  if (Test-Path $path) {
    (Get-ItemProperty $path).PSObject.Properties |
      Where-Object { $_.Name -notmatch '^PS' } |
      ForEach-Object { $_.Name }
  }
}
$names | ConvertTo-Json -Compress
`;
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true,
    });
    const parsed = JSON.parse(stdout || '[]') as string | string[];
    const names = Array.isArray(parsed) ? parsed : [parsed];
    return uniqueSorted(names.flatMap(normalizeWindowsFontName));
}

async function listFontconfigFonts() {
    const { stdout } = await execFileAsync('fc-list', [':', 'family'], {
        encoding: 'utf8',
        maxBuffer: 10 * 1024 * 1024,
    });
    return uniqueSorted(stdout.split(/\r?\n/).flatMap(line => line.split(',')));
}

async function listMacFonts() {
    try {
        return await listFontconfigFonts();
    } catch {
        const { stdout } = await execFileAsync('system_profiler', ['SPFontsDataType', '-json'], {
            encoding: 'utf8',
            maxBuffer: 20 * 1024 * 1024,
        });
        const parsed = JSON.parse(stdout) as { SPFontsDataType?: Array<{ _name?: string; typefaces?: Array<{ family?: string }> }> };
        const families = (parsed.SPFontsDataType ?? [])
            .flatMap(font => [font._name, ...(font.typefaces ?? []).map(typeface => typeface.family)])
            .filter((name): name is string => Boolean(name));
        return uniqueSorted(families);
    }
}

export async function listSystemFonts() {
    if (cachedFonts) return cachedFonts;

    try {
        if (process.platform === 'win32') {
            cachedFonts = await listWindowsFonts();
        } else if (process.platform === 'darwin') {
            cachedFonts = await listMacFonts();
        } else {
            cachedFonts = await listFontconfigFonts();
        }
    } catch {
        cachedFonts = [];
    }

    return cachedFonts;
}
