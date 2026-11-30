package com.xone.music

import android.app.PendingIntent
import android.content.ContentUris
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheKeyFactory
import androidx.media3.datasource.cache.CacheWriter
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.audio.AudioSink
import androidx.media3.exoplayer.audio.DefaultAudioSink
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import java.io.File
import java.io.IOException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

@OptIn(UnstableApi::class)
class XonePlaybackService : MediaSessionService() {

    private val mainHandler = Handler(Looper.getMainLooper())
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val effectsProcessor = XoneAudioEffectsProcessor()

    @Volatile
    private var isFetchingNativeRadio = false

    @Volatile
    private var eightDEnabled = false

    @Volatile
    private var srEnabled = false

    private var player: ExoPlayer? = null
    private var mediaSession: MediaSession? = null
    private var lastRetriedVideoId: String? = null
    private var lastPrefetchedForKey: String? = null

    private class OfflineBypassDataSource(
        private val context: Context,
        private val localFactory: DataSource.Factory,
        private val cachedNetworkFactory: DataSource.Factory
    ) : DataSource {
        private var activeDelegate: DataSource? = null
        private val transferListeners = ArrayList<TransferListener>()

        override fun addTransferListener(transferListener: TransferListener) {
            transferListeners.add(transferListener)
            activeDelegate?.addTransferListener(transferListener)
        }

        override fun open(dataSpec: DataSpec): Long {
            val uri = dataSpec.uri
            val offlineUri = if (uri.scheme == XONE_SCHEME) {
                findOfflineTrackUri(context, sanitizeVideoId(uri.lastPathSegment))
            } else {
                null
            }

            val delegate = if (offlineUri != null) {
                localFactory.createDataSource()
            } else {
                cachedNetworkFactory.createDataSource()
            }
            for (listener in transferListeners) {
                delegate.addTransferListener(listener)
            }
            activeDelegate = delegate

            val effectiveSpec = if (offlineUri != null) {
                dataSpec.buildUpon().setUri(offlineUri).build()
            } else {
                dataSpec
            }
            return delegate.open(effectiveSpec)
        }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            return activeDelegate?.read(buffer, offset, length) ?: C.RESULT_END_OF_INPUT
        }

        override fun getUri(): Uri? = activeDelegate?.uri

        override fun getResponseHeaders(): Map<String, List<String>> {
            return activeDelegate?.responseHeaders ?: emptyMap()
        }

