package io.github.liavnegev.nexus.ui.modules

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import io.github.liavnegev.nexus.ui.LocalPageReload
import io.github.liavnegev.nexus.AppController
import io.github.liavnegev.nexus.ui.modules.shopping.ShoppingScreen
import io.github.liavnegev.nexus.ui.modules.calendar.CalendarScreen
import io.github.liavnegev.nexus.ui.modules.tasks.TasksScreen
import io.github.liavnegev.nexus.ui.modules.finance.FinanceScreen
import io.github.liavnegev.nexus.ui.modules.nutrition.NutritionScreen
import io.github.liavnegev.nexus.ui.modules.smarthome.SmartHomeScreen
import io.github.liavnegev.nexus.ui.modules.printer.PrinterScreen
import io.github.liavnegev.nexus.ui.modules.server.ServerScreen
import io.github.liavnegev.nexus.ui.modules.apps.AppsScreen
import io.github.liavnegev.nexus.ui.modules.admin.AdminScreen
import io.github.liavnegev.nexus.ui.modules.notifications.NotificationsScreen
import io.github.liavnegev.nexus.ui.modules.shared.SharedScreen
import io.github.liavnegev.nexus.ui.modules.account.AccountScreen

/** Shows the native page for [destination]. One file per module under `ui/modules/<module>/`. */
@Composable
fun ModuleHost(app: AppController, destination: Destination, instanceId: String?) {
    // Bumped by "Try again" on a page that took too long: re-keying throws the screen away (its
    // coroutines and stuck requests are cancelled) and builds it fresh, like a browser reload.
    var reloads by remember(destination, instanceId) { mutableIntStateOf(0) }
    key(destination, instanceId, reloads) {
        val ctx = ModuleContext(app, instanceId)
        CompositionLocalProvider(LocalPageReload provides { reloads++ }) { ModulePage(destination, ctx) }
    }
}

/** The page for [destination]; also composed hidden under the startup splash to preload it (ui/Splash.kt). */
@Composable
internal fun ModulePage(destination: Destination, ctx: ModuleContext) {
    run {
        when (destination) {
            Destination.SHOPPING -> ShoppingScreen(ctx)
            Destination.CALENDAR -> CalendarScreen(ctx)
            Destination.TASKS -> TasksScreen(ctx)
            Destination.FINANCE -> FinanceScreen(ctx)
            Destination.NUTRITION -> NutritionScreen(ctx)
            Destination.SMART_HOME -> SmartHomeScreen(ctx)
            Destination.PRINTER -> PrinterScreen(ctx)
            Destination.SERVER -> ServerScreen(ctx)
            Destination.APPS -> AppsScreen(ctx)
            Destination.ADMIN -> AdminScreen(ctx)
            Destination.NOTIFICATIONS -> NotificationsScreen(ctx)
            Destination.SHARED -> SharedScreen(ctx)
            Destination.ACCOUNT -> AccountScreen(ctx)
        }
    }
}
