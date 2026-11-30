import { Capacitor, CapacitorHttp } from "@capacitor/core";
import { XoneAudio } from "../plugins/xoneAudio";
import type { Track } from "../types";
import * as api from "./musicApi";

export type ImportPlatform = "youtube" | "spotify" | "apple";

export interface ParsedPlaylistTrack {
  title: string;
  artist: string;
  videoId?: string;
  duration?: string;
  durationSeconds?: number;
  thumbnail?: string;
  album?: string;
}

export interface ParsedPlaylistResult {
  platform: ImportPlatform;
  title: string;
  coverUrl: string;
  tracks: ParsedPlaylistTrack[];
}

export interface ImportProgressEvent {
  phase: "fetching" | "matching" | "saving";
  platform: ImportPlatform;
  playlistTitle: string;
  processed: number;
  matched: number;
  total: number;
}

export interface DetectedPlaylistTarget {
  platform: ImportPlatform;
  id?: string;
  normalizedUrl: string;
}

export interface ImportedPlaylistPayload {
  platform: ImportPlatform;
  title: string;
  coverUrl: string;
  tracks: Track[];
  totalSourceTracks: number;
}

const DESKTOP_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MATCH_CONCURRENCY = 4;

export function detectPlaylistPlatform(
  rawInput: string
): DetectedPlaylistTarget | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  const spotifyUriMatch = /^spotify:playlist:([A-Za-z0-9]+)/i.exec(trimmed);
  if (spotifyUriMatch) {
    return {
      platform: "spotify",
      id: spotifyUriMatch[1],
      normalizedUrl: `https://open.spotify.com/playlist/${spotifyUriMatch[1]}`,
    };
  }

  let candidateUrl = trimmed;
  if (!/^https?:\/\//i.test(candidateUrl)) {
    candidateUrl = `https://${candidateUrl}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidateUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();

  if (
    host === "youtube.com" ||
    host.endsWith(".youtube.com") ||
    host === "youtu.be"
  ) {
    const listId = parsed.searchParams.get("list")?.trim();
    if (listId) {
      return {
        platform: "youtube",
        id: listId,
        normalizedUrl: parsed.toString(),
      };
    }
    return null;
  }

  if (
    host === "open.spotify.com" ||
    host === "play.spotify.com" ||
    host.endsWith(".spotify.com")
  ) {
    const match = /\/(?:embed\/)?playlist\/([A-Za-z0-9]+)/i.exec(parsed.pathname);
    if (match) {
      return {
        platform: "spotify",
        id: match[1],
        normalizedUrl: `https://open.spotify.com/playlist/${match[1]}`,
      };
    }
    return null;
  }

  if (host === "music.apple.com" || host === "itunes.apple.com") {
    if (/\/playlist\//i.test(parsed.pathname)) {
      return {
        platform: "apple",
        normalizedUrl: parsed.toString(),
      };
    }
    return null;
  }

  return null;
}

async function fetchExternalText(
  url: string,
  extraHeaders?: Record<string, string>
): Promise<string> {
  const headers: Record<string, string> = {
    "User-Agent": DESKTOP_USER_AGENT,
    "Accept-Language": "en-US,en;q=0.9",
    ...(extraHeaders ?? {}),
  };

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.get({
      url,
      headers,
      responseType: "text",
      connectTimeout: 15000,
      readTimeout: 15000,
    });
    if (res.status < 200 || res.status >= 400) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (typeof res.data === "string") {
      return res.data;
    }
    return JSON.stringify(res.data ?? "");
  }

  const res = await fetch(url, { headers });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  return res.text();
}

function formatMsDuration(ms?: number | null): {
  duration: string;
  durationSeconds: number;
} {
  if (!ms || !Number.isFinite(ms) || ms <= 0) {
    return { duration: "0:00", durationSeconds: 0 };
  }
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return {
    duration: `${mins}:${secs.toString().padStart(2, "0")}`,
    durationSeconds: totalSec,
  };
}

