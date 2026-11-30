import type { Track } from "../types";
import * as api from "./musicApi";

export type LanguageTag =
  | "Tamil"
  | "Hindi"
  | "English"
  | "Telugu"
  | "Malayalam"
  | "Instrumental";

export type VibeTag =
  | "Hip-Hop"
  | "Melodic"
  | "Mass & OST"
  | "Chill"
  | "Pop & R&B";

export interface TasteHistoryEntry {
  trackId: string;
  title: string;
  artist: string;
  album: string;
  thumbnail: string;
  duration: string;
  duration_seconds: number;
  playCount: number;
  completedCount: number;
  lastPlayedAt: number;
  releaseYear?: number | null;
}

export interface MadeForYouResult {
  tracks: Track[];
  generatedAt: number;
}

interface MadeForYouMeta {
  playsSinceRefresh: number;
  lastRefreshAt: number;
}

interface SeenRecommendationsState {
  lastBatch: string[];
  recentPool: string[];
}

const TASTE_HISTORY_KEY = "xone_taste_history";
const MADE_FOR_YOU_CACHE_KEY = "xone_made_for_you_cache";
const MADE_FOR_YOU_META_KEY = "xone_made_for_you_meta";
const MADE_FOR_YOU_SEEN_KEY = "xone_made_for_you_seen";

const MAX_HISTORY_ENTRIES = 120;
const MAX_SEEN_POOL_SIZE = 48;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
export const MADE_FOR_YOU_TTL_MS = 30 * 60 * 1000;
const AUTO_REFRESH_PLAY_THRESHOLD = 5;

const YEAR_REGEX = /\b(19[5-9]\d|20[0-2]\d)\b/;

const TAMIL_HINTS = [
  "anirudh",
  "a.r. rahman",
  "ar rahman",
  "sai abhyankkar",
  "yuvan",
  "harris jayaraj",
  "dhanush",
  "g.v. prakash",
  "gv prakash",
  "santhosh narayanan",
  "ilaiyaraaja",
  "ilayaraja",
  "vijay antony",
  "hiphop tamizha",
  "sid sriram",
  "pradeep kumar",
  "karthik",
  "kollywood",
  "tamil",
  "leo",
  "jailer",
  "vikram",
  "vaathi",
  "master",
  "katchi sera",
  "aasa kooda",
];

const HINDI_HINTS = [
  "arijit singh",
  "pritam",
  "amit trivedi",
  "shreya ghoshal",
  "atif aslam",
  "vishal-shekhar",
  "vishal dadlani",
  "a.r. rahman",
  "ar rahman",
  "jubin nautiyal",
  "darshan raval",
  "diljit dosanjh",
  "badshah",
  "divine",
  "krsna",
  "kr$na",
  "seedhe maut",
  "karan aujla",
  "ap dhillon",
  "bollywood",
  "hindi",
  "punjabi",
];

const TELUGU_HINTS = [
  "thaman",
  "devi sri prasad",
  "dsp",
  "anirudh",
  "hesam",
  "keervani",
  "keeravani",
  "tollywood",
  "telugu",
  "pushpa",
  "rrr",
  "kalki",
  "devara",
];

const MALAYALAM_HINTS = [
  "sushin shyam",
  "jakes bejoy",
  "rex vijayan",
  "vishnu vijay",
  "vineeth sreenivasan",
  "mollywood",
  "malayalam",
  "aavesham",
  "manjummel",
  "premalu",
];

const ENGLISH_HINTS = [
  "the weeknd",
  "playboi carti",
  "travis scott",
  "drake",
  "eminem",
  "kendrick lamar",
  "kanye west",
  "ye",
  "frank ocean",
  "sza",
  "billie eilish",
  "dua lipa",
  "post malone",
  "future",
  "metro boomin",
  "21 savage",
  "tyler",
  "tame impala",
  "daft punk",
  "lana del rey",
  "arctic monkeys",
  "coldplay",
  "taylor swift",
  "bruno mars",
  "central cee",
  "don toliver",
  "j. cole",
  "sabrina carpenter",
  "chappell roan",
  "olivia rodrigo",
  "charli xcx",
];

