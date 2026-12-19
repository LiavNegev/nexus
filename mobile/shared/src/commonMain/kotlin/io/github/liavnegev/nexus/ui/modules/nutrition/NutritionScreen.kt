@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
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
import io.github.liavnegev.nexus.data.repo.NutritionRepository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import org.jetbrains.compose.resources.stringResource

/** Native Nutrition page (ADR-025): the day with its meals, history/stats, the food library and goals. Private module. */
@Composable
fun NutritionScreen(ctx: ModuleContext) {
    val repo = ctx.repo ?: return
    val scope = rememberCoroutineScope()
    val model = remember { NutritionModel(NutritionRepository(repo, ctx.instanceId), scope, readOnly = false) }
    val snackbar = remember { SnackbarHostState() }
    var tab by remember { mutableStateOf(0) }
    var goalsOpen by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) { model.load() }

    ModuleScaffold(
        ctx, stringResource(Res.string.nutrition_title), offlineSinceMs = model.offlineSinceMs, snackbar = snackbar,
        actions = {
            if (!model.readOnly) TextButton(onClick = { goalsOpen = true }, enabled = model.data != null) { Text(stringResource(Res.string.nutrition_goals_title)) }
        },
    ) {
        val data = model.data
        if (data == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (model.failed) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        Text(stringResource(Res.string.nutrition_load_failed))
                        Button(onClick = { model.load() }) { Text(stringResource(Res.string.nutrition_retry)) }
                    }
                } else CircularProgressIndicator()
            }
            return@ModuleScaffold
        }
        TabRow(selectedTabIndex = tab) {
            Tab(tab == 0, { tab = 0 }, text = { Text(stringResource(Res.string.nutrition_tab_day)) })
            Tab(tab == 1, { tab = 1 }, text = { Text(stringResource(Res.string.nutrition_tab_history)) })
            Tab(tab == 2, { tab = 2 }, text = { Text(stringResource(Res.string.nutrition_tab_foods)) })
        }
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