function parseIsoDuration(iso?: string | null): {
  duration: string;
  durationSeconds: number;
} {
  if (!iso || typeof iso !== "string") {
    return { duration: "0:00", durationSeconds: 0 };
  }
  const match = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/i.exec(iso.trim());
  if (!match) return { duration: "0:00", durationSeconds: 0 };
  const hours = Number(match[1] ?? 0);
  const mins = Number(match[2] ?? 0);
  const secs = Number(match[3] ?? 0);
  const total = hours * 3600 + mins * 60 + secs;
  if (total <= 0) return { duration: "0:00", durationSeconds: 0 };
  const outMins = Math.floor(total / 60);
  const outSecs = total % 60;
  return {
    duration: `${outMins}:${outSecs.toString().padStart(2, "0")}`,
    durationSeconds: total,
  };
}

function cleanMetadataText(value: string): string {
  return value.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
}

function parseHtmlDocument(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

function readMetaContent(doc: Document, selector: string): string {
  return cleanMetadataText(
    doc.querySelector(selector)?.getAttribute("content") ?? ""
  );
}

// ---------- YouTube / YouTube Music Parser ----------

async function fetchYoutubePlaylistParsed(
  playlistId: string
): Promise<ParsedPlaylistResult> {
  if (Capacitor.isNativePlatform()) {
    const res = await XoneAudio.fetchYoutubePlaylist({ playlistId });
    return {
      platform: "youtube",
      title: res.title?.trim() || "YouTube Playlist",
      coverUrl: res.coverUrl?.trim() || res.tracks?.[0]?.thumbnail || "",
      tracks: (res.tracks ?? []).map((t) => ({
        title: t.title,
        artist: t.artist,
        videoId: t.video_id || t.id,
        duration: t.duration,
        durationSeconds: t.duration_seconds,
        thumbnail: t.thumbnail,
        album: t.album,
      })),
    };
  }

  const browseId =
    playlistId.startsWith("VL") ||
    playlistId.startsWith("MPRE") ||
    playlistId.startsWith("OLAK")
      ? playlistId
      : `VL${playlistId}`;
  const res = await fetch(
    `https://music.youtube.com/youtubei/v1/browse?prettyPrint=false`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        context: {
          client: {
            clientName: "WEB_REMIX",
            clientVersion: "1.20241106.01.00",
            hl: "en",
            gl: "US",
          },
        },
        browseId,
      }),
    }
  );
  if (!res.ok) {
    throw new Error("Could not load this YouTube playlist.");
  }
  const data = (await res.json()) as Record<string, unknown>;
  const tracks: ParsedPlaylistTrack[] = [];
  const seen = new Set<string>();
  let title = "YouTube Playlist";
  let coverUrl = "";

  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const rec = node as Record<string, unknown>;
    const header = (rec.musicDetailHeaderRenderer ??
      rec.musicResponsiveHeaderRenderer) as Record<string, unknown> | undefined;
    if (header) {
      const tRuns = (header.title as { runs?: Array<{ text?: string }> })?.runs;
      if (tRuns?.length) {
        title = tRuns.map((r) => r.text ?? "").join("").trim() || title;
      }
      const thumbs = (
        header.thumbnail as {
          musicThumbnailRenderer?: {
            thumbnail?: { thumbnails?: Array<{ url?: string }> };
          };
        }
      )?.musicThumbnailRenderer?.thumbnail?.thumbnails;
      if (thumbs?.length && !coverUrl) {
        coverUrl = thumbs[thumbs.length - 1]?.url ?? "";
      }
    }

    const item = rec.musicResponsiveListItemRenderer as
      | Record<string, unknown>
      | undefined;
    if (item) {
      const vid = (item.playlistItemData as { videoId?: string })?.videoId;
      const cols = item.flexColumns as
        | Array<{
            musicResponsiveListItemFlexColumnRenderer?: {
              text?: { runs?: Array<{ text?: string }> };
            };
          }>
        | undefined;
      const trackTitle =
        cols?.[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs?.[0]
          ?.text ?? "";
      const artistText =
        cols?.[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs
          ?.map((r) => r.text ?? "")
          .join("")
          .split("•")[0]
          ?.trim() || "Unknown Artist";
      if (vid && trackTitle && !seen.has(vid)) {
        seen.add(vid);
        tracks.push({
          title: trackTitle,
          artist: artistText,
          videoId: vid,
          thumbnail: `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        });
      }
      return;
    }

    Object.values(rec).forEach(walk);
  };

  walk(data);
  if (tracks.length === 0) {
    throw new Error("Playlist is private, empty, or unavailable.");
  }

  return {
    platform: "youtube",
    title,
    coverUrl: coverUrl || tracks[0]?.thumbnail || "",
    tracks,
  };
}

// ---------- Spotify Embed Parser ----------

function extractSpotifyTracksFromJson(
  payload: unknown
): { title: string; coverUrl: string; tracks: ParsedPlaylistTrack[] } | null {
  if (!payload || typeof payload !== "object") return null;

  let title = "";
  let coverUrl = "";
  const tracks: ParsedPlaylistTrack[] = [];
  const seenKeys = new Set<string>();

  const root = payload as Record<string, unknown>;
  const entity = (
    (root.props as Record<string, unknown> | undefined)?.pageProps as
      | Record<string, unknown>
      | undefined
  )?.state as Record<string, unknown> | undefined;
  const entityObj =
    (entity?.data as Record<string, unknown> | undefined)?.entity ?? root;

  const inspectEntity = (obj: unknown) => {
    if (!obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) {
      obj.forEach(inspectEntity);
      return;
    }
    const rec = obj as Record<string, unknown>;

    if (!title && (typeof rec.name === "string" || typeof rec.title === "string")) {
      if (Array.isArray(rec.trackList) || rec.type === "playlist") {
        title = cleanMetadataText(
          (typeof rec.name === "string" ? rec.name : (rec.title as string)) || ""
        );
      }
    }

    if (!coverUrl) {
      const coverSources =
        (rec.coverArt as { sources?: Array<{ url?: string }> })?.sources ??
        (rec.visualIdentity as { image?: Array<{ url?: string }> })?.image ??
        (rec.images as Array<{ url?: string }>);
      if (Array.isArray(coverSources) && coverSources.length > 0) {
        const best = coverSources[0]?.url;
        if (typeof best === "string" && best.startsWith("http")) {
          coverUrl = best;
        }
      }
    }

    if (Array.isArray(rec.trackList)) {
      for (const rawItem of rec.trackList) {
        if (!rawItem || typeof rawItem !== "object") continue;
        const item = rawItem as Record<string, unknown>;
        const trackTitle = cleanMetadataText(
          String(item.title ?? item.name ?? "")
        );
        const artistRaw = cleanMetadataText(
          String(item.subtitle ?? item.artists ?? "")
        );
        if (!trackTitle) continue;
        const key = `${trackTitle.toLowerCase()}::${artistRaw.toLowerCase()}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const { duration, durationSeconds } = formatMsDuration(
          typeof item.duration === "number" ? item.duration : undefined
        );
        tracks.push({
          title: trackTitle,
          artist: artistRaw || "Unknown Artist",
          duration,
          durationSeconds,
        });
      }
    }

    Object.values(rec).forEach(inspectEntity);
  };

  inspectEntity(entityObj);
  if (tracks.length === 0) return null;
  return { title, coverUrl, tracks };
}

async function fetchSpotifyPlaylistParsed(
  playlistId: string
): Promise<ParsedPlaylistResult> {
  const embedUrl = `https://open.spotify.com/embed/playlist/${playlistId}`;
  let html: string;
  try {
    html = await fetchExternalText(embedUrl, {
      Referer: "https://open.spotify.com/",
    });
  } catch {
    throw new Error(
      "Unable to reach Spotify. Make sure the playlist link is valid and public."
    );
  }

  const doc = parseHtmlDocument(html);
  const ogTitle = readMetaContent(doc, 'meta[property="og:title"]')
    .replace(/\s*\|\s*Spotify$/i, "")
    .trim();
  const ogCover = readMetaContent(doc, 'meta[property="og:image"]');

  const candidateScripts: string[] = [];
  const nextData = doc.querySelector("script#__NEXT_DATA__")?.textContent;
  if (nextData) candidateScripts.push(nextData);
  const initialState = doc.querySelector("script#initial-state")?.textContent;
  if (initialState) {
    try {
      candidateScripts.push(atob(initialState.trim()));
    } catch {
      candidateScripts.push(initialState);
    }
  }
  const resourceScript = doc.querySelector("script#resource")?.textContent;
  if (resourceScript) candidateScripts.push(resourceScript);

  doc.querySelectorAll('script[type="application/json"]').forEach((el) => {
    if (el.textContent) candidateScripts.push(el.textContent);
  });

  for (const rawJson of candidateScripts) {
    try {
      const parsed = JSON.parse(rawJson);
      const extracted = extractSpotifyTracksFromJson(parsed);
      if (extracted && extracted.tracks.length > 0) {
        return {
          platform: "spotify",
          title: extracted.title || ogTitle || "Spotify Playlist",
          coverUrl: extracted.coverUrl || ogCover,
          tracks: extracted.tracks,
        };
      }
    } catch {
      // try next JSON payload
    }
  }

  throw new Error(
    "Could not read tracks from this Spotify playlist. Ensure it is set to Public."
  );
}

// ---------- Apple Music Public Page Parser ----------

function extractAppleTracksFromJsonNode(
  payload: unknown,
  out: ParsedPlaylistTrack[],
  seenKeys: Set<string>,
  metaOut: { title?: string; coverUrl?: string }
): void {
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    const rec = node as Record<string, unknown>;

    if (rec["@type"] === "MusicPlaylist") {
      if (!metaOut.title && typeof rec.name === "string") {
        metaOut.title = cleanMetadataText(rec.name);
      }
      if (!metaOut.coverUrl && typeof rec.image === "string") {
        metaOut.coverUrl = rec.image;
      }
      const list = Array.isArray(rec.track) ? rec.track : [];
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const t = item as Record<string, unknown>;
        const title = cleanMetadataText(String(t.name ?? ""));
        if (!title) continue;
        let artist = "";
        if (typeof t.byArtist === "string") {
          artist = cleanMetadataText(t.byArtist);
        } else if (Array.isArray(t.byArtist)) {
          artist = cleanMetadataText(
            t.byArtist
              .map((a) =>
                typeof a === "string"
                  ? a
                  : String((a as Record<string, unknown>)?.name ?? "")
              )
              .filter(Boolean)
              .join(", ")
          );
        } else if (t.byArtist && typeof t.byArtist === "object") {
          artist = cleanMetadataText(
            String((t.byArtist as Record<string, unknown>).name ?? "")
          );
        }
        const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const dur = parseIsoDuration(
          typeof t.duration === "string" ? t.duration : undefined
        );
        out.push({
          title,
          artist: artist || "Unknown Artist",
          duration: dur.duration,
          durationSeconds: dur.durationSeconds,
        });
      }
    }

    // Fallback for Apple serialized-server-data track lockups
    if (
      rec.kind === "song" ||
      rec.type === "songs" ||
      (typeof rec.title === "string" &&
        typeof rec.artistName === "string" &&
        !Array.isArray(rec.trackList))
    ) {
      const attrs = (rec.attributes as Record<string, unknown> | undefined) ?? rec;
      const title = cleanMetadataText(
        String(attrs.name ?? attrs.title ?? "")
      );
      const artist = cleanMetadataText(String(attrs.artistName ?? ""));
      if (title && artist) {
        const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          const dur = formatMsDuration(
            typeof attrs.durationInMillis === "number"
              ? attrs.durationInMillis
              : typeof attrs.duration === "number"
                ? attrs.duration
                : undefined
          );
          out.push({
            title,
            artist,
            duration: dur.duration,
            durationSeconds: dur.durationSeconds,
            album:
              typeof attrs.albumName === "string"
                ? cleanMetadataText(attrs.albumName)
                : undefined,
          });
        }
      }
    }

    Object.values(rec).forEach(walk);
  };

  walk(payload);
}