const INSTRUMENTAL_HINTS = [
  "phonk",
  "instrumental",
  "synthwave",
  "lo-fi",
  "lofi",
  "ambient",
  "ost",
  "score",
  "bgm",
  "theme",
  "beats",
  "interstellar",
  "hans zimmer",
  "ludwig goransson",
  "kordhell",
  "dvrst",
];

const HIPHOP_HINTS = [
  "playboi carti",
  "travis scott",
  "drake",
  "eminem",
  "kendrick",
  "kanye",
  "future",
  "metro boomin",
  "21 savage",
  "don toliver",
  "j. cole",
  "central cee",
  "divine",
  "krsna",
  "seedhe maut",
  "hanumankind",
  "rap",
  "hip-hop",
  "hip hop",
  "trap",
  "cypher",
  "phonk",
  "drill",
];

const MASS_OST_HINTS = [
  "anirudh",
  "thaman",
  "santhosh narayanan",
  "sushin shyam",
  "mass",
  "bgm",
  "theme",
  "soundtrack",
  "motion picture",
  "original",
  "jailer",
  "leo",
  "vikram",
  "pushpa",
  "aavesham",
  "beast",
  "kuthu",
  "rage",
];

const MELODIC_HINTS = [
  "arijit",
  "pritam",
  "yuvan",
  "harris jayaraj",
  "a.r. rahman",
  "ar rahman",
  "shreya ghoshal",
  "sid sriram",
  "pradeep kumar",
  "sai abhyankkar",
  "frank ocean",
  "lana del rey",
  "love",
  "romantic",
  "melody",
  "melodic",
  "ishq",
  "kadhal",
  "kaadhal",
  "nee",
  "unakkaga",
];

const CHILL_HINTS = [
  "lo-fi",
  "lofi",
  "chill",
  "ambient",
  "late night",
  "midnight",
  "tame impala",
  "frank ocean",
  "cigaret",
  "cigarettes after sex",
  "dream",
  "acoustic",
  "slow",
  "waves",
];

const POP_RNB_HINTS = [
  "the weeknd",
  "sza",
  "billie eilish",
  "dua lipa",
  "bruno mars",
  "post malone",
  "taylor swift",
  "sabrina carpenter",
  "daft punk",
  "pop",
  "r&b",
  "synth",
  "disco",
  "blinding",
  "starboy",
];

let inFlightMadeForYou: Promise<MadeForYouResult> | null = null;

function normalizeTitleForKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/\s*[([][^\])]*[)\]]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function extractReleaseYear(input: {
  release_year?: number | null;
  album?: string;
  title?: string;
}): number | null {
  if (
    typeof input.release_year === "number" &&
    input.release_year >= 1950 &&
    input.release_year <= 2030
  ) {
    return input.release_year;
  }
  const albumMatch = input.album ? YEAR_REGEX.exec(input.album) : null;
  if (albumMatch) return Number(albumMatch[1]);
  const titleMatch = input.title ? YEAR_REGEX.exec(input.title) : null;
  if (titleMatch) return Number(titleMatch[1]);
  return null;
}

function trackToTasteEntry(
  track: Track,
  existing?: TasteHistoryEntry
): TasteHistoryEntry {
  const inferredYear = extractReleaseYear({
    release_year: track.release_year ?? existing?.releaseYear,
    album: track.album || existing?.album,
    title: track.title || existing?.title,
  });
  return {
    trackId: track.video_id,
    title: track.title || existing?.title || "Untitled Track",
    artist: track.artist || existing?.artist || "Unknown Artist",
    album: track.album || existing?.album || "",
    thumbnail: track.thumbnail || existing?.thumbnail || "",
    duration: track.duration || existing?.duration || "0:00",
    duration_seconds: track.duration_seconds || existing?.duration_seconds || 0,
    playCount: existing?.playCount ?? 0,
    completedCount: existing?.completedCount ?? 0,
    lastPlayedAt: existing?.lastPlayedAt ?? Date.now(),
    releaseYear: inferredYear,
  };
}

