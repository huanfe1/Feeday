import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { invalidateAvatarProxyCache } from '@/components/avatar';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { eventBus } from '@/lib/events';
import { BODY_FONT_STORAGE_KEY, DEFAULT_UI_FONT, FOLLOW_UI_FONT, UI_FONT_STORAGE_KEY, applyFonts, normalizeBodyFontValue, normalizeUiFontValue } from '@/lib/fonts';
import { cn } from '@/lib/utils';

import { SettingsField } from './field';
import type { SettingsFieldType, SettingsGroup } from './field';

const groups: SettingsGroup[] = [
    {
        id: 'appearance',
        title: '外观',
        icon: 'i-mingcute-palette-line',
        fields: [
            {
                id: 'theme',
                type: 'select',
                title: '主题',
                section: '颜色',
                description: '调整应用主题',
                options: [
                    { value: 'system', label: '跟随系统' },
                    { value: 'dark', label: '深色' },
                    { value: 'light', label: '浅色' },
                ],
                storage: {
                    type: 'localStorage',
                    key: 'feeday-theme',
                    fallback: 'system',
                    serialize: value => value,
                    deserialize: raw => (raw === 'light' || raw === 'dark' || raw === 'system' ? raw : 'system'),
                },
                onValueChange: value => eventBus.emit('theme-change', value as 'system' | 'dark' | 'light'),
            },
            {
                id: 'uiFont',
                type: 'font',
                title: '界面字体',
                section: '字体',
                description: '设置侧栏、列表和控件等界面文字的字体，可搜索系统字体或输入自定义名称。',
                storage: {
                    type: 'localStorage',
                    key: UI_FONT_STORAGE_KEY,
                    fallback: DEFAULT_UI_FONT,
                    serialize: value => value,
                    deserialize: raw => normalizeUiFontValue(raw),
                },
                onValueChange: () => applyFonts(),
            },
            {
                id: 'bodyFont',
                type: 'font',
                title: '正文字体',
                section: '字体',
                description: '设置文章正文的字体。选择跟随界面字体后，会随界面字体一起变化。',
                allowFollow: true,
                storage: {
                    type: 'localStorage',
                    key: BODY_FONT_STORAGE_KEY,
                    fallback: FOLLOW_UI_FONT,
                    serialize: value => value,
                    deserialize: raw => normalizeBodyFontValue(raw),
                },
                onValueChange: () => applyFonts(),
            },
        ],
    },
    {
        id: 'network',
        title: '网络',
        icon: 'i-mingcute-world-2-line',
        fields: [
            {
                type: 'input',
                id: 'avatarProxy',
                title: '头像代理地址',
                section: '连接',
                description: '设置头像代理地址，避免头像无法显示。',
                placeholder: 'https://unavatar.webp.se/${url}',
                storage: {
                    type: 'localStorage',
                    key: 'feeday-avatar-proxy',
                    fallback: '',
                    serialize: value => value,
                    deserialize: raw => raw ?? '',
                },
                onValueChange: () => invalidateAvatarProxyCache(),
            },
            {
                type: 'input',
                id: 'rsshubSource',
                title: 'RSSHub 源地址',
                section: '连接',
                description: '设置 RSSHub 源地址，避免无法获取 RSS 源。',
                placeholder: 'https://rsshub.app',
                storage: {
                    type: 'db',
                    key: 'rsshubSource',
                    fallback: '',
                },
            },
            {
                type: 'input',
                id: 'proxy',
                title: '代理地址',
                section: '连接',
                description: '设置代理地址，避免无法访问网络。',
                placeholder: 'http://127.0.0.1:7890',
                storage: {
                    type: 'db',
                    key: 'proxy',
                    fallback: '',
                },
            },
        ],
    },
    {
        id: 'data',
        title: '数据',
        icon: 'i-mingcute-file-export-line',
        fields: [
            {
                type: 'button',
                id: 'clearParseFailures',
                title: '清理日志',
                section: '维护',
                description: '清理解析订阅源失败日志文件。',
                label: '清理',
                onClick: async () => {
                    const result = await window.electron.ipcRenderer.invoke('rss-clear-parse-failures');
                    if (result.success) {
                        toast.success(result.message ?? `已清理 ${result.removedFiles} 个日志文件`, { position: 'top-center', richColors: true });
                    } else {
                        toast.error(result.message ?? '清理失败', { position: 'top-center', richColors: true });
                    }
                },
            },
            {
                type: 'button',
                id: 'exportFeeds',
                title: '导出订阅源',
                section: '维护',
                description: '导出订阅源为 OPML 文件。',
                label: '导出',
                onClick: async () => {
                    const result = await window.electron.ipcRenderer.invoke('opml-export-feeds');
                    if (result.canceled) return;
                    if (result.success) {
                        toast.success(result.message, { position: 'top-center', richColors: true });
                    } else {
                        toast.error(result.message ?? '导出失败', { position: 'top-center', richColors: true });
                    }
                },
            },
        ],
    },
];

