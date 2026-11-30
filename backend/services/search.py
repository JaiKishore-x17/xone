"""Clean studio-track search & filtering service powered by unauthenticated ytmusicapi."""

from __future__ import annotations

import asyncio
import math
import re
from typing import Any

from ytmusicapi import YTMusic

# Strictly unauthenticated YTMusic client (never accepts or sends cookies)
_ytmusic = YTMusic()

NOISE_KEYWORDS: list[str] = [
    "remix",
    "live",
    "sped up",
    "slowed",
    "reverb",
    "cover",
    "karaoke",
    "instrumental",
    "8d audio",
]

_TRAILING_SUFFIX_RE = re.compile(
    r"\s*-\s*(remaster(?:ed)?(?:\s*\d{4})?|radio edit|album version|single version|explicit|clean|bonus track).*$",
    re.IGNORECASE,
)
_BRACKET_RE = re.compile(r"\s*[\(\[][^\)\]]*[\)\]]")
_NON_ALNUM_RE = re.compile(r"[^a-z0-9\s]")
_WHITESPACE_RE = re.compile(r"\s+")
_GOOGLE_THUMB_SIZE_RE = re.compile(r"=w\d+-h\d+[^&\s]*")
_VIEW_COUNT_RE = re.compile(
    r"^([0-9]+(?:[.,][0-9]+)*)\s*([KMBT])?\s*(?:plays?|views?|listeners?)?$",
    re.IGNORECASE,
)


def parse_view_count(raw_views: Any) -> int:
    """Parse view/play counts such as '4.5B plays', '912M', or integers into an int."""
    if isinstance(raw_views, (int, float)) and raw_views > 0:
        return int(raw_views)
    if not isinstance(raw_views, str):
        return 0
    cleaned = raw_views.strip()
    if not cleaned:
        return 0
    match = _VIEW_COUNT_RE.match(cleaned)
    if not match:
        return 0
    num_str = match.group(1)
    suffix = (match.group(2) or "").upper()
    normalized = num_str.replace(",", ".") if suffix else num_str.replace(",", "").replace(".", "")
    try:
        base_val = float(normalized)
    except ValueError:
        return 0
    mult = {"K": 1_000, "M": 1_000_000, "B": 1_000_000_000, "T": 1_000_000_000_000}.get(suffix, 1)
    return max(0, int(base_val * mult))


def _is_ordered_subsequence(needle: str, haystack: str) -> bool:
    q = needle.replace(" ", "")
    if not q or not haystack:
        return False
    qi = 0
    for ch in haystack:
        if ch == q[qi]:
            qi += 1
            if qi == len(q):
                return True
    return False


def _fuzzy_match_score(song: dict[str, Any], query: str) -> float:
    q = query.strip().lower()
    if not q:
        return 0.0
    title = str(song.get("title") or "").lower().strip()
    artist = str(song.get("artist") or "").lower().strip()
    norm_title = normalize_base_title(title)

    score = 0.0
    if title.startswith(q) or norm_title.startswith(q) or artist.startswith(q):
        score += 35.0

    q_words = [w for w in _WHITESPACE_RE.split(q) if w]
    target_words = [w for w in _NON_ALNUM_RE.split(f"{title} {artist}") if w]
    if q_words and target_words:
        if len(q_words) <= 1:
            word_hit = any(tw.startswith(q) for tw in target_words)
        else:
            word_hit = all(any(tw.startswith(qw) for tw in target_words) for qw in q_words)
        if word_hit:
            score += 20.0

    if _is_ordered_subsequence(q, title) or _is_ordered_subsequence(q, artist):
        score += 12.0

    return score


def _score_song(
    song: dict[str, Any],
    raw_query: str,
    expanded_query: str | None = None,
) -> float:
    view_count = int(song.get("view_count") or 0)
    popularity = math.log10(max(view_count, 1)) * 14.0
    official_boost = 25.0 if song.get("is_official_channel") else 0.0

    match_score = 0.0
    if raw_query.strip():
        direct = _fuzzy_match_score(song, raw_query)
        expanded = _fuzzy_match_score(song, expanded_query) * 0.92 if expanded_query else 0.0
        match_score = max(direct, expanded)

    master_bonus = (2.0 if song.get("album") else 0.0) + (
        1.0 if "googleusercontent.com" in str(song.get("thumbnail") or "") else 0.0
    )
    return popularity + official_boost + match_score + master_bonus


