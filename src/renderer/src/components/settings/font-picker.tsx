import { type Virtualizer, useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';

import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList, useComboboxFilteredItems } from '@/components/ui/combobox';
import { DEFAULT_UI_FONT, FOLLOW_UI_FONT, listAvailableFonts, sanitizeFontFamily } from '@/lib/fonts';

type FontOption = {
    value: string;
    label: string;
    custom?: boolean;
    fontFamily?: string;
};

type FontVirtualizer = Virtualizer<HTMLDivElement, Element>;

const DEFAULT_OPTION: FontOption = { value: DEFAULT_UI_FONT, label: '默认' };
const FOLLOW_OPTION: FontOption = { value: FOLLOW_UI_FONT, label: '跟随界面字体' };
const FONT_ITEM_HEIGHT = 32;

function getFontOption(cache: Map<string, FontOption>, font: string) {
    const cached = cache.get(font);
    if (cached) return cached;

    const option: FontOption = {
        value: font,
        label: font,
        fontFamily: `'${font.replace(/'/g, '')}', sans-serif`,
    };
    cache.set(font, option);
    return option;
}

function VirtualizedFontList({ open, virtualizerRef }: { open: boolean; virtualizerRef: React.RefObject<FontVirtualizer | null> }) {
    const filteredItems = useComboboxFilteredItems<FontOption>();
    const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null);

    // eslint-disable-next-line react-hooks/incompatible-library
    const virtualizer = useVirtualizer({
        enabled: open,
        count: filteredItems.length,
        getScrollElement: () => scrollElement,
        estimateSize: () => FONT_ITEM_HEIGHT,
        overscan: 8,
        paddingStart: 4,
        paddingEnd: 4,
    });

    useImperativeHandle(virtualizerRef, () => virtualizer);

    const totalSize = virtualizer.getTotalSize();

    if (filteredItems.length === 0) return null;

    return (
        <div
            className="max-h-[min(18rem,var(--available-height))] overflow-auto overscroll-contain"
            ref={setScrollElement}
            role="presentation"
            style={{ height: `min(18rem, ${totalSize}px)` }}
        >
            <div className="relative w-full" role="presentation" style={{ height: totalSize }}>
                {virtualizer.getVirtualItems().map(virtualItem => {
                    const item = filteredItems[virtualItem.index];
                    if (!item) return null;

                    return (
                        <ComboboxItem
                            aria-posinset={virtualItem.index + 1}
                            aria-setsize={filteredItems.length}
                            data-index={virtualItem.index}
                            index={virtualItem.index}
                            key={virtualItem.key}
                            ref={virtualizer.measureElement}
                            style={{
                                fontFamily: item.fontFamily,
                                height: virtualItem.size,
                                left: 0,
                                position: 'absolute',
                                top: 0,
                                transform: `translateY(${virtualItem.start}px)`,
                                width: '100%',
                            }}
                            value={item}
                        >
                            {item.label}
                        </ComboboxItem>
                    );
                })}
            </div>
        </div>
    );
}

export function FontPicker({
    allowFollow = false,
    disabled,
    id,
    onValueChange,
    value,
}: {
    allowFollow?: boolean;
    disabled?: boolean;
    id: string;
    onValueChange: (value: string) => void;
    value: string;
}) {
    const [systemFonts, setSystemFonts] = useState<string[]>([]);
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);
    const fontOptionCacheRef = useRef(new Map<string, FontOption>());
    const virtualizerRef = useRef<FontVirtualizer | null>(null);

    useEffect(() => {
        let active = true;
        void listAvailableFonts().then(fonts => {
            if (active) setSystemFonts(fonts);
        });
        return () => {
            active = false;
        };
    }, []);

    const selectedOption = useMemo<FontOption>(() => {
        if (allowFollow && value === FOLLOW_UI_FONT) return FOLLOW_OPTION;
        if (!value || value === DEFAULT_UI_FONT) return DEFAULT_OPTION;
        return getFontOption(fontOptionCacheRef.current, value);
    }, [allowFollow, value]);

    const items = useMemo(() => {
        const special = allowFollow ? [FOLLOW_OPTION, DEFAULT_OPTION] : [DEFAULT_OPTION];
        const fonts = systemFonts.map(font => getFontOption(fontOptionCacheRef.current, font));
        if (selectedOption.value !== DEFAULT_UI_FONT && selectedOption.value !== FOLLOW_UI_FONT && !systemFonts.includes(selectedOption.value)) {
            fonts.unshift(selectedOption);
        }

        const customName = sanitizeFontFamily(query);
        const hasExactMatch =
            special.some(option => option.label === customName || option.value === customName) || systemFonts.some(font => font.toLowerCase() === customName.toLowerCase());
        const customOption =
            customName && !hasExactMatch ? [{ value: customName, label: `使用「${customName}」`, custom: true, fontFamily: `'${customName.replace(/'/g, '')}', sans-serif` }] : [];

        return [...customOption, ...special, ...fonts];
    }, [allowFollow, query, selectedOption, systemFonts]);

    return (
        <Combobox
            autoHighlight
            disabled={disabled}
            isItemEqualToValue={(item, selected) => item.value === selected.value}
            itemToStringLabel={item => (item.custom ? item.value : item.label)}
            itemToStringValue={item => item.value}
            items={items}
            onInputValueChange={next => setQuery(next)}
            onItemHighlighted={(item, { reason, index }) => {
                const virtualizer = virtualizerRef.current;
                if (!item || !virtualizer || index < 0) return;

                const isStart = index === 0;
                const isEnd = index === virtualizer.options.count - 1;
                const shouldScroll = reason === 'none' || (reason === 'keyboard' && (isStart || isEnd));
                if (!shouldScroll) return;

                queueMicrotask(() => {
                    virtualizer.scrollToIndex(index, { align: isEnd ? 'start' : 'end' });
                });
            }}
            onOpenChange={setOpen}
            onValueChange={next => {
                if (!next) return;
                onValueChange(next.value);
                setQuery('');
            }}
            open={open}
            value={selectedOption}
            virtualized
        >
            <ComboboxInput className="w-56" id={id} autoCapitalize="none" autoCorrect="off" disabled={disabled} name={id} placeholder="搜索或输入字体" spellCheck={false} />
            <ComboboxContent>
                <ComboboxEmpty>没有匹配的字体，可直接输入名称</ComboboxEmpty>
                <ComboboxList className="max-h-none overflow-visible p-0">
                    <VirtualizedFontList open={open} virtualizerRef={virtualizerRef} />
                </ComboboxList>
            </ComboboxContent>
        </Combobox>
    );
}
