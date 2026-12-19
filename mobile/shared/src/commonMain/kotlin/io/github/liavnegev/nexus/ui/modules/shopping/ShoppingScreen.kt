@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.shopping

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.liavnegev.nexus.data.DisplayFormat
import io.github.liavnegev.nexus.data.repo.ShopCategory
import io.github.liavnegev.nexus.data.repo.ShopItem
import io.github.liavnegev.nexus.data.repo.ShopItemState
import io.github.liavnegev.nexus.data.repo.ShoppingData
import io.github.liavnegev.nexus.data.repo.ShoppingRepository
import io.github.liavnegev.nexus.resources.Res
import io.github.liavnegev.nexus.resources.loading
import io.github.liavnegev.nexus.resources.m1_cancel
import io.github.liavnegev.nexus.resources.m1_save
import io.github.liavnegev.nexus.resources.module_shopping
import io.github.liavnegev.nexus.resources.retry
import io.github.liavnegev.nexus.resources.shopping_add
import io.github.liavnegev.nexus.resources.shopping_add_placeholder
import io.github.liavnegev.nexus.resources.shopping_add_to_list
import io.github.liavnegev.nexus.resources.shopping_cycle_fixed
import io.github.liavnegev.nexus.resources.shopping_cycle_help
import io.github.liavnegev.nexus.resources.shopping_cycle_label
import io.github.liavnegev.nexus.resources.shopping_cycle_learned
import io.github.liavnegev.nexus.resources.shopping_cycle_learning
import io.github.liavnegev.nexus.resources.shopping_cycle_none
import io.github.liavnegev.nexus.resources.shopping_days_n
import io.github.liavnegev.nexus.resources.shopping_days_one
import io.github.liavnegev.nexus.resources.shopping_days_two
import io.github.liavnegev.nexus.resources.shopping_delete
import io.github.liavnegev.nexus.resources.shopping_delete_confirm
import io.github.liavnegev.nexus.resources.shopping_delete_section_confirm
import io.github.liavnegev.nexus.resources.shopping_due_at
import io.github.liavnegev.nexus.resources.shopping_edit
import io.github.liavnegev.nexus.resources.shopping_edit_section
import io.github.liavnegev.nexus.resources.shopping_edit_title
import io.github.liavnegev.nexus.resources.shopping_emoji
import io.github.liavnegev.nexus.resources.shopping_emoji_help
import io.github.liavnegev.nexus.resources.shopping_empty_catalog
import io.github.liavnegev.nexus.resources.shopping_empty_list
import io.github.liavnegev.nexus.resources.shopping_empty_store
import io.github.liavnegev.nexus.resources.shopping_error
import io.github.liavnegev.nexus.resources.shopping_exit_store_mode
import io.github.liavnegev.nexus.resources.shopping_finish
import io.github.liavnegev.nexus.resources.shopping_finish_hint
import io.github.liavnegev.nexus.resources.shopping_last_bought
import io.github.liavnegev.nexus.resources.shopping_move_down
import io.github.liavnegev.nexus.resources.shopping_move_up
import io.github.liavnegev.nexus.resources.shopping_name
import io.github.liavnegev.nexus.resources.shopping_name_taken
import io.github.liavnegev.nexus.resources.shopping_never_bought
import io.github.liavnegev.nexus.resources.shopping_new_section
import io.github.liavnegev.nexus.resources.shopping_no_matches
import io.github.liavnegev.nexus.resources.shopping_no_section
import io.github.liavnegev.nexus.resources.shopping_on_list
import io.github.liavnegev.nexus.resources.shopping_pending_sync
import io.github.liavnegev.nexus.resources.shopping_quantity
import io.github.liavnegev.nexus.resources.shopping_remaining
import io.github.liavnegev.nexus.resources.shopping_remove
import io.github.liavnegev.nexus.resources.shopping_search
import io.github.liavnegev.nexus.resources.shopping_section
import io.github.liavnegev.nexus.resources.shopping_sections_hint
import io.github.liavnegev.nexus.resources.shopping_still_have
import io.github.liavnegev.nexus.resources.shopping_store_mode
import io.github.liavnegev.nexus.resources.shopping_suggestions
import io.github.liavnegev.nexus.resources.shopping_suggestions_hint
import io.github.liavnegev.nexus.resources.shopping_tab_catalog
import io.github.liavnegev.nexus.resources.shopping_tab_list
import io.github.liavnegev.nexus.resources.shopping_tab_sections
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.NexusCard
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import io.github.liavnegev.nexus.ui.modules.ModuleScaffold
import io.github.liavnegev.nexus.ui.modules.m1.M1Access
import io.github.liavnegev.nexus.ui.modules.m1.M1Confirm
import io.github.liavnegev.nexus.ui.modules.m1.M1Dropdown
import io.github.liavnegev.nexus.ui.modules.m1.M1ErrorBanner
import io.github.liavnegev.nexus.ui.modules.m1.SharedBanner
import io.github.liavnegev.nexus.ui.modules.m1.rememberM1Access
import io.github.liavnegev.nexus.ui.parseInstantOrNull
import kotlinx.coroutines.delay
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.stringResource

