package io.github.liavnegev.nexus.update

import android.content.Context
import kotlinx.coroutines.flow.Flow

/** [UpdatePlatform] for Android: download, PackageInstaller and WorkManager. */
class AndroidUpdatePlatform(context: Context) : UpdatePlatform {
    private val app = context.applicationContext
    private val services = UpdateServices.get(app)

    override val installedVersionCode: Long get() = services.installedVersionCode()
    override val installedVersionName: String get() = services.installedVersionName()

    override fun download(origin: String, release: ReleaseInfo): Flow<DownloadEvent> = ApkDownloader.download(app, origin, release)

    override suspend fun install(handle: String): UpdateError? = ApkInstaller.install(app, handle)

    override fun setBackgroundChecks(enabled: Boolean) = UpdateWorker.schedulePeriodic(app, enabled)
}
