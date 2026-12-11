import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-3 left-3 z-50 flex items-center gap-2 rounded-full bg-[#FFF6DF] border border-[#DDB862] px-3.5 py-1.5 text-xs font-bold text-[#593B07] shadow-lg dark:bg-[#231B12]/95 dark:border-[#F59E0B]/45 dark:text-[#FDE68A]"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#A47A2A] dark:text-[#F59E0B]" />
      <span>Offline — Practice vs Bots &amp; Pass-and-Play still work</span>
    </div>
  );
};
