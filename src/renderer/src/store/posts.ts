import type { PostWithNormalized } from '@shared/types/database';
import { POSTS_PAGE_SIZE } from '@shared/types/ipc';
import { startTransition } from 'react';
import { create } from 'zustand';

import { useView } from './common';
import { useFeedStore } from './feeds';
import { useFolderStore } from './folders';

export type PostType = PostWithNormalized;

export { POSTS_PAGE_SIZE };

interface PostsCacheEntry {
    posts: PostType[];
    hasMorePosts: boolean;
}

interface UsePostStore {
    posts: PostType[];
    postsById: Record<number, PostType>;
    selectedPostId: number | null;
    hasMorePosts: boolean;
    isLoadingPosts: boolean;

    setSelectedPost: (postId: number | null) => void;
    getSelectedPost: () => PostType | null;

    refreshPosts: () => void;
    loadMorePosts: () => void;
    readAllPosts: (feedId?: number, folderId?: number) => void;
    updatePostReadById: (postId: number, isRead: boolean) => void;

    onlyUnread: boolean;
    setOnlyUnread: (onlyUnread: boolean) => void;
}

const POSTS_CACHE_LIMIT = 24;
const postsListCache = new Map<string, PostsCacheEntry>();

let postsRequestId = 0;

function indexPosts(posts: PostType[]): Record<number, PostType> {
    const postsById: Record<number, PostType> = {};
    for (const post of posts) postsById[post.id] = post;
    return postsById;
}

function normalizePosts(posts: Array<Omit<PostWithNormalized, 'isRead' | 'summary'> & { isRead: unknown; summary?: string | null }>): PostType[] {
    return posts.map(post => ({
        ...post,
        isRead: Boolean(post.isRead),
        summary: post.summary ?? '',
    }));
}

function getPostsQueryParams(offset: number, limit = POSTS_PAGE_SIZE) {
    return {
        onlyUnread: usePostStore.getState().onlyUnread,
        feedId: useFeedStore.getState().selectedFeedId ?? undefined,
        folderId: useFolderStore.getState().selectedFolderId ?? undefined,
        view: useView.getState().view,
        limit,
        offset,
    };
}

function getPostsCacheKey() {
    const { onlyUnread } = usePostStore.getState();
    const feedId = useFeedStore.getState().selectedFeedId;
    const folderId = useFolderStore.getState().selectedFolderId;
    const view = useView.getState().view;
    return `${view}:${feedId ?? ''}:${folderId ?? ''}:${onlyUnread ? 1 : 0}`;
}

function writePostsCache(key: string, entry: PostsCacheEntry) {
    if (postsListCache.has(key)) postsListCache.delete(key);
    postsListCache.set(key, entry);
    if (postsListCache.size <= POSTS_CACHE_LIMIT) return;
    const oldestKey = postsListCache.keys().next().value;
    if (oldestKey != null) postsListCache.delete(oldestKey);
}

function patchCachedPost(postId: number, isRead: boolean) {
    for (const [key, entry] of postsListCache) {
        const index = entry.posts.findIndex(post => post.id === postId);
        if (index === -1) continue;
        const posts = entry.posts.slice();
        posts[index] = { ...posts[index], isRead };
        postsListCache.set(key, { ...entry, posts });
    }
}

function arePostsEqual(current: PostType[], next: PostType[]) {
    if (current.length !== next.length) return false;
    for (let i = 0; i < current.length; i++) {
        const a = current[i];
        const b = next[i];
        if (a.id !== b.id || a.isRead !== b.isRead || a.title !== b.title || a.summary !== b.summary || a.imageUrl !== b.imageUrl) {
            return false;
        }
    }
    return true;
}

function applyPosts(posts: PostType[], hasMorePosts: boolean, isLoadingPosts: boolean) {
    usePostStore.setState({
        posts,
        postsById: indexPosts(posts),
        hasMorePosts,
        isLoadingPosts,
    });
}

