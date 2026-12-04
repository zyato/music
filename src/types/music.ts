export type ProviderId = 'kuwo' | 'netease' | 'es' | 'sou';

export type SearchType = 'song' | 'artist' | 'playlist';

export type QualityLevel = 1 | 2 | 3;

export type PlayMode = 'sequence' | 'loop' | 'single' | 'shuffle';

export type TransportMode = 'dev-proxy' | 'proxy' | 'direct';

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

export interface AppConfig {
  baseUrl: string;
  appRequestPath: string;
  providers: ProviderId[];
  defaultProviders: ProviderId[];
  searchLimit: number;
  quality: QualityLevel;
  platform: string;
  version: string;
  transportMode: TransportMode;
  corsProxyUrl: string;
}

export interface DownloadProgress {
  songKey: string;
  songName: string;
  artist: string;
  stage: 'metadata' | 'url' | 'downloading' | 'tagging' | 'done' | 'error';
  loaded: number;
  total: number;
  percent: number;
  filename?: string;
  tagSummary?: string;
  error?: string;
}
