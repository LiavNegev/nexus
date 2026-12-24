package io.github.liavnegev.nexus.ui.modules.admin

import io.github.liavnegev.nexus.resources.*
import org.jetbrains.compose.resources.StringResource

/** Audit action code (e.g. "invite.create") -> its sentence; null for an action this app does not know (the code is shown as is). */
fun auditLabel(action: String): StringResource? = when (action) {
    "invite.create" -> Res.string.admin_audit_invite_create
    "invite.revoke" -> Res.string.admin_audit_invite_revoke
    "invite.accept" -> Res.string.admin_audit_invite_accept
    "user.role_change" -> Res.string.admin_audit_user_role_change
    "user.delete" -> Res.string.admin_audit_user_delete
    "user.two_factor_reset" -> Res.string.admin_audit_user_two_factor_reset
    "user.email_change" -> Res.string.admin_audit_user_email_change
    "user.email_change_requested" -> Res.string.admin_audit_user_email_change_requested
    "share.create" -> Res.string.admin_audit_share_create
    "share.update" -> Res.string.admin_audit_share_update
    "share.delete" -> Res.string.admin_audit_share_delete
    "instance.rename" -> Res.string.admin_audit_instance_rename
    "auth.sign_in" -> Res.string.admin_audit_auth_sign_in
    "auth.sign_in_failed" -> Res.string.admin_audit_auth_sign_in_failed
    "auth.sign_out" -> Res.string.admin_audit_auth_sign_out
    "auth.password_change" -> Res.string.admin_audit_auth_password_change
    "auth.account_linked" -> Res.string.admin_audit_auth_account_linked
    "auth.account_unlinked" -> Res.string.admin_audit_auth_account_unlinked
    "auth.mobile_token_issued" -> Res.string.admin_audit_auth_mobile_token_issued
    "auth.mobile_token_revoked" -> Res.string.admin_audit_auth_mobile_token_revoked
    "auth.two_factor_challenge" -> Res.string.admin_audit_auth_two_factor_challenge
    "auth.two_factor_enabled" -> Res.string.admin_audit_auth_two_factor_enabled
    "auth.two_factor_disabled" -> Res.string.admin_audit_auth_two_factor_disabled
    "auth.backup_codes_regenerated" -> Res.string.admin_audit_auth_backup_codes_regenerated
    "auth.register" -> Res.string.admin_audit_auth_register
    "finance.connection_create" -> Res.string.admin_audit_finance_connection_create
    "finance.connection_update" -> Res.string.admin_audit_finance_connection_update
    "finance.connection_delete" -> Res.string.admin_audit_finance_connection_delete
    "calendar.account_save" -> Res.string.admin_audit_calendar_account_save
    "calendar.account_disconnect" -> Res.string.admin_audit_calendar_account_disconnect
    "calendar.oauth_connect" -> Res.string.admin_audit_calendar_oauth_connect
    "smart_home.connection_save" -> Res.string.admin_audit_smart_home_connection_save
    "smart_home.connection_delete" -> Res.string.admin_audit_smart_home_connection_delete
    "server.container_action" -> Res.string.admin_audit_server_container_action
    "server.update_container" -> Res.string.admin_audit_server_update_container
    "server.update_all" -> Res.string.admin_audit_server_update_all
    "server.update_component" -> Res.string.admin_audit_server_update_component
    "server.debian_upgrade" -> Res.string.admin_audit_server_debian_upgrade
    "server.power" -> Res.string.admin_audit_server_power
    "server.update_check" -> Res.string.admin_audit_server_update_check
    "app.install" -> Res.string.admin_audit_app_install
    "app.uninstall" -> Res.string.admin_audit_app_uninstall
    "app.action" -> Res.string.admin_audit_app_action
    "settings.registration" -> Res.string.admin_audit_settings_registration
    else -> null
}
