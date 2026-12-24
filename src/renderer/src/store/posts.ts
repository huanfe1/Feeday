import type { PostWithNormalized } from '@shared/types/database';
import { POSTS_PAGE_SIZE } from '@shared/types/ipc';
import { create } from 'zustand';

import { useView } from './common';
import { useFeedStore } from './feeds';
import { useFolderStore } from './folders';

export type PostType = PostWithNormalized;

export { POSTS_PAGE_SIZE };

interface UsePostStore {
    posts: PostType[];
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

let postsRequestId = 0;

function normalizePosts(posts: Array<Omit<PostWithNormalized, 'isRead' | 'summary'> & { isRead: unknown; summary?: string | null }>): PostType[] {
    return posts.map(post => ({
        ...post,
        isRead: Boolean(post.isRead),
        summary: post.summary ?? '',
    }));
}

function getPostsQueryParams(offset: number) {
    return {
        onlyUnread: usePostStore.getState().onlyUnread,
        feedId: useFeedStore.getState().selectedFeedId ?? undefined,
        folderId: useFolderStore.getState().selectedFolderId ?? undefined,
        view: useView.getState().view,
        limit: POSTS_PAGE_SIZE,
        offset,
    };
}

export const usePostStore = create<UsePostStore>((set, get) => {
    const setSelectedPost = (postId: number | null) => {
        if (!postId) return set({ selectedPostId: null });

        const post = get().posts.find(p => p.id === postId);
        set({ selectedPostId: postId });

        if (!post?.isRead) {
            updatePostReadById(postId, true);
        }
    };

    const getSelectedPost = () => {
        if (!get().selectedPostId) return null;
        return get().posts.find(post => post.id === get().selectedPostId) || null;
    };

    const updatePostReadById = (postId: number, isRead: boolean = true) => {
        window.electron.ipcRenderer.invoke('db-update-post-read-by-id', postId, isRead).then(() => {
            const posts = get().posts.map(p => (p.id === postId ? { ...p, isRead } : p));
            set({ posts });
            useFeedStore.getState().refreshFeeds();
        });
    };

    const readAllPosts = (feedId?: number, folderId?: number) => {
        if (feedId && folderId) throw new Error('feedId and folderId cannot be provided at the same time');

        window.electron.ipcRenderer.invoke('db-read-all-posts', feedId, folderId).then(() => {
            const posts = get().posts.map(p => ({ ...p, isRead: true }));
            set({ posts });
            useFeedStore.getState().refreshFeeds();
            if (get().onlyUnread) refreshPosts();
        });
    };

    const refreshPosts = () => {
        const requestId = ++postsRequestId;
        set({ isLoadingPosts: true, hasMorePosts: true });

        window.electron.ipcRenderer.invoke('db-get-posts', getPostsQueryParams(0)).then(posts => {
            if (requestId !== postsRequestId) return;
            set({
                posts: normalizePosts(posts),
                hasMorePosts: posts.length >= POSTS_PAGE_SIZE,
                isLoadingPosts: false,
            });
        });
    };

    const loadMorePosts = () => {
        if (get().isLoadingPosts || !get().hasMorePosts) return;

        const requestId = postsRequestId;
        const offset = get().posts.length;
        set({ isLoadingPosts: true });

        window.electron.ipcRenderer.invoke('db-get-posts', getPostsQueryParams(offset)).then(posts => {
            if (requestId !== postsRequestId) return;

            const existingIds = new Set(get().posts.map(post => post.id));
            const nextPosts = normalizePosts(posts).filter(post => !existingIds.has(post.id));
            set({
                posts: [...get().posts, ...nextPosts],
                hasMorePosts: posts.length >= POSTS_PAGE_SIZE,
                isLoadingPosts: false,
            });
        });
    };

    return {
        posts: [],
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
