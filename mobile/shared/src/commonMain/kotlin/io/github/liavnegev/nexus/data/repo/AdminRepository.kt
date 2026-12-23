package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.models.AdminSettings
import io.github.liavnegev.nexus.api.models.RegistrationMode
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

@Serializable
data class PersonRef(val id: String = "", val name: String = "", val email: String = "")

@Serializable
data class AdminUser(
    val id: String,
    val name: String,
    val email: String,
    val role: String,
    val createdAt: String = "",
    val twoFactorEnabled: Boolean = false,
)

@Serializable
data class UsersAnswer(val users: List<AdminUser> = emptyList())

@Serializable
data class InviteRow(
    val id: String,
    val email: String? = null,
    val role: String = "member",
    val createdAt: String = "",
    val expiresAt: String = "",
    val usedAt: String? = null,
    val usedBy: PersonRef? = null,
)

@Serializable
data class InvitesAnswer(val invites: List<InviteRow> = emptyList())

@Serializable
data class InviteCreated(val id: String, val url: String)

@Serializable
data class AuditEntry(
    val id: Long,
    val actor: PersonRef? = null,
    val action: String = "",
    val target: String? = null,
    val ip: String? = null,
    val at: String = "",
)

@Serializable
data class AuditAnswer(val entries: List<AuditEntry> = emptyList())

/** Admin page (admin role): users, invites, registration setting and the audit log. */
class AdminRepository(private val repo: Repository) {
    private val raw = RawApi(repo)

    suspend fun users(): Loaded<UsersAnswer> = repo.cached("admin.users", UsersAnswer.serializer()) { raw.get("/admin/users") }

    suspend fun setRole(userId: String, role: String): AdminUser =
        repo.call { raw.patch("/admin/users/${encodePath(userId)}", buildJsonObject { put("role", role) }) }

    suspend fun deleteUser(userId: String, password: String) {
        repo.call<Unit> { raw.delete("/admin/users/${encodePath(userId)}", buildJsonObject { put("password", password) }) }
    }

    suspend fun resetTwoFactor(userId: String, password: String) {
        repo.call<Unit> { raw.delete("/admin/users/${encodePath(userId)}/two-factor", buildJsonObject { put("password", password) }) }
    }

    suspend fun invites(): Loaded<InvitesAnswer> = repo.cached("admin.invites", InvitesAnswer.serializer()) { raw.get("/admin/invites") }

    /** The link comes back once and is never stored in clear on the server. */
    suspend fun createInvite(email: String?, role: String, days: Int): InviteCreated =
        repo.call {
            raw.post("/admin/invites", buildJsonObject {
                put("email", email?.let { JsonPrimitive(it) } ?: JsonNull)
                put("role", role)
                put("expiresInDays", days)
            })
        }

    suspend fun revokeInvite(id: String) { repo.call<Unit> { raw.delete("/admin/invites/${encodePath(id)}") } }

    suspend fun settings(): AdminSettings = repo.adminSettings()
    suspend fun setRegistration(mode: RegistrationMode): AdminSettings = repo.setRegistrationMode(mode)

    suspend fun audit(before: Long? = null, limit: Int = AUDIT_PAGE): List<AuditEntry> =
        repo.tracked {
            repo.call<AuditAnswer> {
                raw.get("/admin/audit", buildMap { put("limit", limit.toString()); before?.let { put("before", it.toString()) } })
            }
        }.entries

    companion object { const val AUDIT_PAGE = 50 }
}

/** Open / used / expired, as the web's invite table shows it. */
enum class InviteStatus { Open, Used, Expired }

fun inviteStatus(invite: InviteRow, nowMs: Long): InviteStatus {
    if (invite.usedAt != null) return InviteStatus.Used
    val exp = runCatching { kotlin.time.Instant.parse(invite.expiresAt).toEpochMilliseconds() }.getOrNull()
    return if (exp != null && exp < nowMs) InviteStatus.Expired else InviteStatus.Open
}

/** True when the invite e-mail box holds something the server will accept ("" is fine: any address). */
fun inviteEmailOk(text: String): Boolean {
    val t = text.trim()
    return t.isEmpty() || Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$").matches(t)
}

/** Days box: 1..30, as the contract allows. */
fun inviteDays(text: String): Int? = text.trim().toIntOrNull()?.takeIf { it in 1..30 }