async function fetchAppleMusicPlaylistParsed(
  url: string
): Promise<ParsedPlaylistResult> {
  let html: string;
  try {
    html = await fetchExternalText(url, {
      Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    });
  } catch {
    throw new Error(
      "Unable to load this Apple Music link. Ensure the playlist is public."
    );
  }

  const doc = parseHtmlDocument(html);
  const rawOgTitle = readMetaContent(doc, 'meta[property="og:title"]');
  const cleanedOgTitle = rawOgTitle
    .replace(/\s*[-—]\s*Apple Music$/i, "")
    .replace(/\s+on Apple Music$/i, "")
    .trim();
  const ogCover = readMetaContent(doc, 'meta[property="og:image"]');

  const tracks: ParsedPlaylistTrack[] = [];
  const seenKeys = new Set<string>();
  const jsonMeta: { title?: string; coverUrl?: string } = {};

  // 1. Primary: <script type="application/ld+json">
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((el) => {
    if (!el.textContent) return;
    try {
      const parsed = JSON.parse(el.textContent);
      extractAppleTracksFromJsonNode(parsed, tracks, seenKeys, jsonMeta);
    } catch {
      // ignore malformed ld+json block
    }
  });

  // 2. Fallback: Apple <script id="serialized-server-data">
  if (tracks.length === 0) {
    const serverData = doc.querySelector(
      "script#serialized-server-data"
    )?.textContent;
    if (serverData) {
      try {
        extractAppleTracksFromJsonNode(
          JSON.parse(serverData),
          tracks,
          seenKeys,
          jsonMeta
        );
      } catch {
        // ignore parse failures
      }
    }
  }

  // 3. Fallback: .songs-list-row DOM nodes
  if (tracks.length === 0) {
    doc.querySelectorAll(".songs-list-row").forEach((row) => {
      const title = cleanMetadataText(
        row.querySelector(".songs-list-row__song-name")?.textContent ?? ""
      );
      const artist = cleanMetadataText(
        row.querySelector(".songs-list-row__by-line")?.textContent ?? ""
      );
      if (!title) return;
      const key = `${title.toLowerCase()}::${artist.toLowerCase()}`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      tracks.push({
        title,
        artist: artist || "Unknown Artist",
      });
    });
  }

  // 4. Fallback: <meta property="music:song"> / page title
  if (tracks.length === 0) {
    doc.querySelectorAll('meta[property="music:song"]').forEach((meta) => {
      const rawTitle = cleanMetadataText(meta.getAttribute("content") ?? "");
      if (!rawTitle || rawTitle.startsWith("http")) return;
      const key = `${rawTitle.toLowerCase()}::`;
      if (seenKeys.has(key)) return;
      seenKeys.add(key);
      tracks.push({
        title: rawTitle,
        artist: cleanedOgTitle || "Unknown Artist",
      });
    });
  }

  if (tracks.length === 0) {
    throw new Error(
      "No tracks found in this Apple Music link. Make sure the playlist is public."
    );
  }

  return {
    platform: "apple",
    title: cleanedOgTitle || jsonMeta.title || "Apple Music Playlist",
    coverUrl: ogCover || jsonMeta.coverUrl || "",
    tracks,
  };
}