private const val REFRESH_MS = 10_000L
private const val RETRY_MS = 5_000L

/** Native Shopping page (ADR-025): the list by store section, the catalog with reminders, and the sections. */
@Composable
fun ShoppingScreen(ctx: ModuleContext) {
    val scope = rememberCoroutineScope()
    val model = remember(ctx.instanceId) { ShoppingModel(scope, ShoppingRepository(ctx.repo!!, ctx.instanceId)) }
    val access = rememberM1Access(ctx)
    var tab by rememberSaveable { mutableStateOf(0) }
    var storeMode by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(model) { model.refresh() }
    // Other people may edit the same list: ask again while the page is open (ADR-022).
    LaunchedEffect(model) {
        while (true) {
            delay(REFRESH_MS)
            if (model.pending.isEmpty()) model.refresh()
        }
    }
    LaunchedEffect(model, model.pending.size) {
        while (model.pending.isNotEmpty()) {
            delay(RETRY_MS)
            model.flush()
        }
    }

    val tabs = if (access.canEdit) listOf(0, 1, 2) else listOf(0, 1)
    val data = model.data
    ModuleScaffold(
        ctx,
        title = stringResource(Res.string.module_shopping),
        offlineSinceMs = model.offlineSinceMs,
        actions = {
            TextButton(onClick = { storeMode = !storeMode; tab = 0 }) {
                Text(stringResource(if (storeMode) Res.string.shopping_exit_store_mode else Res.string.shopping_store_mode))
            }
        },
    ) {
        SharedBanner(access)
        if (model.pending.isNotEmpty()) {
            Surface(color = nexusPalette().warningSoft, modifier = Modifier.fillMaxWidth()) {
                Text(
                    stringResource(Res.string.shopping_pending_sync, model.pending.size),
                    style = MaterialTheme.typography.labelLarge,
                    modifier = Modifier.padding(horizontal = NexusSpace.lg, vertical = NexusSpace.sm),
                )
            }
        }
        if (!storeMode) {
            Row(Modifier.padding(horizontal = NexusSpace.lg, vertical = NexusSpace.sm), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                for (t in tabs) {
                    FilterChip(
                        selected = tab == t,
                        onClick = { tab = t },
                        label = { Text(stringResource(listOf(Res.string.shopping_tab_list, Res.string.shopping_tab_catalog, Res.string.shopping_tab_sections)[t])) },
                    )
                }
            }
        }
        PullToRefreshBox(isRefreshing = model.loading, onRefresh = { model.refresh() }, modifier = Modifier.weight(1f)) {
            when {
                data == null && model.loadFailed -> LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg)) {
                    item { M1ErrorBanner(stringResource(Res.string.shopping_error), onRetry = { model.refresh() }) }
                }
                data == null -> LazyColumn(Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg)) {
                    item { Text(stringResource(Res.string.loading), color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                storeMode || tab == 0 -> ListTab(model, data, access, storeMode)
                tab == 1 -> CatalogTab(model, data, access)
                else -> SectionsTab(model, data)
            }
        }
        val inCart = if (data == null) 0 else ShoppingLogic.inCartCount(data)
        if (data != null && inCart > 0 && access.canEdit && (storeMode || tab == 0)) FinishBar(model, data, inCart)
    }
}

@Composable
private fun errorText(e: ShopError) = stringResource(if (e == ShopError.NameTaken) Res.string.shopping_name_taken else Res.string.shopping_error)