def has_unrequested_noise(text: str, query: str) -> bool:
    """Return True if text contains a noise keyword not explicitly present in query."""
    if not text:
        return False
    lowered_text = text.lower()
    lowered_query = query.lower()

    for kw in NOISE_KEYWORDS:
        if re.search(rf"\b{re.escape(kw)}\b", lowered_query):
            continue
        if re.search(rf"\b{re.escape(kw)}\b", lowered_text):
            return True
    return False


def normalize_base_title(title: str) -> str:
    """Strip parenthetical/bracketed suffixes and normalize title for deduplication."""
    stripped = _BRACKET_RE.sub("", title)
    stripped = _TRAILING_SUFFIX_RE.sub("", stripped)
    stripped = stripped.lower()
    stripped = _NON_ALNUM_RE.sub(" ", stripped)
    return _WHITESPACE_RE.sub(" ", stripped).strip()


def upgrade_thumbnail(thumbnails: list[dict[str, Any]] | None, video_id: str) -> str:
    """Select the highest-res thumbnail URL and upgrade googleusercontent sizing."""
    if thumbnails:
        best = max(
            thumbnails,
            key=lambda t: (int(t.get("width") or 0) * int(t.get("height") or 0)),
        )
        url = str(best.get("url") or "")
        if url:
            if "googleusercontent.com" in url or "ggpht.com" in url:
                upgraded = _GOOGLE_THUMB_SIZE_RE.sub("=w544-h544-l90-rj", url)
                return upgraded
            return url
    return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"


def parse_duration(
    duration_str: str | None,
    duration_seconds: int | None,
) -> tuple[str, int]:
    """Return normalized (M:SS, seconds) tuple."""
    if duration_seconds is not None and duration_seconds > 0:
        secs = int(duration_seconds)
        if not duration_str:
            mins, rem = divmod(secs, 60)
            hrs, mins = divmod(mins, 60)
            formatted = f"{hrs}:{mins:02d}:{rem:02d}" if hrs else f"{mins}:{rem:02d}"
            return formatted, secs
        return duration_str, secs

    if duration_str:
        parts = [p for p in duration_str.strip().split(":") if p.isdigit()]
        if len(parts) == 2:
            secs = int(parts[0]) * 60 + int(parts[1])
            return duration_str.strip(), secs
        if len(parts) == 3:
            secs = int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
            return duration_str.strip(), secs

    return "0:00", 0


def _extract_artists(item: dict[str, Any]) -> tuple[str, list[str]]:
    raw_artists = item.get("artists") or []
    names: list[str] = []
    for a in raw_artists:
        if isinstance(a, dict) and a.get("name"):
            names.append(str(a["name"]).strip())
        elif isinstance(a, str) and a.strip():
            names.append(a.strip())
    if not names and item.get("artist"):
        names = [str(item["artist"]).strip()]
    if not names:
        names = ["Unknown Artist"]
    return ", ".join(names), names


def _format_song_item(item: dict[str, Any]) -> dict[str, Any]:
    video_id = str(item.get("videoId") or "")
    title = str(item.get("title") or "Untitled Track").strip()
    artist_str, artist_list = _extract_artists(item)
    album_obj = item.get("album")
    album_name = ""
    album_id = None
    if isinstance(album_obj, dict):
        album_name = str(album_obj.get("name") or "").strip()
        album_id = album_obj.get("id")
    elif isinstance(album_obj, str):
        album_name = album_obj.strip()

    duration_raw = item.get("duration") or item.get("length")
    duration_str, duration_seconds = parse_duration(
        duration_raw,
        item.get("duration_seconds"),
    )
    thumbs_raw = item.get("thumbnails") or item.get("thumbnail")
    thumbnail = upgrade_thumbnail(thumbs_raw, video_id)
    video_type = item.get("videoType")
    view_count = parse_view_count(item.get("views") or item.get("viewCount"))
    has_artist_id = any(
        isinstance(a, dict) and bool(a.get("id"))
        for a in (item.get("artists") or [])
    )
    is_official_channel = (
        has_artist_id
        or "- topic" in artist_str.lower()
        or "official" in artist_str.lower()
        or (
            (video_type is None or video_type == "MUSIC_VIDEO_TYPE_ATV")
            and bool(album_name)
            and "googleusercontent.com" in thumbnail
        )
    )

    return {
        "id": video_id,
        "video_id": video_id,
        "title": title,
        "artist": artist_str,
        "artists": artist_list,
        "album": album_name,
        "album_id": album_id,
        "thumbnail": thumbnail,
        "duration": duration_str,
        "duration_seconds": duration_seconds,
        "video_type": video_type,
        "view_count": view_count,
        "is_official_channel": is_official_channel,
    }


