package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.Icon
import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.liavnegev.nexus.data.repo.NutritionDay
import io.github.liavnegev.nexus.data.repo.NutritionFood
import io.github.liavnegev.nexus.data.repo.SavedMeal
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import io.github.liavnegev.nexus.ui.modules.finance.RequestError
import io.github.liavnegev.nexus.ui.rememberChoice
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.getString
import org.jetbrains.compose.resources.stringResource

private val VIEWS = listOf("foods", "favorites", "recent", "meals")

private sealed interface Editing {
    data class Food(val food: NutritionFood?) : Editing
    data class Meal(val meal: SavedMeal?) : Editing
    data class Log(val step: FoodStep) : Editing
    data class DeleteFood(val food: NutritionFood) : Editing
    data class DeleteMeal(val meal: SavedMeal) : Editing
}

/** My foods: the user's own foods, favorites, recents and saved meals, each to log, change or star. */
@Composable
internal fun FoodsTab(model: NutritionModel, data: NutritionDay, snackbar: SnackbarHostState) {
    val scope = rememberCoroutineScope()
    val language = LocalUiLanguage.current
    var view by rememberChoice("nutrition.foods.view", "foods", VIEWS)
    var filter by remember { mutableStateOf("") }
    var editing by remember { mutableStateOf<Editing?>(null) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<RequestError?>(null) }
    val writable = !model.readOnly
    val copyName = stringResource(Res.string.nutrition_copy_name, "\u0001")
    val meals = model.meals

    fun run(done: (() -> Unit)? = null, block: suspend () -> RequestError?) {
        if (busy) return
        busy = true
        scope.launch { error = block(); busy = false; if (error == null) done?.invoke() }
    }
    fun added(slot: String) {
        scope.launch {
            val name = getString(when (slot) { "breakfast" -> Res.string.nutrition_meal_breakfast; "lunch" -> Res.string.nutrition_meal_lunch; "dinner" -> Res.string.nutrition_meal_dinner; else -> Res.string.nutrition_meal_snack })
            snackbar.showSnackbar(getString(Res.string.nutrition_added_to, name))
        }
    }
    // The name keeps room for the word "copy" within what the server takes.
    fun copyOf(name: String) = copyName.replace("\u0001", name.take(NAME_MAX - copyName.length))

    val picks = remember(data, meals, language, view) {
        when (view) {
            "foods" -> data.foods.map { RecentRow.Food(ownPick(it)) }
            "favorites" -> favoritePicks(data, language).map { RecentRow.Food(it) } + meals.orEmpty().filter { it.favorite }.map { RecentRow.Meal(it) }
            "recent" -> recentRows(data, meals.orEmpty(), language)
            else -> meals.orEmpty().map { RecentRow.Meal(it) }
        }
    }
    val shown = remember(picks, filter) {
        picks.filter { r ->
            when (r) {
                is RecentRow.Food -> matchesFilter(filter, r.pick.filterTexts())
                is RecentRow.Meal -> matchesFilter(filter, listOf(r.meal.name) + r.meal.items.flatMap { listOf(it.name, it.names?.he, it.names?.en) })
            }
        }
    }

    @Composable
    fun foodRow(pick: FoodPick) {
        val own = pick.own
        val open = { editing = if (own != null && view == "foods") Editing.Food(own) else Editing.Log(FoodStep.Amount(pick)) }
        ListRow(onOpen = open.takeIf { writable }, text = { FoodText(pick, it) }) {
            if (own != null || pick.base != null) StarButton(model.isStarred(pick), pick.name, enabled = writable && !busy) { on -> run { model.star(pick, on) } }
            if (own != null && writable) RowMenu(
                pick.name,
                listOf(
                    RowAction(stringResource(Res.string.nutrition_log), Lucide.Plus) { editing = Editing.Log(FoodStep.Amount(pick)) },
                    RowAction(stringResource(Res.string.nutrition_edit), Lucide.Pencil) { editing = Editing.Food(own) },
                    RowAction(stringResource(Res.string.nutrition_duplicate), Lucide.Copy) { run { model.mutate { model.repo.duplicateFood(own.id, copyOf(own.name), it) } } },
                    RowAction(stringResource(Res.string.nutrition_delete), Lucide.Trash2, danger = true) { error = null; editing = Editing.DeleteFood(own) },
                ),
            )
        }
    }

    @Composable
    fun mealRow(m: SavedMeal) {
        ListRow(onOpen = { editing = Editing.Log(FoodStep.Portions(m)) }.takeIf { writable }, text = { MealText(m, it) }) {
            NxIconButton(Lucide.Plus, stringResource(Res.string.nutrition_meal_log_now, m.name), enabled = writable && !busy, tint = nexusPalette().accent, onClick = {
                val slot = mealNow()
                run({ added(slot) }) { model.logMeal(m, slot, 1.0) }
            })
            StarButton(m.favorite, m.name, enabled = writable && !busy) { on -> run { model.mutateMeals { model.repo.setMealFavorite(m.id, on) } } }
            if (writable) RowMenu(
                m.name,
                listOf(
                    RowAction(stringResource(Res.string.nutrition_edit), Lucide.Pencil) { editing = Editing.Meal(m) },
                    RowAction(stringResource(Res.string.nutrition_duplicate), Lucide.Copy) { run { model.mutateMeals { model.repo.duplicateMeal(m.id, copyOf(m.name)) } } },
                    RowAction(stringResource(Res.string.nutrition_delete), Lucide.Trash2, danger = true) { error = null; editing = Editing.DeleteMeal(m) },
                ),
            )
        }
    }

    LazyColumn(contentPadding = PaddingValues(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        item("head") {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                NxSegmented(
                    listOf("foods" to stringResource(Res.string.nutrition_view_foods), "favorites" to stringResource(Res.string.nutrition_favorites), "recent" to stringResource(Res.string.nutrition_recents), "meals" to stringResource(Res.string.nutrition_view_meals)),
                    view, { view = it; error = null },
                )
                if (view == "foods") MutedText(stringResource(Res.string.nutrition_foods_hint))
                if (writable && view == "foods") NxButton(stringResource(Res.string.nutrition_foods_new), { editing = Editing.Food(null) }, icon = Lucide.Plus)
                if (writable && view == "meals") NxButton(stringResource(Res.string.nutrition_meal_new), { editing = Editing.Meal(null) }, icon = Lucide.Plus)
                if (picks.isNotEmpty()) NxTextField(
                    filter, { filter = it }, Modifier.fillMaxWidth(), placeholder = stringResource(Res.string.nutrition_filter),
                    leadingIcon = { Icon(Lucide.Search, null, tint = nexusPalette().muted, modifier = Modifier.size(18.dp)) },
                    trailingIcon = if (filter.isNotEmpty()) ({ NxIconButton(Lucide.X, stringResource(Res.string.nutrition_clear), onClick = { filter = "" }, tint = nexusPalette().muted, needsServer = false) }) else null,
                )
                if (editing == null) error?.let { ErrorLine(errorText(it)) }
            }
        }
        if (shown.isEmpty()) item("empty") {
            when {
                view == "meals" && meals == null && model.mealsFailed -> ErrorLine(stringResource(Res.string.nutrition_load_failed), onRetry = { model.loadMeals() })
                view == "meals" && meals == null -> BusyMark(stringResource(Res.string.nutrition_loading), 56.dp)
                else -> NxCard {
                    MutedText(
                        stringResource(
                            when {
                                picks.isNotEmpty() -> Res.string.nutrition_filter_none
                                view == "foods" -> Res.string.nutrition_foods_empty
                                view == "favorites" -> Res.string.nutrition_favorites_empty
                                view == "recent" -> Res.string.nutrition_recents_empty
                                else -> Res.string.nutrition_meals_empty
                            },
                        ),
                    )
                }
            }
        } else item("list") {
            NxCard(padding = PaddingValues(0.dp), spacing = 0.dp) {
                shown.forEachIndexed { i, r ->
                    if (i > 0) NxDivider()
                    when (r) { is RecentRow.Food -> foodRow(r.pick); is RecentRow.Meal -> mealRow(r.meal) }
                }
            }
        }
        if (shown.mapNotNull { (it as? RecentRow.Food)?.pick }.anyOff()) item("off") { OffNotice() }
    }

    when (val e = editing) {
        null -> {}
        is Editing.Food -> FoodSheet(model, e.food) { editing = null }
        is Editing.Meal -> MealEditor(model, data, e.meal) { editing = null }
        is Editing.Log -> AddFoodSheet(model, data, remember(e) { mealNow() }, e.step, onLogged = { added(it) }) { editing = null }
        is Editing.DeleteFood -> DeleteDialog(e.food.name, error, busy, { editing = null; error = null }) {
            run({ editing = null }) { model.mutate { model.repo.deleteFood(e.food.id, it) } }
        }
        is Editing.DeleteMeal -> DeleteDialog(e.meal.name, error, busy, { editing = null; error = null }) {
            run({ editing = null }) { model.mutateMeals { model.repo.deleteMeal(e.meal.id) } }
        }
    }
}

@Composable
private fun DeleteDialog(name: String, error: RequestError?, busy: Boolean, onCancel: () -> Unit, onConfirm: () -> Unit) = ConfirmDialog(
    stringResource(Res.string.nutrition_delete_title, name), stringResource(Res.string.nutrition_delete_body), stringResource(Res.string.nutrition_delete),
    onCancel, error = error?.let { errorText(it) }, enabled = !busy, onConfirm = onConfirm,
)

private fun mealNow(): String = mealForHour(kotlin.time.Clock.System.now().toLocalDateTime(TimeZone.currentSystemDefault()).hour)

/** A row with its buttons beside the text, or under it on a narrow phone or with a large font. */
@Composable
private fun ListRow(onOpen: (() -> Unit)?, text: @Composable (Modifier) -> Unit, actions: @Composable () -> Unit) {
    Column(Modifier.fillMaxWidth().then(if (onOpen != null) Modifier.clickable(onClick = onOpen) else Modifier).padding(start = 16.dp, end = 4.dp, top = 8.dp, bottom = 8.dp)) {
        BesideOrBelow(action = { Row(verticalAlignment = Alignment.CenterVertically) { actions() } }, content = text)
    }
}
