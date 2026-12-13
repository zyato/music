export type BuiltinProviderId =
  | 'kuwo'
  | 'netease'
  | 'es'
  | 'sou'
  | 'tabos_netease'
  | 'tabos_qq'
  | 'tabos_kuwo'
  | 'tabos_kugou';

export type ExtProviderId =
  | 'ext_tencent'
  | 'ext_netease'
  | 'ext_kuwo'
  | 'ext_kugou'
  | 'ext_migu'
  | 'ext_joox'
  | 'ext_apple'
  | 'ext_ytmusic'
  | 'ext_bilibili'
  | 'ext_embeat'
  | 'ext_cn_netease'
  | 'ext_cn_embeat';

export type ProviderId = BuiltinProviderId | ExtProviderId;

export type SearchType = 'song' | 'artist' | 'playlist';

export type QualityLevel = 1 | 2 | 3;

export type PlayMode = 'sequence' | 'loop' | 'single' | 'shuffle';

export type LyricPrecision = '逐字歌词' | '行级歌词' | '纯文本歌词' | '无歌词';

export interface Song {
  id: string;
  uniqueId?: string;
  source: string;
  sourceId: string;
  sourceType: number;
  name: string;
  artist: string;
  album: string;
  date: string;
  lyricist: string;
  composer: string;
  lyrics: string;
  cover: string;
  duration: number;
  flac: boolean;
  hq: boolean;
  enriched?: boolean;
  /** Extended bridge upstream source key */
  extSource?: string;
  /** Extended bridge cover art lookup id */
  picId?: string;
  /** Extended bridge lyric lookup id */
  lyricId?: string;
}

export interface ProviderSearchColumn {
  provider: ProviderId;
  songs: Song[];
  error?: string;
  challengeUrl?: string;
  bridgeMissing?: boolean;
}

export interface Artist {
  id: string;
  name: string;
  source: string;
  cover: string;
  songCount: number;
  albumCount: number;
}

export interface Playlist {
  id: number;
  name: string;
  description: string;
  cover: string;
  total: number;
  tag?: string;
}

export interface RankChart {
  id: string;
  name: string;
  cover: string;
  source: string;
  sourceId: string;
}

export interface HomeFeedResult {
  charts: RankChart[];
  topSongs: Song[];
}

export interface PlayUrlResult {
  url: string;
  vipPlayUrl?: string;
  quality: number;
  fileSize: number;
}

export interface ParsedLyricWord {
  time: number;
  endTime: number;
  text: string;
}

export interface ParsedLyricLine {
  time: number;
  endTime: number;
  text: string;
  words?: ParsedLyricWord[];
}

export type MotionMode = 'lite' | 'standard' | 'full';

export type DownloadSaveMode = 'default' | 'directory' | 'file-manager';

export interface AppConfig {
  providers: ProviderId[];
  defaultProviders: ProviderId[];
  searchLimit: number;
  quality: QualityLevel;
  reducedMotion: boolean;
  motionMode?: MotionMode;
  playMode?: PlayMode;
  downloadSaveMode?: DownloadSaveMode;
  downloadDirName?: string;
}

export interface PendingDownloadSave {
  bytes: Uint8Array;
  filename: string;
  mimeType: string;
  reason: 'file-manager' | 'permission';
  dirName?: string;
}

export interface DownloadProgress {
  songKey: string;
  songName: string;
  artist: string;
  stage: 'metadata' | 'url' | 'downloading' | 'tagging' | 'awaiting_save' | 'done' | 'error';
  loaded: number;
  total: number;
  percent: number;
  filename?: string;
  tagSummary?: string;
  error?: string;
  pendingSave?: PendingDownloadSave;
}
