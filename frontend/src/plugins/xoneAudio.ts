import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle,
} from "@capacitor/core";
import type { Track } from "../types";

export interface NativeTrackPayload {
  videoId: string;
  title: string;
  artist: string;
  album: string;
  thumbnail: string;
  durationSeconds?: number;
  streamUrl?: string;
  expiresAt?: number;
}

export interface NativePlaybackStateEvent {
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  ended?: boolean;
  error?: string | null;
  currentTrack?: Track | null;
}

export interface WavePrepProgressEvent {
  videoId: string;
  progress: number;
  stage: "downloading" | "cached";
}

export interface ResolvedStreamEntry {
  videoId: string;
  streamUrl: string;
  expiresAt: number;
  mimeType?: string;
  acodec?: string;
  cached?: boolean;
  resolutionMs?: number;
}

export interface XoneAudioPlugin {
  playTrack(
    options: NativeTrackPayload
  ): Promise<{ started: boolean; cached?: boolean; resolutionMs?: number }>;
  togglePlayPause(options?: { playing?: boolean }): Promise<{ isPlaying: boolean }>;
  seekTo(options: { positionMs: number }): Promise<void>;
  setQueue(options: {
    tracks: NativeTrackPayload[];
    startIndex?: number;
    repeatMode?: string;
  }): Promise<void>;
  searchSongs(options: {
    query: string;
  }): Promise<{
    topResult: Track | null;
    songs: Track[];
    suggestions?: string[];
  }>;
  getSearchSuggestions(options: {
    query: string;
  }): Promise<{ suggestions: string[] }>;
  getRadioQueue(options: {
    videoId: string;
    limit?: number;
  }): Promise<{ tracks: Track[] }>;
  fetchYoutubePlaylist(options: {
    playlistId: string;
    maxTracks?: number;
  }): Promise<{ title: string; coverUrl: string; tracks: Track[] }>;
  resolveStreamUrl(options: {
    videoId: string;
    forceRefresh?: boolean;
  }): Promise<ResolvedStreamEntry>;
  prefetchTrackHead(options: {
    trackId: string;
    streamUrl?: string;
    expiresAt?: number;
    cacheKey?: string;
    lengthBytes?: number;
    cancelPrevious?: boolean;
  }): Promise<{
    trackId: string;
    cacheKey: string;
    alreadyCached: boolean;
    prefetched: boolean;
    streamUrl?: string;
    expiresAt?: number;
  }>;
  cancelPrefetches(): Promise<{ cancelled: boolean }>;
  downloadTrack(options: {
    videoId: string;
    title?: string;
    artist?: string;
  }): Promise<{ localPath: string; sizeBytes: number }>;
  prepareWaveAudio(options: {
    videoId: string;
  }): Promise<{ localFilePath: string; cached: boolean }>;
  deleteDownload(options: {
    videoId: string;
  }): Promise<{ deleted?: boolean; videoId?: string }>;
  openDownloadsFolder(): Promise<{ opened: boolean }>;
  scanOfflineDownloads(): Promise<{ tracks: Track[] }>;
  setVolume(options: { volume: number }): Promise<void>;
  setAudioEffects(options: {
    eightD: boolean;
    slowedReverb: boolean;
  }): Promise<{ eightD: boolean; slowedReverb: boolean }>;
  addListener(
    eventName: "playbackState",
    listenerFunc: (event: NativePlaybackStateEvent) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: "wavePrepProgress",
    listenerFunc: (event: WavePrepProgressEvent) => void
  ): Promise<PluginListenerHandle>;
}

export const XoneAudio = registerPlugin<XoneAudioPlugin>("XoneAudio");

export const STREAM_URL_TTL_MS = 4.5 * 60 * 60 * 1000;
export const STREAM_URL_SAFETY_MARGIN_MS = 15 * 60 * 1000;
export const HEAD_PREFETCH_BYTES = 384 * 1024;
export const SPECULATIVE_PREFETCH_BYTES = 256 * 1024;

const STREAM_DB_NAME = "xone_stream_url_cache";
const STREAM_DB_VERSION = 1;
const STREAM_STORE_NAME = "stream_urls";