// ---------- Track Matching Resolver ----------

function tokenizeText(input: string): string[] {
  return input
    .toLowerCase()
    .replace(/\s*[([][^\])]*[)\]]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length > 1);
}

function pickBestStudioMatch(
  source: ParsedPlaylistTrack,
  candidates: Track[]
): Track | null {
  if (candidates.length === 0) return null;

  const titleTokens = tokenizeText(source.title);
  const artistTokens = tokenizeText(
    source.artist === "Unknown Artist" ? "" : source.artist
  );

  let bestTrack = candidates[0];
  let bestScore = -1;

  for (let i = 0; i < Math.min(candidates.length, 6); i += 1) {
    const cand = candidates[i];
    const candTitle = cand.title.toLowerCase();
    const candArtist = cand.artist.toLowerCase();

    let score = Math.max(0, 6 - i) * 3;
    for (const tok of titleTokens) {
      if (candTitle.includes(tok)) score += 12;
    }
    for (const tok of artistTokens) {
      if (candArtist.includes(tok) || candTitle.includes(tok)) score += 10;
    }
    if (source.durationSeconds && cand.duration_seconds) {
      const diff = Math.abs(source.durationSeconds - cand.duration_seconds);
      if (diff <= 5) score += 8;
      else if (diff > 35) score -= 8;
    }

    if (score > bestScore) {
      bestScore = score;
      bestTrack = cand;
    }
  }

  return bestTrack;
}

