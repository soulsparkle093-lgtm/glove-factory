import React, { useEffect, useState } from 'react';
import { getOfflineQueueCount, subscribeOfflineQueue } from '../../utils/offlineSyncQueue';

export const OfflineIndicator: React.FC = () => {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingCount, setPendingCount] = useState(() => getOfflineQueueCount());

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    const unsubQueue = subscribeOfflineQueue(setPendingCount);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      unsubQueue();
    };
  }, []);

  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      className={`fixed bottom-20 lg:bottom-4 left-4 z-[150] flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-black text-white shadow-lg border ${
        !isOnline
          ? 'bg-amber-600 border-amber-400'
          : 'bg-blue-700 border-blue-400'
      }`}
    >
      <span className="h-2.5 w-2.5 rounded-full bg-white animate-pulse" />
      <span>
        {!isOnline
          ? pendingCount > 0
            ? `Offline - Sync Pending (${pendingCount})`
            : 'Offline - Sync Pending'
          : `Sync Pending (${pendingCount})...`}
      </span>
    </div>
  );
};
