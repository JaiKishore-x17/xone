package com.xone.music

import android.net.Uri
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONArray
import org.json.JSONObject
import org.schabi.newpipe.extractor.MediaFormat
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.stream.AudioStream
import org.schabi.newpipe.extractor.stream.DeliveryMethod
import org.schabi.newpipe.extractor.stream.StreamInfo
import java.io.IOException
import java.net.URLEncoder
import java.util.Locale
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern
import kotlin.math.log10

object XoneExtractor {

    private const val CACHE_TTL_MS = 270L * 60L * 1000L // 4.5 hours
    private const val EXPIRY_SAFETY_MARGIN_MS = 15L * 60L * 1000L // 15-minute refresh buffer
    private const val YTM_ORIGIN = "https://music.youtube.com"
    private const val YTM_API_BASE = "$YTM_ORIGIN/youtubei/v1"
    private const val WEB_REMIX_CLIENT_NAME = "WEB_REMIX"
    private const val WEB_REMIX_CLIENT_VERSION = "1.20241106.01.00"
    private const val SONGS_FILTER_PARAMS = "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D"

    private const val MIN_STUDIO_DURATION_SEC = 60
    private const val MAX_STUDIO_DURATION_SEC = 600

    private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

    private val NOISE_KEYWORDS = listOf(
        "remix",
        "live",
        "sped up",
        "slowed",
        "reverb",
        "cover",
        "karaoke",
        "instrumental",
        "8d audio",
        "ringtone",
        "status",
        "reaction",
        "lyrics",
        "lyric video",
        "official video",
        "music video",
        "full album"
    )

    private val SHORT_ALLOW_KEYWORDS = listOf("short", "intro", "interlude", "skit")
    private val LONG_ALLOW_KEYWORDS = listOf("full album", "extended", "1 hour", "mix")

    private val ALLOWED_MUSIC_VIDEO_TYPES = setOf(
        "MUSIC_VIDEO_TYPE_ATV",
        "MUSIC_VIDEO_TYPE_PRIVATELY_OWNED_TRACK"
    )

    private val DURATION_REGEX = Regex("^\\d{1,2}:\\d{2}(:\\d{2})?$")
    private val YEAR_REGEX = Regex("^\\d{4}$")
    private val BRACKET_REGEX = Regex("\\s*[\\(\\[][^\\)\\]]*[\\)\\]]")
    private val TRAILING_SUFFIX_REGEX = Regex(
        "\\s*-\\s*(remaster(?:ed)?(?:\\s*\\d{4})?|radio edit|album version|single version|explicit|clean|bonus track).*$",
        RegexOption.IGNORE_CASE
    )
    private val NON_ALNUM_REGEX = Regex("[^a-z0-9\\s]")
    private val WHITESPACE_REGEX = Regex("\\s+")
    private val GOOGLE_THUMB_SIZE_REGEX = Regex("=w\\d+-h\\d+[^&\\s]*")
    private val VIEW_COUNT_REGEX = Regex(
        "^([0-9]+(?:[.,][0-9]+)*)\\s*([KMBT])?\\s*(?:plays?|views?|listeners?)?$",
        RegexOption.IGNORE_CASE
    )
    private val searchExecutor = Executors.newCachedThreadPool()

