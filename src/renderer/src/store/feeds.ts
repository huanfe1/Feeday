import type { GetFeedsResult } from '@shared/types/database';
import { create } from 'zustand';

import { useFolderStore } from './folders';
import { usePostStore } from './posts';

export type FeedType = GetFeedsResult;

interface UseFeedStore {
    feeds: FeedType[];
    feedsById: Record<number, FeedType>;
    selectedFeedId: number | null;
    setSelectedFeedId: (feedId: number | null) => void;
    getSelectedFeed: () => FeedType | null;
    refreshFeeds: () => void;
    deleteFeed: (feedId: number) => void;
    updateFeed: (feedId: number, data: Partial<FeedType>) => Promise<void>;
    updateFeedHasUnread: (feedId: number, hasUnread: boolean) => void;
}

function indexFeeds(feeds: FeedType[]): Record<number, FeedType> {
    const feedsById: Record<number, FeedType> = {};
    for (const feed of feeds) {
        if (feed.id != null) feedsById[feed.id] = feed;
    }
    return feedsById;
}

export const useFeedStore = create<UseFeedStore>((set, get) => {
    const refreshFeeds = () => {
        window.electron.ipcRenderer.invoke('db-get-feeds').then(feeds => {
            set({ feeds, feedsById: indexFeeds(feeds) });
            useFolderStore.getState().refreshFolders();
        });
    };
    refreshFeeds();

    const getSelectFeed = () => {
        const selectedFeedId = get().selectedFeedId;
        if (!selectedFeedId) return null;
        return get().feedsById[selectedFeedId] || null;
    };

    return {
        feeds: [],
        feedsById: {},
        selectedFeedId: null,
        setSelectedFeedId: feedId => set({ selectedFeedId: feedId }),
        getSelectedFeed: getSelectFeed,
        refreshFeeds,
        deleteFeed: feedId => {
            const postStore = usePostStore.getState();
            if (get().selectedFeedId === feedId) {
                get().setSelectedFeedId(null);
            }
            const selectedPost = postStore.getSelectedPost();
            if (selectedPost?.feedId === feedId) {
                postStore.setSelectedPost(null);
            }
            window.electron.ipcRenderer.invoke('db-delete-feed', feedId).then(() => {
                set(state => {
                    const feeds = state.feeds.filter(feed => feed.id !== feedId);
                    return {
                        ...state,
                        feeds,
                        feedsById: indexFeeds(feeds),
                    };
                });
                postStore.refreshPosts();
            });
        },
        updateFeed: async (feedId, data) => {
            return window.electron.ipcRenderer.invoke('db-update-feed', feedId, data).then(() => {
                set(state => {
                    const feeds = state.feeds.map(feed => (feed.id === feedId ? { ...feed, ...data } : feed));
                    return {
                        feeds,
                        feedsById: indexFeeds(feeds),
                    };
                });
            });
        },
        updateFeedHasUnread: (feedId, hasUnread) => {
            set(state => {
                const feed = state.feedsById[feedId];
                if (!feed || feed.hasUnread === hasUnread) return state;
                const nextFeed = { ...feed, hasUnread };
                return {
                    ...state,
                    feeds: state.feeds.map(f => (f.id === feedId ? nextFeed : f)),
                    feedsById: { ...state.feedsById, [feedId]: nextFeed },
                };
            });
        },
    };
});