def _filter_and_dedupe_songs(
    raw_songs: list[dict[str, Any]],
    query: str,
    strict_atv: bool,
) -> list[dict[str, Any]]:
    filtered: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str]] = set()

    for item in raw_songs:
        video_id = item.get("videoId")
        if not video_id:
            continue

        video_type = item.get("videoType")
        if strict_atv and video_type is not None and video_type != "MUSIC_VIDEO_TYPE_ATV":
            continue

        formatted = _format_song_item(item)
        if has_unrequested_noise(formatted["title"], query):
            continue
        if has_unrequested_noise(formatted["album"], query):
            continue

        primary_artist = (
            formatted["artists"][0].lower().strip()
            if formatted["artists"]
            else formatted["artist"].lower().strip()
        )
        dedupe_key = (normalize_base_title(formatted["title"]), primary_artist)
        if dedupe_key in seen_keys:
            continue

        seen_keys.add(dedupe_key)
        filtered.append(formatted)

    return filtered


def _resolve_top_result(
    raw_top_items: list[dict[str, Any]],
    filtered_songs: list[dict[str, Any]],
    query: str,
) -> dict[str, Any] | None:
    top_entries = [
        item for item in raw_top_items if item.get("category") == "Top result"
    ]
    if not top_entries and raw_top_items:
        top_entries = raw_top_items[:1]

    for entry in top_entries:
        video_id = entry.get("videoId")
        if video_id:
            video_type = entry.get("videoType")
            if video_type is not None and video_type != "MUSIC_VIDEO_TYPE_ATV":
                # If Top result is a music video (OMV), prefer matching studio ATV track
                norm_title = normalize_base_title(str(entry.get("title") or ""))
                for song in filtered_songs:
                    if normalize_base_title(song["title"]) == norm_title:
                        return song
                continue

            formatted = _format_song_item(entry)
            if not has_unrequested_noise(formatted["title"], query) and not has_unrequested_noise(
                formatted["album"], query
            ):
                # Prefer enriched album metadata from filtered_songs if same video_id exists
                for song in filtered_songs:
                    if song["video_id"] == formatted["video_id"]:
                        return song
                return formatted

        # Top result might be an Artist or Album card -> match best filtered song
        entry_title = str(entry.get("title") or "").strip().lower()
        _, entry_artists = _extract_artists(entry)
        entry_artist_lower = entry_artists[0].lower() if entry_artists else ""

        if entry.get("resultType") == "artist" and entry_title:
            for song in filtered_songs:
                if entry_title in song["artist"].lower():
                    return song

        if entry_artist_lower and entry_artist_lower != "unknown artist":
            for song in filtered_songs:
                if entry_artist_lower in song["artist"].lower():
                    return song

    return filtered_songs[0] if filtered_songs else None


async def get_search_suggestions(query: str) -> list[str]:
    """Return up to 6 autocomplete suggestions from YouTube Music."""
    clean_query = query.strip()
    if not clean_query:
        return []
    try:
        raw = await asyncio.to_thread(_ytmusic.get_search_suggestions, clean_query)
    except Exception:
        return []

    seen: set[str] = set()
    suggestions: list[str] = []
    for entry in raw or []:
        text = str(entry.get("text") if isinstance(entry, dict) else entry).strip()
        lower = text.lower()
        if text and lower not in seen:
            seen.add(lower)
            suggestions.append(text)
            if len(suggestions) >= 6:
                break
    return suggestions


