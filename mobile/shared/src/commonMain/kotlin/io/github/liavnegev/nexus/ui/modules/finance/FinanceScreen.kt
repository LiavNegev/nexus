@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.finance

import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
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
        actions = { NxIconButton(Lucide.RefreshCw, stringResource(Res.string.refresh), onClick = { model.refresh() }) },
    ) {
        val state = model.state
        if (state == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (model.failed) {
                    FinanceError(stringResource(Res.string.finance_load_failed), stringResource(Res.string.finance_retry), { model.refresh() }, Modifier.padding(NexusSpace.lg))
                } else LoadingSkeleton(SkeletonKind.Dashboard, Modifier.align(Alignment.TopStart).padding(NexusSpace.lg))
            }
            return@ModuleScaffold
        }
        val problems = state.connections.count { it.status == "error" }
        if (owner) {
            // The web's pill tabs; the problem count rides on the label like its danger badge.
            NxSegmented(
                options = listOf(
                    0 to stringResource(Res.string.finance_tab_overview),
                    1 to stringResource(Res.string.finance_tab_connections) + if (problems > 0) " ($problems)" else "",
                ),
                selected = tab, onSelect = { tab = it },
                modifier = Modifier.padding(horizontal = NexusSpace.lg).padding(top = NexusSpace.sm),
            )
        }
        Box(Modifier.fillMaxWidth().weight(1f)) {
            if (tab == 0 || !owner) OverviewTab(model, state, snackbar, onGoToConnections = if (owner) ({ tab = 1 }) else null)
            else ConnectionsTab(model, state, snackbar)
        }
    }
}

/** The web's LoadError: icon, message and an outline retry on the soft danger tint. */
@Composable
internal fun FinanceError(message: String, retryLabel: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
    val p = nexusPalette()
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(p.dangerSoft)
            .border(1.dp, p.danger.copy(alpha = 0.4f), RoundedCornerShape(NexusRadius.lg)).padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Icon(Lucide.CircleAlert, null, tint = p.danger, modifier = Modifier.size(16.dp))
        Text(message, style = MaterialTheme.typography.bodyMedium, color = p.text, modifier = Modifier.weight(1f))
        NxButton(retryLabel, onRetry, variant = NxButtonVariant.Outline, icon = Lucide.RotateCw)
    }
}
