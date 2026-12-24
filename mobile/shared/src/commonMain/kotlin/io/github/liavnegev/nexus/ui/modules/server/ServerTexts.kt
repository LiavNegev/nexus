package io.github.liavnegev.nexus.ui.modules.server

import androidx.compose.runtime.Composable
import io.github.liavnegev.nexus.api.models.ContainerUpdatePlanMountsInner
import io.github.liavnegev.nexus.api.models.ServerComponent
import io.github.liavnegev.nexus.api.models.ServerComponentId
import io.github.liavnegev.nexus.api.models.ServerJob
import io.github.liavnegev.nexus.api.models.ServerJobItemsInner
import io.github.liavnegev.nexus.api.models.UpdateBlockReason
import io.github.liavnegev.nexus.api.models.UpdateWarning
import io.github.liavnegev.nexus.data.ApiException
import io.github.liavnegev.nexus.data.isolateLtr
import io.github.liavnegev.nexus.data.isNetworkError
import io.github.liavnegev.nexus.resources.*
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

/* The server's codes in plain words. */

internal fun blockText(reason: UpdateBlockReason): StringResource = when (reason) {
    UpdateBlockReason.OWN_STACK -> Res.string.server_block_own_stack
    UpdateBlockReason.STORE_APP -> Res.string.server_block_store_app
    UpdateBlockReason.NOT_COMPOSE -> Res.string.server_block_not_compose
    UpdateBlockReason.COMPOSE_MISSING -> Res.string.server_block_compose_missing
    UpdateBlockReason.LOCAL_IMAGE -> Res.string.server_block_local_image
    UpdateBlockReason.PINNED_DIGEST -> Res.string.server_block_pinned_digest
    UpdateBlockReason.DATABASE_MAJOR -> Res.string.server_block_database_major
}

internal fun componentBlockText(reason: ServerComponent.Blocked): StringResource = when (reason) {
    ServerComponent.Blocked.LOCAL_CHANGES -> Res.string.server_block_local_changes
    ServerComponent.Blocked.NOT_FAST_FORWARD -> Res.string.server_block_not_fast_forward
    ServerComponent.Blocked.NOT_GIT -> Res.string.server_block_not_git
}

/** The `reason` of a 409 "blocked": any of the codes above, or one for the Debian packages. */
internal fun blockText(code: String?): StringResource =
    UpdateBlockReason.entries.firstOrNull { it.value == code }?.let(::blockText)
        ?: ServerComponent.Blocked.entries.firstOrNull { it.value == code }?.let(::componentBlockText)
        ?: when (code) {
            "would_remove" -> Res.string.server_upd_debian_remove
            "release_change" -> Res.string.server_upd_debian_release
            else -> Res.string.server_block_other
        }

internal fun warningText(w: UpdateWarning): StringResource = when (w) {
    UpdateWarning.COMPOSE_CHANGED -> Res.string.server_warn_compose_changed
    UpdateWarning.BACKUP_INCOMPLETE -> Res.string.server_warn_backup_incomplete
    UpdateWarning.RESTARTS_DEPENDENTS -> Res.string.server_warn_restarts_dependents
}

internal fun mountText(r: ContainerUpdatePlanMountsInner.Reason): StringResource = when (r) {
    ContainerUpdatePlanMountsInner.Reason.READ_ONLY -> Res.string.server_mount_read_only
    ContainerUpdatePlanMountsInner.Reason.TOO_LARGE -> Res.string.server_mount_too_large
    ContainerUpdatePlanMountsInner.Reason.SHARED -> Res.string.server_mount_shared
    ContainerUpdatePlanMountsInner.Reason.SYSTEM -> Res.string.server_mount_system
}

/** Why a job could not start: no connection, or the server's code. */
internal fun startErrorText(e: Exception): StringResource = when {
    e is ApiException -> when {
        e.code == "wrong_password" -> Res.string.server_err_password
        e.status == 429 -> Res.string.server_err_attempts
        e.status == 403 -> Res.string.server_err_forbidden
        e.code == "host_unavailable" -> Res.string.server_err_host
        e.status in 502..504 -> Res.string.server_err_offline
        else -> Res.string.server_action_failed
    }
    isNetworkError(e) -> Res.string.server_err_offline
    else -> Res.string.server_action_failed
}

