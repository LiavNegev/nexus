package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.apis.PrinterApi
import io.github.liavnegev.nexus.api.models.DiscoverPrinters200ResponsePrintersInner
import io.github.liavnegev.nexus.api.models.PrinterSettings
import io.github.liavnegev.nexus.api.models.PrinterStatus
import io.github.liavnegev.nexus.api.models.RunPrinterActionRequest
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.statement.readRawBytes

class PrinterRepository(private val repo: Repository, private val instance: String?) {
    private val api get() = repo.api(::PrinterApi)

    suspend fun status(): Loaded<PrinterStatus> =
        repo.cached("printer.status.${instance ?: "own"}", PrinterStatus.serializer()) { api.getPrinterStatus(instance) }

    suspend fun act(action: RunPrinterActionRequest.Action): PrinterStatus =
        repo.call { api.runPrinterAction(RunPrinterActionRequest(action), instance) }

    suspend fun discover(): List<DiscoverPrinters200ResponsePrintersInner> =
        repo.call { api.discoverPrinters() }.printers

    suspend fun saveSettings(entityPrefix: String): PrinterStatus =
        repo.call { api.savePrinterSettings(PrinterSettings(entityPrefix)) }

    /** The latest camera snapshot (JPEG/PNG bytes). Read through the raw client: the answer is binary. */
    suspend fun cameraSnapshot(): ByteArray {
        val r = repo.client.get(repo.base + "/printer/camera") { instance?.let { parameter("instance", it) } }
        val code = r.status.value
        if (code == 401) throw UnauthorizedException()
        if (code !in 200..299) throw ApiException(code)
        return r.readRawBytes()
    }
}

/** Which "problem" notice an API failure maps to (the server's `{error}` code). */
enum class HaProblem { Unreachable, Unauthorized, Failed }

fun problemOf(e: Throwable): HaProblem = when ((e as? ApiException)?.code) {
    "ha_unauthorized" -> HaProblem.Unauthorized
    "ha_unreachable" -> HaProblem.Unreachable
    else -> if (e is ApiException && e.status < 500) HaProblem.Failed else HaProblem.Unreachable
}
