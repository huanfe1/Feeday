import { useFeedStore, usePostStore } from '@/store';
import dayjs from 'dayjs';
import { memo, useRef, useState } from 'react';

import Avatar from '@/components/avatar';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu';
import { dayjsPlugin } from '@/lib/dayjs';
import { eventBus } from '@/lib/events';
import { resolveImageSrc, useThumbnail } from '@/lib/thumbnail';
import { cn } from '@/lib/utils';

function Post({ id, className }: { id: number; className?: string }) {
    const post = usePostStore(state => state.postsById[id]);
    const isSelected = usePostStore(state => state.selectedPostId === post?.id);
    const updatePostReadById = usePostStore(state => state.updatePostReadById);
    const setSelectedPost = usePostStore(state => state.setSelectedPost);

    const feed = useFeedStore(state => (post?.feedId != null ? state.feedsById[post.feedId] : undefined));

    const openLink = () => window.open(post?.link, '_blank');

    if (!feed || !post) return null;
    return (
        <ContextMenu>
            <ContextMenuTrigger
                render={
                    <div
                        className={cn(
                            'flex p-4 select-none',
                            { 'bg-sidebar-accent dark:bg-accent': isSelected, 'dark:hover:bg-accent/50 hover:bg-accent': !isSelected },
                            className,
                        )}
                        onClick={() => setSelectedPost(post.id)}
                        onDoubleClick={openLink}
                    />
                }
            >
                <div className={cn('right-anchor-left-1.5 h-anchor anchored/title flex items-center', { hidden: post.isRead })}>
                    <div className="size-1.5 rounded-full bg-orange-400"></div>
                </div>
                <div className="flex-1 overflow-hidden">
                    <div className="anchor/title text-foreground mb-2 truncate font-bold" title={post.title}>
                        {post.title}
                    </div>
                    <p className="text-muted-foreground line-clamp-2 text-sm">{post.summary}</p>
                    <div className="text-muted-foreground mt-1 flex text-xs">
                        <div className="flex items-center gap-x-1 overflow-hidden">
                            <Avatar defaultAvatarUrl={feed.icon ?? undefined} domain={feed.link ?? ''} title={feed.memo ?? feed.title ?? ''} />
                            <span className="truncate">{feed.memo ?? feed.title ?? ''}</span>
                        </div>
                        <span className="mx-1">·</span>
                        <span className="flex-none" title={dayjs(post.pubDate).format('YYYY-MM-DD')}>
                            {dayjsPlugin(post.pubDate).fromNow()}
                        </span>
                    </div>
                </div>
                {post.imageUrl && <Image baseUrl={post.link} key={post.imageUrl} src={post.imageUrl} />}
                {/* {post.imageUrl && (
                    <div className="bg-muted/75 ml-3 flex aspect-square w-1/3 flex-none items-center overflow-hidden rounded-sm">
                        <img className="rounded-sm" alt="" src={post.imageUrl} />
                    </div>
                )} */}
            </ContextMenuTrigger>
            <ContextMenuContent className="border-border/80 min-w-40 rounded-xl p-2 shadow-xl backdrop-blur-md">
                <ContextMenuItem className="rounded-md" onClick={() => post.id != null && updatePostReadById(post.id, !post.isRead)}>
                    <i className={cn('text-muted-foreground size-4', post.isRead ? 'i-mingcute-mail-open-line' : 'i-mingcute-mail-line')} />
                    {post.isRead ? '标记为未读' : '标记为已读'}
                </ContextMenuItem>
                <ContextMenuItem className="rounded-md" onClick={() => eventBus.emit('jump-to-feed', { feedId: post.feedId })}>
                    <i className="i-mingcute-send-plane-line text-muted-foreground size-4" />
                    跳转至该订阅源
                </ContextMenuItem>
                <ContextMenuSeparator className="my-2" />
                <ContextMenuItem className="rounded-md" onClick={openLink}>
                    <i className="i-mingcute-external-link-line text-muted-foreground size-4" />
                    在浏览器中打开文章
                </ContextMenuItem>
                <ContextMenuItem className="rounded-md" onClick={() => navigator.clipboard.writeText(post.link ?? '')}>
                    <i className="i-mingcute-copy-2-line text-muted-foreground size-4" />
                    复制文章链接
                </ContextMenuItem>
            </ContextMenuContent>
        </ContextMenu>
    );
}

const MIN_IMAGE_SIZE = 100; // 过滤像素过小的占位图
const THUMB_SIZE = 160;
const errorImages = new Set<string>(); // 临时存储需要隐藏的图片，避免重复加载

const Image = memo(function Image({ src, baseUrl }: { src: string; baseUrl?: string }) {
    const resolvedSrc = resolveImageSrc(src, baseUrl);
    const imageRef = useRef<HTMLImageElement>(null);
    const [isHidden, setIsHidden] = useState(() => errorImages.has(src));
    const thumbnail = useThumbnail(resolvedSrc, THUMB_SIZE, THUMB_SIZE);

    if (!resolvedSrc || thumbnail?.status === 'too-small' || thumbnail?.status === 'error') errorImages.add(src);
    if (!resolvedSrc || errorImages.has(src) || isHidden) return null;

    const handleLoad = () => {
        if (!imageRef?.current) return;
        if (thumbnail?.status === 'ready' && !thumbnail.fallback) return;
        if (imageRef.current.naturalWidth < MIN_IMAGE_SIZE && imageRef.current.naturalHeight < MIN_IMAGE_SIZE) {
            setIsHidden(true);
            errorImages.add(src);
        }
    };

    const handleError = () => {
        setIsHidden(true);
        errorImages.add(src);
    };

    return (
        <div className={cn('ml-3 flex aspect-square w-1/3 flex-none items-center overflow-hidden rounded-sm', { hidden: isHidden })}>
            {thumbnail?.status === 'ready' ? (
                <img
                    className="rounded-sm"
                    alt=""
                    decoding="async"
                    onError={handleError}
                    onLoad={handleLoad}
                    ref={imageRef}
                    src={thumbnail.fallback ? resolvedSrc : thumbnail.url}
                />
            ) : null}
        </div>
    );
});

export default memo(Post);