        override fun close() {
            try {
                activeDelegate?.close()
            } finally {
                activeDelegate = null
            }
        }
    }

    fun setEightDEnabled(enabled: Boolean) {
        val effective = if (XoneBleJamManager.isJamActive()) false else enabled
        eightDEnabled = effective
        effectsProcessor.eightDEnabled = effective
    }

    fun setSlowedReverbEnabled(enabled: Boolean) {
        val effective = if (XoneBleJamManager.isJamActive()) false else enabled
        srEnabled = effective
        effectsProcessor.srEnabled = effective
        val targetParams = if (effective) {
            PlaybackParameters(0.87f, 0.88f)
        } else {
            PlaybackParameters(1.0f, 1.0f)
        }
        applyPlaybackParameters(targetParams)
    }

    fun resetAudioEffects() {
        eightDEnabled = false
        srEnabled = false
        effectsProcessor.eightDEnabled = false
        effectsProcessor.srEnabled = false
        effectsProcessor.clearState()
        applyPlaybackParameters(PlaybackParameters(1.0f, 1.0f))
    }

    private fun applyPlaybackParameters(params: PlaybackParameters) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            player?.playbackParameters = params
        } else {
            mainHandler.post {
                player?.playbackParameters = params
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        OkHttpDownloader.ensureInitialized()

        val httpDataSourceFactory = buildHttpDataSourceFactory()
        val localDataSourceFactory = DefaultDataSource.Factory(this, httpDataSourceFactory)

        val resolvingNetworkFactory = ResolvingDataSource.Factory(httpDataSourceFactory) { dataSpec ->
            val uri = dataSpec.uri
            if (uri.scheme == XONE_SCHEME) {
                val rawVideoId = uri.lastPathSegment
                    ?: throw IOException("Missing track videoId in URI: $uri")
                val videoId = sanitizeVideoId(rawVideoId)
                val resolved = XoneExtractor.resolveAudioStream(videoId)
                dataSpec.buildUpon()
                    .setUri(Uri.parse(resolved.streamUrl))
                    .setKey(cacheKeyForTrack(videoId))
                    .build()
            } else {
                dataSpec
            }
        }

        val cacheDataSourceFactory = buildCacheDataSourceFactory(this, resolvingNetworkFactory)
        val routingDataSourceFactory = DataSource.Factory {
            OfflineBypassDataSource(this, localDataSourceFactory, cacheDataSourceFactory)
        }

        val audioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

        // Fast-start LoadControl: begin playback in <= 350ms while buffering 15s..45s cleanly
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 45_000, 350, 750)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()

        val renderersFactory = object : DefaultRenderersFactory(this) {
            override fun buildAudioSink(
                context: Context,
                enableFloatOutput: Boolean,
                enableAudioTrackPlaybackParams: Boolean
            ): AudioSink {
                return DefaultAudioSink.Builder(context)
                    .setEnableFloatOutput(false)
                    .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                    .setAudioProcessors(arrayOf(effectsProcessor))
                    .build()
            }
        }

        val exoPlayer = ExoPlayer.Builder(this)
            .setRenderersFactory(renderersFactory)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(DefaultMediaSourceFactory(routingDataSourceFactory))
            .setAudioAttributes(audioAttributes, true)
            .setHandleAudioBecomingNoisy(true)
            .setWakeMode(C.WAKE_MODE_NETWORK)
            .build()

        exoPlayer.addListener(object : Player.Listener {
            override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                if (mediaItem?.mediaId != lastRetriedVideoId) {
                    lastRetriedVideoId = null
                }
                lastPrefetchedForKey = null
                cancelStalePrefetches()
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (playbackState == Player.STATE_READY) {
                    lastRetriedVideoId = null
                    if (exoPlayer.playWhenReady) {
                        scheduleQueueLookaheadPrefetch(exoPlayer)
                    }
                }
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isPlaying && exoPlayer.playbackState == Player.STATE_READY) {
                    scheduleQueueLookaheadPrefetch(exoPlayer)
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                val item = exoPlayer.currentMediaItem ?: return
                val videoId = item.mediaId
                if (videoId.isNotBlank() && lastRetriedVideoId != videoId) {
                    lastRetriedVideoId = videoId
                    val resumeMs = exoPlayer.currentPosition.coerceAtLeast(0L)
                    XoneExtractor.invalidateStream(videoId)
                    exoPlayer.seekTo(exoPlayer.currentMediaItemIndex, resumeMs)
                    exoPlayer.prepare()
                    exoPlayer.playWhenReady = true
                }
            }
        })

        val launchIntent = packageManager.getLaunchIntentForPackage(packageName)
            ?: Intent(this, MainActivity::class.java)
        val pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT or
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) PendingIntent.FLAG_IMMUTABLE else 0
        val sessionActivityPendingIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            pendingFlags
        )

        val sessionPlayer = object : ForwardingPlayer(exoPlayer) {
            override fun getAvailableCommands(): Player.Commands {
                return super.getAvailableCommands().buildUpon()
                    .addAll(
                        Player.COMMAND_SEEK_TO_NEXT,
                        Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                        Player.COMMAND_SEEK_TO_PREVIOUS,
                        Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM
                    )
                    .build()
            }

            override fun isCommandAvailable(command: Int): Boolean {
                return when (command) {
                    Player.COMMAND_SEEK_TO_NEXT,
                    Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                    Player.COMMAND_SEEK_TO_PREVIOUS,
                    Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM -> true
                    else -> super.isCommandAvailable(command)
                }
            }

            override fun hasNextMediaItem(): Boolean {
                return mediaItemCount > 0 || super.hasNextMediaItem()
            }

            override fun hasPreviousMediaItem(): Boolean {
                return mediaItemCount > 0 || super.hasPreviousMediaItem()
            }

            override fun seekToNext() {
                handleQueueSkipNext(exoPlayer)
            }

            override fun seekToNextMediaItem() {
                handleQueueSkipNext(exoPlayer)
            }

            override fun seekToPrevious() {
                handleQueueSkipPrevious(exoPlayer)
            }

            override fun seekToPreviousMediaItem() {
                handleQueueSkipPrevious(exoPlayer)
            }
        }

        val sessionCallback = object : MediaSession.Callback {
            override fun onConnect(
                session: MediaSession,
                controller: MediaSession.ControllerInfo
            ): MediaSession.ConnectionResult {
                val baseResult = super.onConnect(session, controller)
                val playerCommands = baseResult.availablePlayerCommands.buildUpon()
                    .addAll(
                        Player.COMMAND_SEEK_TO_NEXT,
                        Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                        Player.COMMAND_SEEK_TO_PREVIOUS,
                        Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM
                    )
                    .build()
                return MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                    .setAvailableSessionCommands(baseResult.availableSessionCommands)
                    .setAvailablePlayerCommands(playerCommands)
                    .build()
            }
        }

        val session = MediaSession.Builder(this, sessionPlayer)
            .setSessionActivity(sessionActivityPendingIntent)
            .setCallback(sessionCallback)
            .build()

        player = exoPlayer
        mediaSession = session
    }

    private fun handleQueueSkipNext(exoPlayer: ExoPlayer) {
        val count = exoPlayer.mediaItemCount
        if (count == 0) return

        if (XoneBleJamManager.isJamActive()) {
            val nextIdx = (exoPlayer.currentMediaItemIndex.coerceAtLeast(0) + 1) % count
            XoneBleJamManager.getInstance(this).playJamTrackAtIndex(nextIdx)
            return
        }

        val curIdx = exoPlayer.currentMediaItemIndex
        val nextIdx = curIdx + 1
        if (nextIdx in 0 until count) {
            exoPlayer.seekTo(nextIdx, 0L)
            exoPlayer.prepare()
            exoPlayer.play()
            return
        }

        if (exoPlayer.repeatMode == Player.REPEAT_MODE_ALL && count > 1) {
            exoPlayer.seekTo(0, 0L)
            exoPlayer.prepare()
            exoPlayer.play()
            return
        }

        val currentVideoId = exoPlayer.currentMediaItem?.mediaId.orEmpty()
        if (currentVideoId.isBlank() || isFetchingNativeRadio) {
            if (count > 1) {
                exoPlayer.seekTo(0, 0L)
                exoPlayer.prepare()
                exoPlayer.play()
            }
            return
        }

        isFetchingNativeRadio = true
        val existingIds = (0 until count)
            .map { idx -> exoPlayer.getMediaItemAt(idx).mediaId }
            .toHashSet()

        serviceScope.launch {
            try {
                val tracks = XoneExtractor.getRadioQueue(currentVideoId, 15)
                val freshItems = tracks
                    .filter { t -> t.videoId.isNotBlank() && !existingIds.contains(t.videoId) }
                    .map { it.toMediaItem() }

                mainHandler.post {
                    isFetchingNativeRadio = false
                    val currentPlayer = player ?: return@post
                    if (freshItems.isNotEmpty()) {
                        val targetIdx = currentPlayer.mediaItemCount
                        currentPlayer.addMediaItems(freshItems)
                        currentPlayer.seekTo(targetIdx, 0L)
                        currentPlayer.prepare()
                        currentPlayer.play()
                    } else if (currentPlayer.mediaItemCount > 1) {
                        currentPlayer.seekTo(0, 0L)
                        currentPlayer.prepare()
                        currentPlayer.play()
                    }
                }
            } catch (_: Exception) {
                mainHandler.post {
                    isFetchingNativeRadio = false
                    val currentPlayer = player ?: return@post
                    if (currentPlayer.mediaItemCount > 1) {
                        currentPlayer.seekTo(0, 0L)
                        currentPlayer.prepare()
                        currentPlayer.play()
                    }
                }
            }
        }
    }

    private fun handleQueueSkipPrevious(exoPlayer: ExoPlayer) {
        val count = exoPlayer.mediaItemCount
        if (count == 0) return

        if (exoPlayer.currentPosition > 3_000L) {
            exoPlayer.seekTo(0L)
            exoPlayer.play()
            return
        }

        if (XoneBleJamManager.isJamActive()) {
            val prevIdx = (exoPlayer.currentMediaItemIndex.coerceAtLeast(0) - 1 + count) % count
            XoneBleJamManager.getInstance(this).playJamTrackAtIndex(prevIdx)
            return
        }

        val prevIdx = exoPlayer.currentMediaItemIndex - 1
        if (prevIdx >= 0) {
            exoPlayer.seekTo(prevIdx, 0L)
            exoPlayer.prepare()
            exoPlayer.play()
        } else if (count > 1) {
            exoPlayer.seekTo(count - 1, 0L)
            exoPlayer.prepare()
            exoPlayer.play()
        } else {
            exoPlayer.seekTo(0L)
            exoPlayer.play()
        }
    }

    private fun scheduleQueueLookaheadPrefetch(exoPlayer: ExoPlayer) {
        val count = exoPlayer.mediaItemCount
        if (count <= 1) return
        val curIdx = exoPlayer.currentMediaItemIndex
        if (curIdx !in 0 until count) return

        val curId = exoPlayer.getMediaItemAt(curIdx).mediaId
        val key = "$curId:$curIdx:$count:${exoPlayer.repeatMode}"
        if (lastPrefetchedForKey == key) return
        lastPrefetchedForKey = key

        val targets = ArrayList<String>(3)
        val next1 = if (curIdx + 1 < count) {
            curIdx + 1
        } else if (exoPlayer.repeatMode == Player.REPEAT_MODE_ALL && count > 1) {
            0
        } else {
            -1
        }
        if (next1 in 0 until count) {
            targets.add(exoPlayer.getMediaItemAt(next1).mediaId)
        }
        val next2 = if (curIdx + 2 < count) {
            curIdx + 2
        } else if (exoPlayer.repeatMode == Player.REPEAT_MODE_ALL && count > 2) {
            (curIdx + 2) % count
        } else {
            -1
        }
        if (next2 in 0 until count) {
            targets.add(exoPlayer.getMediaItemAt(next2).mediaId)
        }
        val prev1 = if (curIdx - 1 >= 0) {
            curIdx - 1
        } else if (exoPlayer.repeatMode == Player.REPEAT_MODE_ALL && count > 1) {
            count - 1
        } else {
            -1
        }
        if (prev1 in 0 until count) {
            targets.add(exoPlayer.getMediaItemAt(prev1).mediaId)
        }

        val orderedIds = targets
            .map { sanitizeVideoId(it) }
            .filter { it.isNotEmpty() && it != sanitizeVideoId(curId) }
            .distinct()
        if (orderedIds.isEmpty()) return

        cancelStalePrefetches()
        val epoch = prefetchEpoch.get()
        val appCtx = applicationContext
        val job = prefetchScope.launch {
            for (vid in orderedIds) {
                if (prefetchEpoch.get() != epoch) break
                try {
                    prefetchTrackHeadSuspend(
                        context = appCtx,
                        trackId = vid,
                        streamUrl = null,
                        cacheKey = cacheKeyForTrack(vid),
                        lengthBytes = DEFAULT_PREFETCH_BYTES
                    )
                } catch (ce: CancellationException) {
                    throw ce
                } catch (_: Exception) {
                    // Best-effort lookahead: skip failed neighbor without disrupting playback
                }
            }
        }
        activePrefetchJob.set(job)
    }

    private fun XoneExtractor.ExtractedTrack.toMediaItem(): MediaItem {
        val extras = Bundle().apply {
            putString("video_id", videoId)
            putString("thumbnail", thumbnail)
            putInt("duration_seconds", durationSeconds)
        }
        val metadataBuilder = MediaMetadata.Builder()
            .setTitle(title.ifBlank { "Untitled Track" })
            .setArtist(artist.ifBlank { "Unknown Artist" })
            .setAlbumTitle(album.ifBlank { "Xone" })
            .setExtras(extras)
        if (thumbnail.isNotBlank()) {
            metadataBuilder.setArtworkUri(Uri.parse(thumbnail))
        }
        return MediaItem.Builder()
            .setMediaId(videoId)
            .setCustomCacheKey(cacheKeyForTrack(videoId))
            .setUri(Uri.parse("$XONE_SCHEME://track/$videoId"))
            .setMediaMetadata(metadataBuilder.build())
            .build()
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? {
        return mediaSession
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        val currentPlayer = player
        if (currentPlayer == null || !currentPlayer.playWhenReady || currentPlayer.mediaItemCount == 0) {
            stopSelf()
        }
    }

    override fun onDestroy() {
        if (instance === this) {
            instance = null
        }
        serviceScope.cancel()
        effectsProcessor.eightDEnabled = false
        effectsProcessor.srEnabled = false
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        player = null
        super.onDestroy()
    }

    companion object {
        @Volatile
        var instance: XonePlaybackService? = null
            private set

        const val XONE_SCHEME = "xone"
        const val OFFLINE_PUBLIC_SUBDIR = "Xone"
        const val LEGACY_OFFLINE_DIR = "offline_tracks"
        const val WAVE_AUDIO_CACHE_DIR = "wave_audio"
        const val STREAM_CACHE_DIR = "media3_stream_cache"
        const val STREAM_CACHE_MAX_BYTES = 150L * 1024L * 1024L
        const val DEFAULT_PREFETCH_BYTES = 384L * 1024L // 393,216 bytes (indices 0..393,215)
        private val VIDEO_ID_SANITIZE_REGEX = Regex("[^a-zA-Z0-9_-]")

        @Volatile
        private var streamCacheInstance: SimpleCache? = null
        private val prefetchScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
        private val activePrefetchJob = AtomicReference<Job?>(null)
        private val activeCacheWriters = CopyOnWriteArrayList<CacheWriter>()
        private val prefetchEpoch = AtomicLong(0L)

        data class PrefetchResult(
            val trackId: String,
            val cacheKey: String,
            val alreadyCached: Boolean,
            val prefetched: Boolean,
            val streamUrl: String?,
            val expiresAtMs: Long?
        )

        fun sanitizeVideoId(raw: String?): String {
            return raw?.trim()?.replace(VIDEO_ID_SANITIZE_REGEX, "").orEmpty()
        }

        fun cacheKeyForTrack(rawVideoId: String?): String {
            val cleanId = sanitizeVideoId(rawVideoId)
            return "xone_track_$cleanId"
        }

        @Synchronized
        fun getOrCreateStreamCache(context: Context): SimpleCache {
            streamCacheInstance?.let { return it }
            val appCtx = context.applicationContext
            val cacheDir = File(appCtx.cacheDir, STREAM_CACHE_DIR)
            if (!cacheDir.exists()) {
                cacheDir.mkdirs()
            }
            val evictor = LeastRecentlyUsedCacheEvictor(STREAM_CACHE_MAX_BYTES)
            val databaseProvider = StandaloneDatabaseProvider(appCtx)
            return SimpleCache(cacheDir, evictor, databaseProvider).also {
                streamCacheInstance = it
            }
        }

        fun buildHttpDataSourceFactory(): DefaultHttpDataSource.Factory {
            OkHttpDownloader.ensureInitialized()
            return DefaultHttpDataSource.Factory()
                .setUserAgent(OkHttpDownloader.USER_AGENT)
                .setConnectTimeoutMs(15_000)
                .setReadTimeoutMs(15_000)
                .setAllowCrossProtocolRedirects(true)
        }

        fun buildCacheDataSourceFactory(
            context: Context,
            upstreamFactory: DataSource.Factory
        ): CacheDataSource.Factory {
            val cache = getOrCreateStreamCache(context)
            return CacheDataSource.Factory()
                .setCache(cache)
                .setUpstreamDataSourceFactory(upstreamFactory)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
                .setCacheKeyFactory(
                    CacheKeyFactory { dataSpec ->
                        val explicit = dataSpec.key
                        if (!explicit.isNullOrBlank()) {
                            explicit
                        } else if (dataSpec.uri.scheme == XONE_SCHEME) {
                            cacheKeyForTrack(dataSpec.uri.lastPathSegment)
                        } else {
                            dataSpec.uri.toString()
                        }
                    }
                )
        }

        fun cancelStalePrefetches() {
            prefetchEpoch.incrementAndGet()
            activePrefetchJob.getAndSet(null)?.cancel()
            for (writer in activeCacheWriters) {
                runCatching { writer.cancel() }
            }
            activeCacheWriters.clear()
        }

        suspend fun prefetchTrackHeadSuspend(
            context: Context,
            trackId: String,
            streamUrl: String? = null,
            cacheKey: String? = null,
            lengthBytes: Long = DEFAULT_PREFETCH_BYTES
        ): PrefetchResult {
            val cleanId = sanitizeVideoId(trackId)
            if (cleanId.isEmpty()) {
                throw IOException("Invalid empty trackId")
            }
            val effectiveKey = cacheKey?.trim()?.ifEmpty { null } ?: cacheKeyForTrack(cleanId)
            val safeLen = lengthBytes.coerceIn(64L * 1024L, 4L * 1024L * 1024L)

            if (findOfflineTrackUri(context, cleanId) != null) {
                return PrefetchResult(
                    trackId = cleanId,
                    cacheKey = effectiveKey,
                    alreadyCached = true,
                    prefetched = false,
                    streamUrl = streamUrl,
                    expiresAtMs = null
                )
            }

            val cache = getOrCreateStreamCache(context)
            val contentLength = ContentMetadata.getContentLength(cache.getContentMetadata(effectiveKey))
            val targetCachedCheckLen = if (contentLength > 0L) minOf(contentLength, safeLen) else safeLen
            val cachedBytes = cache.getCachedBytes(effectiveKey, 0L, targetCachedCheckLen)
            if (cachedBytes >= targetCachedCheckLen && targetCachedCheckLen > 0L) {
                return PrefetchResult(
                    trackId = cleanId,
                    cacheKey = effectiveKey,
                    alreadyCached = true,
                    prefetched = false,
                    streamUrl = streamUrl,
                    expiresAtMs = null
                )
            }

            currentCoroutineContext().ensureActive()

            var resolvedUrl = streamUrl?.trim()?.ifEmpty { null }
            var expiresAtMs: Long? = null
            if (resolvedUrl == null) {
                val resolved = XoneExtractor.resolveAudioStream(cleanId)
                resolvedUrl = resolved.streamUrl
                expiresAtMs = resolved.expiresAtMs
            }

            currentCoroutineContext().ensureActive()

            val dataSourceFactory = buildCacheDataSourceFactory(context, buildHttpDataSourceFactory())
            val cacheDataSource = dataSourceFactory.createDataSourceForDownloading()
            val dataSpec = DataSpec.Builder()
                .setUri(Uri.parse(resolvedUrl))
                .setKey(effectiveKey)
                .setPosition(0L)
                .setLength(safeLen)
                .build()

            val writer = CacheWriter(cacheDataSource, dataSpec, ByteArray(32 * 1024), null)
            activeCacheWriters.add(writer)
            try {
                writer.cache()
            } catch (e: IOException) {
                val nowCached = cache.getCachedBytes(effectiveKey, 0L, targetCachedCheckLen)
                if (nowCached <= cachedBytes) {
                    throw e
                }
            } finally {
                activeCacheWriters.remove(writer)
            }

            return PrefetchResult(
                trackId = cleanId,
                cacheKey = effectiveKey,
                alreadyCached = false,
                prefetched = true,
                streamUrl = resolvedUrl,
                expiresAtMs = expiresAtMs
            )
        }

        fun prefetchTrackHead(
            context: Context,
            trackId: String,
            streamUrl: String? = null,
            cacheKey: String? = null,
            lengthBytes: Long = DEFAULT_PREFETCH_BYTES,
            cancelPrevious: Boolean = false
        ): Job {
            if (cancelPrevious) {
                cancelStalePrefetches()
            }
            val appCtx = context.applicationContext
            val job = prefetchScope.launch {
                try {
                    prefetchTrackHeadSuspend(
                        context = appCtx,
                        trackId = trackId,
                        streamUrl = streamUrl,
                        cacheKey = cacheKey,
                        lengthBytes = lengthBytes
                    )
                } catch (ce: CancellationException) {
                    throw ce
                } catch (_: Exception) {
                    // Non-fatal background prefetch
                }
            }
            if (cancelPrevious) {
                activePrefetchJob.set(job)
            }
            return job
        }

        fun getPublicMusicXoneDir(): File {
            @Suppress("DEPRECATION")
            val musicDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MUSIC)
            return File(musicDir, OFFLINE_PUBLIC_SUBDIR)
        }

        fun findLegacyOfflineFile(context: Context, rawVideoId: String): File? {
            val videoId = sanitizeVideoId(rawVideoId)
            if (videoId.isEmpty()) return null
            val legacyFile = File(File(context.filesDir, LEGACY_OFFLINE_DIR), "$videoId.audio")
            return if (legacyFile.exists() && legacyFile.length() > 0L) legacyFile else null
        }

        fun findPublicOfflineTrackUri(context: Context, rawVideoId: String): Uri? {
            val videoId = sanitizeVideoId(rawVideoId)
            if (videoId.isEmpty()) return null

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val projection = arrayOf(
                    MediaStore.Audio.Media._ID,
                    MediaStore.Audio.Media.DISPLAY_NAME,
                    MediaStore.Audio.Media.SIZE,
                    MediaStore.Audio.Media.RELATIVE_PATH
                )
                val selection =
                    "${MediaStore.Audio.Media.RELATIVE_PATH} LIKE ? AND " +
                        "(${MediaStore.Audio.Media.DISPLAY_NAME} LIKE ? OR ${MediaStore.Audio.Media.DISPLAY_NAME} LIKE ?) AND " +
                        "${MediaStore.Audio.Media.IS_PENDING} = 0 AND ${MediaStore.Audio.Media.SIZE} > 0"
                val args = arrayOf("%Music/Xone%", "%[$videoId]%", "$videoId.%")
                runCatching {
                    context.contentResolver.query(
                        MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                        projection,
                        selection,
                        args,
                        "${MediaStore.Audio.Media.DATE_MODIFIED} DESC"
                    )?.use { cursor ->
                        val idCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media._ID)
                        val nameCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.DISPLAY_NAME)
                        val sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.SIZE)
                        val relCol = cursor.getColumnIndexOrThrow(MediaStore.Audio.Media.RELATIVE_PATH)
                        while (cursor.moveToNext()) {
                            val id = cursor.getLong(idCol)
                            val name = cursor.getString(nameCol).orEmpty()
                            val size = cursor.getLong(sizeCol)
                            val rel = cursor.getString(relCol).orEmpty()
                            if (
                                rel.contains("Music/Xone", ignoreCase = true) &&
                                (name.contains("[$videoId]") || name.startsWith("$videoId.")) &&
                                size > 0L
                            ) {
                                val contentUri = ContentUris.withAppendedId(
                                    MediaStore.Audio.Media.EXTERNAL_CONTENT_URI,
                                    id
                                )
                                val readable = runCatching {
                                    context.contentResolver.openAssetFileDescriptor(contentUri, "r")?.use { afd ->
                                        afd.length != 0L
                                    } ?: false
                                }.getOrDefault(false)
                                if (readable) {
                                    return contentUri
                                }
                            }
                        }
                    }
                }
            }

            val publicDir = getPublicMusicXoneDir()
            if (publicDir.exists() && publicDir.isDirectory) {
                val matched = publicDir.listFiles()?.firstOrNull { file ->
                    file.isFile &&
                        file.length() > 0L &&
                        !file.name.endsWith(".tmp") &&
                        (file.name.contains("[$videoId]") || file.name.startsWith("$videoId."))
                }
                if (matched != null) {
                    return Uri.fromFile(matched)
                }
            }

            return null
        }

        fun findWaveCachedAudioFile(context: Context, rawVideoId: String): File? {
            val videoId = sanitizeVideoId(rawVideoId)
            if (videoId.isEmpty()) return null
            val waveDir = File(context.cacheDir, WAVE_AUDIO_CACHE_DIR)
            val m4aFile = File(waveDir, "$videoId.m4a")
            if (m4aFile.exists() && m4aFile.length() > 0L) return m4aFile
            val opusFile = File(waveDir, "$videoId.opus")
            if (opusFile.exists() && opusFile.length() > 0L) return opusFile
            return null
        }

        fun findOfflineTrackUri(context: Context, rawVideoId: String): Uri? {
            return findPublicOfflineTrackUri(context, rawVideoId)
                ?: findLegacyOfflineFile(context, rawVideoId)?.let { Uri.fromFile(it) }
                ?: findWaveCachedAudioFile(context, rawVideoId)?.let { Uri.fromFile(it) }
        }

        fun getOfflineUriSize(context: Context, uri: Uri): Long {
            if (uri.scheme == "file") {
                val path = uri.path ?: return 0L
                val file = File(path)
                return if (file.exists()) file.length() else 0L
            }
            return runCatching {
                context.contentResolver.openAssetFileDescriptor(uri, "r")?.use { afd ->
                    afd.length.coerceAtLeast(0L)
                } ?: 0L
            }.getOrDefault(0L)
        }
    }
}
