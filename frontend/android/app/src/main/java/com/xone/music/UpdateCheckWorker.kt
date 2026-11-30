package com.xone.music

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.IOException
import java.util.concurrent.TimeUnit

class UpdateCheckWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val request = Request.Builder()
            .url(LATEST_RELEASE_URL)
            .header("Accept", "application/vnd.github+json")
            .header("User-Agent", "Xone-Android/${BuildConfig.VERSION_NAME}")
            .build()

        val bodyText = try {
            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    return@withContext if (response.code >= 500) Result.retry() else Result.success()
                }
                response.body?.string().orEmpty()
            }
        } catch (_: IOException) {
            return@withContext Result.retry()
        } catch (_: Exception) {
            return@withContext Result.success()
        }

        if (bodyText.isBlank()) {
            return@withContext Result.success()
        }

        try {
            val json = JSONObject(bodyText)
            if (json.optBoolean("draft", false) || json.optBoolean("prerelease", false)) {
                return@withContext Result.success()
            }

            val rawTag = json.optString("tag_name").trim()
            val remoteVersion = rawTag.removePrefix("v").removePrefix("V").trim()
            if (remoteVersion.isEmpty() || !isNewerVersion(remoteVersion, BuildConfig.VERSION_NAME)) {
                return@withContext Result.success()
            }

            val prefs = applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val lastNotified = prefs.getString(KEY_LAST_NOTIFIED_VERSION, null)
            if (lastNotified == remoteVersion) {
                return@withContext Result.success()
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                ContextCompat.checkSelfPermission(
                    applicationContext,
                    Manifest.permission.POST_NOTIFICATIONS
                ) != PackageManager.PERMISSION_GRANTED
            ) {
                return@withContext Result.success()
            }

            var targetUrl = ""
            val assets = json.optJSONArray("assets")
            if (assets != null) {
                for (i in 0 until assets.length()) {
                    val asset = assets.optJSONObject(i) ?: continue
                    val assetName = asset.optString("name").trim()
                    val downloadUrl = asset.optString("browser_download_url").trim()
                    if (assetName.endsWith(".apk", ignoreCase = true) && downloadUrl.startsWith("https://")) {
                        targetUrl = downloadUrl
                        break
                    }
                }
            }
            if (targetUrl.isEmpty()) {
                val htmlUrl = json.optString("html_url").trim()
                if (htmlUrl.startsWith("https://")) {
                    targetUrl = htmlUrl
                }
            }
            if (targetUrl.isEmpty()) {
                return@withContext Result.success()
            }

            ensureNotificationChannel(applicationContext)
            showUpdateNotification(applicationContext, remoteVersion, targetUrl)
            prefs.edit().putString(KEY_LAST_NOTIFIED_VERSION, remoteVersion).apply()
            Result.success()
        } catch (_: Exception) {
            Result.success()
        }
    }

    private fun ensureNotificationChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
            ?: return
        val existing = manager.getNotificationChannel(CHANNEL_ID)
        if (existing != null) return

        val channel = NotificationChannel(
            CHANNEL_ID,
            CHANNEL_NAME,
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notifies when a new version of Xone is available on GitHub."
        }
        manager.createNotificationChannel(channel)
    }

    private fun showUpdateNotification(
        context: Context,
        version: String,
        targetUrl: String
    ) {
        val viewIntent = Intent(Intent.ACTION_VIEW, Uri.parse(targetUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            NOTIFICATION_ID,
            viewIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_update_notification)
            .setColor(CORAL_ACCENT_COLOR)
            .setContentTitle("Xone v$version is available")
            .setContentText("Tap to view what's new and download the update.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(context).notify(NOTIFICATION_ID, notification)
    }

    private fun isNewerVersion(remote: String, installed: String): Boolean {
        val rParts = parseVersionParts(remote)
        val iParts = parseVersionParts(installed)
        val maxLen = maxOf(rParts.size, iParts.size)
        for (idx in 0 until maxLen) {
            val r = rParts.getOrElse(idx) { 0 }
            val i = iParts.getOrElse(idx) { 0 }
            if (r > i) return true
            if (r < i) return false
        }
        return false
    }

    private fun parseVersionParts(version: String): List<Int> {
        val core = version.split("-", "+").firstOrNull().orEmpty()
        return core.split(".").map { part ->
            part.filter { it.isDigit() }.toIntOrNull() ?: 0
        }
    }

    companion object {
        private const val UNIQUE_WORK_NAME = "xone_periodic_update_check"
        private const val CHANNEL_ID = "xone_updates"
        private const val CHANNEL_NAME = "App Updates"
        private const val PREFS_NAME = "xone_update_prefs"
        private const val KEY_LAST_NOTIFIED_VERSION = "last_notified_version"
        private const val LATEST_RELEASE_URL =
            "https://api.github.com/repos/JaiKishore-x17/xone/releases/latest"
        private const val NOTIFICATION_ID = 4108
        private const val CORAL_ACCENT_COLOR = 0xFFFF5E4D.toInt()

        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .followRedirects(true)
                .followSslRedirects(true)
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(20, TimeUnit.SECONDS)
                .build()
        }

        @JvmStatic
        fun schedule(context: Context) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val workRequest = PeriodicWorkRequestBuilder<UpdateCheckWorker>(
                6,
                TimeUnit.HOURS
            )
                .setConstraints(constraints)
                .build()

            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                workRequest
            )
        }
    }
}
