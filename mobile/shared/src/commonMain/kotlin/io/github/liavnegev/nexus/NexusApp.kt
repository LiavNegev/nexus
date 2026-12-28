package io.github.liavnegev.nexus

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.theme.NexusTheme
import io.github.liavnegev.nexus.theme.isDark
import io.github.liavnegev.nexus.ui.HomeScreen
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.ProvideLanguage
import io.github.liavnegev.nexus.ui.SettingsScreen
import io.github.liavnegev.nexus.ui.SetupScreen
import io.github.liavnegev.nexus.ui.SignInScreen
import androidx.compose.runtime.remember

/** Root composable shared by every platform. */
@Composable
fun NexusApp(
    app: AppController,
    versionName: String,
    updates: io.github.liavnegev.nexus.update.UpdateController? = null,
    onAutoUpdatesOn: () -> Unit = {},
) {
    val dark = isDark(app.themeChoice)
    val tabBar = remember(app) { io.github.liavnegev.nexus.ui.TabBarState() }
    ProvideLanguage(app.effectiveLanguage) {
        CompositionLocalProvider(io.github.liavnegev.nexus.ui.LocalViewState provides app.viewState, LocalDisplayPrefs provides app.displayPrefs, LocalUiLanguage provides app.effectiveLanguage) {
            NexusTheme(dark) {
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
                    Box(Modifier.fillMaxSize()) {
                        Box(Modifier.safeDrawingPadding()) {
                            when (app.screen) {
                                Screen.Setup -> SetupScreen(app)
                                Screen.SignIn -> SignInScreen(app)
                                Screen.Home, Screen.Settings, Screen.BottomBarSettings, Screen.NotificationSettings, is Screen.Module -> io.github.liavnegev.nexus.ui.SignedInFrame(app, tabBar) { s ->
                                    when (s) {
                                        Screen.Settings -> SettingsScreen(app, versionName, updates, onAutoUpdatesOn)
                                        Screen.BottomBarSettings -> io.github.liavnegev.nexus.ui.settings.BottomBarSettingsScreen(app)
                                        Screen.NotificationSettings -> io.github.liavnegev.nexus.ui.settings.NotificationSettingsScreen(app)
                                        is Screen.Module -> io.github.liavnegev.nexus.ui.modules.ModuleHost(app, s.destination, s.instanceId)
                                        else -> HomeScreen(app)
                                    }
                                }
                            }
                        }
                        io.github.liavnegev.nexus.ui.LaunchSplash(app)
                    }
                }
            }
        }
    }
}
