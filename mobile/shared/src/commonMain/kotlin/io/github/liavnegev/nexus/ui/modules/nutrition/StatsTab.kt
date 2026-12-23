@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.nutrition

import io.github.liavnegev.nexus.ui.kit.FitText
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.ui.text.font.FontWeight
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.theme.NexusRadius
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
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
import io.github.liavnegev.nexus.ui.modules.finance.BarChart
import io.github.liavnegev.nexus.ui.modules.finance.BarGroup
import kotlinx.datetime.LocalDate
import org.jetbrains.compose.resources.stringResource
import io.github.liavnegev.nexus.ui.rememberChoice

private val RANGES = listOf(7, 30, 90)

@Composable
internal fun StatsTab(model: NutritionModel, today: String) {
    var range by rememberChoice("nutrition.range", 7, RANGES)
    var report by remember { mutableStateOf<NutritionReport?>(null) }
    var error by remember { mutableStateOf(false) }
    // Each answer is dropped when the range changed meanwhile, so switching never shows the old numbers.
    LaunchedEffect(range) {
        report = null; error = false
        try { report = model.repo.report(range).value } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { error = true }
    }
    OnAppRefresh {
        val asked = range
        try {
            val fresh = model.repo.report(asked).value
            if (asked == range) { report = fresh; error = false }
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { if (asked == range && report == null) error = true }
    }
    val prefs = LocalDisplayPrefs.current
    val palette = nexusPalette()
    Column(Modifier.verticalScroll(rememberScrollState()).padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        NxSegmented(RANGES.map { it to stringResource(Res.string.nutrition_stats_days, it.toString()) }, range, { range = it })
        val rep = report
        if (error) Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(NexusRadius.lg)).background(palette.dangerSoft).padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(Lucide.CircleAlert, null, tint = palette.danger, modifier = Modifier.size(16.dp))
            Text(stringResource(Res.string.nutrition_err_failed), style = MaterialTheme.typography.bodyMedium, color = palette.text)
        }
        if (rep == null && !error) LoadingSkeleton(SkeletonKind.Dashboard)
        if (rep != null && rep.loggedDays == 0) NxCard { MutedText(stringResource(Res.string.nutrition_stats_empty)) }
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
            NxCard {
                CardTitle(stringResource(if (weekly) Res.string.nutrition_stats_calories_weekly else Res.string.nutrition_stats_calories_daily))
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

            NxCard {
                CardTitle(stringResource(Res.string.nutrition_stats_split))
                rep.split?.let { s ->
                    Row(Modifier.fillMaxWidth().height(12.dp).clip(RoundedCornerShape(50))) {
                        listOf("protein" to s.protein, "carbs" to s.carbs, "fat" to s.fat).forEach { (k, v) ->
                            if (v > 0) Box(Modifier.weight(v.toFloat()).height(12.dp).background(macroColor(k)))
                        }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        listOf("protein" to s.protein, "carbs" to s.carbs, "fat" to s.fat).forEach { (k, v) ->
                            val grams = when (k) { "protein" -> avg?.protein; "carbs" -> avg?.carbs; else -> avg?.fat } ?: 0.0
                            Column(Modifier.weight(1f)) {
                                Text(stringResource(when (k) { "protein" -> Res.string.nutrition_macro_protein; "carbs" -> Res.string.nutrition_macro_carbs; else -> Res.string.nutrition_macro_fat }), style = NexusType.label, color = macroColor(k))
                                Text("$v% · ${displayNumber(grams)} " + stringResource(Res.string.nutrition_grams_short), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted)
                            }
                        }
                    }
                }
                Text(stringResource(Res.string.nutrition_stats_by_meal), style = NexusType.label, color = palette.muted)
                val avgCal = avg?.calories ?: 0.0
                listOf("breakfast" to rep.meals.breakfast, "lunch" to rep.meals.lunch, "dinner" to rep.meals.dinner, "snack" to rep.meals.snack).forEach { (m, v) ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        Text(mealName(m), Modifier.weight(1.2f), style = MaterialTheme.typography.bodyMedium)
                        Column(Modifier.weight(2f)) { ProgressBar(if (avgCal > 0) (v / avgCal).toFloat() else 0f, palette.muted, height = 8) }
                        Text(kcalText(v), Modifier.weight(1.4f), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted, maxLines = 1)
                    }
                }
            }

            NxCard {
                CardTitle(stringResource(Res.string.nutrition_stats_top_foods))
                rep.topFoods.forEach { f ->
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                        Text(f.emoji ?: "🍽️")
                        Text(f.name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(if (f.count == 1) stringResource(Res.string.nutrition_times_one) else stringResource(Res.string.nutrition_times_many, f.count.toString()), style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
                        Text(kcalText(f.calories), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted)
                    }
                }
            }
            val todayText = DisplayFormat.numericDate(LocalDate.parse(today), prefs.dateFormat)
            Text(
                if (rep.averagedDays == 1) stringResource(Res.string.nutrition_stats_note_one, todayText) else stringResource(Res.string.nutrition_stats_note_many, rep.averagedDays.toString(), todayText),
                style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted,
            )
        }
    }
}

@Composable
private fun Tile(label: String, value: String, detail: String?, modifier: Modifier) {
    NxCard(modifier, spacing = 4.dp) {
        Text(label, style = NexusType.label, color = nexusPalette().muted)
        FitText(value, NexusType.cardTitle(value).merge(NexusNumbers).copy(fontSize = 22.sp, lineHeight = 28.sp))
        if (detail != null) Text(detail, style = MaterialTheme.typography.bodySmall, color = nexusPalette().muted)
    }
}

@Composable
internal fun CardTitle(text: String) {
    Text(text, style = NexusType.cardTitle(text))
}
