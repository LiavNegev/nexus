package io.github.liavnegev.nexus.ui

import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ModalDrawerSheet
import androidx.compose.material3.NavigationDrawerItem
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.Screen
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.modules.Destination
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource

fun destinationLabel(d: Destination): StringResource = when (d) {
    Destination.SHOPPING -> Res.string.module_shopping
    Destination.CALENDAR -> Res.string.module_calendar
    Destination.TASKS -> Res.string.module_tasks
    Destination.FINANCE -> Res.string.module_finance
    Destination.NUTRITION -> Res.string.module_nutrition
    Destination.SMART_HOME -> Res.string.module_smartHome
    Destination.PRINTER -> Res.string.module_printer
    Destination.SERVER -> Res.string.module_server
    Destination.APPS -> Res.string.module_apps
    Destination.ADMIN -> Res.string.module_admin
    Destination.NOTIFICATIONS -> Res.string.module_notifications
    Destination.SHARED -> Res.string.module_shared
    Destination.ACCOUNT -> Res.string.module_account
}

/**
 * The side menu, like the web panel's sidebar: module pages the server reports as active
 * ([activeModules], from GET /modules), admin pages for admins, then the per-user pages.
 */
@Composable
fun AppDrawerContent(app: AppController, activeModules: Set<String>?, onPick: () -> Unit) {
    ModalDrawerSheet {
        Column(Modifier.verticalScroll(rememberScrollState()).padding(vertical = NexusSpace.md)) {
            Wordmark(Modifier.padding(NexusSpace.lg))
            val (modulePages, userPages) = Destination.entries
                .filter { !it.adminOnly || app.isAdmin }
                .filter { d -> d.moduleId == null || activeModules == null || d.moduleId in activeModules }
                .partition { it.moduleId != null || it == Destination.ADMIN }
            modulePages.forEach { DrawerRow(app, it, onPick) }
            HorizontalDivider(Modifier.padding(vertical = NexusSpace.sm))
            userPages.forEach { DrawerRow(app, it, onPick) }
            NavigationDrawerItem(
                label = { Text(stringResource(Res.string.settings_title)) },
                selected = false,
                onClick = { onPick(); app.navigate(Screen.Settings) },
                modifier = Modifier.padding(horizontal = NexusSpace.sm),
            )
        }
    }
}

@Composable
private fun DrawerRow(app: AppController, d: Destination, onPick: () -> Unit) {
    NavigationDrawerItem(
        label = { Text(stringResource(destinationLabel(d))) },
        selected = false,
        onClick = { onPick(); app.navigate(Screen.Module(d)) },
        modifier = Modifier.padding(horizontal = NexusSpace.sm),
    )
}
