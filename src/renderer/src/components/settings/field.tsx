import type { SettingsSchema } from '@shared/types/settings';
import { useEffect, useMemo, useState } from 'react';

import Switch from '@/components/switch';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';

import { FontPicker } from './font-picker';

type KeysByType<TValue> = {
    [K in keyof SettingsSchema]-?: SettingsSchema[K] extends TValue ? K : never;
}[keyof SettingsSchema];

type StorageTarget<TValue> =
    | {
          type: 'db';
          key: KeysByType<TValue>;
          fallback?: TValue;
      }
    | {
          type: 'localStorage';
          key: string;
          fallback?: TValue;
          serialize?: (value: TValue) => string;
          deserialize?: (raw: string | null) => TValue | undefined;
      };

type ChangeContext = {
    schema: SettingsFieldType[];
};

interface BaseSettingField<TType extends string, TValue> {
    id: string;
    type: TType;
    title: string;
    description?: string;
    section?: string;
    disabled?: boolean;
    storage: StorageTarget<TValue>;
    onValueChange?: (value: TValue, context: ChangeContext) => void | Promise<void>;
}

export interface InputSettingField extends BaseSettingField<'input', string> {
    placeholder?: string;
}

export interface TextareaSettingField extends BaseSettingField<'textarea', string> {
    placeholder?: string;
    rows?: number;
}

export interface SwitchSettingField extends BaseSettingField<'switch', boolean> {}

export interface SelectSettingField extends BaseSettingField<'select', string> {
    placeholder?: string;
    options: Array<{
        label: string;
        value: string;
    }>;
}

export interface FontSettingField extends BaseSettingField<'font', string> {
    allowFollow?: boolean;
    placeholder?: string;
}

export interface ButtonSettingField {
    id: string;
    type: 'button';
    title: string;
    description?: string;
    section?: string;
    label: React.ReactNode;
    variant?: React.ComponentProps<typeof Button>['variant'];
    disabled?: boolean;
    onClick: () => void | Promise<void>;
}

export type SettingsFieldType = InputSettingField | TextareaSettingField | SwitchSettingField | SelectSettingField | FontSettingField | ButtonSettingField;
export type SettingsGroup = {
    id: string;
    title: string;
    icon: string;
    fields: SettingsFieldType[];
};
type ValueSettingField = InputSettingField | TextareaSettingField | SwitchSettingField | SelectSettingField | FontSettingField;

type FieldValueMap = Record<string, string | boolean | undefined>;

function safeReadLocalStorage<TValue>(storage: Extract<StorageTarget<TValue>, { type: 'localStorage' }>): TValue | undefined {
    try {
        if (storage.deserialize) {
            return storage.deserialize(localStorage.getItem(storage.key));
        }

        const raw = localStorage.getItem(storage.key);
        if (raw == null) {
            return undefined;
        }

        try {
            return JSON.parse(raw) as TValue;
        } catch {
            return raw as TValue;
        }
    } catch {
        return undefined;
    }
}

function safeWriteLocalStorage<TValue>(storage: Extract<StorageTarget<TValue>, { type: 'localStorage' }>, value: TValue): void {
    try {
        const serialized = storage.serialize ? storage.serialize(value) : JSON.stringify(value);
        localStorage.setItem(storage.key, serialized);
    } catch {
        // Ignore localStorage write errors (private mode/quota exceeded).
    }
}

async function readStorageValue<TValue>(storage: StorageTarget<TValue>): Promise<TValue | undefined> {
    if (storage.type === 'db') {
        const data = await window.electron.ipcRenderer.invoke('settings-get', storage.key);
        return (data as TValue | undefined) ?? storage.fallback;
    }

    const localValue = safeReadLocalStorage(storage);
    return localValue ?? storage.fallback;
}

async function writeStorageValue<TValue>(storage: StorageTarget<TValue>, value: TValue): Promise<void> {
    if (storage.type === 'db') {
        await window.electron.ipcRenderer.invoke('settings-update', storage.key, value as SettingsSchema[typeof storage.key]);
        return;
    }

    safeWriteLocalStorage(storage, value);
}

function hasStorageField(field: SettingsFieldType): field is ValueSettingField {
    return field.type !== 'button';
}

function groupFieldsBySection(fields: SettingsFieldType[]) {
    const sections: Array<{ title?: string; fields: SettingsFieldType[] }> = [];

    for (const field of fields) {
        const title = field.section;
        const current = sections[sections.length - 1];
        if (current && current.title === title) {
            current.fields.push(field);
            continue;
        }
        sections.push({ title, fields: [field] });
    }

    return sections;
}

const rowFieldClassName = 'items-center gap-6 px-5 py-4 has-[>[data-slot=field-content]]:items-center';