@Composable
private fun FinishBar(model: ShoppingModel, data: ShoppingData, inCart: Int) {
    Surface(tonalElevation = 3.dp, modifier = Modifier.fillMaxWidth()) {
        Row(Modifier.padding(NexusSpace.md), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            Column(Modifier.weight(1f)) {
                Text(
                    stringResource(Res.string.shopping_remaining, ShoppingLogic.onListCount(data) - inCart, inCart),
                    style = MaterialTheme.typography.labelLarge.merge(NexusNumbers),
                )
                Text(stringResource(Res.string.shopping_finish_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Button(onClick = { model.run { finish() } }, enabled = !model.busy && model.pending.isEmpty()) {
                Text(stringResource(Res.string.shopping_finish, inCart))
            }
        }
    }
}

// ---------------------------------------------------------------- list

@Composable
private fun ListTab(model: ShoppingModel, data: ShoppingData, access: M1Access, storeMode: Boolean) {
    val groups = ShoppingLogic.groups(data)
    val due = ShoppingLogic.due(data)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg),
    ) {
        if (!storeMode && access.canEdit) item { AddForm(model, data) }
        model.error?.let { e -> item { M1ErrorBanner(errorText(e)) } }
        if (!storeMode && access.canEdit && due.isNotEmpty()) item { Suggestions(model, due) }
        if (groups.isEmpty()) {
            item {
                NexusCard { Text(stringResource(if (storeMode) Res.string.shopping_empty_store else Res.string.shopping_empty_list), color = MaterialTheme.colorScheme.onSurfaceVariant) }
            }
        }
        for (group in groups) {
            item(key = group.category?.id ?: "none") {
                Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    Text(
                        listOfNotNull(group.category?.displayEmoji, group.category?.name ?: stringResource(Res.string.shopping_no_section)).joinToString(" "),
                        style = if (storeMode) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    NexusCard {
                        group.items.forEachIndexed { i, item ->
                            if (i > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                            ItemRow(item, large = storeMode, canEdit = access.canEdit, canRemove = access.canEdit && !storeMode, model = model)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ItemRow(item: ShopItem, large: Boolean, canEdit: Boolean, canRemove: Boolean, model: ShoppingModel) {
    val checked = item.state == ShopItemState.IN_CART
    Row(
        Modifier.fillMaxWidth()
            .clickable(enabled = canEdit) { model.setItemState(item.id, if (checked) ShopItemState.NEEDED else ShopItemState.IN_CART) },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm),
    ) {
        // Checked is drawn in the text colour, not orange: orange is kept for the main action.
        Checkbox(
            checked = checked,
            onCheckedChange = null,
            enabled = canEdit,
            colors = CheckboxDefaults.colors(
                checkedColor = MaterialTheme.colorScheme.onSurface,
                checkmarkColor = MaterialTheme.colorScheme.surface,
                uncheckedColor = MaterialTheme.colorScheme.onSurfaceVariant,
            ),
        )
        item.displayEmoji?.let { Text(it, fontSize = if (large) 24.sp else 20.sp, modifier = Modifier.alpha(if (checked) 0.5f else 1f)) }
        Text(
            item.name,
            style = if (large) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyLarge,
            color = if (checked) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface,
            textDecoration = if (checked) TextDecoration.LineThrough else null,
            modifier = Modifier.weight(1f).padding(vertical = if (large) NexusSpace.md else NexusSpace.sm),
        )
        item.quantity?.let {
            Surface(color = MaterialTheme.colorScheme.surfaceVariant, shape = MaterialTheme.shapes.small) {
                Text(it, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(horizontal = NexusSpace.sm, vertical = 2.dp))
            }
        }
        if (canRemove) {
            val label = stringResource(Res.string.shopping_remove)
            // The cross alone says nothing to a screen reader: the label travels as its description.
            TextButton(onClick = { model.setItemState(item.id, ShopItemState.OFF) }, modifier = Modifier.semanticsLabel(label + ": " + item.name)) {
                Text("✕", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
    }
}

@Composable
private fun AddForm(model: ShoppingModel, data: ShoppingData) {
    var name by rememberSaveable { mutableStateOf("") }
    var quantity by rememberSaveable { mutableStateOf("") }
    var categoryId by rememberSaveable { mutableStateOf<String?>(null) }
    val known = ShoppingLogic.known(data, name)
    val none = stringResource(Res.string.shopping_no_section)
    val chosen = if (known != null) known.categoryId else categoryId
    val submit = {
        if (name.isNotBlank() && !model.busy) {
            model.run(onDone = { ok -> if (ok) { name = ""; quantity = "" } }) {
                add(name.trim(), quantity.trim().ifEmpty { null }, categoryId, knownName = known != null)
            }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
        OutlinedTextField(
            value = name,
            onValueChange = { if (it.length <= 80) name = it },
            placeholder = { Text(stringResource(Res.string.shopping_add_placeholder)) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(
                value = quantity,
                onValueChange = { if (it.length <= 40) quantity = it },
                placeholder = { Text(stringResource(Res.string.shopping_quantity)) },
                singleLine = true,
                modifier = Modifier.weight(0.4f),
            )
            M1Dropdown(
                selectedLabel = data.categories.firstOrNull { it.id == chosen }?.let { listOfNotNull(it.displayEmoji, it.name).joinToString(" ") } ?: none,
                options = listOf("" to none) + data.categories.map { it.id to listOfNotNull(it.displayEmoji, it.name).joinToString(" ") },
                onSelect = { categoryId = it.ifEmpty { null } },
                enabled = known == null,
                modifier = Modifier.weight(0.6f),
            )
        }
        Button(onClick = { submit() }, enabled = name.isNotBlank() && !model.busy, modifier = Modifier.fillMaxWidth()) { Text(stringResource(Res.string.shopping_add)) }
    }
}

@Composable
private fun lastBoughtText(iso: String?): String {
    val prefs = LocalDisplayPrefs.current
    val date = parseInstantOrNull(iso)?.toLocalDateTime(TimeZone.currentSystemDefault())?.date
    return if (date == null) stringResource(Res.string.shopping_never_bought)
    else stringResource(Res.string.shopping_last_bought, DisplayFormat.numericDate(date, prefs.dateFormat, withYear = true))
}

@Composable
private fun Suggestions(model: ShoppingModel, due: List<ShopItem>) {
    NexusCard(title = stringResource(Res.string.shopping_suggestions)) {
        Text(stringResource(Res.string.shopping_suggestions_hint), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        due.forEach { item ->
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
                Text(listOfNotNull(item.displayEmoji, item.name).joinToString(" "), style = MaterialTheme.typography.bodyLarge)
                if (item.lastPurchasedAt != null) Text(lastBoughtText(item.lastPurchasedAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    OutlinedButton(onClick = { model.run { snooze(item.id) } }, enabled = !model.busy) { Text(stringResource(Res.string.shopping_still_have)) }
                    Button(onClick = { model.setItemState(item.id, ShopItemState.NEEDED) }) { Text(stringResource(Res.string.shopping_add_to_list)) }
                }
            }
        }
    }
}

// ---------------------------------------------------------------- catalog

@Composable
private fun daysText(n: Int): String = when (n) {
    1 -> stringResource(Res.string.shopping_days_one)
    2 -> stringResource(Res.string.shopping_days_two)
    else -> stringResource(Res.string.shopping_days_n, n)
}

@Composable
private fun cycleText(item: ShopItem): String = when {
    item.fixedCycleDays != null -> stringResource(Res.string.shopping_cycle_fixed, daysText(item.fixedCycleDays))
    item.learnedCycleDays != null -> stringResource(Res.string.shopping_cycle_learned, daysText(item.learnedCycleDays))
    item.purchaseCount > 0 -> stringResource(Res.string.shopping_cycle_learning, minOf(item.purchaseCount, 3))
    else -> stringResource(Res.string.shopping_cycle_none)
}

@Composable
private fun CatalogTab(model: ShoppingModel, data: ShoppingData, access: M1Access) {
    var query by rememberSaveable { mutableStateOf("") }
    var editing by remember { mutableStateOf<ShopItem?>(null) }
    val items = ShoppingLogic.search(data.items, query).sortedBy { it.name.lowercase() }
    val sectionNames = data.categories.associate { it.id to it.name }
    val noSection = stringResource(Res.string.shopping_no_section)
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.sm),
    ) {
        item {
            OutlinedTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = { Text(stringResource(Res.string.shopping_search)) },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        model.error?.let { e -> item { M1ErrorBanner(errorText(e)) } }
        if (items.isEmpty()) {
            item { NexusCard { Text(stringResource(if (data.items.isEmpty()) Res.string.shopping_empty_catalog else Res.string.shopping_no_matches), color = MaterialTheme.colorScheme.onSurfaceVariant) } }
        }
        items(items, key = { it.id }) { item ->
            Row(
                Modifier.fillMaxWidth().clickable(enabled = access.canEdit) { editing = item }.padding(vertical = NexusSpace.xs),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm),
            ) {
                Text(item.displayEmoji ?: "", fontSize = 20.sp)
                Column(Modifier.weight(1f)) {
                    Text(item.name, style = MaterialTheme.typography.bodyLarge)
                    Text(item.categoryId?.let { sectionNames[it] } ?: noSection, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    val reminder = if (item.dueAt != null && item.state == ShopItemState.OFF) " · " + stringResource(Res.string.shopping_due_at, dateText(item.dueAt)) else ""
                    Text(
                        cycleText(item) + " · " + lastBoughtText(item.lastPurchasedAt) + reminder,
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (item.state == ShopItemState.OFF) {
                    if (access.canEdit) OutlinedButton(onClick = { model.setItemState(item.id, ShopItemState.NEEDED) }) { Text(stringResource(Res.string.shopping_add_to_list)) }
                } else {
                    Text(stringResource(Res.string.shopping_on_list), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
    editing?.let { ItemDialog(it, model, data) { editing = null } }
}

@Composable
private fun dateText(iso: String): String {
    val prefs = LocalDisplayPrefs.current
    val date = parseInstantOrNull(iso)?.toLocalDateTime(TimeZone.currentSystemDefault())?.date ?: return ""
    return DisplayFormat.numericDate(date, prefs.dateFormat, withYear = true)
}

@Composable
private fun ItemDialog(item: ShopItem, model: ShoppingModel, data: ShoppingData, onClose: () -> Unit) {
    var name by remember(item.id) { mutableStateOf(item.name) }
    var emoji by remember(item.id) { mutableStateOf(item.emoji ?: "") }
    var categoryId by remember(item.id) { mutableStateOf(item.categoryId) }
    var cycle by remember(item.id) { mutableStateOf(item.fixedCycleDays?.toString() ?: "") }
    var confirmDelete by remember { mutableStateOf(false) }
    val none = stringResource(Res.string.shopping_no_section)
    val cycleValue = cycle.trim().toIntOrNull()?.takeIf { it in 1..730 }
    val valid = name.isNotBlank() && (cycle.isBlank() || cycleValue != null)

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(Res.string.shopping_edit_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                OutlinedTextField(name, { if (it.length <= 80) name = it }, label = { Text(stringResource(Res.string.shopping_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(
                    emoji, { if (it.length <= 16) emoji = it }, label = { Text(stringResource(Res.string.shopping_emoji)) },
                    placeholder = { Text(item.displayEmoji ?: "") }, supportingText = { Text(stringResource(Res.string.shopping_emoji_help)) },
                    singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                Text(stringResource(Res.string.shopping_section), style = MaterialTheme.typography.labelLarge)
                M1Dropdown(
                    selectedLabel = data.categories.firstOrNull { it.id == categoryId }?.let { listOfNotNull(it.displayEmoji, it.name).joinToString(" ") } ?: none,
                    options = listOf("" to none) + data.categories.map { it.id to listOfNotNull(it.displayEmoji, it.name).joinToString(" ") },
                    onSelect = { categoryId = it.ifEmpty { null } },
                )
                OutlinedTextField(
                    cycle, { cycle = it.filter(Char::isDigit).take(3) }, label = { Text(stringResource(Res.string.shopping_cycle_label)) },
                    placeholder = { Text(item.learnedCycleDays?.toString() ?: "") }, supportingText = { Text(stringResource(Res.string.shopping_cycle_help)) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                model.error?.let { M1ErrorBanner(errorText(it)) }
                TextButton(onClick = { confirmDelete = true }) { Text(stringResource(Res.string.shopping_delete), color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(enabled = valid && !model.busy, onClick = {
                model.run(onDone = { ok -> if (ok) onClose() }) { edit(item.id, name.trim(), emoji.trim().ifEmpty { null }, categoryId, cycleValue) }
            }) { Text(stringResource(Res.string.m1_save)) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(stringResource(Res.string.m1_cancel)) } },
    )
    if (confirmDelete) {
        M1Confirm(
            stringResource(Res.string.shopping_delete), stringResource(Res.string.shopping_delete_confirm, item.name), stringResource(Res.string.shopping_delete),
            onConfirm = { confirmDelete = false; model.run(onDone = { ok -> if (ok) onClose() }) { delete(item.id) } },
            onDismiss = { confirmDelete = false },
        )
    }
}

// ---------------------------------------------------------------- sections

@Composable
private fun SectionsTab(model: ShoppingModel, data: ShoppingData) {
    var newName by rememberSaveable { mutableStateOf("") }
    var editing by remember { mutableStateOf<ShopCategory?>(null) }
    val order = data.categories.map { it.id }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.sm),
    ) {
        item { Text(stringResource(Res.string.shopping_sections_hint), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        model.error?.let { e -> item { M1ErrorBanner(errorText(e)) } }
        items(data.categories, key = { it.id }) { category ->
            val index = order.indexOf(category.id)
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(
                    listOfNotNull(category.displayEmoji, category.name).joinToString(" "),
                    style = MaterialTheme.typography.bodyLarge,
                    modifier = Modifier.weight(1f).clickable { editing = category }.padding(vertical = NexusSpace.md),
                )
                val up = stringResource(Res.string.shopping_move_up)
                val down = stringResource(Res.string.shopping_move_down)
                TextButton(enabled = !model.busy && index > 0, onClick = { ShoppingLogic.moved(order, index, -1)?.let { o -> model.run { reorderCategories(o) } } }) { Text("↑", modifier = Modifier.semanticsLabel(up)) }
                TextButton(enabled = !model.busy && index < order.lastIndex, onClick = { ShoppingLogic.moved(order, index, 1)?.let { o -> model.run { reorderCategories(o) } } }) { Text("↓", modifier = Modifier.semanticsLabel(down)) }
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        item {
            val submit = {
                if (newName.isNotBlank() && !model.busy) model.run(onDone = { ok -> if (ok) newName = "" }) { createCategory(newName.trim()) }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                OutlinedTextField(
                    newName, { if (it.length <= 40) newName = it }, placeholder = { Text(stringResource(Res.string.shopping_new_section)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { submit() }), modifier = Modifier.weight(1f),
                )
                Button(onClick = { submit() }, enabled = newName.isNotBlank() && !model.busy) { Text(stringResource(Res.string.shopping_add)) }
            }
        }
    }
    editing?.let { SectionDialog(it, model) { editing = null } }
}

private fun Modifier.semanticsLabel(label: String): Modifier = this.semantics { contentDescription = label }

@Composable
private fun SectionDialog(category: ShopCategory, model: ShoppingModel, onClose: () -> Unit) {
    var name by remember(category.id) { mutableStateOf(category.name) }
    var emoji by remember(category.id) { mutableStateOf(category.emoji ?: "") }
    var confirmDelete by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(stringResource(Res.string.shopping_edit_section)) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                OutlinedTextField(name, { if (it.length <= 40) name = it }, label = { Text(stringResource(Res.string.shopping_name)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(
                    emoji, { if (it.length <= 16) emoji = it }, label = { Text(stringResource(Res.string.shopping_emoji)) },
                    placeholder = { Text(category.displayEmoji ?: "") }, supportingText = { Text(stringResource(Res.string.shopping_emoji_help)) },
                    singleLine = true, modifier = Modifier.fillMaxWidth(),
                )
                model.error?.let { M1ErrorBanner(errorText(it)) }
                TextButton(onClick = { confirmDelete = true }) { Text(stringResource(Res.string.shopping_delete), color = MaterialTheme.colorScheme.error) }
            }
        },
        confirmButton = {
            TextButton(enabled = name.isNotBlank() && !model.busy, onClick = {
                val newEmoji = emoji.trim().ifEmpty { null }
                model.run(onDone = { ok -> if (ok) onClose() }) {
                    var state: ShoppingData? = null
                    if (name.trim() != category.name) state = renameCategory(category.id, name.trim())
                    if (newEmoji != category.emoji) state = setCategoryEmoji(category.id, newEmoji)
                    state ?: renameCategory(category.id, name.trim())
                }
            }) { Text(stringResource(Res.string.m1_save)) }
        },
        dismissButton = { TextButton(onClick = onClose) { Text(stringResource(Res.string.m1_cancel)) } },
    )
    if (confirmDelete) {
        M1Confirm(
            stringResource(Res.string.shopping_delete), stringResource(Res.string.shopping_delete_section_confirm, category.name), stringResource(Res.string.shopping_delete),
            onConfirm = { confirmDelete = false; model.run(onDone = { ok -> if (ok) onClose() }) { deleteCategory(category.id) } },
            onDismiss = { confirmDelete = false },
        )
    }
}