/** A finished job's error code; null for a code this app does not know. */
internal fun jobErrorText(code: String): StringResource? = when (code) {
    "health_check_failed" -> Res.string.server_joberr_health_check_failed
    "backup_failed" -> Res.string.server_joberr_backup_failed
    "pull_failed" -> Res.string.server_joberr_pull_failed
    "no_space" -> Res.string.server_joberr_no_space
    "database_major" -> Res.string.server_block_database_major
    "would_remove" -> Res.string.server_upd_debian_remove
    "release_change" -> Res.string.server_upd_debian_release
    "tag_push_failed" -> Res.string.server_joberr_tag_push_failed
    "rollback_failed" -> Res.string.server_joberr_rollback_failed
    "command_failed" -> Res.string.server_joberr_command_failed
    else -> null
}

internal fun statusText(s: ServerJob.Status): StringResource = when (s) {
    ServerJob.Status.QUEUED -> Res.string.server_job_queued
    ServerJob.Status.RUNNING -> Res.string.server_job_running
    ServerJob.Status.SUCCEEDED -> Res.string.server_job_succeeded
    ServerJob.Status.FAILED -> Res.string.server_job_failed
    ServerJob.Status.ROLLED_BACK -> Res.string.server_job_rolled_back
    ServerJob.Status.INTERRUPTED -> Res.string.server_job_interrupted
}

internal fun itemStatusText(s: ServerJobItemsInner.Status): StringResource = when (s) {
    ServerJobItemsInner.Status.QUEUED -> Res.string.server_job_queued
    ServerJobItemsInner.Status.RUNNING -> Res.string.server_job_running
    ServerJobItemsInner.Status.SUCCEEDED -> Res.string.server_job_succeeded
    ServerJobItemsInner.Status.FAILED -> Res.string.server_job_failed
    ServerJobItemsInner.Status.ROLLED_BACK -> Res.string.server_job_rolled_back
    ServerJobItemsInner.Status.SKIPPED -> Res.string.server_job_skipped
}

internal fun stepText(s: ServerJob.Step): StringResource = when (s) {
    ServerJob.Step.CHECKING -> Res.string.server_step_checking
    ServerJob.Step.BACKING_UP -> Res.string.server_step_backing_up
    ServerJob.Step.PULLING -> Res.string.server_step_pulling
    ServerJob.Step.BUILDING -> Res.string.server_step_building
    ServerJob.Step.STOPPING -> Res.string.server_step_stopping
    ServerJob.Step.INSTALLING -> Res.string.server_step_installing
    ServerJob.Step.STARTING -> Res.string.server_step_starting
    ServerJob.Step.HEALTH_CHECK -> Res.string.server_step_health_check
    ServerJob.Step.ROLLING_BACK -> Res.string.server_step_rolling_back
    ServerJob.Step.WAITING_FOR_HOST -> Res.string.server_step_waiting_for_host
}

/** Product names, the same in every language. */
internal fun componentName(id: ServerComponentId): String = when (id) {
    ServerComponentId.NEXUS -> "Nexus"
    ServerComponentId.CLOUDFLARED -> "Cloudflare Tunnel"
    ServerComponentId.DOCKER -> "Docker"
}

@Composable
internal fun jobTitle(job: ServerJob?): String = when (job?.kind) {
    null -> stringResource(Res.string.server_job_generic)
    ServerJob.Kind.CHECK -> stringResource(Res.string.server_job_check)
    ServerJob.Kind.CONTAINER_UPDATE -> stringResource(Res.string.server_job_container, isolateLtr(job.target.orEmpty()))
    ServerJob.Kind.CONTAINER_UPDATE_ALL -> stringResource(Res.string.server_job_all)
    ServerJob.Kind.COMPONENT_UPDATE -> {
        val name = ServerComponentId.entries.firstOrNull { it.value == job.target }?.let(::componentName) ?: job.target.orEmpty()
        stringResource(Res.string.server_job_container, isolateLtr(name))
    }
    ServerJob.Kind.DEBIAN_UPGRADE -> stringResource(Res.string.server_job_debian)
    ServerJob.Kind.REBOOT -> stringResource(Res.string.server_job_reboot)
    ServerJob.Kind.SHUTDOWN -> stringResource(Res.string.server_job_shutdown)
}