export function SettingsField({ fields, visibleFields }: { fields: SettingsFieldType[]; visibleFields: SettingsFieldType[] }) {
    const [values, setValues] = useState<FieldValueMap>({});
    const schemaContext = useMemo<ChangeContext>(() => ({ schema: fields }), [fields]);

    useEffect(() => {
        let active = true;

        async function loadValues() {
            const entries = await Promise.all(
                fields.filter(hasStorageField).map(async field => {
                    const value = field.type === 'switch' ? await readStorageValue<boolean>(field.storage) : await readStorageValue<string>(field.storage);
                    return [field.id, value] as const;
                }),
            );

            if (!active) return;
            setValues(Object.fromEntries(entries));
        }

        void loadValues();
        return () => {
            active = false;
        };
    }, [fields]);

    async function updateValue(field: ValueSettingField, value: string | boolean) {
        setValues(prev => ({ ...prev, [field.id]: value }));

        if (field.type === 'switch') {
            const normalized = Boolean(value);
            await writeStorageValue<boolean>(field.storage, normalized);
            await field.onValueChange?.(normalized, schemaContext);
            return;
        }

        const normalized = String(value);
        await writeStorageValue<string>(field.storage, normalized);
        await field.onValueChange?.(normalized, schemaContext);
    }

    const sections = groupFieldsBySection(visibleFields);

    return (
        <div className="flex flex-col gap-6">
            {sections.map(section => (
                <section className="flex flex-col gap-2.5" key={section.title ?? section.fields[0]?.id}>
                    {section.title ? <h3 className="text-muted-foreground px-1 text-sm">{section.title}</h3> : null}
                    <Card className="gap-0 py-0 shadow-none">
                        <CardContent className="gap-0 px-0">
                            <FieldGroup className="gap-0">
                                {section.fields.map((field, index) => (
                                    <div key={field.id}>
                                        {index > 0 ? <Separator /> : null}
                                        {field.type === 'button' ? (
                                            <Field className={rowFieldClassName} orientation="horizontal">
                                                <FieldContent className="min-w-0">
                                                    <FieldLabel>{field.title}</FieldLabel>
                                                    {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
                                                </FieldContent>
                                                <Button className="shrink-0" disabled={field.disabled} onClick={() => void field.onClick()} variant={field.variant ?? 'outline'}>
                                                    {field.label}
                                                </Button>
                                            </Field>
                                        ) : null}
                                        {field.type === 'input' ? (
                                            <Field className={rowFieldClassName} orientation="horizontal">
                                                <FieldContent className="min-w-0">
                                                    <FieldLabel htmlFor={field.id}>{field.title}</FieldLabel>
                                                    {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
                                                </FieldContent>
                                                <Input
                                                    className="w-56 shrink-0"
                                                    id={field.id}
                                                    disabled={field.disabled}
                                                    onChange={event => void updateValue(field, event.target.value)}
                                                    placeholder={field.placeholder}
                                                    type="text"
                                                    value={typeof values[field.id] === 'string' ? (values[field.id] as string) : ''}
                                                />
                                            </Field>
                                        ) : null}
                                        {field.type === 'textarea' ? (
                                            <Field className="px-5 py-4">
                                                <FieldLabel htmlFor={field.id}>{field.title}</FieldLabel>
                                                {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
                                                <Textarea
                                                    className="resize-y"
                                                    id={field.id}
                                                    disabled={field.disabled}
                                                    onChange={event => void updateValue(field, event.target.value)}
                                                    placeholder={field.placeholder}
                                                    rows={field.rows ?? 3}
                                                    value={typeof values[field.id] === 'string' ? (values[field.id] as string) : ''}
                                                />
                                            </Field>
                                        ) : null}
                                        {field.type === 'select' ? (
                                            <Field className={rowFieldClassName} orientation="horizontal">
                                                <FieldContent className="min-w-0">
                                                    <FieldLabel htmlFor={field.id}>{field.title}</FieldLabel>
                                                    {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
                                                </FieldContent>
                                                <Select
                                                    disabled={field.disabled}
                                                    items={Object.fromEntries(field.options.map(option => [option.value, option.label]))}
                                                    onValueChange={next => next != null && void updateValue(field, next)}
                                                    value={typeof values[field.id] === 'string' ? (values[field.id] as string) : ''}
                                                >
                                                    <SelectTrigger className="w-40 shrink-0">
                                                        <SelectValue placeholder={field.placeholder} />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectGroup>
                                                            {field.options.map(option => (
                                                                <SelectItem key={option.value} value={option.value}>
                                                                    {option.label}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectGroup>
                                                    </SelectContent>
                                                </Select>
                                            </Field>
                                        ) : null}
                                        {field.type === 'font' ? (
                                            <Field className={rowFieldClassName} orientation="horizontal">
                                                <FieldContent className="min-w-0">
                                                    <FieldLabel htmlFor={field.id}>{field.title}</FieldLabel>
                                                    {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
                                                </FieldContent>
                                                <FontPicker
                                                    id={field.id}
                                                    allowFollow={field.allowFollow}
                                                    disabled={field.disabled}
                                                    onValueChange={next => void updateValue(field, next)}
                                                    value={typeof values[field.id] === 'string' ? (values[field.id] as string) : ''}
                                                />
                                            </Field>
                                        ) : null}
                                        {field.type === 'switch' ? (
                                            <Field className={rowFieldClassName} orientation="horizontal">
                                                <FieldContent className="min-w-0">
                                                    <FieldLabel htmlFor={field.id}>{field.title}</FieldLabel>
                                                    {field.description ? <FieldDescription>{field.description}</FieldDescription> : null}
                                                </FieldContent>
                                                <Switch
                                                    defaultChecked={Boolean(values[field.id])}
                                                    key={`${field.id}-${values[field.id] ? '1' : '0'}`}
                                                    onCheckedChange={next => void updateValue(field, next)}
                                                />
                                            </Field>
                                        ) : null}
                                    </div>
                                ))}
                            </FieldGroup>
                        </CardContent>
                    </Card>
                </section>
            ))}
        </div>
    );
}
