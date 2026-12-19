package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.infrastructure.HttpResponse
import io.github.liavnegev.nexus.api.infrastructure.wrap
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.request.patch
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

// The finance endpoints are `x-contract: loose` (no response schema), so the generator emits no
// client for them. These models mirror what the routes in apps/web answer with
// (packages/core/src/finance-store.ts); unknown fields are ignored.

@Serializable
data class FinanceConnection(
    val id: String,
    val provider: String,
    val label: String,
    val status: String = "idle",
    val lastErrorType: String? = null,
    val lastErrorMessage: String? = null,
    val lastSyncAt: String? = null,
    val lastSuccessAt: String? = null,
    val autoSync: Boolean = true,
) {
    val working get() = status == "queued" || status == "syncing"
}

@Serializable
data class FinanceAccount(
    val id: String,
    val connectionId: String,
    val connectionLabel: String,
    val provider: String,
    val kind: String,
    val externalId: String,
    val currency: String = "ILS",
    val balance: Double? = null,
    val balanceAt: String? = null,
)

@Serializable data class MonthTotals(val month: String, val income: Double = 0.0, val expenses: Double = 0.0)
@Serializable data class DayTotals(val day: String, val income: Double = 0.0, val expenses: Double = 0.0)

@Serializable
data class FinanceState(
    val connections: List<FinanceConnection> = emptyList(),
    val accounts: List<FinanceAccount> = emptyList(),
    val cardMonths: List<MonthTotals> = emptyList(),
    val bankMonths: List<MonthTotals> = emptyList(),
    val bankDays: List<DayTotals> = emptyList(),
    val today: String = "",
)

@Serializable
data class FinanceTransaction(
    val id: String,
    val accountId: String,
    val date: String,
    val description: String,
    val memo: String? = null,
    val amount: Double,
    val currency: String = "ILS",
    val originalAmount: Double? = null,
    val originalCurrency: String? = null,
    val pending: Boolean = false,
    val installmentNumber: Int? = null,
    val installmentTotal: Int? = null,
)

@Serializable data class TransactionPage(val items: List<FinanceTransaction> = emptyList(), val total: Int = 0)

@Serializable data class NetWorthPoint(val day: String, val assets: Double = 0.0, val liabilities: Double = 0.0, val net: Double = 0.0)
@Serializable data class NetWorthSeries(val points: List<NetWorthPoint> = emptyList())

/** One bank or card the app can connect, and the login fields it asks for (packages/core finance.ts). */
data class ProviderField(val name: String, val secret: Boolean)
data class FinanceProvider(val id: String, val fields: List<ProviderField>, val experimental: Boolean = false)

val FINANCE_PROVIDERS = listOf(
    FinanceProvider("yahav", listOf(ProviderField("username", false), ProviderField("nationalID", false), ProviderField("password", true))),
    FinanceProvider("visaCal", listOf(ProviderField("username", false), ProviderField("password", true))),
    FinanceProvider("max", listOf(ProviderField("username", false), ProviderField("password", true))),
    FinanceProvider("meitav", listOf(ProviderField("username", false), ProviderField("password", true)), experimental = true),
)

const val TRANSACTION_PAGE_SIZE = 50

/** Finance reads (cached for offline) and writes, over the app's [Repository]. */
class FinanceRepository(private val repo: Repository, private val instanceId: String?) {
    private val inst get() = instanceId ?: "own"

    suspend fun state(): Loaded<FinanceState> = repo.cached("finance.state.$inst", FinanceState.serializer()) {
        repo.client.get(repo.base + "/finance") { instanceId?.let { parameter("instance", it) } }.wrap()
    }

    /** One page; only the first page of an unfiltered or filtered list is cached for offline use. */
    suspend fun transactions(accountId: String?, search: String, offset: Int): Loaded<TransactionPage> {
        val fetch: suspend () -> HttpResponse<TransactionPage> = {
            repo.client.get(repo.base + "/finance/transactions") {
                instanceId?.let { parameter("instance", it) }
                parameter("limit", TRANSACTION_PAGE_SIZE)
                parameter("offset", offset)
                if (!accountId.isNullOrEmpty()) parameter("accountId", accountId)
                if (search.isNotBlank()) parameter("search", search.trim())
            }.wrap()
        }
        return if (offset == 0) {
            repo.cached("finance.txn.$inst.${accountId.orEmpty()}.${search.trim()}", TransactionPage.serializer(), fetch)
        } else {
            Loaded(repo.call(fetch))
        }
    }

    suspend fun netWorth(): Loaded<NetWorthSeries> = repo.cached("finance.networth.$inst", NetWorthSeries.serializer()) {
        repo.client.get(repo.base + "/finance/net-worth") { instanceId?.let { parameter("instance", it) } }.wrap()
    }

    // Every write answers with the fresh state, as on the web.

    suspend fun addConnection(provider: String, label: String, credentials: Map<String, String>): FinanceState =
        repo.call {
            repo.client.post(repo.base + "/finance/connections") {
                contentType(ContentType.Application.Json)
                setBody(buildJsonObject {
                    put("provider", provider)
                    put("label", label)
                    put("credentials", credentialsJson(credentials))
                })
            }.wrap()
        }

    suspend fun updateCredentials(id: String, credentials: Map<String, String>): FinanceState =
        patch(id, buildJsonObject { put("credentials", credentialsJson(credentials)) })

    suspend fun setAutoSync(id: String, on: Boolean): FinanceState = patch(id, buildJsonObject { put("autoSync", on) })

    suspend fun delete(id: String): FinanceState =
        repo.call { repo.client.delete(repo.base + "/finance/connections/$id").wrap() }

    suspend fun syncNow(id: String): FinanceState =
        repo.call {
            repo.client.post(repo.base + "/finance/connections/$id/sync") { instanceId?.let { parameter("instance", it) } }.wrap()
        }

    private suspend fun patch(id: String, body: JsonObject): FinanceState =
        repo.call {
            repo.client.patch(repo.base + "/finance/connections/$id") {
                contentType(ContentType.Application.Json)
                setBody(body)
            }.wrap()
        }

    private fun credentialsJson(c: Map<String, String>) = JsonObject(c.mapValues { JsonPrimitive(it.value) })
}
