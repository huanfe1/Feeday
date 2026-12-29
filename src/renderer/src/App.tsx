import { refreshAll } from '@/store';
import type { RefreshFeedsProgress } from '@shared/types/ipc';
import dayjs from 'dayjs';
import { useEffect } from 'react';
import { Toaster, toast } from 'sonner';

import Sidebar from '@/components/sidebar';
import { ThemeProvider } from '@/components/theme-provider';
import { cn } from '@/lib/utils';
import { useDragging } from '@/store/common';

import View from './view';

const REFRESH_FEEDS_TOAST_ID = 'refresh-feeds';
const REFRESH_FEEDS_TOAST_DURATION = 4000;

function showRefreshFeedsToast(progress: RefreshFeedsProgress) {
    if (progress.status === 'fetching') {
        toast.loading(`正在抓取订阅 ${progress.done}/${progress.total}`, {
            id: REFRESH_FEEDS_TOAST_ID,
            position: 'bottom-right',
            duration: Infinity,
            closeButton: false,
        });
        return;
    }

    if (progress.status === 'done') {
        toast.success(`订阅抓取完成 ${progress.done}/${progress.total}`, {
            id: REFRESH_FEEDS_TOAST_ID,
            position: 'bottom-right',
            duration: REFRESH_FEEDS_TOAST_DURATION,
            closeButton: false,
        });
        return;
    }

    if (progress.status === 'error') {
        toast.error('订阅抓取失败', {
            id: REFRESH_FEEDS_TOAST_ID,
            position: 'bottom-right',
            duration: REFRESH_FEEDS_TOAST_DURATION,
            closeButton: false,
        });
    }
}

function App() {
    const isDragging = useDragging(state => state.isDragging);

    useEffect(() => {
        const removeProgress = window.electron.ipcRenderer.on('refresh-feeds-progress', (_event, progress: RefreshFeedsProgress) => {
            showRefreshFeedsToast(progress);
        });
        window.electron.ipcRenderer.invoke('get-refresh-feeds-status').then(showRefreshFeedsToast);

        const remove = window.electron.ipcRenderer.on('refresh-feeds', () => {
            console.log('refresh-feeds', dayjs().format('YYYY-MM-DD HH:mm:ss'));
            refreshAll();
        });
        return () => {
            removeProgress();
            remove();
        };
    }, []);

    return (
        <ThemeProvider defaultTheme="system" storageKey="feeday-theme">
            <div className={cn('flex h-screen w-screen', isDragging ? 'cursor-ew-resize' : 'cursor-auto')}>
                <Sidebar />
                <View />
            </div>
            <Toaster toastOptions={{ style: { fontFamily: 'var(--font-ui)' } }} />
        </ThemeProvider>
    );
}

export default App;