const memoryStreamCache = new Map<string, ResolvedStreamEntry>();
const inFlightStreamResolves = new Map<string, Promise<ResolvedStreamEntry>>();
let streamDbPromise: Promise<IDBDatabase> | null = null;
let hydratePromise: Promise<void> | null = null;

export function cacheKeyForTrack(videoId: string): string {
  const cleanId = videoId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  return `xone_track_${cleanId}`;
}

export function isStreamEntryValid(
  entry: Pick<ResolvedStreamEntry, "streamUrl" | "expiresAt"> | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!entry || !entry.streamUrl) return false;
  return entry.expiresAt - STREAM_URL_SAFETY_MARGIN_MS > nowMs;
}

function openStreamCacheDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === "undefined") {
    return Promise.reject(new Error("IndexedDB unavailable"));
  }
  if (streamDbPromise) return streamDbPromise;

  streamDbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(STREAM_DB_NAME, STREAM_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STREAM_STORE_NAME)) {
        db.createObjectStore(STREAM_STORE_NAME, { keyPath: "videoId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      streamDbPromise = null;
      reject(req.error ?? new Error("Failed opening stream URL cache"));
    };
  });

  return streamDbPromise;
}

export async function hydrateStreamUrlCache(): Promise<void> {
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    try {
      const db = await openStreamCacheDb();
      const entries = await new Promise<ResolvedStreamEntry[]>(
        (resolve, reject) => {
          const tx = db.transaction(STREAM_STORE_NAME, "readonly");
          const store = tx.objectStore(STREAM_STORE_NAME);
          const req = store.getAll();
          req.onsuccess = () =>
            resolve((req.result as ResolvedStreamEntry[]) ?? []);
          req.onerror = () =>
            reject(req.error ?? new Error("Failed hydrating stream URL cache"));
        }
      );
      const now = Date.now();
      for (const item of entries) {
        if (item?.videoId && isStreamEntryValid(item, now)) {
          memoryStreamCache.set(item.videoId, item);
        }
      }
    } catch {
      // ignore IndexedDB unavailability
    }
  })();
  return hydratePromise;
}

async function readIdbStreamEntry(
  videoId: string
): Promise<ResolvedStreamEntry | null> {
  try {
    const db = await openStreamCacheDb();
    const record = await new Promise<ResolvedStreamEntry | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STREAM_STORE_NAME, "readonly");
        const req = tx.objectStore(STREAM_STORE_NAME).get(videoId);
        req.onsuccess = () =>
          resolve(req.result as ResolvedStreamEntry | undefined);
        req.onerror = () => reject(req.error ?? new Error("IDB read failed"));
      }
    );
    if (record && isStreamEntryValid(record)) {
      memoryStreamCache.set(videoId, record);
      return record;
    }
  } catch {
    // ignore IndexedDB failures
  }
  return null;
}

async function writeIdbStreamEntry(entry: ResolvedStreamEntry): Promise<void> {
  try {
    const db = await openStreamCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STREAM_STORE_NAME, "readwrite");
      tx.objectStore(STREAM_STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IDB write failed"));
    });
  } catch {
    // ignore IndexedDB failures
  }
}

export function getCachedStreamUrlSync(
  videoId: string
): ResolvedStreamEntry | null {
  const cleanId = videoId.trim();
  if (!cleanId) return null;
  const cached = memoryStreamCache.get(cleanId);
  if (cached && isStreamEntryValid(cached)) {
    return cached;
  }
  if (cached) {
    memoryStreamCache.delete(cleanId);
  }
  return null;
}

export async function getCachedStreamUrl(
  videoId: string
): Promise<ResolvedStreamEntry | null> {
  const cleanId = videoId.trim();
  if (!cleanId) return null;
  const mem = getCachedStreamUrlSync(cleanId);
  if (mem) return mem;
  return readIdbStreamEntry(cleanId);
}

export async function setCachedStreamUrl(
  videoId: string,
  streamUrl: string,
  expiresAt = Date.now() + STREAM_URL_TTL_MS,
  extras?: Partial<Omit<ResolvedStreamEntry, "videoId" | "streamUrl" | "expiresAt">>
): Promise<ResolvedStreamEntry | null> {
  const cleanId = videoId.trim();
  const cleanUrl = streamUrl.trim();
  if (!cleanId || !cleanUrl) return null;
  const boundedExpiry = Math.max(
    Date.now() + STREAM_URL_SAFETY_MARGIN_MS + 60_000,
    Math.min(expiresAt, Date.now() + STREAM_URL_TTL_MS)
  );
  const entry: ResolvedStreamEntry = {
    videoId: cleanId,
    streamUrl: cleanUrl,
    expiresAt: boundedExpiry,
    ...extras,
  };
  memoryStreamCache.set(cleanId, entry);
  await writeIdbStreamEntry(entry);
  return entry;
}