export const usePostStore = create<UsePostStore>((set, get) => {
    const setSelectedPost = (postId: number | null) => {
        if (!postId) return set({ selectedPostId: null });

        const post = get().postsById[postId];
        set({ selectedPostId: postId });

        if (!post?.isRead) {
            updatePostReadById(postId, true);
        }
    };

    const getSelectedPost = () => {
        const selectedPostId = get().selectedPostId;
        if (!selectedPostId) return null;
        return get().postsById[selectedPostId] || null;
    };

    const updatePostReadById = (postId: number, isRead: boolean = true) => {
        window.electron.ipcRenderer.invoke('db-update-post-read-by-id', postId, isRead).then(() => {
            const current = get().postsById[postId];
            if (!current) {
                patchCachedPost(postId, isRead);
                useFeedStore.getState().refreshFeeds();
                return;
            }

            const nextPost = { ...current, isRead };
            const posts = get().posts.map(post => (post.id === postId ? nextPost : post));
            set({
                posts,
                postsById: { ...get().postsById, [postId]: nextPost },
            });
            patchCachedPost(postId, isRead);
            writePostsCache(getPostsCacheKey(), { posts, hasMorePosts: get().hasMorePosts });
            useFeedStore.getState().refreshFeeds();
        });
    };

    const readAllPosts = (feedId?: number, folderId?: number) => {
        if (feedId && folderId) throw new Error('feedId and folderId cannot be provided at the same time');

        window.electron.ipcRenderer.invoke('db-read-all-posts', feedId, folderId).then(() => {
            const posts = get().posts.map(p => ({ ...p, isRead: true }));
            set({ posts, postsById: indexPosts(posts) });
            postsListCache.clear();
            useFeedStore.getState().refreshFeeds();
            if (get().onlyUnread) refreshPosts();
        });
    };

    const refreshPosts = () => {
        const requestId = ++postsRequestId;
        const cacheKey = getPostsCacheKey();
        const cached = postsListCache.get(cacheKey);

        if (cached) {
            applyPosts(cached.posts, cached.hasMorePosts, true);
        } else {
            set({ isLoadingPosts: true, hasMorePosts: true });
        }

        const refreshLimit = Math.max(POSTS_PAGE_SIZE, cached?.posts.length ?? 0);
        window.electron.ipcRenderer.invoke('db-get-posts', getPostsQueryParams(0, refreshLimit)).then(posts => {
            if (requestId !== postsRequestId) return;

            const normalized = normalizePosts(posts);
            const hasMorePosts = posts.length >= refreshLimit;
            writePostsCache(cacheKey, { posts: normalized, hasMorePosts });

            const commit = () => {
                if (requestId !== postsRequestId) return;
                if (arePostsEqual(get().posts, normalized) && get().hasMorePosts === hasMorePosts) {
                    set({ isLoadingPosts: false });
                    return;
                }
                applyPosts(normalized, hasMorePosts, false);
            };

            if (cached) startTransition(commit);
            else commit();
        });
    };

    const loadMorePosts = () => {
        if (get().isLoadingPosts || !get().hasMorePosts) return;

        const requestId = postsRequestId;
        const cacheKey = getPostsCacheKey();
        const offset = get().posts.length;
        set({ isLoadingPosts: true });

        window.electron.ipcRenderer.invoke('db-get-posts', getPostsQueryParams(offset)).then(posts => {
            if (requestId !== postsRequestId) return;

            const existingIds = new Set(get().posts.map(post => post.id));
            const nextPosts = normalizePosts(posts).filter(post => !existingIds.has(post.id));
            const merged = [...get().posts, ...nextPosts];
            const hasMorePosts = posts.length >= POSTS_PAGE_SIZE;
            writePostsCache(cacheKey, { posts: merged, hasMorePosts });
            set({
                posts: merged,
                postsById: indexPosts(merged),
                hasMorePosts,
                isLoadingPosts: false,
            });
        });
    };

    return {
        posts: [],
        postsById: {},
        selectedPostId: null,
        hasMorePosts: true,
        isLoadingPosts: false,
        setSelectedPost,
        getSelectedPost,
        refreshPosts,
        loadMorePosts,
        readAllPosts,
        updatePostReadById,

        onlyUnread: false,
        setOnlyUnread: hasUnread => set({ onlyUnread: hasUnread }),
    };
});
