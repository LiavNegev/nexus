package io.github.liavnegev.nexus.ui.modules

import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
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
    key(destination, instanceId) {
        val ctx = ModuleContext(app, instanceId)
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
