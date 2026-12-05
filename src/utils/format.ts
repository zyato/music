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
        label: '渴望-zp',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case 'netease':
      return {
        label: '婉约-zp',
        badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'es':
      return {
        label: 'ES-zp',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      };
    case 'sou':
      return {
        label: '聚合-zp',
        badgeClass: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
      };
    case 'tabos_netease':
      return {
        label: '婉约-ip',
        badgeClass: 'bg-rose-500/15 text-rose-200 border-rose-500/35',
      };
    case 'tabos_qq':
      return {
        label: '清泉-ip',
        badgeClass: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/35',
      };
    case 'tabos_kuwo':
      return {
        label: '渴望-ip',
        badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-500/35',
      };
    case 'tabos_kugou':
      return {
        label: '空港-ip',
        badgeClass: 'bg-blue-500/15 text-blue-200 border-blue-500/35',
      };
    case 'ext_tencent':
      return {
        label: '清泉-gdos',
        badgeClass: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
      };
    case 'ext_cn_netease':
      return {
        label: '婉约-gdcn',
        badgeClass: 'bg-rose-500/15 text-rose-200 border-rose-500/35',
      };
    case 'ext_cn_embeat':
      return {
        label: 'Embeat-gdcn',
        badgeClass: 'bg-teal-500/15 text-teal-200 border-teal-500/35',
      };
    case 'ext_netease':
      return {
        label: '婉约-gdos',
        badgeClass: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
      };
    case 'ext_kuwo':
      return {
        label: '渴望-gdos',
        badgeClass: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
      };
    case 'ext_kugou':
      return {
        label: '空港-gdos',
        badgeClass: 'bg-blue-500/15 text-blue-300 border-blue-500/30',
      };
    case 'ext_migu':
      return {
        label: '蘑菇-gdos',
        badgeClass: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
      };
    case 'ext_joox':
      return {
        label: 'JooX-gdos',
        badgeClass: 'bg-lime-500/15 text-lime-300 border-lime-500/30',
      };
    case 'ext_apple':
      return {
        label: 'AM-gdos',
        badgeClass: 'bg-rose-500/15 text-rose-200 border-rose-500/30',
      };
    case 'ext_ytmusic':
      return {
        label: 'YTM-gdos',
        badgeClass: 'bg-red-500/15 text-red-300 border-red-500/30',
      };
    case 'ext_bilibili':
      return {
        label: 'Bilibili-gdos',
        badgeClass: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
      };
    case 'ext_embeat':
      return {
        label: 'Embeat-gdos',
        badgeClass: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
      };
    default:
      return {
        label: source || '未知',
        badgeClass: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40',
      };
  }
}
