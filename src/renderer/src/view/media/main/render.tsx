import type { PostType } from '@/store';
import { useFeedStore, usePostStore } from '@/store';
import type { PostDetail } from '@shared/types/database';
import dayjs from 'dayjs';
import type { Root } from 'hast';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { memo, useMemo, useRef, useState } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import rehypeParse from 'rehype-parse';
import useSWR from 'swr';
import { unified } from 'unified';
import { EXIT, visit } from 'unist-util-visit';

import Avatar from '@/components/avatar';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu';
import { resolveImageSrc, useThumbnail } from '@/lib/thumbnail';
import { cn } from '@/lib/utils';

const MEDIA_THUMB_WIDTH = 480;
const MEDIA_THUMB_HEIGHT = 270;

const Image = memo(function Image(props: React.ComponentProps<'img'> & { baseUrl?: string }) {
    const rawSrc = typeof props.src === 'string' ? props.src : undefined;
    const src = rawSrc ? resolveImageSrc(rawSrc, props.baseUrl) : undefined;
    const thumbnail = useThumbnail(src, MEDIA_THUMB_WIDTH, MEDIA_THUMB_HEIGHT);
    const ErrorHandle = (e: React.SyntheticEvent<HTMLImageElement>) => {
        e.currentTarget.style.display = 'none';
    };

    if (!src || thumbnail?.status === 'too-small' || thumbnail?.status === 'error') return null;
    if (thumbnail?.status !== 'ready') return null;

    return <img className={cn('w-full', props.className)} alt={props.alt} decoding="async" onError={ErrorHandle} src={thumbnail.fallback ? src : thumbnail.url} />;
});

const VideoPreview = memo(function VideoPreview({ baseUrl, ...props }: React.ComponentProps<'video'> & { baseUrl?: string }) {
    const [isHover, setIsHover] = useState(false);
    const videoRef = useRef<HTMLVideoElement>(null);

    const handleMouseEnter = () => {
        setIsHover(true);
        videoRef.current?.play();
    };
    const handleMouseLeave = () => {
        setIsHover(false);
        videoRef.current?.pause();
    };

    return (
        <div className="relative flex h-full w-full items-center justify-center" onMouseEnter={handleMouseEnter} onMouseLeave={handleMouseLeave}>
            <video className="absolute w-full" {...props} controls={false} loop muted ref={videoRef} />
            <Image className={cn('absolute min-h-full transition-opacity', { 'opacity-0': isHover })} alt={props.title} baseUrl={baseUrl} loading="lazy" src={props.poster} />
        </div>
    );
});

const parser = unified().use(rehypeParse, { fragment: true });

const fetcher = ([_channel, postId]) => window.electron.ipcRenderer.invoke('db-get-post-by-id', postId);

const Display = memo(function Display({ media, content }: { media: PostType; content: string }) {
    return useMemo(() => {
        const displayComponents = {
            video: (props: React.ComponentProps<'video'>) => <VideoPreview {...props} baseUrl={media.link} />,
            img: (props: React.ComponentProps<'img'>) => <Image {...props} baseUrl={media.link} />,
        };

        if (media.link.startsWith('https://www.youtube.com/watch?v=') && media.imageUrl) {
            const imgUrl = media.imageUrl.replace(new URL(media.imageUrl).search, '');
            return <Image alt={media.title} baseUrl={media.link} src={imgUrl} />;
        }
        const tree = parser.parse(content);
        const newTree: Root = { type: 'root', children: [] };
        visit(tree, 'element', node => {
            if (node.tagName === 'img' || node.tagName === 'video') {
                newTree.children.push(node);
                return EXIT;
            }
            return;
        });

        if (newTree.children.length === 0 && media.imageUrl) {
            return <Image alt={media.title} baseUrl={media.link} src={media.imageUrl} />;
        }

        return toJsxRuntime(newTree, { Fragment, jsxs, jsx, components: displayComponents });
    }, [content, media.imageUrl, media.link, media.title]);
});

function Render({ id }: { id: number }) {
    const media = usePostStore(state => state.postsById[id]);
    const feed = useFeedStore(state => (media?.feedId != null ? state.feedsById[media.feedId] : undefined));
    const updatePostReadById = usePostStore(state => state.updatePostReadById);
    const { data: postDetail } = useSWR<PostDetail | null>(['db-get-post-by-id', id], fetcher);
    const content = postDetail?.content ?? '';

    if (!feed || !media) return null;
    return (
        <ContextMenu>
            <ContextMenuTrigger
                render={
                    <div
                        className="hover:bg-accent relative rounded p-2 select-none"
                        key={media.id}
                        onClick={() => media.id != null && updatePostReadById(media.id, true)}
                        onDoubleClick={() => window.open(media.link, '_blank')}
                    />
                }
            >
                <div className="bg-muted flex aspect-video items-center overflow-hidden rounded">
                    <Display content={content} media={media} />
                </div>
                <div className="text-foreground mt-2 truncate text-sm font-medium">{media.title ?? ''}</div>
                <div className="text-muted-foreground mt-1 flex text-xs">
                    <Avatar defaultAvatarUrl={feed.icon ?? undefined} domain={feed.link ?? ''} title={feed.memo ?? feed.title ?? ''} />
                    <span className="ml-1 truncate">{feed.memo ?? feed.title ?? ''}</span>
                    <span className="ml-3 flex-none">{dayjs(media.pubDate).format('YYYY-MM-DD')}</span>
                </div>
                <span className={cn('absolute -top-0.5 -left-0.5 size-2 rounded-full bg-orange-400', { hidden: media.isRead })}></span>
            </ContextMenuTrigger>
            <ContextMenuContent className="border-border/80 min-w-40 rounded-xl p-2 shadow-xl backdrop-blur-md">
                <ContextMenuItem className="rounded-md" onClick={() => media.id != null && updatePostReadById(media.id, !media.isRead)}>
                    <i className={cn('text-muted-foreground size-4', media.isRead ? 'i-mingcute-mail-open-line' : 'i-mingcute-mail-line')} />
                    {media.isRead ? '标记为未读' : '标记为已读'}
                </ContextMenuItem>
                {/* <ContextMenuItem onClick={() => setSelectFeed(post.feedId)}>跳转至该订阅源</ContextMenuItem> */}
                <ContextMenuSeparator className="my-2" />
                <ContextMenuItem className="rounded-md" onClick={() => window.open(media.link, '_blank')}>
                    <i className="i-mingcute-external-link-line text-muted-foreground size-4" />
                    在浏览器中打开
                </ContextMenuItem>
                {/* <ContextMenuItem onClick={() => navigator.clipboard.writeText(post.link)}>复制文章链接</ContextMenuItem> */}
            </ContextMenuContent>
        </ContextMenu>
    );
}

export default memo(Render);