    private val innertubeClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .build()
    }

    data class CachedStream(
        val videoId: String,
        val streamUrl: String,
        val mimeType: String,
        val acodec: String,
        val expiresAtMs: Long,
        val cached: Boolean = false,
        val resolutionMs: Long = 0L
    )

    data class ExtractedTrack(
        val videoId: String,
        val title: String,
        val artist: String,
        val artists: List<String>,
        val album: String,
        val albumId: String?,
        val thumbnail: String,
        val duration: String,
        val durationSeconds: Int,
        val videoType: String = "MUSIC_VIDEO_TYPE_ATV",
        val viewCount: Long = 0L,
        val isOfficialChannel: Boolean = false,
        val releaseYear: Int? = null
    ) {
        fun toJSObject(): JSObject {
            val obj = JSObject()
            obj.put("id", videoId)
            obj.put("video_id", videoId)
            obj.put("title", title)
            obj.put("artist", artist)
            val artistsArr = JSArray()
            for (a in artists) {
                artistsArr.put(a)
            }
            obj.put("artists", artistsArr)
            obj.put("album", album)
            if (albumId != null) {
                obj.put("album_id", albumId)
            } else {
                obj.put("album_id", JSObject.NULL)
            }
            obj.put("thumbnail", thumbnail)
            obj.put("duration", duration)
            obj.put("duration_seconds", durationSeconds)
            obj.put("video_type", videoType)
            obj.put("view_count", viewCount)
            obj.put("is_official_channel", isOfficialChannel)
            if (releaseYear != null) {
                obj.put("release_year", releaseYear)
            } else {
                obj.put("release_year", JSObject.NULL)
            }
            return obj
        }
    }

    private data class CandidateTrack(
        val track: ExtractedTrack,
        val musicVideoType: String,
        val hasGoogleArt: Boolean,
        val viewCount: Long = 0L,
        val isOfficialChannel: Boolean = false
    ) {
        val priorityScore: Int
            get() = (if (track.album.isNotBlank()) 2 else 0) + (if (hasGoogleArt) 1 else 0)
    }

    data class ExtractedPlaylist(
        val title: String,
        val coverUrl: String,
        val tracks: List<ExtractedTrack>
    ) {
        fun toJSObject(): JSObject {
            val obj = JSObject()
            obj.put("title", title)
            obj.put("coverUrl", coverUrl)
            val arr = JSArray()
            for (t in tracks) {
                arr.put(t.toJSObject())
            }
            obj.put("tracks", arr)
            return obj
        }
    }

    data class SearchPayload(
        val topResult: ExtractedTrack?,
        val songs: List<ExtractedTrack>,
        val suggestions: List<String> = emptyList()
    ) {
        fun toJSObject(): JSObject {
            val songsArr = JSArray()
            for (song in songs) {
                songsArr.put(song.toJSObject())
            }
            val suggestionsArr = JSArray()
            for (suggestion in suggestions) {
                suggestionsArr.put(suggestion)
            }
            val result = JSObject()
            if (topResult != null) {
                result.put("topResult", topResult.toJSObject())
            } else {
                result.put("topResult", JSObject.NULL)
            }
            result.put("songs", songsArr)
            result.put("suggestions", suggestionsArr)
            return result
        }
    }

    private val streamCache = ConcurrentHashMap<String, CachedStream>()
    private val inFlightResolves = ConcurrentHashMap<String, CompletableFuture<CachedStream>>()

    private fun isStreamFresh(entry: CachedStream, nowMs: Long = System.currentTimeMillis()): Boolean {
        return entry.streamUrl.isNotBlank() && (entry.expiresAtMs - EXPIRY_SAFETY_MARGIN_MS) > nowMs
    }

    fun invalidateStream(videoId: String) {
        if (videoId.isNotBlank()) {
            val cleanId = videoId.trim()
            streamCache.remove(cleanId)
            inFlightResolves.remove(cleanId)
        }
    }

    fun primeStreamCache(
        videoId: String,
        streamUrl: String,
        expiresAtMs: Long,
        mimeType: String = "audio/webm",
        acodec: String = "opus"
    ) {
        val cleanId = videoId.trim()
        val cleanUrl = streamUrl.trim()
        if (cleanId.isEmpty() || cleanUrl.isEmpty()) return
        if ((expiresAtMs - EXPIRY_SAFETY_MARGIN_MS) <= System.currentTimeMillis()) return
        val existing = streamCache[cleanId]
        if (existing != null && isStreamFresh(existing) && existing.expiresAtMs >= expiresAtMs) {
            return
        }
        streamCache[cleanId] = CachedStream(
            videoId = cleanId,
            streamUrl = cleanUrl,
            mimeType = mimeType,
            acodec = acodec,
            expiresAtMs = expiresAtMs,
            cached = true,
            resolutionMs = 0L
        )
    }

    fun resolveAudioStream(videoId: String, forceRefresh: Boolean = false): CachedStream {
        val cleanId = videoId.trim()
        if (cleanId.isEmpty()) {
            throw IOException("Invalid empty videoId")
        }

        val startNs = System.nanoTime()
        if (!forceRefresh) {
            val existing = streamCache[cleanId]
            if (existing != null && isStreamFresh(existing)) {
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
                return existing.copy(cached = true, resolutionMs = elapsedMs)
            }
        } else {
            streamCache.remove(cleanId)
        }

        // Coalesce concurrent prefetch + playback resolutions for the same videoId
        val createdFuture = CompletableFuture<CachedStream>()
        val existingFuture = inFlightResolves.putIfAbsent(cleanId, createdFuture)
        if (existingFuture != null) {
            return try {
                val joined = existingFuture.get(25, TimeUnit.SECONDS)
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
                joined.copy(cached = true, resolutionMs = elapsedMs)
            } catch (ex: ExecutionException) {
                val cause = ex.cause
                if (cause is IOException) throw cause
                throw IOException(cause?.message ?: "Stream resolution failed", cause)
            } catch (ex: Exception) {
                throw IOException(ex.message ?: "Stream resolution failed", ex)
            }
        }

        try {
            OkHttpDownloader.ensureInitialized()

            val watchUrl = "https://www.youtube.com/watch?v=$cleanId"
            val streamInfo = StreamInfo.getInfo(ServiceList.YouTube, watchUrl)
            val selected = selectBestAudioStream(streamInfo.audioStreams)
                ?: throw IOException("No direct audio-only stream available for $cleanId")

            val fmt = selected.format
            val mimeType = fmt?.mimeType ?: "audio/webm"
            val acodec = when (fmt) {
                MediaFormat.WEBMA_OPUS, MediaFormat.OPUS -> "opus"
                MediaFormat.M4A -> "aac"
                else -> fmt?.name?.lowercase(Locale.ROOT) ?: "audio"
            }

            val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
            val entry = CachedStream(
                videoId = cleanId,
                streamUrl = selected.content,
                mimeType = mimeType,
                acodec = acodec,
                expiresAtMs = System.currentTimeMillis() + CACHE_TTL_MS,
                cached = false,
                resolutionMs = elapsedMs
            )
            streamCache[cleanId] = entry
            createdFuture.complete(entry)
            return entry
        } catch (t: Throwable) {
            createdFuture.completeExceptionally(t)
            if (t is IOException) throw t
            throw IOException(t.message ?: "Stream resolution failed", t)
        } finally {
            inFlightResolves.remove(cleanId, createdFuture)
        }
    }

    fun getSearchSuggestions(query: String): List<String> {
        val cleanQuery = query.trim()
        if (cleanQuery.isEmpty()) return emptyList()

        val collected = ArrayList<String>()
        val seenLower = HashSet<String>()
        val addSuggestion = { raw: String? ->
            val trimmed = raw?.trim().orEmpty()
            val key = trimmed.lowercase(Locale.ROOT)
            if (trimmed.isNotEmpty() && !seenLower.contains(key)) {
                seenLower.add(key)
                collected.add(trimmed)
            }
        }

        // Primary: YouTube Music Innertube music/get_search_suggestions
        runCatching {
            val root = postInnertube(
                "music/get_search_suggestions",
                JSONObject().put("input", cleanQuery)
            )
            val contents = root.optJSONArray("contents")
            if (contents != null) {
                for (i in 0 until contents.length()) {
                    val section = contents.optJSONObject(i)
                        ?.optJSONObject("searchSuggestionsSectionRenderer")
                        ?.optJSONArray("contents")
                        ?: continue
                    for (j in 0 until section.length()) {
                        val item = section.optJSONObject(j) ?: continue
                        val sRenderer = item.optJSONObject("searchSuggestionRenderer")
                        if (sRenderer != null) {
                            val navQuery = sRenderer.optJSONObject("navigationEndpoint")
                                ?.optJSONObject("searchEndpoint")
                                ?.optString("query")
                            val runs = sRenderer.optJSONObject("suggestion")?.optJSONArray("runs")
                            val joined = buildString {
                                if (runs != null) {
                                    for (r in 0 until runs.length()) {
                                        append(runs.optJSONObject(r)?.optString("text").orEmpty())
                                    }
                                }
                            }
                            addSuggestion(navQuery?.ifBlank { null } ?: joined)
                            continue
                        }
                        val resp = item.optJSONObject("musicResponsiveListItemRenderer")
                        if (resp != null) {
                            val titleRuns = resp.optJSONArray("flexColumns")
                                ?.optJSONObject(0)
                                ?.optJSONObject("musicResponsiveListItemFlexColumnRenderer")
                                ?.optJSONObject("text")
                                ?.optJSONArray("runs")
                            val titleText = titleRuns?.optJSONObject(0)?.optString("text")
                            addSuggestion(titleText)
                        }
                    }
                }
            }
        }

        // Secondary fallback: YouTube Suggest public autocomplete endpoint
        if (collected.isEmpty()) {
            runCatching {
                val encoded = URLEncoder.encode(cleanQuery, "UTF-8")
                val url = "https://suggestqueries-clients6.youtube.com/complete/search?client=firefox&ds=yt&q=$encoded"
                val req = Request.Builder()
                    .url(url)
                    .header("User-Agent", OkHttpDownloader.USER_AGENT)
                    .build()
                innertubeClient.newCall(req).execute().use { res ->
                    if (res.isSuccessful) {
                        val bodyStr = res.body?.string().orEmpty()
                        if (bodyStr.startsWith("[")) {
                            val arr = JSONArray(bodyStr)
                            val suggestionsArr = arr.optJSONArray(1)
                            if (suggestionsArr != null) {
                                for (i in 0 until suggestionsArr.length()) {
                                    addSuggestion(suggestionsArr.optString(i))
                                }
                            }
                        }
                    }
                }
            }
        }

        return collected.take(6)
    }

    private fun searchCandidatesForQuery(cleanQuery: String): List<CandidateTrack> {
        val payload = JSONObject().apply {
            put("query", cleanQuery)
            put("params", SONGS_FILTER_PARAMS)
        }
        val root = postInnertube("search", payload)

        val renderers = ArrayList<JSONObject>()
        val tabs = root.optJSONObject("contents")
            ?.optJSONObject("tabbedSearchResultsRenderer")
            ?.optJSONArray("tabs")

        if (tabs != null && tabs.length() > 0) {
            val sectionContents = tabs.optJSONObject(0)
                ?.optJSONObject("tabRenderer")
                ?.optJSONObject("content")
                ?.optJSONObject("sectionListRenderer")
                ?.optJSONArray("contents")
            collectMusicResponsiveRenderers(sectionContents, renderers)
        } else {
            collectMusicResponsiveRenderers(root, renderers)
        }

        return renderers.mapNotNull { parseSearchItemRenderer(it) }
    }

    private fun shouldExpandSuggestion(rawQuery: String, suggestion: String): Boolean {
        val raw = rawQuery.trim().lowercase(Locale.ROOT)
        val sug = suggestion.trim().lowercase(Locale.ROOT)
        if (raw.isEmpty() || sug.isEmpty() || raw == sug) return false
        if (raw.length <= 5) return true
        if (sug.startsWith(raw) || sug.contains(raw)) return true
        if (isOrderedSubsequence(raw, sug)) return true
        // Expand probable minor typo where top suggestion shares first character or >= 60% characters
        if (raw[0] == sug[0] && raw.length >= 4) return true
        return false
    }

    fun searchSongs(query: String): SearchPayload {
        val cleanQuery = query.trim()
        if (cleanQuery.isEmpty()) {
            return SearchPayload(topResult = null, songs = emptyList(), suggestions = emptyList())
        }

        // Parallel fetch: raw track search + autocomplete suggestions
        val rawFuture = CompletableFuture.supplyAsync(
            { searchCandidatesForQuery(cleanQuery) },
            searchExecutor
        )
        val suggestionsFuture = CompletableFuture.supplyAsync(
            { runCatching { getSearchSuggestions(cleanQuery) }.getOrDefault(emptyList()) },
            searchExecutor
        )

        val rawCandidates = try {
            rawFuture.get()
        } catch (ex: ExecutionException) {
            val cause = ex.cause
            if (cause is IOException) throw cause
            throw IOException(cause?.message ?: "Search failed", cause)
        }
        val suggestions = runCatching {
            suggestionsFuture.get(1800, TimeUnit.MILLISECONDS)
        }.getOrDefault(emptyList())

        val topSuggestion = suggestions.firstOrNull { !it.equals(cleanQuery, ignoreCase = true) }
        val expandedCandidates = if (topSuggestion != null && shouldExpandSuggestion(cleanQuery, topSuggestion)) {
            runCatching { searchCandidatesForQuery(topSuggestion) }.getOrDefault(emptyList())
        } else {
            emptyList()
        }

        val mergedPool = if (expandedCandidates.isNotEmpty()) {
            ArrayList<CandidateTrack>(rawCandidates.size + expandedCandidates.size).apply {
                addAll(expandedCandidates)
                addAll(rawCandidates)
            }
        } else {
            rawCandidates
        }

        val cleanTracks = filterRankAndDeduplicate(
            candidates = mergedPool,
            query = cleanQuery,
            limit = 25,
            expandedQuery = topSuggestion
        )

        return SearchPayload(
            topResult = cleanTracks.firstOrNull(),
            songs = cleanTracks,
            suggestions = suggestions
        )
    }

    fun getRadioQueue(videoId: String, limit: Int = 20): List<ExtractedTrack> {
        val cleanId = videoId.trim()
        if (cleanId.isEmpty()) return emptyList()

        val payload = JSONObject().apply {
            put("videoId", cleanId)
            put("playlistId", "RDAMVM$cleanId")
            put("isAudioOnly", true)
            put("enablePersistentPlaylistPanel", true)
        }
        val root = postInnertube("next", payload)

        val tabs = root.optJSONObject("contents")
            ?.optJSONObject("singleColumnMusicWatchNextResultsRenderer")
            ?.optJSONObject("tabbedRenderer")
            ?.optJSONObject("watchNextTabbedResultsRenderer")
            ?.optJSONArray("tabs")
            ?: return emptyList()

        val panelContents = if (tabs.length() > 0) {
            tabs.optJSONObject(0)
                ?.optJSONObject("tabRenderer")
                ?.optJSONObject("content")
                ?.optJSONObject("musicQueueRenderer")
                ?.optJSONObject("content")
                ?.optJSONObject("playlistPanelRenderer")
                ?.optJSONArray("contents")
        } else {
            null
        } ?: return emptyList()

        val candidates = ArrayList<CandidateTrack>()
        for (i in 0 until panelContents.length()) {
            val entry = panelContents.optJSONObject(i) ?: continue
            val renderer = entry.optJSONObject("playlistPanelVideoRenderer")
                ?: entry.optJSONObject("playlistPanelVideoWrapperRenderer")
                    ?.optJSONObject("primaryRenderer")
                    ?.optJSONObject("playlistPanelVideoRenderer")
                ?: continue

            val candidate = parsePanelVideoRenderer(renderer) ?: continue
            if (candidate.track.videoId == cleanId) continue
            candidates.add(candidate)
        }

        return filterRankAndDeduplicate(candidates, query = "", limit = limit)
    }

    fun fetchYoutubePlaylist(playlistId: String, maxTracks: Int = 200): ExtractedPlaylist {
        val rawId = playlistId.trim()
        if (rawId.isEmpty()) {
            throw IOException("Missing YouTube playlist ID")
        }

        val browseId = if (
            rawId.startsWith("VL") ||
            rawId.startsWith("MPRE") ||
            rawId.startsWith("OLAK")
        ) {
            rawId
        } else {
            "VL$rawId"
        }

        var root = postInnertube("browse", JSONObject().put("browseId", browseId))
        var (title, coverUrl) = extractPlaylistMeta(root)

        val tracks = ArrayList<ExtractedTrack>()
        val seenIds = HashSet<String>()

        var page = 0
        var nextRoot: JSONObject? = root
        while (nextRoot != null && tracks.size < maxTracks && page < 5) {
            val renderers = ArrayList<JSONObject>()
            collectMusicResponsiveRenderers(nextRoot, renderers)
            for (renderer in renderers) {
                val candidate = parseSearchItemRenderer(renderer) ?: continue
                val vid = candidate.track.videoId
                if (vid.isBlank() || !seenIds.add(vid)) continue
                tracks.add(candidate.track)
                if (tracks.size >= maxTracks) break
            }

            if (tracks.size >= maxTracks) break
            val contToken = findContinuationToken(nextRoot)
            if (contToken.isNullOrBlank()) break
            page += 1
            nextRoot = postInnertube("browse", JSONObject().put("continuation", contToken))
        }

        if (tracks.isEmpty()) {
            val webRoot = postYoutubeWebBrowse(browseId)
            val (webTitle, webCover) = extractPlaylistMeta(webRoot)
            if (title.isBlank()) title = webTitle
            if (coverUrl.isBlank()) coverUrl = webCover

            val videoRenderers = ArrayList<JSONObject>()
            collectByKey(webRoot, "playlistVideoRenderer", videoRenderers)
            for (vr in videoRenderers) {
                val parsed = parsePlaylistVideoRenderer(vr) ?: continue
                if (seenIds.add(parsed.videoId)) {
                    tracks.add(parsed)
                    if (tracks.size >= maxTracks) break
                }
            }
        }

        if (tracks.isEmpty()) {
            throw IOException("Playlist is private, empty, or unavailable.")
        }

        val resolvedCover = coverUrl.ifBlank {
            tracks.firstOrNull { it.thumbnail.isNotBlank() }?.thumbnail.orEmpty()
        }
        val resolvedTitle = title.ifBlank { "Imported Playlist" }

        return ExtractedPlaylist(
            title = resolvedTitle,
            coverUrl = resolvedCover,
            tracks = tracks
        )
    }

    private fun extractPlaylistMeta(root: JSONObject): Pair<String, String> {
        var title = ""
        var coverUrl = ""

        val headerKeys = listOf(
            "musicEditablePlaylistDetailHeaderRenderer",
            "musicDetailHeaderRenderer",
            "musicResponsiveHeaderRenderer",
            "playlistHeaderRenderer",
            "microformatDataRenderer"
        )

        for (key in headerKeys) {
            val found = ArrayList<JSONObject>()
            collectByKey(root, key, found)
            val node = found.firstOrNull() ?: continue

            if (title.isBlank()) {
                val rawTitle = readRunsText(node.optJSONObject("title"))
                    .ifBlank { node.optString("title").trim() }
                if (rawTitle.isNotBlank()) {
                    title = rawTitle
                        .removeSuffix(" - YouTube Music")
                        .removeSuffix(" - YouTube")
                        .trim()
                }
            }

            if (coverUrl.isBlank()) {
                val thumbs = node.optJSONObject("thumbnail")
                    ?.optJSONObject("musicThumbnailRenderer")
                    ?.optJSONObject("thumbnail")
                    ?.optJSONArray("thumbnails")
                    ?: node.optJSONObject("thumbnail")
                        ?.optJSONObject("croppedSquareThumbnailRenderer")
                        ?.optJSONObject("thumbnail")
                        ?.optJSONArray("thumbnails")
                    ?: node.optJSONObject("thumbnail")
                        ?.optJSONArray("thumbnails")
                    ?: node.optJSONObject("playlistHeaderBanner")
                        ?.optJSONObject("heroPlaylistThumbnailRenderer")
                        ?.optJSONObject("thumbnail")
                        ?.optJSONArray("thumbnails")
                if (thumbs != null && thumbs.length() > 0) {
                    coverUrl = selectAndUpgradeThumbnail(thumbs, "").first
                }
            }

            if (title.isNotBlank() && coverUrl.isNotBlank()) break
        }

        return title to coverUrl
    }

    private fun readRunsText(obj: JSONObject?): String {
        if (obj == null) return ""
        val simple = obj.optString("simpleText").trim()
        if (simple.isNotEmpty()) return simple
        val runs = obj.optJSONArray("runs") ?: return ""
        val sb = StringBuilder()
        for (i in 0 until runs.length()) {
            sb.append(runs.optJSONObject(i)?.optString("text").orEmpty())
        }
        return sb.toString().trim()
    }

    private fun findContinuationToken(node: Any?): String? {
        when (node) {
            is JSONObject -> {
                val nextCont = node.optJSONObject("nextContinuationData")
                    ?.optString("continuation")
                    ?.trim()
                if (!nextCont.isNullOrEmpty()) return nextCont

                val contCmd = node.optJSONObject("continuationCommand")
                    ?.optString("token")
                    ?.trim()
                if (!contCmd.isNullOrEmpty()) return contCmd

                val keys = node.keys()
                while (keys.hasNext()) {
                    val found = findContinuationToken(node.opt(keys.next()))
                    if (!found.isNullOrEmpty()) return found
                }
            }
            is JSONArray -> {
                for (i in 0 until node.length()) {
                    val found = findContinuationToken(node.opt(i))
                    if (!found.isNullOrEmpty()) return found
                }
            }
        }
        return null
    }

    private fun collectByKey(node: Any?, targetKey: String, out: MutableList<JSONObject>) {
        when (node) {
            is JSONObject -> {
                val hit = node.optJSONObject(targetKey)
                if (hit != null) {
                    out.add(hit)
                }
                val keys = node.keys()
                while (keys.hasNext()) {
                    collectByKey(node.opt(keys.next()), targetKey, out)
                }
            }
            is JSONArray -> {
                for (i in 0 until node.length()) {
                    collectByKey(node.opt(i), targetKey, out)
                }
            }
        }
    }

    private fun postYoutubeWebBrowse(browseId: String): JSONObject {
        val body = JSONObject().apply {
            put(
                "context",
                JSONObject().put(
                    "client",
                    JSONObject()
                        .put("clientName", "WEB")
                        .put("clientVersion", "2.20241106.01.00")
                        .put("hl", "en")
                        .put("gl", "US")
                )
            )
            put("browseId", browseId)
        }

        val request = Request.Builder()
            .url("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false")
            .post(body.toString().toRequestBody(JSON_MEDIA_TYPE))
            .header("Content-Type", "application/json")
            .header("User-Agent", OkHttpDownloader.USER_AGENT)
            .header("Origin", "https://www.youtube.com")
            .header("Referer", "https://www.youtube.com/")
            .build()

        innertubeClient.newCall(request).execute().use { res ->
            val responseText = res.body?.string() ?: ""
            if (!res.isSuccessful || responseText.isEmpty()) {
                throw IOException("YouTube playlist returned HTTP ${res.code}")
            }
            return JSONObject(responseText)
        }
    }

    private fun parsePlaylistVideoRenderer(renderer: JSONObject): ExtractedTrack? {
        val videoId = renderer.optString("videoId").trim()
        if (videoId.isEmpty()) return null
        val title = readRunsText(renderer.optJSONObject("title"))
        if (title.isEmpty() || title == "[Deleted video]" || title == "[Private video]") {
            return null
        }
        val artist = readRunsText(renderer.optJSONObject("shortBylineText"))
            .removeSuffix(" - Topic")
            .trim()
            .ifEmpty { "Unknown Artist" }

        val lengthSec = renderer.optString("lengthSeconds").toIntOrNull() ?: 0
        var durationStr = readRunsText(renderer.optJSONObject("lengthText"))
        val durationSeconds = if (lengthSec > 0) lengthSec else parseDurationSeconds(durationStr)
        if (durationStr.isEmpty() && durationSeconds > 0) {
            durationStr = "${durationSeconds / 60}:${(durationSeconds % 60).toString().padStart(2, '0')}"
        }
        if (durationStr.isEmpty()) durationStr = "0:00"

        val thumbs = renderer.optJSONObject("thumbnail")?.optJSONArray("thumbnails")
        val (thumbUrl, _) = selectAndUpgradeThumbnail(thumbs, videoId)

        return ExtractedTrack(
            videoId = videoId,
            title = title,
            artist = artist,
            artists = listOf(artist),
            album = "",
            albumId = null,
            thumbnail = thumbUrl,
            duration = durationStr,
            durationSeconds = durationSeconds,
            videoType = "MUSIC_VIDEO_TYPE_ATV"
        )
    }

    private fun postInnertube(endpoint: String, extraPayload: JSONObject): JSONObject {
        val body = JSONObject().apply {
            put(
                "context",
                JSONObject().put(
                    "client",
                    JSONObject()
                        .put("clientName", WEB_REMIX_CLIENT_NAME)
                        .put("clientVersion", WEB_REMIX_CLIENT_VERSION)
                        .put("hl", "en")
                        .put("gl", "US")
                )
            )
            val keys = extraPayload.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                put(key, extraPayload.get(key))
            }
        }

        val request = Request.Builder()
            .url("$YTM_API_BASE/$endpoint?prettyPrint=false")
            .post(body.toString().toRequestBody(JSON_MEDIA_TYPE))
            .header("Content-Type", "application/json")
            .header("User-Agent", OkHttpDownloader.USER_AGENT)
            .header("Origin", YTM_ORIGIN)
            .header("Referer", "$YTM_ORIGIN/")
            .build()

        innertubeClient.newCall(request).execute().use { res ->
            val responseText = res.body?.string() ?: ""
            if (!res.isSuccessful) {
                throw IOException("YouTube Music API returned HTTP ${res.code}")
            }
            if (responseText.isEmpty()) {
                throw IOException("Empty response from YouTube Music API")
            }
            return JSONObject(responseText)
        }
    }

    private fun collectMusicResponsiveRenderers(node: Any?, out: MutableList<JSONObject>) {
        when (node) {
            is JSONObject -> {
                val item = node.optJSONObject("musicResponsiveListItemRenderer")
                if (item != null) {
                    out.add(item)
                    return
                }
                val keys = node.keys()
                while (keys.hasNext()) {
                    val key = keys.next()
                    collectMusicResponsiveRenderers(node.opt(key), out)
                }
            }
            is JSONArray -> {
                for (i in 0 until node.length()) {
                    collectMusicResponsiveRenderers(node.opt(i), out)
                }
            }
        }
    }

    private fun parseSearchItemRenderer(renderer: JSONObject): CandidateTrack? {
        val overlayWatch = renderer.optJSONObject("overlay")
            ?.optJSONObject("musicItemThumbnailOverlayRenderer")
            ?.optJSONObject("content")
            ?.optJSONObject("musicPlayButtonRenderer")
            ?.optJSONObject("playNavigationEndpoint")
            ?.optJSONObject("watchEndpoint")

        val flexColumns = renderer.optJSONArray("flexColumns") ?: return null
        val fixedColumns = renderer.optJSONArray("fixedColumns")

        val titleColRuns = flexColumns.optJSONObject(0)
            ?.optJSONObject("musicResponsiveListItemFlexColumnRenderer")
            ?.optJSONObject("text")
            ?.optJSONArray("runs")
        val firstTitleRun = titleColRuns?.optJSONObject(0)
        val titleWatch = firstTitleRun
            ?.optJSONObject("navigationEndpoint")
            ?.optJSONObject("watchEndpoint")

        val videoId = renderer.optJSONObject("playlistItemData")?.optString("videoId").orEmpty()
            .ifBlank { titleWatch?.optString("videoId").orEmpty() }
            .ifBlank { overlayWatch?.optString("videoId").orEmpty() }
            .trim()
        if (videoId.isEmpty()) return null

        val musicVideoType = extractMusicVideoType(overlayWatch)
            .ifEmpty { extractMusicVideoType(titleWatch) }

        val title = firstTitleRun?.optString("text").orEmpty().trim()
        if (title.isEmpty()) return null

        val artists = ArrayList<String>()
        var fallbackArtist = ""
        var album = ""
        var albumId: String? = null
        var durationStr = "0:00"
        var durationSeconds = 0
        var viewCount = 0L
        var releaseYear: Int? = null
        var hasOfficialArtistPage = false

        val parseColumnArray = { colArray: JSONArray?, startIndex: Int ->
            if (colArray != null) {
                for (c in startIndex until colArray.length()) {
                    val colObj = colArray.optJSONObject(c) ?: continue
                    val colRenderer = colObj.optJSONObject("musicResponsiveListItemFlexColumnRenderer")
                        ?: colObj.optJSONObject("musicResponsiveListItemFixedColumnRenderer")
                        ?: continue
                    val runs = colRenderer.optJSONObject("text")?.optJSONArray("runs") ?: continue

                    for (r in 0 until runs.length()) {
                        val run = runs.optJSONObject(r) ?: continue
                        val text = run.optString("text").trim()
                        if (text.isEmpty() || text == "•" || text == "," || text == "&") continue

                        val parsedViews = parseViewCount(text)
                        if (parsedViews > 0L) {
                            if (parsedViews > viewCount) viewCount = parsedViews
                            continue
                        }

                        if (YEAR_REGEX.matches(text)) {
                            val yr = text.toIntOrNull()
                            if (yr != null && yr in 1950..2035 && releaseYear == null) {
                                releaseYear = yr
                            }
                            continue
                        }

                        val browse = run.optJSONObject("navigationEndpoint")
                            ?.optJSONObject("browseEndpoint")
                        val pageType = browse
                            ?.optJSONObject("browseEndpointContextSupportedConfigs")
                            ?.optJSONObject("browseEndpointContextMusicConfig")
                            ?.optString("pageType")
                            .orEmpty()

                        when (pageType) {
                            "MUSIC_PAGE_TYPE_ARTIST" -> {
                                hasOfficialArtistPage = true
                                if (!artists.contains(text)) artists.add(text)
                            }
                            "MUSIC_PAGE_TYPE_USER_CHANNEL" -> {
                                if (text.contains("- topic", ignoreCase = true)) {
                                    hasOfficialArtistPage = true
                                }
                                if (!artists.contains(text)) artists.add(text)
                            }
                            "MUSIC_PAGE_TYPE_ALBUM" -> {
                                if (album.isEmpty()) {
                                    album = text
                                    albumId = browse?.optString("browseId")?.ifBlank { null }
                                }
                            }
                            else -> {
                                if (DURATION_REGEX.matches(text)) {
                                    durationStr = text
                                    durationSeconds = parseDurationSeconds(text)
                                } else if (
                                    fallbackArtist.isEmpty() &&
                                    c == 1 &&
                                    !isMetadataLabel(text)
                                ) {
                                    fallbackArtist = text
                                }
                            }
                        }
                    }
                }
            }
        }

        parseColumnArray(flexColumns, 1)
        parseColumnArray(fixedColumns, 0)

        if (artists.isEmpty() && fallbackArtist.isNotEmpty()) {
            artists.add(fallbackArtist)
        }
        if (artists.isEmpty()) {
            artists.add("Unknown Artist")
        }

        val thumbsArr = renderer.optJSONObject("thumbnail")
            ?.optJSONObject("musicThumbnailRenderer")
            ?.optJSONObject("thumbnail")
            ?.optJSONArray("thumbnails")
        val (thumbUrl, hasGoogleArt) = selectAndUpgradeThumbnail(thumbsArr, videoId)

        val joinedArtist = artists.joinToString(", ")
        val hasTopicTag = artists.any { it.contains("- topic", ignoreCase = true) } ||
            joinedArtist.contains("official", ignoreCase = true)
        val isOfficialChannel = hasOfficialArtistPage ||
            hasTopicTag ||
            ((musicVideoType.isEmpty() || musicVideoType == "MUSIC_VIDEO_TYPE_ATV") &&
                hasGoogleArt &&
                album.isNotEmpty())

        return CandidateTrack(
            track = ExtractedTrack(
                videoId = videoId,
                title = title,
                artist = joinedArtist,
                artists = artists,
                album = album,
                albumId = albumId,
                thumbnail = thumbUrl,
                duration = durationStr,
                durationSeconds = durationSeconds,
                videoType = musicVideoType.ifEmpty { "MUSIC_VIDEO_TYPE_ATV" },
                viewCount = viewCount,
                isOfficialChannel = isOfficialChannel,
                releaseYear = releaseYear
            ),
            musicVideoType = musicVideoType,
            hasGoogleArt = hasGoogleArt,
            viewCount = viewCount,
            isOfficialChannel = isOfficialChannel
        )
    }

    private fun parsePanelVideoRenderer(renderer: JSONObject): CandidateTrack? {
        val watchEndpoint = renderer.optJSONObject("navigationEndpoint")
            ?.optJSONObject("watchEndpoint")

        val videoId = renderer.optString("videoId").trim()
            .ifBlank { watchEndpoint?.optString("videoId").orEmpty().trim() }
        if (videoId.isEmpty()) return null

        val musicVideoType = extractMusicVideoType(watchEndpoint)

        val title = renderer.optJSONObject("title")
            ?.optJSONArray("runs")
            ?.optJSONObject(0)
            ?.optString("text")
            .orEmpty()
            .trim()
        if (title.isEmpty()) return null

        val artists = ArrayList<String>()
        var fallbackArtist = ""
        var album = ""
        var albumId: String? = null

        val longRuns = renderer.optJSONObject("longBylineText")?.optJSONArray("runs")
        val shortRuns = renderer.optJSONObject("shortBylineText")?.optJSONArray("runs")
        val bylineRuns = longRuns ?: shortRuns

        if (bylineRuns != null) {
            for (r in 0 until bylineRuns.length()) {
                val run = bylineRuns.optJSONObject(r) ?: continue
                val text = run.optString("text").trim()
                if (text.isEmpty() || text == "•" || text == "," || text == "&") continue

                val browse = run.optJSONObject("navigationEndpoint")
                    ?.optJSONObject("browseEndpoint")
                val pageType = browse
                    ?.optJSONObject("browseEndpointContextSupportedConfigs")
                    ?.optJSONObject("browseEndpointContextMusicConfig")
                    ?.optString("pageType")
                    .orEmpty()

                when (pageType) {
                    "MUSIC_PAGE_TYPE_ARTIST", "MUSIC_PAGE_TYPE_USER_CHANNEL" -> {
                        if (!artists.contains(text)) artists.add(text)
                    }
                    "MUSIC_PAGE_TYPE_ALBUM" -> {
                        if (album.isEmpty()) {
                            album = text
                            albumId = browse?.optString("browseId")?.ifBlank { null }
                        }
                    }
                    else -> {
                        if (
                            fallbackArtist.isEmpty() &&
                            !YEAR_REGEX.matches(text) &&
                            !DURATION_REGEX.matches(text) &&
                            !isMetadataLabel(text)
                        ) {
                            fallbackArtist = text
                        }
                    }
                }
            }
        }

        if (artists.isEmpty() && shortRuns != null && shortRuns !== longRuns) {
            for (r in 0 until shortRuns.length()) {
                val text = shortRuns.optJSONObject(r)?.optString("text").orEmpty().trim()
                if (text.isNotEmpty() && text != "•" && text != "," && !isMetadataLabel(text)) {
                    artists.add(text)
                    break
                }
            }
        }
        if (artists.isEmpty() && fallbackArtist.isNotEmpty()) {
            artists.add(fallbackArtist)
        }
        if (artists.isEmpty()) {
            artists.add("Unknown Artist")
        }

        val durationStr = renderer.optJSONObject("lengthText")
            ?.optJSONArray("runs")
            ?.optJSONObject(0)
            ?.optString("text")
            .orEmpty()
            .trim()
            .ifEmpty { "0:00" }
        val durationSeconds = parseDurationSeconds(durationStr)

        val thumbsArr = renderer.optJSONObject("thumbnail")?.optJSONArray("thumbnails")
        val (thumbUrl, hasGoogleArt) = selectAndUpgradeThumbnail(thumbsArr, videoId)

        return CandidateTrack(
            track = ExtractedTrack(
                videoId = videoId,
                title = title,
                artist = artists.joinToString(", "),
                artists = artists,
                album = album,
                albumId = albumId,
                thumbnail = thumbUrl,
                duration = durationStr,
                durationSeconds = durationSeconds,
                videoType = musicVideoType.ifEmpty { "MUSIC_VIDEO_TYPE_ATV" }
            ),
            musicVideoType = musicVideoType,
            hasGoogleArt = hasGoogleArt
        )
    }

    private fun extractMusicVideoType(watchEndpoint: JSONObject?): String {
        return watchEndpoint
            ?.optJSONObject("watchEndpointMusicSupportedConfigs")
            ?.optJSONObject("watchEndpointMusicConfig")
            ?.optString("musicVideoType")
            .orEmpty()
            .trim()
    }

    private fun isMetadataLabel(text: String): Boolean {
        val lower = text.lowercase(Locale.ROOT)
        return lower == "song" ||
            lower == "video" ||
            lower == "ep" ||
            lower == "single" ||
            lower == "album" ||
            lower.endsWith(" plays") ||
            lower.endsWith(" views") ||
            lower.endsWith(" listeners")
    }

    private fun parseViewCount(rawText: String): Long {
        val cleaned = rawText.trim()
        if (cleaned.isEmpty()) return 0L
        val lower = cleaned.lowercase(Locale.ROOT)
        val looksLikePlays = lower.contains("play") ||
            lower.contains("view") ||
            lower.contains("listener") ||
            Regex("^[0-9]+(?:\\.[0-9]+)?\\s*[kmbt]$", RegexOption.IGNORE_CASE).matches(cleaned)
        if (!looksLikePlays) return 0L

        val match = VIEW_COUNT_REGEX.matchEntire(cleaned) ?: return 0L
        val numStr = match.groupValues[1]
        val suffix = match.groupValues[2].uppercase(Locale.ROOT)
        val normalizedNum = if (suffix.isNotEmpty()) {
            numStr.replace(",", ".")
        } else {
            numStr.replace(",", "").replace(".", "")
        }
        val baseVal = normalizedNum.toDoubleOrNull() ?: return 0L
        val mult = when (suffix) {
            "K" -> 1_000.0
            "M" -> 1_000_000.0
            "B" -> 1_000_000_000.0
            "T" -> 1_000_000_000_000.0
            else -> 1.0
        }
        return (baseVal * mult).toLong().coerceAtLeast(0L)
    }

    private fun isOrderedSubsequence(needle: String, haystack: String): Boolean {
        val q = needle.replace(" ", "")
        if (q.isEmpty() || haystack.isEmpty()) return false
        var qi = 0
        for (ch in haystack) {
            if (ch == q[qi]) {
                qi += 1
                if (qi == q.length) return true
            }
        }
        return false
    }

    private fun fuzzyMatchScore(track: ExtractedTrack, query: String): Double {
        val q = query.trim().lowercase(Locale.ROOT)
        if (q.isEmpty()) return 0.0
        val title = track.title.lowercase(Locale.ROOT).trim()
        val artist = track.artist.lowercase(Locale.ROOT).trim()
        val normTitle = normalizeBaseTitle(track.title)

        var score = 0.0
        // Prefix match (+35)
        if (title.startsWith(q) || normTitle.startsWith(q) || artist.startsWith(q)) {
            score += 35.0
        }

        // Word-boundary match (+20)
        val qWords = q.split(WHITESPACE_REGEX).filter { it.isNotEmpty() }
        val targetWords = "$title $artist".split(NON_ALNUM_REGEX).filter { it.isNotEmpty() }
        val wordBoundaryHit = if (qWords.size <= 1) {
            targetWords.any { it.startsWith(q) }
        } else {
            qWords.all { qw -> targetWords.any { tw -> tw.startsWith(qw) } }
        }
        if (wordBoundaryHit) {
            score += 20.0
        }

        // Ordered character subsequence match (+12, e.g. "bin" -> "blinding")
        if (isOrderedSubsequence(q, title) || isOrderedSubsequence(q, artist)) {
            score += 12.0
        }

        return score
    }

    private fun scoreCandidate(
        candidate: CandidateTrack,
        rawQuery: String,
        expandedQuery: String?
    ): Double {
        val popularityScore = log10(maxOf(candidate.viewCount, 1L).toDouble()) * 14.0
        val officialBoost = if (candidate.isOfficialChannel) 25.0 else 0.0

        val matchScore = if (rawQuery.isBlank()) {
            0.0
        } else {
            val directMatch = fuzzyMatchScore(candidate.track, rawQuery)
            val expandedMatch = if (!expandedQuery.isNullOrBlank()) {
                fuzzyMatchScore(candidate.track, expandedQuery) * 0.92
            } else {
                0.0
            }
            maxOf(directMatch, expandedMatch)
        }

        return popularityScore + officialBoost + matchScore + candidate.priorityScore.toDouble()
    }

    private fun filterRankAndDeduplicate(
        candidates: List<CandidateTrack>,
        query: String,
        limit: Int,
        expandedQuery: String? = null
    ): List<ExtractedTrack> {
        val effectiveFilterQuery = if (!expandedQuery.isNullOrBlank()) {
            "$query $expandedQuery"
        } else {
            query
        }
        val allowShort = containsAnyKeyword(effectiveFilterQuery, SHORT_ALLOW_KEYWORDS)
        val allowLong = containsAnyKeyword(effectiveFilterQuery, LONG_ALLOW_KEYWORDS)

        val filtered = ArrayList<CandidateTrack>()
        for (candidate in candidates) {
            val t = candidate.track
            if (t.videoId.isBlank()) continue

            if (candidate.musicVideoType.isNotEmpty() && candidate.musicVideoType !in ALLOWED_MUSIC_VIDEO_TYPES) {
                continue
            }

            if (t.durationSeconds < MIN_STUDIO_DURATION_SEC && !allowShort) {
                continue
            }
            if (t.durationSeconds > MAX_STUDIO_DURATION_SEC && !allowLong) {
                continue
            }

            if (hasUnrequestedNoise(t.title, effectiveFilterQuery)) continue
            if (hasUnrequestedNoise(t.album, effectiveFilterQuery)) continue

            filtered.add(candidate)
        }

        val ranked = filtered.sortedByDescending {
            scoreCandidate(it, query, expandedQuery)
        }

        val deduped = ArrayList<ExtractedTrack>()
        val seenVideoIds = HashSet<String>()
        val seenKeys = HashSet<Pair<String, String>>()

        for (candidate in ranked) {
            val track = candidate.track
            val primaryArtist = track.artists.firstOrNull()?.lowercase(Locale.ROOT)?.trim()
                ?: track.artist.lowercase(Locale.ROOT).trim()
            val dedupeKey = normalizeBaseTitle(track.title) to primaryArtist

            if (track.videoId in seenVideoIds || dedupeKey in seenKeys) {
                continue
            }
            seenVideoIds.add(track.videoId)
            seenKeys.add(dedupeKey)
            deduped.add(track)

            if (deduped.size >= limit) break
        }

        return deduped
    }

    private fun containsAnyKeyword(query: String, keywords: List<String>): Boolean {
        if (query.isBlank()) return false
        val lowered = query.lowercase(Locale.ROOT)
        return keywords.any { kw ->
            Regex("\\b${Pattern.quote(kw)}\\b").containsMatchIn(lowered)
        }
    }

    private fun hasUnrequestedNoise(text: String, query: String): Boolean {
        if (text.isEmpty()) return false
        val loweredText = text.lowercase(Locale.ROOT)
        val loweredQuery = query.lowercase(Locale.ROOT)

        for (kw in NOISE_KEYWORDS) {
            val boundaryRegex = Regex("\\b${Pattern.quote(kw)}\\b")
            if (boundaryRegex.containsMatchIn(loweredQuery)) {
                continue
            }
            if (boundaryRegex.containsMatchIn(loweredText)) {
                return true
            }
        }
        return false
    }

    private fun normalizeBaseTitle(title: String): String {
        val noBrackets = BRACKET_REGEX.replace(title, "")
        val noSuffix = TRAILING_SUFFIX_REGEX.replace(noBrackets, "")
        val lower = noSuffix.lowercase(Locale.ROOT)
        val alnum = NON_ALNUM_REGEX.replace(lower, " ")
        return WHITESPACE_REGEX.replace(alnum, " ").trim()
    }

    private fun parseDurationSeconds(duration: String): Int {
        val parts = duration.trim().split(":").mapNotNull { it.toIntOrNull() }
        return when (parts.size) {
            2 -> parts[0] * 60 + parts[1]
            3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
            else -> 0
        }
    }

    private fun selectAndUpgradeThumbnail(
        thumbnails: JSONArray?,
        videoId: String
    ): Pair<String, Boolean> {
        var bestUrl = ""
        var bestPixels = -1

        if (thumbnails != null) {
            for (i in 0 until thumbnails.length()) {
                val obj = thumbnails.optJSONObject(i) ?: continue
                val url = obj.optString("url").trim()
                if (url.isEmpty()) continue
                val pixels = obj.optInt("width", 0) * obj.optInt("height", 0)
                if (pixels >= bestPixels) {
                    bestPixels = pixels
                    bestUrl = url
                }
            }
        }

        if (bestUrl.isNotEmpty()) {
            val isGoogleArt = bestUrl.contains("googleusercontent.com") || bestUrl.contains("ggpht.com")
            if (isGoogleArt) {
                val upgraded = if (GOOGLE_THUMB_SIZE_REGEX.containsMatchIn(bestUrl)) {
                    GOOGLE_THUMB_SIZE_REGEX.replace(bestUrl, "=w544-h544-l90-rj")
                } else {
                    "$bestUrl=w544-h544-l90-rj"
                }
                return upgraded to true
            }
            return bestUrl to false
        }

        return "https://i.ytimg.com/vi/$videoId/hqdefault.jpg" to false
    }

    private fun selectBestAudioStream(streams: List<AudioStream>): AudioStream? {
        val httpStreams = streams.filter { stream ->
            stream.isUrl && stream.content.startsWith("http")
        }
        if (httpStreams.isEmpty()) return null

        return httpStreams.maxWithOrNull(
            compareBy<AudioStream>(
                { if (it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP) 1 else 0 },
                {
                    when (it.format) {
                        MediaFormat.WEBMA_OPUS, MediaFormat.OPUS -> 3
                        MediaFormat.M4A -> 2
                        MediaFormat.WEBMA -> 1
                        else -> 0
                    }
                },
                { maxOf(it.averageBitrate, it.bitrate) }
            )
        )
    }
}