def _should_expand_suggestion(raw_query: str, suggestion: str) -> bool:
    raw = raw_query.strip().lower()
    sug = suggestion.strip().lower()
    if not raw or not sug or raw == sug:
        return False
    if len(raw) <= 5:
        return True
    if raw in sug or sug.startswith(raw) or _is_ordered_subsequence(raw, sug):
        return True
    return len(raw) >= 4 and raw[0] == sug[0]


async def search_clean_tracks(query: str) -> dict[str, Any]:
    """Search YouTube Music with parallel autocomplete expansion and composite re-ranking."""
    clean_query = query.strip()
    if not clean_query:
        return {"query": "", "top_result": None, "songs": [], "suggestions": []}

    raw_songs, raw_general, suggestions = await asyncio.gather(
        asyncio.to_thread(_ytmusic.search, clean_query, "songs", None, 20),
        asyncio.to_thread(_ytmusic.search, clean_query, None, None, 5),
        get_search_suggestions(clean_query),
    )

    top_suggestion = next(
        (s for s in suggestions if s.lower() != clean_query.lower()),
        None,
    )
    expanded_songs: list[dict[str, Any]] = []
    if top_suggestion and _should_expand_suggestion(clean_query, top_suggestion):
        try:
            expanded_songs = await asyncio.to_thread(
                _ytmusic.search, top_suggestion, "songs", None, 15
            ) or []
        except Exception:
            expanded_songs = []

    merged_raw = [*expanded_songs, *(raw_songs or [])]
    filter_query = f"{clean_query} {top_suggestion}" if top_suggestion else clean_query
    songs = _filter_and_dedupe_songs(merged_raw, filter_query, strict_atv=True)
    if not songs and merged_raw:
        songs = _filter_and_dedupe_songs(merged_raw, filter_query, strict_atv=False)

    songs.sort(
        key=lambda item: _score_song(item, clean_query, top_suggestion),
        reverse=True,
    )

    top_result = _resolve_top_result(raw_general or [], songs, clean_query)
    if songs and (not top_result or _score_song(songs[0], clean_query, top_suggestion) > _score_song(top_result, clean_query, top_suggestion)):
        top_result = songs[0]

    return {
        "query": clean_query,
        "top_result": top_result,
        "songs": songs[:25],
        "suggestions": suggestions,
    }


async def get_radio_queue(video_id: str, limit: int = 20) -> dict[str, Any]:
    """Generate clean autoplay / vibe radio tracks seeded from a video_id."""
    clean_id = video_id.strip()
    if not clean_id:
        return {"seed_video_id": "", "tracks": []}

    watch_playlist = await asyncio.to_thread(
        _ytmusic.get_watch_playlist,
        videoId=clean_id,
        radio=True,
        limit=limit,
    )
    raw_tracks: list[dict[str, Any]] = (watch_playlist or {}).get("tracks") or []

    # Skip the seed item if it appears first (or anywhere in the watch list)
    candidates: list[dict[str, Any]] = []
    for idx, item in enumerate(raw_tracks):
        item_vid = item.get("videoId")
        if not item_vid:
            continue
        if idx == 0 and item_vid == clean_id:
            continue
        if item_vid == clean_id:
            continue
        candidates.append(item)

    radio_tracks = _filter_and_dedupe_songs(candidates, "", strict_atv=True)
    if len(radio_tracks) < 5 and candidates:
        seen_ids = {t["video_id"] for t in radio_tracks}
        seen_keys = {
            (
                normalize_base_title(t["title"]),
                (t["artists"][0].lower().strip() if t["artists"] else t["artist"].lower().strip()),
            )
            for t in radio_tracks
        }
        for item in _filter_and_dedupe_songs(candidates, "", strict_atv=False):
            key = (
                normalize_base_title(item["title"]),
                (
                    item["artists"][0].lower().strip()
                    if item["artists"]
                    else item["artist"].lower().strip()
                ),
            )
            if item["video_id"] not in seen_ids and key not in seen_keys:
                radio_tracks.append(item)
                seen_ids.add(item["video_id"])
                seen_keys.add(key)

    return {
        "seed_video_id": clean_id,
        "tracks": radio_tracks,
    }