export async function invalidateCachedStreamUrl(videoId: string): Promise<void> {
  const cleanId = videoId.trim();
  if (!cleanId) return;
  memoryStreamCache.delete(cleanId);
  try {
    const db = await openStreamCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STREAM_STORE_NAME, "readwrite");
      tx.objectStore(STREAM_STORE_NAME).delete(cleanId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IDB delete failed"));
    });
  } catch {
    // ignore IndexedDB failures
  }
}

export async function resolveAndCacheStreamUrl(
  videoId: string,
  forceRefresh = false
): Promise<ResolvedStreamEntry> {
  const cleanId = videoId.trim();
  if (!cleanId) {
    throw new Error("Missing track videoId");
  }

  if (!forceRefresh) {
    const cached = await getCachedStreamUrl(cleanId);
    if (cached) {
      return { ...cached, cached: true, resolutionMs: 0 };
    }
  } else {
    await invalidateCachedStreamUrl(cleanId);
  }

  const existingPromise = inFlightStreamResolves.get(cleanId);
  if (existingPromise && !forceRefresh) {
    return existingPromise;
  }

  const promise = (async (): Promise<ResolvedStreamEntry> => {
    if (Capacitor.isNativePlatform()) {
      const res = await XoneAudio.resolveStreamUrl({
        videoId: cleanId,
        forceRefresh,
      });
      const entry: ResolvedStreamEntry = {
        videoId: cleanId,
        streamUrl: res.streamUrl,
        expiresAt: res.expiresAt || Date.now() + STREAM_URL_TTL_MS,
        mimeType: res.mimeType,
        acodec: res.acodec,
        cached: Boolean(res.cached),
        resolutionMs: res.resolutionMs ?? 0,
      };
      memoryStreamCache.set(cleanId, entry);
      void writeIdbStreamEntry(entry);
      return entry;
    }

    const suffix = forceRefresh ? "?refresh=true" : "";
    const resp = await fetch(
      `/api/stream/${encodeURIComponent(cleanId)}${suffix}`,
      { headers: { "Content-Type": "application/json" } }
    );
    if (!resp.ok) {
      throw new Error(`Stream request failed (${resp.status})`);
    }
    const info = (await resp.json()) as {
      stream_url: string;
      expires_at?: number;
      mime_type?: string;
      acodec?: string;
      cached?: boolean;
      resolution_ms?: number;
    };
    const rawExpiresMs =
      info.expires_at && info.expires_at > 0
        ? info.expires_at < 1e12
          ? info.expires_at * 1000
          : info.expires_at
        : Date.now() + STREAM_URL_TTL_MS;
    const entry: ResolvedStreamEntry = {
      videoId: cleanId,
      streamUrl: info.stream_url,
      expiresAt: Math.min(rawExpiresMs, Date.now() + STREAM_URL_TTL_MS),
      mimeType: info.mime_type,
      acodec: info.acodec,
      cached: Boolean(info.cached),
      resolutionMs: info.resolution_ms ?? 0,
    };
    memoryStreamCache.set(cleanId, entry);
    void writeIdbStreamEntry(entry);
    return entry;
  })();

  inFlightStreamResolves.set(cleanId, promise);
  try {
    return await promise;
  } finally {
    if (inFlightStreamResolves.get(cleanId) === promise) {
      inFlightStreamResolves.delete(cleanId);
    }
  }
}