function fieldMatchesQuery(field: SettingsFieldType, query: string) {
    const haystack = `${field.title} ${field.description ?? ''} ${field.section ?? ''}`.toLowerCase();
    return haystack.includes(query);
}

function groupMatchesQuery(group: SettingsGroup, query: string) {
    if (!query) return true;
    if (group.title.toLowerCase().includes(query)) return true;
    return group.fields.some(field => fieldMatchesQuery(field, query));
}

export default function Settings() {
    const [modalVisible, setModalVisible] = useState(false);
    const [activeGroupId, setActiveGroupId] = useState(groups[0].id);
    const [query, setQuery] = useState('');
    const normalizedQuery = query.trim().toLowerCase();
    const allFields = useMemo(() => groups.flatMap(group => group.fields), []);

    const visibleGroups = useMemo(() => groups.filter(group => groupMatchesQuery(group, normalizedQuery)), [normalizedQuery]);
    const activeGroup = visibleGroups.find(group => group.id === activeGroupId) ?? visibleGroups[0];
    const visibleFields = useMemo(() => {
        if (!activeGroup) return [];
        if (!normalizedQuery || activeGroup.title.toLowerCase().includes(normalizedQuery)) {
            return activeGroup.fields;
        }
        return activeGroup.fields.filter(field => fieldMatchesQuery(field, normalizedQuery));
    }, [activeGroup, normalizedQuery]);

    const closeModal = () => {
        setModalVisible(false);
    };

    const handleOpenChange = (open: boolean) => {
        setModalVisible(open);
        if (!open) {
            setQuery('');
            setActiveGroupId(groups[0].id);
        }
    };

    return (
        <Dialog onOpenChange={handleOpenChange} open={modalVisible}>
            <Tooltip>
                <DialogTrigger render={<Button size="icon" variant="ghost" />}>
                    <TooltipTrigger render={<i className="i-mingcute-settings-3-fill text-lg opacity-75" />} />
                </DialogTrigger>
                <TooltipContent sideOffset={10}>
                    <p>设置</p>
                </TooltipContent>
            </Tooltip>
            <DialogContent className="flex h-[42rem] max-h-[calc(100%-3rem)] w-full flex-row gap-0 overflow-hidden p-0 sm:max-w-6xl" finalFocus={closeModal}>
                <DialogHeader className="sr-only">
                    <DialogTitle>设置</DialogTitle>
                    <DialogDescription>调整外观、字体、网络和数据相关选项。</DialogDescription>
                </DialogHeader>
                <aside className="bg-muted/40 flex w-52 shrink-0 flex-col gap-3 border-r p-3">
                    <search>
                        <div className="relative">
                            <i className="i-mingcute-search-line text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" aria-hidden />
                            <Input
                                className="pl-8"
                                aria-label="搜索设置"
                                autoCapitalize="none"
                                autoCorrect="off"
                                onChange={event => setQuery(event.target.value)}
                                placeholder="搜索设置"
                                spellCheck={false}
                                type="search"
                                value={query}
                            />
                        </div>
                    </search>
                    <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" aria-label="设置分类">
                        {visibleGroups.map(group => {
                            const isActive = activeGroup?.id === group.id;
                            return (
                                <button
                                    className={cn(
                                        'flex items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm',
                                        isActive ? 'bg-sidebar-accent font-medium shadow-xs' : 'text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground',
                                    )}
                                    aria-current={isActive ? 'page' : undefined}
                                    key={group.id}
                                    onClick={() => setActiveGroupId(group.id)}
                                    type="button"
                                >
                                    <i className={cn(group.icon, 'size-4')} aria-hidden />
                                    {group.title}
                                </button>
                            );
                        })}
                    </nav>
                </aside>
                <section className="flex min-w-0 flex-1 flex-col">
                    <ScrollArea className="min-h-0 flex-1">
                        <div className="flex flex-col gap-6 px-8 py-6 pr-14">
                            <h2 className="font-heading text-lg font-medium">{activeGroup?.title ?? '设置'}</h2>
                            {visibleFields.length > 0 ? (
                                <SettingsField fields={allFields} visibleFields={visibleFields} />
                            ) : (
                                <p className="text-muted-foreground py-8 text-sm">没有匹配的设置</p>
                            )}
                        </div>
                    </ScrollArea>
                </section>
            </DialogContent>
        </Dialog>
    );
}
