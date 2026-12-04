export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function getProviderMeta(source: string): { label: string; badgeClass: string } {
  switch ((source || '').toLowerCase()) {
    case 'kuwo':
      return {
        label: '酷我',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case 'netease':
      return {
        label: '网易云',
        badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'es':
      return {
        label: 'ES',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      };
    case 'sou':
      return {
        label: '聚合',
        badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
      };
    default:
      return {
        label: source || '未知',
        badgeClass: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40',
      };
  }
}
