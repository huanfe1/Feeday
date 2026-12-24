import { useFeedStore, useFolderStore, usePostStore } from '@/store';
import { zodResolver } from '@hookform/resolvers/zod';
import type { Podcast } from '@shared/types/database';
import type { FetchFeedPostsResult, FetchFeedResult } from '@shared/types/ipc';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { Button } from '@/components/ui/button';
import { DialogClose, DialogFooter } from '@/components/ui/dialog';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Spinner } from '@/components/ui/spinner';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const FEED_TYPE_RSSHUB = 1;

export function SingleAddFeed({ onClose }: { onClose: () => void }) {
    const [isLoading, setLoading] = useState(false);
    const feedRef = useRef<FetchFeedResult | null>(null);
    const postsRef = useRef<FetchFeedPostsResult[]>([]);
    const isMountedRef = useRef(true);
    const folders = useFolderStore(state => state.folders);
    const folderItems = useMemo(
        () => ({
            none: '未分类',
            ...Object.fromEntries(folders.map(folder => [folder.id.toString(), folder.name])),
        }),
        [folders],
    );

    useEffect(() => {
        isMountedRef.current = true;
        return () => {
            isMountedRef.current = false;
            window.electron.ipcRenderer.send('cancel-fetch-feed-info');
        };
    }, []);

    const formSchema = z
        .object({
            type: z.enum(['0', '1']),
            url: z.string().min(1, { message: '请输入订阅源地址或路径' }),
            folderId: z.string().nullable(),
            view: z.string(),
            title: z.string().min(1, { message: '请输入订阅源标题' }).max(30, { message: '订阅源标题不能超过 30 个字符' }),
            memo: z.string().max(50, { message: '备注不能超过 50 个字符' }).optional(),
        })
        .superRefine((data, ctx) => {
            if (data.type === '0') {
                try {
                    z.url().parse(data.url);
                } catch {
                    ctx.addIssue({ code: z.ZodIssueCode.custom, message: '请输入正确的订阅源地址', path: ['url'] });
                }
            } else {
                if (data.url.startsWith('http')) {
                    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'RSSHub 请输入路径而非完整 URL，如 /twitter/user/xxx', path: ['url'] });
                }
            }
        });

    const form = useForm<z.infer<typeof formSchema>>({
        resolver: zodResolver(formSchema),
        defaultValues: {
            type: '0',
            url: '',
            folderId: null,
            view: '1',
            title: '',
            memo: '',
        },
    });

    const feedType = useWatch({ control: form.control, name: 'type' });
    const title = useWatch({ control: form.control, name: 'title' });

    const fetchFeed = async () => {
        const isValid = await form.trigger('url');
        if (!isValid) return;

        const url = form.getValues('url');
        const type = form.getValues('type');
        let fetchUrl = url;

        if (type === '1') {
            const rsshubSource = (await window.electron.ipcRenderer.invoke('settings-get', 'rsshubSource')) as string;
            const base = (rsshubSource ?? 'https://rsshub.app').replace(/\/$/, '');
            const path = url.startsWith('/') ? url : `/${url}`;
            fetchUrl = `${base}${path}`;
        }

        setLoading(true);

        try {
            const data = await window.electron.ipcRenderer.invoke('fetch-feed-info', fetchUrl);
            if (!isMountedRef.current) return;
            form.setValue('title', data.feed.title ?? '');
            feedRef.current = data.feed;
            postsRef.current = data.posts ?? [];
        } catch (error: unknown) {
            if (!isMountedRef.current) return;
            if (error instanceof Error && error.message !== '请求已取消') {
                toast.error('获取订阅源信息失败：' + error.message, { position: 'top-center', richColors: true });
            }
        } finally {
            if (isMountedRef.current) {
                setLoading(false);
            }
        }
    };

    async function onSubmit(values: z.infer<typeof formSchema>) {
        const feed = feedRef.current;
        const typeNum = Number(values.type) as 0 | 1;

        let link: string;
        let url: string;

        if (typeNum === FEED_TYPE_RSSHUB) {
            const rsshubSource = (await window.electron.ipcRenderer.invoke('settings-get', 'rsshubSource')) as string;
            const base = (rsshubSource ?? 'https://rsshub.app').replace(/\/$/, '');
            const path = values.url.startsWith('/') ? values.url : `/${values.url}`;
            url = path;
            link = `${base}${path}`;
        } else {
            link = feed?.link ?? feed?.url ?? values.url;
            url = feed?.url ?? values.url;
        }

        const params = {
            title: values.title,
            memo: values.memo?.trim() || null,
            description: feed?.description,
            link,
            url,
            type: typeNum,
            lastUpdated: feed?.lastUpdated,
            icon: feed?.icon,
            folderId: values.folderId ? Number(values.folderId) : undefined,
            view: Number(values.view),
            fetchFrequency: 60,
        };

        try {
            const feedId = await window.electron.ipcRenderer.invoke('db-insert-feed', params);
            if (!feedId) {
                toast.error('该订阅源地址已存在', { position: 'top-center', richColors: true });
                return;
            }
            const tasks = postsRef.current
                .filter((post): post is FetchFeedPostsResult & { title: string; link: string } => !!(post.title && post.link))
                .map(post =>
                    window.electron.ipcRenderer.invoke('db-insert-post', feedId, {
                        ...post,
                        title: post.title,
                        link: post.link,
                        content: post.content ?? null,
                        podcast: post.podcast && typeof post.podcast === 'object' && 'url' in post.podcast ? (post.podcast as Podcast) : undefined,
                    }),
                );
            await Promise.all(tasks);

            useFeedStore.getState().refreshFeeds();
            usePostStore.getState().refreshPosts();

            onClose();
            toast.success(`「${values.title}」添加订阅源成功`);
        } catch (error: unknown) {
            if (error instanceof Error) {
                toast.error('添加订阅源失败：' + error.message, { position: 'top-center', richColors: true });
            }
        }
    }

    function onReset() {
        form.reset();
        form.clearErrors();
        feedRef.current = null;
    }

    return (
        <form className="@container space-y-8" onReset={onReset} onSubmit={form.handleSubmit(onSubmit)}>
            <div className="grid grid-cols-12 gap-4">
                <Controller
                    control={form.control}
                    name="type"
                    render={({ field }) => (
                        <Field className="col-span-12 flex flex-col items-start gap-2 space-y-0">
                            <FieldLabel>订阅源类型</FieldLabel>
                            <Select
                                items={{ '0': '默认链接', '1': 'RSSHub' }}
                                name={field.name}
                                onValueChange={value => value != null && field.onChange(value)}
                                value={field.value}
                            >
                                <SelectTrigger className="w-full">
                                    <SelectValue placeholder="选择类型" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="0">默认链接</SelectItem>
                                    <SelectItem value="1">RSSHub</SelectItem>
                                </SelectContent>
                            </Select>
                        </Field>
                    )}
                />
                <Controller
                    control={form.control}
                    name="url"
                    render={({ field, fieldState }) => (
                        <>
                            <Field className="col-span-9 flex flex-col items-start gap-2 space-y-0" data-invalid={fieldState.invalid}>
                                <FieldLabel className="flex w-auto! @3xl:flex">{feedType === '1' ? 'RSSHub 路径' : '订阅源地址'}</FieldLabel>
                                <InputGroup className="flex-1">
                                    <InputGroupAddon align="inline-end">
                                        <InputGroupButton className="rounded-full" onClick={onReset} size="icon-xs" type="button">
                                            <i className="i-mingcute-close-line"></i>
                                        </InputGroupButton>
                                    </InputGroupAddon>
                                    <InputGroupInput autoFocus placeholder={feedType === '1' ? '请输入路径，如 /twitter/user/xxx' : '请输入订阅源地址'} type="text" {...field} />
                                </InputGroup>
                                {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                            </Field>
                            <Field className={cn('col-span-3 flex flex-col items-start gap-2 space-y-0', fieldState.invalid ? 'self-center' : 'self-end')}>
                                <FieldLabel className="hidden w-auto!">Button</FieldLabel>
                                <Button className="w-full" disabled={isLoading} onClick={fetchFeed} type="button" variant="outline">
                                    {isLoading ? <Spinner /> : '获取'}
                                </Button>
                            </Field>
                        </>
                    )}
                />
                {title && (
                    <>
                        <Controller
                            control={form.control}
                            name="title"
                            render={({ field, fieldState }) => (
                                <Field className="col-span-12 col-start-auto flex flex-col items-start gap-2 space-y-0 self-end @3xl:col-span-12" data-invalid={fieldState.invalid}>
                                    <FieldLabel className="flex w-auto!">订阅源标题</FieldLabel>
                                    <Input className="" key="text-input-0" placeholder="" readOnly type="text" {...field} />
                                    {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                                </Field>
                            )}
                        />
                        <Controller
                            control={form.control}
                            name="memo"
                            render={({ field, fieldState }) => (
                                <Field className="col-span-12 col-start-auto flex flex-col items-start gap-2 space-y-0 self-end @3xl:col-span-12" data-invalid={fieldState.invalid}>
                                    <FieldLabel className="flex w-auto!">备注（可选）</FieldLabel>
                                    <InputGroup className="flex-1">
                                        <InputGroupInput placeholder="自定义显示名称，留空则显示订阅源标题" type="text" {...field} />
                                        <InputGroupAddon align="inline-end">
                                            <Tooltip>
                                                <TooltipTrigger
                                                    render={<InputGroupButton onClick={() => form.setValue('memo', form.getValues('title'))} size="icon-xs" type="button" />}
                                                >
                                                    <i className="i-mingcute-signature-fill"></i>
                                                </TooltipTrigger>
                                                <TooltipContent>
                                                    <p>填充源标题</p>
                                                </TooltipContent>
                                            </Tooltip>
                                        </InputGroupAddon>
                                    </InputGroup>
                                    {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                                </Field>
                            )}
                        />
                        <Controller
                            control={form.control}
                            name="folderId"
                            render={({ field, fieldState }) => (
                                <Field className="col-span-6 col-start-auto flex flex-col items-start gap-2 space-y-0 self-end @3xl:col-span-6" data-invalid={fieldState.invalid}>
                                    <FieldLabel className="flex w-auto!">文件夹</FieldLabel>

                                    <Select
                                        items={folderItems}
                                        key="select-0"
                                        name={field.name}
                                        onValueChange={value => value != null && field.onChange(value)}
                                        value={field.value?.toString() ?? 'none'}
                                    >
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem key="none" value="none">
                                                未分类
                                            </SelectItem>
                                            {folders.map(folder => (
                                                <SelectItem key={folder.id} value={folder.id.toString()}>
                                                    {folder.name}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>

                                    {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                                </Field>
                            )}
                        />
                        <Controller
                            control={form.control}
                            name="view"
                            render={({ field, fieldState }) => (
                                <Field className="col-span-6 col-start-auto flex flex-col items-start gap-2 space-y-0 self-end @3xl:col-span-6" data-invalid={fieldState.invalid}>
                                    <FieldLabel className="flex w-auto!">视图</FieldLabel>

                                    <Select
                                        items={{ '1': '文章', '2': '媒体' }}
                                        key="select-1"
                                        name={field.name}
                                        onValueChange={value => value != null && field.onChange(value)}
                                        value={field.value?.toString()}
                                    >
                                        <SelectTrigger className="w-full">
                                            <SelectValue placeholder="" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem key="1" value="1">
                                                文章
                                            </SelectItem>

                                            <SelectItem key="2" value="2">
                                                媒体
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>

                                    {fieldState.invalid && <FieldError errors={[fieldState.error]} />}
                                </Field>
                            )}
                        />
                    </>
                )}
            </div>
            <DialogFooter>
                <DialogClose render={<Button type="button" variant="outline" />}>取消</DialogClose>
                <Button disabled={!title} type="submit">
                    确定
                </Button>
            </DialogFooter>
        </form>
    );
}
