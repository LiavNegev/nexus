@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.finance

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import io.github.liavnegev.nexus.data.repo.FinanceRepository
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.finance_tab_connections
import io.github.liavnegev.nexus.resources.finance_tab_overview
import io.github.liavnegev.nexus.resources.finance_title
import io.github.liavnegev.nexus.resources.finance_load_failed
import io.github.liavnegev.nexus.resources.finance_retry
import io.github.liavnegev.nexus.resources.refresh
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import kotlinx.coroutines.delay
import org.jetbrains.compose.resources.stringResource

/** Native Finance page (ADR-025): overview (net worth, income vs expenses, accounts, transactions) and bank/card connections. Private module: no sharing UI. */
@Composable
fun FinanceScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val scope = rememberCoroutineScope()
    val model = remember { FinanceModel(FinanceRepository(repo, ctx.instanceId), scope) }
    val snackbar = remember { SnackbarHostState() }
    // Connections hold bank credentials: owner only, like the web.
    val owner = ctx.instanceId == null
    var tab by remember { mutableStateOf(0) }

    LaunchedEffect(Unit) {
        model.load()
        // Check often while a sync runs so its result shows as soon as it lands.
        while (true) {
            delay(if (model.active) 4_000 else 30_000)
            model.load()
        }
    }

    ModuleScaffold(
        ctx, stringResource(Res.string.finance_title), offlineSinceMs = model.offlineSinceMs, snackbar = snackbar,
        actions = { TextButton(onClick = { model.refresh() }) { Text(stringResource(Res.string.refresh)) } },
    ) {
        val state = model.state
        if (state == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (model.failed) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        Text(stringResource(Res.string.finance_load_failed))
                        Button(onClick = { model.refresh() }) { Text(stringResource(Res.string.finance_retry)) }
                    }
                } else CircularProgressIndicator()
            }
            return@ModuleScaffold
        }
        val problems = state.connections.count { it.status == "error" }
        if (owner) {
            TabRow(selectedTabIndex = tab) {
                Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text(stringResource(Res.string.finance_tab_overview)) })
                Tab(selected = tab == 1, onClick = { tab = 1 }, text = {
                    Text(stringResource(Res.string.finance_tab_connections) + if (problems > 0) " ($problems)" else "")
                })
            }
        }
        Box(Modifier.fillMaxWidth().weight(1f)) {
            if (tab == 0 || !owner) OverviewTab(model, state, snackbar, onGoToConnections = if (owner) ({ tab = 1 }) else null)
            else ConnectionsTab(model, state, snackbar)
        }
    }
}

@Composable
internal fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = NexusSpace.sm))
}
