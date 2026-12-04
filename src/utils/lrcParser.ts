import type { ParsedLyricLine, ParsedLyricWord } from '../types/music';

const RE_LINE_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const RE_WORD_TAG = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]*)/g;
const RE_META_TAG = /^\[(ti|ar|al|by|offset):(.*)\]$/i;

function parseTimeTag(minStr: string, secStr: string, fracStr?: string): number {
  const mins = Number.parseInt(minStr, 10) || 0;
  const secs = Number.parseInt(secStr, 10) || 0;
  let frac = 0;
  if (fracStr) {
    if (fracStr.length === 1) frac = Number.parseInt(fracStr, 10) / 10;
    else if (fracStr.length === 2) frac = Number.parseInt(fracStr, 10) / 100;
    else frac = Number.parseInt(fracStr.slice(0, 3), 10) / 1000;
  }
  return mins * 60 + secs + frac;
}

export function parseLrc(rawLyrics: string): {
  lines: ParsedLyricLine[];
  isTimed: boolean;
  isWordTimed: boolean;
} {
  const cleaned = (rawLyrics || '').replace(/\r/g, '').trim();
  if (!cleaned) {
    return { lines: [], isTimed: false, isWordTimed: false };
  }

  let offsetSec = 0;
  const timedLines: ParsedLyricLine[] = [];
  const plainLines: string[] = [];
  let hasWordTags = false;

  for (const rawLine of cleaned.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;

    const meta = RE_META_TAG.exec(line);
    if (meta) {
      if (meta[1].toLowerCase() === 'offset') {
        const ms = Number.parseFloat(meta[2].trim());
        if (Number.isFinite(ms)) offsetSec = ms / 1000;
      }
      continue;
    }

    RE_LINE_TAG.lastIndex = 0;
    const timestamps: number[] = [];
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = RE_LINE_TAG.exec(line)) !== null) {
      timestamps.push(Math.max(0, parseTimeTag(match[1], match[2], match[3]) + offsetSec));
      lastIndex = RE_LINE_TAG.lastIndex;
    }

    if (timestamps.length === 0) {
      plainLines.push(line);
      continue;
    }

    const content = line.slice(lastIndex).trim();
    if (!content) continue;

    // Check for Enhanced LRC word timestamps <mm:ss.xx>
    RE_WORD_TAG.lastIndex = 0;
    const words: ParsedLyricWord[] = [];
    let wordMatch: RegExpExecArray | null;
    while ((wordMatch = RE_WORD_TAG.exec(content)) !== null) {
      const wTime = Math.max(0, parseTimeTag(wordMatch[1], wordMatch[2], wordMatch[3]) + offsetSec);
      words.push({ time: wTime, endTime: wTime, text: wordMatch[4] });
    }

    if (words.length > 0) {
      hasWordTags = true;
      for (let i = 0; i < words.length; i++) {
        words[i].endTime = i + 1 < words.length ? words[i + 1].time : words[i].time + 0.6;
      }
      const plainText = words.map((w) => w.text).join('');
      for (const ts of timestamps) {
        timedLines.push({
          time: ts,
          endTime: ts,
          text: plainText,
          words,
        });
      }
    } else {
      for (const ts of timestamps) {
        timedLines.push({
          time: ts,
          endTime: ts,
          text: content,
        });
      }
    }
  }

  if (timedLines.length === 0) {
    return {
      lines: plainLines.map((text, idx) => ({ time: idx, endTime: idx + 1, text })),
      isTimed: false,
      isWordTimed: false,
    };
  }

  timedLines.sort((a, b) => a.time - b.time);
  for (let i = 0; i < timedLines.length; i++) {
    const nextTime = i + 1 < timedLines.length ? timedLines[i + 1].time : timedLines[i].time + 5;
    timedLines[i].endTime = Math.max(timedLines[i].time + 0.2, nextTime);
    if (timedLines[i].words && timedLines[i].words!.length > 0) {
      const lastWord = timedLines[i].words![timedLines[i].words!.length - 1];
      lastWord.endTime = Math.max(lastWord.time + 0.15, timedLines[i].endTime);
    }
  }

  return {
    lines: timedLines,
    isTimed: true,
    isWordTimed: hasWordTags,
  };
}

export function findActiveLyricIndex(lines: ParsedLyricLine[], currentTime: number): number {
  if (lines.length === 0 || currentTime < lines[0].time) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= currentTime) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}
