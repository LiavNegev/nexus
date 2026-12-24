@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.kit.*
import io.github.liavnegev.nexus.ui.icons.Lucide
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.CircularProgressIndicator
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
import io.github.liavnegev.nexus.data.repo.NutritionRepository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import org.jetbrains.compose.resources.stringResource
import io.github.liavnegev.nexus.ui.rememberChoice

/** Native Nutrition page (ADR-025): the day with its meals, history/stats, the food library and goals. Private module. */
@Composable
fun NutritionScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val scope = rememberCoroutineScope()
    val model = remember { NutritionModel(NutritionRepository(repo, ctx.instanceId), scope, readOnly = false) }
    val snackbar = remember { SnackbarHostState() }
    var tab by rememberChoice("nutrition.tab", 0, listOf(0, 1, 2))
    var goalsOpen by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { model.load(); model.loadMeals() }

    ModuleScaffold(
        ctx, title = stringResource(Res.string.nutrition_title), onRefresh = { model.reload() }, offlineSinceMs = model.offlineSinceMs, snackbar = snackbar,
        actions = {
            if (!model.readOnly) NxIconButton(Lucide.Target, stringResource(Res.string.nutrition_goals_title), onClick = { goalsOpen = true }, enabled = model.data != null)
        },
    ) {
        val data = model.data
        if (data == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (model.failed) {
                    NutritionError(stringResource(Res.string.nutrition_load_failed), stringResource(Res.string.nutrition_retry), { model.load() }, Modifier.padding(NexusSpace.lg))
                } else LoadingSkeleton(SkeletonKind.Cards, Modifier.align(Alignment.TopStart).padding(NexusSpace.lg))
            }
            return@ModuleScaffold
        }
        NxSegmented(
            options = listOf(0 to stringResource(Res.string.nutrition_tab_day), 1 to stringResource(Res.string.nutrition_tab_history), 2 to stringResource(Res.string.nutrition_tab_foods)),
            selected = tab, onSelect = { tab = it },
            modifier = Modifier.padding(horizontal = NexusSpace.lg).padding(top = NexusSpace.sm),
        )
        Box(Modifier.fillMaxWidth().weight(1f)) {
            when (tab) {
                0 -> DayTab(model, data, snackbar) { goalsOpen = true }
                1 -> StatsTab(model, data.today)
                else -> FoodsTab(model, data, snackbar)
            }
        }
        if (goalsOpen) GoalsDialog(model, data, snackbar) { goalsOpen = false }
    }
}

/** The web's LoadError: icon, message and an outline retry on the soft danger tint. */
@Composable
private fun NutritionError(message: String, retryLabel: String, onRetry: () -> Unit, modifier: Modifier = Modifier) {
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
