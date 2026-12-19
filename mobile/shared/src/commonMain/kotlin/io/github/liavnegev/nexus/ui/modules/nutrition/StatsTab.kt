@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.NutritionReport
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.NexusCard
import io.github.liavnegev.nexus.ui.modules.finance.BarChart
import io.github.liavnegev.nexus.ui.modules.finance.BarGroup
import kotlinx.datetime.LocalDate
import org.jetbrains.compose.resources.stringResource

private val RANGES = listOf(7, 30, 90)

@Composable
internal fun StatsTab(model: NutritionModel, today: String) {
    var range by remember { mutableStateOf(7) }
    var report by remember { mutableStateOf<NutritionReport?>(null) }
    var error by remember { mutableStateOf(false) }
    // Each answer is dropped when the range changed meanwhile, so switching never shows the old numbers.
    LaunchedEffect(range) {
        report = null; error = false
        try { report = model.repo.report(range).value } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { error = true }
    }
    val prefs = LocalDisplayPrefs.current
    val palette = nexusPalette()
    Column(Modifier.verticalScroll(rememberScrollState()).padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            RANGES.forEach { r -> FilterChip(range == r, { range = r }, label = { Text(stringResource(Res.string.nutrition_stats_days, r.toString())) }) }
        }
        val rep = report
        if (error) Text(stringResource(Res.string.nutrition_err_failed), color = MaterialTheme.colorScheme.error)
        if (rep == null && !error) Text(stringResource(Res.string.nutrition_loading), color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (rep != null && rep.loggedDays == 0) Text(stringResource(Res.string.nutrition_stats_empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (rep != null && rep.loggedDays > 0) {
            val avg = rep.average
            val goals = rep.goals
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                Tile(stringResource(Res.string.nutrition_stats_avg_calories), displayNumber(avg?.calories ?: 0.0), goals?.calories?.let { stringResource(Res.string.nutrition_goal_is, displayNumber(it)) } ?: stringResource(Res.string.nutrition_kcal_unit), Modifier.weight(1f))
                Tile(stringResource(Res.string.nutrition_stats_avg_protein), displayNumber(avg?.protein ?: 0.0) + " " + stringResource(Res.string.nutrition_grams_short), goals?.protein?.let { stringResource(Res.string.nutrition_goal_is, displayNumber(it)) }, Modifier.weight(1f))
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                Tile(
                    stringResource(Res.string.nutrition_stats_logged), stringResource(Res.string.nutrition_logged_value, rep.loggedDays.toString(), range.toString()),
                    stringResource(when (rep.streak) { 0 -> Res.string.nutrition_streak_none; 1 -> Res.string.nutrition_streak_one; else -> Res.string.nutrition_streak_many }, rep.streak.toString()).let { it },
                    Modifier.weight(1f),
                )
                Tile(
                    stringResource(Res.string.nutrition_stats_on_goal),
                    if (rep.onGoalDays == null) "–" else stringResource(Res.string.nutrition_logged_value, rep.onGoalDays.toString(), rep.averagedDays.toString()),
                    stringResource(if (rep.onGoalDays == null) Res.string.nutrition_stats_no_goal else Res.string.nutrition_stats_on_goal_hint), Modifier.weight(1f),
                )
            }

            val weekly = range == 90
            val points = if (weekly) weeklyTotals(rep.days, today) else rep.days
            val weekOf = stringResource(Res.string.nutrition_week_of, "%s")
            val groups = points.map { p ->
                val date = LocalDate.parse(p.day)
                val numeric = DisplayFormat.numericDate(date, prefs.dateFormat)
                BarGroup(
                    p.day, if (range == 7) stringResource(WD_SHORT[weekdayIndex(p.day)]) else numeric,
                    if (weekly) weekOf.replace("%s", numeric) else stringResource(WD_SHORT[weekdayIndex(p.day)]) + " " + numeric,
                    listOf(p.calories),
                )
            }
            val goalCal = goals?.calories
            val leftText = stringResource(Res.string.nutrition_left, "%s")
            val overText = stringResource(Res.string.nutrition_over, "%s")
            NexusCard(title = stringResource(if (weekly) Res.string.nutrition_stats_calories_weekly else Res.string.nutrition_stats_calories_daily)) {
                BarChart(
                    groups, listOf(palette.accent), listOf(""),
                    formatValue = { v: Double -> displayNumber(v) },
                    formatAxis = { displayNumber(it) },
                    readoutIdle = stringResource(Res.string.nutrition_chart_hint),
                    footer = if (goalCal != null) ({ g ->
                        val v = g.values[0]
                        if (v <= 0) null else { val diff = kotlin.math.floor(v - goalCal + 0.5).toInt(); if (diff >= 0) overText.replace("%s", displayNumber(diff.toDouble())) else leftText.replace("%s", displayNumber((-diff).toDouble())) }
                    }) else null,
                )
            }

            NexusCard(title = stringResource(Res.string.nutrition_stats_split)) {
                rep.split?.let { s ->
                    Row(Modifier.fillMaxWidth().height(12.dp)) {
                        listOf("protein" to s.protein, "carbs" to s.carbs, "fat" to s.fat).forEach { (k, v) ->
                            if (v > 0) androidx.compose.foundation.layout.Box(Modifier.weight(v.toFloat()).height(12.dp).androidxBackground(macroColor(k)))
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        listOf("protein" to s.protein, "carbs" to s.carbs, "fat" to s.fat).forEach { (k, v) ->
                            val grams = when (k) { "protein" -> avg?.protein; "carbs" -> avg?.carbs; else -> avg?.fat } ?: 0.0
                            Column(Modifier.weight(1f)) {
                                Text(stringResource(when (k) { "protein" -> Res.string.nutrition_macro_protein; "carbs" -> Res.string.nutrition_macro_carbs; else -> Res.string.nutrition_macro_fat }), style = MaterialTheme.typography.labelLarge, color = macroColor(k))
                                Text("$v% · ${displayNumber(grams)} " + stringResource(Res.string.nutrition_grams_short), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
                Text(stringResource(Res.string.nutrition_stats_by_meal), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                val avgCal = avg?.calories ?: 0.0
                listOf("breakfast" to rep.meals.breakfast, "lunch" to rep.meals.lunch, "dinner" to rep.meals.dinner, "snack" to rep.meals.snack).forEach { (m, v) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        Text(mealName(m), Modifier.weight(1.2f), style = MaterialTheme.typography.bodyMedium)
                        Column(Modifier.weight(2f)) { ProgressBar(if (avgCal > 0) (v / avgCal).toFloat() else 0f, palette.muted, height = 8) }
                        Text(kcalText(v), Modifier.weight(1.4f), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                    }
                }
            }

            NexusCard(title = stringResource(Res.string.nutrition_stats_top_foods)) {
                rep.topFoods.forEach { f ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        Text(f.emoji ?: "🍽️")
                        Text(f.name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(if (f.count == 1) stringResource(Res.string.nutrition_times_one) else stringResource(Res.string.nutrition_times_many, f.count.toString()), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(kcalText(f.calories), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            val todayText = DisplayFormat.numericDate(LocalDate.parse(today), prefs.dateFormat)
            Text(
                if (rep.averagedDays == 1) stringResource(Res.string.nutrition_stats_note_one, todayText) else stringResource(Res.string.nutrition_stats_note_many, rep.averagedDays.toString(), todayText),
                style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

@Composable
private fun Tile(label: String, value: String, detail: String?, modifier: Modifier) {
    NexusCard(modifier) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.titleLarge.merge(NexusNumbers))
        if (detail != null) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

private fun Modifier.androidxBackground(c: androidx.compose.ui.graphics.Color) = this.then(Modifier.background(c))
