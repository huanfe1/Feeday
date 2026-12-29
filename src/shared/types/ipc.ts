import type { Insertable, Selectable, Updateable } from 'kysely';

import type { FeedDetail, FeedSourceType, Feeds, Folders, GetFeedsResult, InsertPost, Podcast, PostDetail, Posts } from './database';
import type { SettingsSchema } from './settings';

export const POSTS_PAGE_SIZE = 40;

interface GetPostsParams {
    onlyUnread: boolean;
    feedId?: number;
    folderId?: number;
    view: number;
    limit?: number;
    offset?: number;
}

export interface FetchFeedResultPost {
    title?: string;
    link: string;
    author?: string | null;
    imageUrl?: string;
    summary?: string;
    pubDate: string;
    content?: string;
    podcast?: Podcast;
}

/** 订阅源抓取结果，不含 memo（memo 为用户自定义，仅存于数据库） */
export type FetchFeedResult = Omit<Feeds, 'id' | 'memo' | 'lastFetch' | 'lastFetchError' | 'folderId' | 'view' | 'fetchFrequency' | 'type'> & { type: FeedSourceType };
export type FetchFeedPostsResult = Omit<Posts, 'id' | 'feedId' | 'isRead' | 'podcast'> & { content?: string; podcast?: Podcast | null };

export interface IpcEvents {
    'fetch-feed-info': (url: string) => Promise<{ feed: FetchFeedResult; posts?: FetchFeedPostsResult[] }>;
    'cancel-fetch-feed-info': () => void;
    'rss-clear-parse-failures': () => Promise<{ success: boolean; removedFiles: number; message?: string }>;
    'get-refresh-feeds-status': () => RefreshFeedsProgress;

    'db-get-feeds': () => Promise<GetFeedsResult[]>;
    'db-get-feed-by-id': (feedId: number) => Promise<FeedDetail | null>;
    'db-insert-feed': (feed: Insertable<Feeds>) => Promise<number | undefined>;
    'db-update-feed': (feedId: number, feed: Updateable<Feeds>) => Promise<void>;
    'db-delete-feed': (feedId: number) => Promise<void>;

    'db-get-posts': (params: GetPostsParams) => Promise<Selectable<Posts>[]>;
    'db-insert-post': (feedId: number, post: InsertPost) => Promise<void>;
    'db-get-post-by-id': (postId: number) => Promise<PostDetail | null>;
    'db-update-post-read-by-id': (postId: number, isRead: boolean) => Promise<void>;
    'db-read-all-posts': (feedId?: number, folderId?: number) => Promise<void>;

    'db-get-folders': () => Promise<Selectable<Folders>[]>;
    'db-insert-folder': (folderName: string) => Promise<number | undefined>;
    'db-update-folder': (folderId: number, folderName: string) => Promise<void>;
    'db-delete-folder': (folderId: number) => Promise<void>;

    'opml-select-file-dialog': () => Promise<string | null>;
    'opml-import-from-content': (content: string) => Promise<PromiseSettledResult<{ success: boolean; message: string }>[]>;
    'opml-export-feeds': () => Promise<{ success: boolean; message?: string; canceled?: boolean }>;

    'image-create-thumbnail': (src: string, width: number, height: number) => Promise<ThumbnailIpcResult>;

    'settings-get': <T extends keyof SettingsSchema>(key: T) => SettingsSchema[T];
    'settings-update': <T extends keyof SettingsSchema>(key: T, value: SettingsSchema[T]) => void;
    'fonts-list': () => Promise<string[]>;

    'window-close': () => void;
    'window-maximize': () => void;
    'window-minimize': () => void;
    'get-window-state': () => Promise<boolean>;
}

export type RefreshFeedsProgress = {
    status: 'idle' | 'fetching' | 'done' | 'error';
    done: number;
    total: number;
};

export type ThumbnailIpcResult = { status: 'too-small' } | { status: 'error' } | { status: 'ready'; mime: string; data: Uint8Array; resized: boolean };

export type IpcChannel = keyof IpcEvents;
