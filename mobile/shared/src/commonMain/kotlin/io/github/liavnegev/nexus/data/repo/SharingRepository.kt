package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.apis.SharingApi
import io.github.liavnegev.nexus.api.models.GetSharingOverview200Response
import io.github.liavnegev.nexus.api.models.Permission
import io.github.liavnegev.nexus.api.models.ShareItem
import io.github.liavnegev.nexus.api.models.ShareableModule
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import io.github.liavnegev.nexus.ui.modules.Destination
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** One share of an instance, as the owner sees it (GET /instances/{id}/shares). */
@Serializable
data class ShareRow(
    val id: String,
    val instanceId: String = "",
    val itemKey: String? = null,
    val itemName: String? = null,
    val grantee: PersonRef,
    val permission: String = "view",
)

@Serializable
data class SharesAnswer(val shares: List<ShareRow> = emptyList())

@Serializable
data class DirectoryAnswer(val users: List<PersonRef> = emptyList())

/** The Shared area (GET /sharing) and share management (/instances/{id}/shares, /users/directory). */
class SharingRepository(private val repo: Repository) {
    private val api get() = repo.api(::SharingApi)
    private val raw = RawApi(repo)

    suspend fun overview(): Loaded<GetSharingOverview200Response> =
        repo.cached("sharing.overview", GetSharingOverview200Response.serializer()) { api.getSharingOverview() }

    suspend fun shares(instanceId: String): SharesAnswer =
        repo.call { raw.get("/instances/${encodePath(instanceId)}/shares") }

    suspend fun directory(): List<PersonRef> = repo.call<DirectoryAnswer> { raw.get("/users/directory") }.users

    /** What can be shared one by one (calendars, task lists). Empty for modules shared whole; 404 reads as empty. */
    suspend fun items(instanceId: String): List<ShareItem> =
        try { repo.call { api.listShareItems(instanceId) }.items } catch (e: ApiException) { if (e.status == 404) emptyList() else throw e }

    suspend fun create(instanceId: String, granteeId: String, permission: Permission, itemKey: String?): ShareRow =
        repo.call {
            raw.post("/instances/${encodePath(instanceId)}/shares", buildJsonObject {
                put("granteeId", granteeId)
                put("permission", permission.value)
                put("itemKey", itemKey?.let { JsonPrimitive(it) } ?: JsonNull)
            })
        }

    suspend fun setPermission(instanceId: String, shareId: String, permission: Permission): ShareRow =
        repo.call { raw.patch("/instances/${encodePath(instanceId)}/shares/${encodePath(shareId)}", buildJsonObject { put("permission", permission.value) }) }

    suspend fun revoke(instanceId: String, shareId: String) {
        repo.call<Unit> { raw.delete("/instances/${encodePath(instanceId)}/shares/${encodePath(shareId)}") }
    }
}

/** The module page a share opens: from the server's `href`, else from the module id. */
fun destinationOf(module: ShareableModule, href: String?, instanceId: String): Pair<Destination, String?> {
    href?.let { h -> Destination.fromHref(h)?.let { (d, i) -> return d to (i ?: instanceId) } }
    val d = when (module) {
        ShareableModule.SHOPPING -> Destination.SHOPPING
        ShareableModule.CALENDAR -> Destination.CALENDAR
        ShareableModule.TASKS -> Destination.TASKS
        ShareableModule.SMART_HOME -> Destination.SMART_HOME
    }
    return d to instanceId
}

/** Module order of the Shared area, as the web lists the groups. */
val SHARE_GROUPS = listOf(ShareableModule.SHOPPING, ShareableModule.CALENDAR, ShareableModule.TASKS, ShareableModule.SMART_HOME)