export async function prefetchTrackStreamHead(
  videoId: string,
  options?: {
    lengthBytes?: number;
    cancelPrevious?: boolean;
  }
): Promise<void> {
  const cleanId = videoId.trim();
  if (!cleanId) return;
  const lengthBytes = options?.lengthBytes ?? HEAD_PREFETCH_BYTES;
  const cached = await getCachedStreamUrl(cleanId);

  if (Capacitor.isNativePlatform()) {
    const res = await XoneAudio.prefetchTrackHead({
      trackId: cleanId,
      streamUrl: cached?.streamUrl,
      expiresAt: cached?.expiresAt,
      cacheKey: cacheKeyForTrack(cleanId),
      lengthBytes,
      cancelPrevious: options?.cancelPrevious ?? false,
    });
    if (res.streamUrl && res.expiresAt) {
      await setCachedStreamUrl(cleanId, res.streamUrl, res.expiresAt);
    }
    return;
  }

  await resolveAndCacheStreamUrl(cleanId);
  if (typeof fetch !== "undefined") {
    const maxByte = Math.max(1024, lengthBytes) - 1;
    await fetch(`/api/proxy/${encodeURIComponent(cleanId)}`, {
      headers: { Range: `bytes=0-${maxByte}` },
    }).catch(() => {});
  }
}

export async function cancelAllPrefetches(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await XoneAudio.cancelPrefetches();
  } catch {
    // ignore transient native errors
  }
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  const q = needle.replace(/\s+/g, "");
  if (!q || !haystack) return false;
  let qi = 0;
  for (let i = 0; i < haystack.length; i += 1) {
    if (haystack[i] === q[qi]) {
      qi += 1;
      if (qi === q.length) return true;
    }
  }
  return false;
}

function computeFuzzyMatchScore(track: Track, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const title = (track.title || "").toLowerCase().trim();
  const artist = (track.artist || "").toLowerCase().trim();
  const normTitle = title
    .replace(/\s*[([][^\])]*[)\]]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let score = 0;
  if (title.startsWith(q) || normTitle.startsWith(q) || artist.startsWith(q)) {
    score += 35;
  }

  const qWords = q.split(/\s+/).filter(Boolean);
  const targetWords = `${title} ${artist}`
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const wordHit =
    qWords.length <= 1
      ? targetWords.some((tw) => tw.startsWith(q))
      : qWords.every((qw) => targetWords.some((tw) => tw.startsWith(qw)));
  if (wordHit) {
    score += 20;
  }

  if (isOrderedSubsequence(q, title) || isOrderedSubsequence(q, artist)) {
    score += 12;
  }

  return score;
}

export function scoreAndRankSearchTracks(
  tracks: Track[],
  rawQuery: string,
  expandedQuery?: string
): Track[] {
  if (!tracks.length) return tracks;
  const cleanRaw = rawQuery.trim();
  const cleanExp = expandedQuery?.trim();

  return [...tracks].sort((a, b) => {
    const popA = Math.log10(Math.max(a.view_count ?? 0, 1)) * 14;
    const popB = Math.log10(Math.max(b.view_count ?? 0, 1)) * 14;
    const offA =
      a.is_official_channel ||
      /\s-\s*topic$/i.test(a.artist || "") ||
      (a.video_type === "MUSIC_VIDEO_TYPE_ATV" && Boolean(a.album))
        ? 25
        : 0;
    const offB =
      b.is_official_channel ||
      /\s-\s*topic$/i.test(b.artist || "") ||
      (b.video_type === "MUSIC_VIDEO_TYPE_ATV" && Boolean(b.album))
        ? 25
        : 0;

    const matchA = cleanRaw
      ? Math.max(
          computeFuzzyMatchScore(a, cleanRaw),
          cleanExp ? computeFuzzyMatchScore(a, cleanExp) * 0.92 : 0
        )
      : 0;
    const matchB = cleanRaw
      ? Math.max(
          computeFuzzyMatchScore(b, cleanRaw),
          cleanExp ? computeFuzzyMatchScore(b, cleanExp) * 0.92 : 0
        )
      : 0;

    return popB + offB + matchB - (popA + offA + matchA);
  });
}

export function toNativeTrackPayload(track: Track): NativeTrackPayload {
  const cached = getCachedStreamUrlSync(track.video_id);
  return {
    videoId: track.video_id,
    title: track.title,
    artist: track.artist,
    album: track.album || "Xone",
    thumbnail: track.thumbnail || "",
    durationSeconds: track.duration_seconds || 0,
    ...(cached
      ? {
          streamUrl: cached.streamUrl,
          expiresAt: cached.expiresAt,
        }
      : {}),
  };
}
