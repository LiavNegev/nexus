package io.github.liavnegev.nexus.update

import android.content.Context
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn

/** Downloads /api/v1/mobile/app/apk to the cache directory, checking size and sha256. */
object ApkDownloader {
    fun download(context: Context, origin: String, release: ReleaseInfo): Flow<DownloadEvent> = flow {
        val dir = File(context.cacheDir, "updates").apply { mkdirs() }
        dir.listFiles()?.forEach { it.delete() } // drop leftovers of earlier attempts
        val target = File(dir, "nexus-${release.versionCode}.apk")
        val part = File(dir, target.name + ".part")
        var connection: HttpURLConnection? = null
        try {
            connection = (URL(origin.trimEnd('/') + "/api/v1/mobile/app/apk").openConnection() as HttpURLConnection).apply {
                connectTimeout = 10_000
                readTimeout = 20_000
            }
            if (connection.responseCode !in 200..299) {
                emit(DownloadEvent.Failed(if (connection.responseCode == 404) UpdateError.NotPublished else UpdateError.Server))
                return@flow
            }
            val hash = Sha256()
            var total = 0L
            connection.inputStream.use { input ->
                part.outputStream().use { out ->
                    val buffer = ByteArray(64 * 1024)
                    var lastEmit = 0L
                    while (true) {
                        currentCoroutineContext().ensureActive()
                        val n = input.read(buffer)
                        if (n < 0) break
                        out.write(buffer, 0, n)
                        hash.update(buffer, 0, n)
                        total += n
                        if (total - lastEmit >= 128 * 1024) { lastEmit = total; emit(DownloadEvent.Progress(total, release.size)) }
                    }
                }
            }
            if (total != release.size || !sha256Matches(release.sha256, hash.hexDigest())) {
                part.delete()
                emit(DownloadEvent.Failed(UpdateError.Verify))
                return@flow
            }
            part.renameTo(target)
            emit(DownloadEvent.Progress(total, release.size))
            emit(DownloadEvent.Done(target.absolutePath))
        } catch (e: java.io.IOException) {
            part.delete()
            emit(DownloadEvent.Failed(UpdateError.Download))
        } finally {
            connection?.disconnect()
        }
    }.flowOn(Dispatchers.IO)
}
