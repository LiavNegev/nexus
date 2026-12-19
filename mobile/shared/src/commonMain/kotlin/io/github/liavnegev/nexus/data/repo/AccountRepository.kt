package io.github.liavnegev.nexus.data.repo

import io.github.liavnegev.nexus.api.models.MeResponse
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.Loaded
import io.github.liavnegev.nexus.data.Repository

/** What the Account page shows: the signed-in user and, where the server tells us, two-step sign-in. */
class AccountRepository(private val repo: Repository) {
    private val admin = AdminRepository(repo)

    suspend fun me(): Loaded<MeResponse> = repo.me()

    /**
     * Two-step sign-in is not part of `GET /me` yet; an administrator can read it from the user list
     * (their own row). Anyone else gets null = "not known here" (the screen says so instead of guessing).
     */
    suspend fun twoFactorEnabled(me: MeResponse): Boolean? {
        if (me.user.role != io.github.liavnegev.nexus.api.models.Role.ADMIN) return null
        return try {
            admin.users().value.users.firstOrNull { it.id == me.user.id }?.twoFactorEnabled
        } catch (e: ApiException) { null }
    }
}