export function tasteEntryToTrack(entry: TasteHistoryEntry): Track {
  return {
    id: entry.trackId,
    video_id: entry.trackId,
    title: entry.title,
    artist: entry.artist,
    artists: entry.artist
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean),
    album: entry.album,
    thumbnail: entry.thumbnail,
    duration: entry.duration,
    duration_seconds: entry.duration_seconds,
    release_year: entry.releaseYear ?? null,
  };
}

export function readTasteHistory(): TasteHistoryEntry[] {
  try {
    const raw = localStorage.getItem(TASTE_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is TasteHistoryEntry =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof item.trackId === "string" &&
          item.trackId.length > 0 &&
          typeof item.title === "string"
      )
      .sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0));
  } catch {
    return [];
  }
}

function writeTasteHistory(entries: TasteHistoryEntry[]): void {
  try {
    const trimmed = [...entries]
      .sort((a, b) => (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0))
      .slice(0, MAX_HISTORY_ENTRIES);
    localStorage.setItem(TASTE_HISTORY_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

function readMeta(): MadeForYouMeta {
  try {
    const raw = localStorage.getItem(MADE_FOR_YOU_META_KEY);
    if (!raw) return { playsSinceRefresh: 0, lastRefreshAt: 0 };
    const parsed = JSON.parse(raw) as Partial<MadeForYouMeta>;
    return {
      playsSinceRefresh: Number(parsed.playsSinceRefresh) || 0,
      lastRefreshAt: Number(parsed.lastRefreshAt) || 0,
    };
  } catch {
    return { playsSinceRefresh: 0, lastRefreshAt: 0 };
  }
}

function writeMeta(meta: MadeForYouMeta): void {
  try {
    localStorage.setItem(MADE_FOR_YOU_META_KEY, JSON.stringify(meta));
  } catch {
    // ignore storage errors
  }
}

export function getRecentlyPlayedTracks(limit = 16): Track[] {
  return readTasteHistory()
    .slice(0, limit)
    .map(tasteEntryToTrack);
}

export function getTopPlayedTracks(limit = 3): Track[] {
  return readTasteHistory()
    .filter((entry) => entry.playCount > 0)
    .sort((a, b) => {
      if (b.playCount !== a.playCount) return b.playCount - a.playCount;
      return (b.lastPlayedAt || 0) - (a.lastPlayedAt || 0);
    })
    .slice(0, limit)
    .map(tasteEntryToTrack);
}

export function hasTasteSeeds(likedTracks: Track[]): boolean {
  return readTasteHistory().length > 0 || likedTracks.length > 0;
}

export function removeTasteHistoryTrack(videoId: string): TasteHistoryEntry[] {
  const cleanId = videoId.trim();
  const next = readTasteHistory().filter((entry) => entry.trackId !== cleanId);
  writeTasteHistory(next);
  if (next.length === 0) {
    try {
      localStorage.removeItem(MADE_FOR_YOU_CACHE_KEY);
      localStorage.removeItem(MADE_FOR_YOU_META_KEY);
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function clearTasteHistory(): void {
  try {
    localStorage.removeItem(TASTE_HISTORY_KEY);
    localStorage.removeItem(MADE_FOR_YOU_CACHE_KEY);
    localStorage.removeItem(MADE_FOR_YOU_META_KEY);
    localStorage.removeItem(MADE_FOR_YOU_SEEN_KEY);
  } catch {
    // ignore storage errors
  }
}

export function recordTastePlay(
  track: Track,
  options?: { completed?: boolean }
): { history: TasteHistoryEntry[]; shouldAutoRefresh: boolean } {
  const vid = track.video_id?.trim();
  if (!vid) {
    return { history: readTasteHistory(), shouldAutoRefresh: false };
  }

  const now = Date.now();
  const current = readTasteHistory();
  const idx = current.findIndex((item) => item.trackId === vid);
  const existing = idx >= 0 ? current[idx] : undefined;
  const updatedEntry = trackToTasteEntry(track, existing);
  updatedEntry.playCount += 1;
  if (options?.completed) {
    updatedEntry.completedCount += 1;
  }
  updatedEntry.lastPlayedAt = now;

  const next = [
    updatedEntry,
    ...current.filter((item) => item.trackId !== vid),
  ].slice(0, MAX_HISTORY_ENTRIES);
  writeTasteHistory(next);

  const meta = readMeta();
  const nextCount = meta.playsSinceRefresh + 1;
  const shouldAutoRefresh = nextCount >= AUTO_REFRESH_PLAY_THRESHOLD;
  writeMeta({
    ...meta,
    playsSinceRefresh: shouldAutoRefresh ? 0 : nextCount,
  });

  return { history: next, shouldAutoRefresh };
}

export function inferTasteTags(input: {
  title: string;
  artist: string;
  album: string;
}): { languages: LanguageTag[]; vibes: VibeTag[] } {
  const haystack = `${input.artist} ${input.title} ${input.album}`.toLowerCase();
  const languages: LanguageTag[] = [];
  const vibes: VibeTag[] = [];

  if (TAMIL_HINTS.some((kw) => haystack.includes(kw))) languages.push("Tamil");
  if (HINDI_HINTS.some((kw) => haystack.includes(kw))) languages.push("Hindi");
  if (TELUGU_HINTS.some((kw) => haystack.includes(kw))) languages.push("Telugu");
  if (MALAYALAM_HINTS.some((kw) => haystack.includes(kw))) {
    languages.push("Malayalam");
  }
  if (INSTRUMENTAL_HINTS.some((kw) => haystack.includes(kw))) {
    languages.push("Instrumental");
  }
  if (
    ENGLISH_HINTS.some((kw) => haystack.includes(kw)) ||
    languages.length === 0
  ) {
    languages.push("English");
  }

  if (HIPHOP_HINTS.some((kw) => haystack.includes(kw))) vibes.push("Hip-Hop");
  if (MASS_OST_HINTS.some((kw) => haystack.includes(kw))) {
    vibes.push("Mass & OST");
  }
  if (MELODIC_HINTS.some((kw) => haystack.includes(kw))) vibes.push("Melodic");
  if (CHILL_HINTS.some((kw) => haystack.includes(kw))) vibes.push("Chill");
  if (POP_RNB_HINTS.some((kw) => haystack.includes(kw)) || vibes.length === 0) {
    vibes.push("Pop & R&B");
  }

  return { languages, vibes };
}

function toEraToken(year: number | null): string {
  if (year === null) return "";
  if (year >= 2024) return "2024 2025 2026";
  if (year >= 2020) return "2020s";
  if (year >= 2010) return "2010s";
  if (year >= 2000) return "2000s";
  return "90s classics";
}

interface DiscoveryQuerySpec {
  query: string;
  fromLikedSeed: boolean;
}

interface TasteProfile {
  likedArtistKeys: Set<string>;
  likedAlbumKeys: Set<string>;
  topArtists: string[];
  targetYear: number | null;
  topLanguages: LanguageTag[];
  topVibes: VibeTag[];
  queries: DiscoveryQuerySpec[];
}

function readSeenRecommendations(): SeenRecommendationsState {
  try {
    const raw = localStorage.getItem(MADE_FOR_YOU_SEEN_KEY);
    if (!raw) return { lastBatch: [], recentPool: [] };
    const parsed = JSON.parse(raw) as Partial<SeenRecommendationsState>;
    const lastBatch = Array.isArray(parsed.lastBatch)
      ? parsed.lastBatch.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, 16)
      : [];
    const recentPool = Array.isArray(parsed.recentPool)
      ? parsed.recentPool.filter((id): id is string => typeof id === "string" && id.length > 0).slice(0, MAX_SEEN_POOL_SIZE)
      : [];
    return { lastBatch, recentPool };
  } catch {
    return { lastBatch: [], recentPool: [] };
  }
}

function writeSeenRecommendations(newBatchIds: string[]): void {
  const cleanBatch = Array.from(
    new Set(newBatchIds.map((id) => id.trim()).filter(Boolean))
  ).slice(0, 16);
  if (cleanBatch.length === 0) return;

  const prev = readSeenRecommendations();
  const batchSet = new Set(cleanBatch);
  const mergedPool = [
    ...cleanBatch,
    ...prev.recentPool.filter((id) => !batchSet.has(id)),
  ].slice(0, MAX_SEEN_POOL_SIZE);

  try {
    localStorage.setItem(
      MADE_FOR_YOU_SEEN_KEY,
      JSON.stringify({
        lastBatch: cleanBatch,
        recentPool: mergedPool,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function pickRandom<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function pickWeightedRandomDistinct<T>(
  items: T[],
  count: number,
  weightFn: (item: T, index: number) => number
): T[] {
  if (items.length === 0 || count <= 0) return [];
  const pool = items.map((item, idx) => ({
    item,
    weight: Math.max(0.01, weightFn(item, idx)),
  }));
  const picked: T[] = [];

  while (pool.length > 0 && picked.length < count) {
    const totalWeight = pool.reduce((sum, entry) => sum + entry.weight, 0);
    let threshold = Math.random() * totalWeight;
    let chosenIdx = pool.length - 1;
    for (let i = 0; i < pool.length; i += 1) {
      threshold -= pool[i].weight;
      if (threshold <= 0) {
        chosenIdx = i;
        break;
      }
    }
    picked.push(pool[chosenIdx].item);
    pool.splice(chosenIdx, 1);
  }

  return picked;
}

function buildTasteProfile(
  history: TasteHistoryEntry[],
  likedTracks: Track[],
  likedIds: Record<string, boolean>
): TasteProfile | null {
  if (history.length === 0 && likedTracks.length === 0) {
    return null;
  }

  const now = Date.now();
  const combined = new Map<string, TasteHistoryEntry>();
  for (const h of history) {
    combined.set(h.trackId, h);
  }
  for (const lt of likedTracks) {
    if (!lt.video_id) continue;
    const prev = combined.get(lt.video_id);
    if (prev) {
      combined.set(lt.video_id, {
        ...prev,
        releaseYear: prev.releaseYear ?? extractReleaseYear(lt),
      });
    } else {
      combined.set(lt.video_id, {
        ...trackToTasteEntry(lt),
        playCount: 1,
        completedCount: 0,
        lastPlayedAt: now - 2 * 24 * 60 * 60 * 1000,
      });
    }
  }

  const likedArtistKeys = new Set<string>();
  const likedAlbumKeys = new Set<string>();
  const artistScores = new Map<string, { display: string; weight: number }>();
  const langScores = new Map<LanguageTag, number>();
  const vibeScores = new Map<VibeTag, number>();
  const yearSamples: Array<{ year: number; weight: number }> = [];

  for (const lt of likedTracks) {
    const primary = (lt.artists?.[0] ?? lt.artist?.split(",")[0] ?? "")
      .trim();
    if (primary && primary.toLowerCase() !== "unknown artist") {
      const k = primary.toLowerCase();
      likedArtistKeys.add(k);
      const prev = artistScores.get(k);
      artistScores.set(k, {
        display: prev?.display ?? primary,
        weight: (prev?.weight ?? 0) + 5.0,
      });
    }
    const alb = lt.album?.trim().toLowerCase();
    if (alb) likedAlbumKeys.add(alb);
  }

  for (const entry of combined.values()) {
    const isLiked = Boolean(likedIds[entry.trackId]);
    const recencyBoost = now - entry.lastPlayedAt <= SEVEN_DAYS_MS ? 1.4 : 1.0;
    const weight =
      (entry.playCount * 1.0 +
        entry.completedCount * 1.5 +
        (isLiked ? 3.5 : 0)) *
      recencyBoost;

    const primaryArtist = entry.artist.split(",")[0]?.trim();
    if (primaryArtist && primaryArtist.toLowerCase() !== "unknown artist") {
      const k = primaryArtist.toLowerCase();
      const prev = artistScores.get(k);
      artistScores.set(k, {
        display: prev?.display ?? primaryArtist,
        weight: (prev?.weight ?? 0) + weight,
      });
    }

    const year = extractReleaseYear({
      release_year: entry.releaseYear,
      album: entry.album,
      title: entry.title,
    });
    if (year !== null) {
      yearSamples.push({ year, weight: isLiked ? weight * 1.5 : weight });
    }

    const tags = inferTasteTags(entry);
    tags.languages.forEach((lang, idx) => {
      langScores.set(lang, (langScores.get(lang) ?? 0) + weight * (idx === 0 ? 1 : 0.45));
    });
    tags.vibes.forEach((vibe, idx) => {
      vibeScores.set(vibe, (vibeScores.get(vibe) ?? 0) + weight * (idx === 0 ? 1 : 0.55));
    });
  }

  let targetYear: number | null = null;
  if (yearSamples.length > 0) {
    yearSamples.sort((a, b) => a.year - b.year);
    const totalW = yearSamples.reduce((acc, s) => acc + s.weight, 0);
    let running = 0;
    for (const s of yearSamples) {
      running += s.weight;
      if (running >= totalW * 0.5) {
        targetYear = s.year;
        break;
      }
    }
  }

  const topArtists = Array.from(artistScores.values())
    .sort((a, b) => b.weight - a.weight)
    .map((a) => a.display);
  const topLanguages = Array.from(langScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([lang]) => lang);
  const topVibes = Array.from(vibeScores.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([vibe]) => vibe);

  const eraToken = toEraToken(targetYear);
  const pickedLang =
    topLanguages.length > 1 && Math.random() < 0.25
      ? topLanguages[1]
      : (topLanguages[0] ?? "English");
  const pickedVibe = (
    topVibes.length > 1 && Math.random() < 0.3
      ? topVibes[1]
      : (topVibes[0] ?? "Melodic")
  ).replace("&", "");

  const queries: DiscoveryQuerySpec[] = [];
  const seenQ = new Set<string>();
  const addQuery = (q: string, fromLikedSeed: boolean) => {
    const clean = q.replace(/\s+/g, " ").trim();
    const key = clean.toLowerCase();
    if (clean && !seenQ.has(key) && queries.length < 5) {
      seenQ.add(key);
      queries.push({ query: clean, fromLikedSeed });
    }
  };

  // Priority 1: Liked Songs seed (weighted random sampling + rotating templates)
  if (likedTracks.length > 0) {
    const likedSeeds = pickWeightedRandomDistinct(
      likedTracks.slice(0, 10),
      2,
      (_track, idx) => 1 / (1 + idx * 0.15)
    );
    for (const seedLiked of likedSeeds) {
      const cleanArtist = seedLiked.artist.split(",")[0]?.trim() || "";
      const template = pickRandom([
        `songs similar to ${seedLiked.title} ${cleanArtist}`,
        `${cleanArtist} ${seedLiked.title} radio mix`,
        `tracks like ${seedLiked.title} ${cleanArtist}`,
        `${cleanArtist} songs like ${seedLiked.title} ${eraToken}`,
        `${seedLiked.title} ${cleanArtist} vibe songs`,
      ]);
      addQuery(template, true);
    }
  } else if (history.length > 0) {
    const historySeeds = pickWeightedRandomDistinct(
      history.slice(0, 8),
      1,
      (entry) => Math.max(1, entry.playCount + 1)
    );
    const seedEntry = historySeeds[0];
    if (seedEntry) {
      const cleanArtist = seedEntry.artist.split(",")[0]?.trim() || "";
      const template = pickRandom([
        `songs similar to ${seedEntry.title} ${cleanArtist}`,
        `${cleanArtist} ${seedEntry.title} radio mix`,
      ]);
      addQuery(template, false);
    }
  }

  // Priority 2 + Priority 3: Top Artists + Release Timeframe / Era
  const sampledArtists = pickWeightedRandomDistinct(
    topArtists.slice(0, 6),
    2,
    (artist) => artistScores.get(artist.toLowerCase())?.weight ?? 1
  );
  for (const artist of sampledArtists) {
    const artistTemplate = pickRandom([
      `${artist} deep cuts ${eraToken}`,
      `${artist} underrated songs ${eraToken}`,
      `artists like ${artist} ${eraToken} songs`,
      `${artist} best tracks ${eraToken}`,
      `${artist} mix ${eraToken}`,
      `${artist} featuring songs ${eraToken}`,
    ]);
    addQuery(artistTemplate, false);
  }

  // Priority 3 + Priority 4: Release Timeframe / Era + Language / Vibe
  while (queries.length < 5) {
    const before = queries.length;
    const vibeTemplate = pickRandom([
      `${pickedLang} ${pickedVibe} ${eraToken} hidden gems`,
      `${pickedLang} ${pickedVibe} ${eraToken} underrated songs`,
      `best ${pickedLang} ${pickedVibe} ${eraToken} tracks`,
      `${pickedLang} ${pickedVibe} ${eraToken} playlist`,
      `${pickedLang} ${pickedVibe} ${eraToken} essentials`,
    ]);
    addQuery(vibeTemplate, false);
    if (queries.length === before) break;
  }

  return {
    likedArtistKeys,
    likedAlbumKeys,
    topArtists,
    targetYear,
    topLanguages,
    topVibes,
    queries,
  };
}

export function getCachedMadeForYou(): MadeForYouResult | null {
  try {
    const raw = localStorage.getItem(MADE_FOR_YOU_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MadeForYouResult>;
    if (!Array.isArray(parsed.tracks) || parsed.tracks.length === 0) {
      return null;
    }
    return {
      tracks: parsed.tracks,
      generatedAt: Number(parsed.generatedAt) || 0,
    };
  } catch {
    return null;
  }
}

export function isMadeForYouStale(cached = getCachedMadeForYou()): boolean {
  if (!cached || cached.tracks.length === 0) return true;
  return Date.now() - cached.generatedAt > MADE_FOR_YOU_TTL_MS;
}

export async function fetchMadeForYou(
  likedTracks: Track[],
  likedIds: Record<string, boolean>,
  forceRefresh = false
): Promise<MadeForYouResult> {
  const history = readTasteHistory();
  if (history.length === 0 && likedTracks.length === 0) {
    try {
      localStorage.removeItem(MADE_FOR_YOU_CACHE_KEY);
    } catch {
      // ignore storage errors
    }
    return { tracks: [], generatedAt: 0 };
  }

  const cached = getCachedMadeForYou();
  if (!forceRefresh && cached && !isMadeForYouStale(cached)) {
    return cached;
  }
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return cached ?? { tracks: [], generatedAt: 0 };
  }
  if (inFlightMadeForYou && !forceRefresh) {
    return inFlightMadeForYou;
  }

  const run = (async (): Promise<MadeForYouResult> => {
    const profile = buildTasteProfile(history, likedTracks, likedIds);
    if (!profile || profile.queries.length === 0) {
      return { tracks: [], generatedAt: 0 };
    }

    const responses = await Promise.all(
      profile.queries.map((spec) =>
        api
          .searchTracks(spec.query)
          .then((res) => ({ spec, res }))
          .catch(() => ({
            spec,
            res: { query: spec.query, top_result: null, songs: [] },
          }))
      )
    );

    const recent10Ids = new Set(history.slice(0, 10).map((e) => e.trackId));
    const recent10Keys = new Set(
      history
        .slice(0, 10)
        .map(
          (e) =>
            `${normalizeTitleForKey(e.title)}::${(e.artist.split(",")[0] ?? "").toLowerCase().trim()}`
        )
    );

    const seenHistory = readSeenRecommendations();
    const lastBatchSet = new Set<string>(seenHistory.lastBatch);
    if (cached?.tracks) {
      for (const ct of cached.tracks) {
        if (ct.video_id) lastBatchSet.add(ct.video_id.trim());
      }
    }
    const recentPoolSet = new Set<string>(seenHistory.recentPool);

    const seenIds = new Set<string>();
    const seenKeys = new Set<string>();
    const freshCandidates: Array<{ track: Track; score: number }> = [];
    const repeatCandidates: Array<{ track: Track; score: number }> = [];

    for (const { spec, res } of responses) {
      const pool = res.top_result
        ? [res.top_result, ...(res.songs ?? [])]
        : (res.songs ?? []);
      for (const track of pool) {
        const vid = track.video_id?.trim();
        if (!vid || recent10Ids.has(vid) || seenIds.has(vid)) continue;
        const primaryArtist = (track.artists?.[0] ?? track.artist ?? "")
          .toLowerCase()
          .trim();
        const dedupeKey = `${normalizeTitleForKey(track.title)}::${primaryArtist}`;
        if (recent10Keys.has(dedupeKey) || seenKeys.has(dedupeKey)) continue;
        seenIds.add(vid);
        seenKeys.add(dedupeKey);

        const artistLower = track.artist.toLowerCase();
        const albumLower = track.album.toLowerCase();

        // 1. Liked Songs Priority (highest weight: +65 max)
        let likedScore = 0;
        if (spec.fromLikedSeed) likedScore += 20;
        if (
          profile.likedArtistKeys.has(primaryArtist) ||
          Array.from(profile.likedArtistKeys).some((la) =>
            artistLower.includes(la)
          )
        ) {
          likedScore += 35;
        }
        if (albumLower && profile.likedAlbumKeys.has(albumLower)) {
          likedScore += 10;
        }

        // 2. Top Artists Priority (+32 / +24 / +16)
        let artistScore = 0;
        const matchedArtistIdx = profile.topArtists.findIndex((ta) =>
          artistLower.includes(ta.toLowerCase())
        );
        if (matchedArtistIdx === 0) artistScore = 32;
        else if (matchedArtistIdx === 1) artistScore = 24;
        else if (matchedArtistIdx >= 2 && matchedArtistIdx <= 4) artistScore = 16;

        // 3. Release Timeframe / Era Priority (+20 / +12 / -8)
        let eraScore = 0;
        if (profile.targetYear !== null) {
          const candYear = extractReleaseYear(track);
          if (candYear !== null) {
            const diff = Math.abs(candYear - profile.targetYear);
            if (diff <= 2) eraScore = 20;
            else if (Math.floor(candYear / 10) === Math.floor(profile.targetYear / 10)) {
              eraScore = 12;
            } else if (diff > 12) {
              eraScore = -8;
            }
          }
        }

        // 4. Vibe / Category Secondary Tie-Breaker (+10)
        const tags = inferTasteTags({
          title: track.title,
          artist: track.artist,
          album: track.album,
        });
        let vibeScore = 0;
        if (tags.languages.includes(profile.topLanguages[0])) vibeScore += 6;
        if (tags.vibes.includes(profile.topVibes[0])) vibeScore += 4;

        const popularityTieBreak =
          Math.log10(Math.max(track.view_count ?? 1, 1)) * 2.5;

        const isInLastBatch = lastBatchSet.has(vid);
        const noveltyPenalty = isInLastBatch
          ? -85
          : recentPoolSet.has(vid)
          ? -45
          : 0;
        const explorationJitter = Math.random() * 18;

        const entry = {
          track,
          score:
            likedScore +
            artistScore +
            eraScore +
            vibeScore +
            popularityTieBreak +
            noveltyPenalty +
            explorationJitter,
        };

        if (isInLastBatch) {
          repeatCandidates.push(entry);
        } else {
          freshCandidates.push(entry);
        }
      }
    }

    freshCandidates.sort((a, b) => b.score - a.score);
    repeatCandidates.sort((a, b) => b.score - a.score);

    const totalCandidates = freshCandidates.length + repeatCandidates.length;
    const orderedCandidates = [...freshCandidates, ...repeatCandidates];

    const artistCount = new Map<string, number>();
    const finalTracks: Track[] = [];
    for (const item of orderedCandidates) {
      const primary = (item.track.artists?.[0] ?? item.track.artist ?? "")
        .toLowerCase()
        .trim();
      const count = artistCount.get(primary) ?? 0;
      if (count >= 2 && totalCandidates > 18) continue;
      artistCount.set(primary, count + 1);
      finalTracks.push(item.track);
      if (finalTracks.length >= 16) break;
    }

    const result: MadeForYouResult = {
      tracks: finalTracks.length > 0 ? finalTracks : (cached?.tracks ?? []),
      generatedAt: Date.now(),
    };

    if (result.tracks.length > 0) {
      try {
        localStorage.setItem(MADE_FOR_YOU_CACHE_KEY, JSON.stringify(result));
      } catch {
        // ignore storage errors
      }
      writeMeta({ playsSinceRefresh: 0, lastRefreshAt: result.generatedAt });
      writeSeenRecommendations(result.tracks.map((t) => t.video_id));
    }

    return result;
  })();

  inFlightMadeForYou = run;
  try {
    return await run;
  } finally {
    if (inFlightMadeForYou === run) {
      inFlightMadeForYou = null;
    }
  }
}