export async function importPlaylistFromUrl(
  rawUrl: string,
  options?: {
    onProgress?: (progress: ImportProgressEvent) => void;
    signal?: AbortSignal;
  }
): Promise<ImportedPlaylistPayload> {
  const detected = detectPlaylistPlatform(rawUrl);
  if (!detected) {
    throw new Error(
      "Unsupported link. Paste a Spotify, Apple Music, or YouTube playlist URL."
    );
  }

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    throw new Error("No internet connection");
  }

  options?.onProgress?.({
    phase: "fetching",
    platform: detected.platform,
    playlistTitle: "",
    processed: 0,
    matched: 0,
    total: 0,
  });

  let parsed: ParsedPlaylistResult;
  if (detected.platform === "youtube") {
    parsed = await fetchYoutubePlaylistParsed(detected.id ?? "");
  } else if (detected.platform === "spotify") {
    parsed = await fetchSpotifyPlaylistParsed(detected.id ?? "");
  } else {
    parsed = await fetchAppleMusicPlaylistParsed(detected.normalizedUrl);
  }

  if (options?.signal?.aborted) {
    throw new Error("Import cancelled");
  }

  if (parsed.tracks.length === 0) {
    throw new Error(
      "This playlist has no importable tracks or is set to Private."
    );
  }

  const total = parsed.tracks.length;

  // YouTube / YouTube Music already contains playable videoIds
  if (detected.platform === "youtube") {
    const seenIds = new Set<string>();
    const directTracks: Track[] = [];
    for (const item of parsed.tracks) {
      const vid = item.videoId?.trim();
      if (!vid || seenIds.has(vid)) continue;
      seenIds.add(vid);
      directTracks.push({
        id: vid,
        video_id: vid,
        title: item.title,
        artist: item.artist,
        artists: item.artist
          .split(",")
          .map((a) => a.trim())
          .filter(Boolean),
        album: item.album ?? "",
        thumbnail:
          item.thumbnail || `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`,
        duration: item.duration || "0:00",
        duration_seconds: item.durationSeconds ?? 0,
        video_type: "MUSIC_VIDEO_TYPE_ATV",
      });
    }

    options?.onProgress?.({
      phase: "saving",
      platform: parsed.platform,
      playlistTitle: parsed.title,
      processed: total,
      matched: directTracks.length,
      total,
    });

    return {
      platform: parsed.platform,
      title: parsed.title,
      coverUrl: parsed.coverUrl || directTracks[0]?.thumbnail || "",
      tracks: directTracks,
      totalSourceTracks: total,
    };
  }

  // Spotify / Apple Music -> Resolve studio tracks concurrently (batch concurrency = 4)
  const resolvedSlots: Array<Track | null> = new Array(total).fill(null);
  let nextIdx = 0;
  let processed = 0;
  let matched = 0;

  options?.onProgress?.({
    phase: "matching",
    platform: parsed.platform,
    playlistTitle: parsed.title,
    processed: 0,
    matched: 0,
    total,
  });

  const worker = async () => {
    while (true) {
      if (options?.signal?.aborted) return;
      const current = nextIdx;
      nextIdx += 1;
      if (current >= total) return;

      const sourceTrack = parsed.tracks[current];
      const artistPart =
        sourceTrack.artist && sourceTrack.artist !== "Unknown Artist"
          ? ` ${sourceTrack.artist}`
          : "";
      const query = `${sourceTrack.title}${artistPart}`.trim();

      try {
        const res = await api.searchTracks(query);
        const candidates = res.top_result
          ? [res.top_result, ...res.songs.filter((s) => s.video_id !== res.top_result?.video_id)]
          : res.songs;
        const best = pickBestStudioMatch(sourceTrack, candidates);
        if (best) {
          resolvedSlots[current] = best;
          matched += 1;
        }
      } catch {
        // skip tracks that fail to resolve cleanly
      } finally {
        processed += 1;
        if (!options?.signal?.aborted) {
          options?.onProgress?.({
            phase: "matching",
            platform: parsed.platform,
            playlistTitle: parsed.title,
            processed,
            matched,
            total,
          });
        }
      }
    }
  };

  const workerCount = Math.min(MATCH_CONCURRENCY, total);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  if (options?.signal?.aborted) {
    throw new Error("Import cancelled");
  }

  const seenVideoIds = new Set<string>();
  const finalTracks: Track[] = [];
  for (const track of resolvedSlots) {
    if (!track || !track.video_id || seenVideoIds.has(track.video_id)) {
      continue;
    }
    seenVideoIds.add(track.video_id);
    finalTracks.push(track);
  }

  if (finalTracks.length === 0) {
    throw new Error("Could not match any playable songs from this playlist.");
  }

  options?.onProgress?.({
    phase: "saving",
    platform: parsed.platform,
    playlistTitle: parsed.title,
    processed: total,
    matched: finalTracks.length,
    total,
  });

  return {
    platform: parsed.platform,
    title: parsed.title,
    coverUrl: parsed.coverUrl || finalTracks[0]?.thumbnail || "",
    tracks: finalTracks,
    totalSourceTracks: total,
  };
}
