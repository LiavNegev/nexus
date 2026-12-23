@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.liavnegev.nexus.ui.modules.shopping

import io.github.liavnegev.nexus.ui.kit.BesideOrBelow
import androidx.compose.foundation.layout.Box
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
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
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.MutedText
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.ui.kit.NxDivider
import io.github.liavnegev.nexus.ui.kit.NxIconButton
import io.github.liavnegev.nexus.ui.kit.NxSegmented
import io.github.liavnegev.nexus.ui.kit.NxTextField
import io.github.liavnegev.nexus.ui.kit.SectionHeader
import io.github.liavnegev.nexus.ui.modules.m1.M1RoundCheck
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
import io.github.liavnegev.nexus.ui.rememberFlag
import io.github.liavnegev.nexus.ui.rememberChoice

private const val REFRESH_MS = 10_000L
private const val RETRY_MS = 5_000L

/** Native Shopping page (ADR-025): the list by store section, the catalog with reminders, and the sections. */
@Composable
fun ShoppingScreen(ctx: ModuleContext) {
    val scope = rememberCoroutineScope()
    val model = remember(ctx.instanceId) { ShoppingModel(scope, ShoppingRepository(ctx.repo!!, ctx.instanceId)) }
    val access = rememberM1Access(ctx)
    // Per list: your own and each one shared with you keep their own tab and store mode.
    val list = ctx.instanceId ?: "own"
    var savedTab by rememberChoice("shopping.tab.$list", 0, listOf(0, 1, 2))
    var storeMode by rememberFlag("shopping.store.$list", false)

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
    // A saved "Sections" on a list that became view-only shows the list.
    val tab = savedTab.takeIf { it in tabs } ?: 0
    val data = model.data
    ModuleScaffold(
        ctx, onRefresh = { model.refresh() }, worksOffline = true,
        title = stringResource(Res.string.module_shopping),
        offlineSinceMs = model.offlineSinceMs,
        actions = {
            // Store mode is a page-level toggle: an icon in the bar, described for screen readers.
            NxIconButton(
                if (storeMode) Lucide.X else Lucide.Store,
                stringResource(if (storeMode) Res.string.shopping_exit_store_mode else Res.string.shopping_store_mode),
                onClick = { storeMode = !storeMode; savedTab = 0 },
            )
        },
    ) {
        SharedBanner(access)
        if (model.pending.isNotEmpty()) {
            Row(
                Modifier.padding(horizontal = NexusSpace.lg, vertical = NexusSpace.xs).fillMaxWidth()
                    .clip(RoundedCornerShape(NexusRadius.lg)).background(nexusPalette().warningSoft)
                    .padding(horizontal = NexusSpace.md, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm),
            ) {
                Icon(Lucide.CloudOff, contentDescription = null, tint = nexusPalette().warning, modifier = Modifier.size(16.dp))
                Text(stringResource(Res.string.shopping_pending_sync, model.pending.size), style = MaterialTheme.typography.labelLarge, color = nexusPalette().warning)
            }
        }
        if (!storeMode) {
            val labels = listOf(Res.string.shopping_tab_list, Res.string.shopping_tab_catalog, Res.string.shopping_tab_sections)
            NxSegmented(
                options = tabs.map { it to stringResource(labels[it]) },
                selected = tab,
                onSelect = { savedTab = it },
                modifier = Modifier.padding(horizontal = NexusSpace.lg, vertical = NexusSpace.sm),
            )
        }
        Box(Modifier.weight(1f)) {
            when {
                data == null && model.loadFailed -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(NexusSpace.lg)) {
                    item { M1ErrorBanner(stringResource(Res.string.shopping_error), onRetry = { model.refresh() }) }
                }
                data == null -> LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(NexusSpace.lg)) {
                    item { LoadingSkeleton(SkeletonKind.List) }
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
    // The web's floating finish card, pinned above the bottom edge.
    NxCard(Modifier.fillMaxWidth().padding(horizontal = NexusSpace.lg, vertical = NexusSpace.sm), padding = PaddingValues(NexusSpace.md)) {
        BesideOrBelow(
            action = { NxButton(stringResource(Res.string.shopping_finish, inCart), { model.run { finish() } }, enabled = !model.busy && model.pending.isEmpty(), icon = Lucide.Check) },
        ) { m ->
            Column(m) {
                Text(
                    stringResource(Res.string.shopping_remaining, ShoppingLogic.onListCount(data) - inCart, inCart),
                    style = MaterialTheme.typography.labelLarge.merge(NexusNumbers),
                )
                MutedText(stringResource(Res.string.shopping_finish_hint), maxLines = 3)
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
        contentPadding = PaddingValues(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.lg),
    ) {
        if (!storeMode && access.canEdit) item { AddForm(model, data) }
        model.error?.let { e -> item { M1ErrorBanner(errorText(e)) } }
        if (!storeMode && access.canEdit && due.isNotEmpty()) item { Suggestions(model, due) }
        if (groups.isEmpty()) {
            item {
                NxCard { MutedText(stringResource(if (storeMode) Res.string.shopping_empty_store else Res.string.shopping_empty_list)) }
            }
        }
        for (group in groups) {
            item(key = group.category?.id ?: "none") {
                Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    Text(
                        listOfNotNull(group.category?.displayEmoji, group.category?.name ?: stringResource(Res.string.shopping_no_section)).joinToString(" "),
                        style = if (storeMode) MaterialTheme.typography.titleMedium else MaterialTheme.typography.labelLarge,
                        color = nexusPalette().muted,
                        modifier = Modifier.padding(horizontal = NexusSpace.xs),
                    )
                    // Rows run edge to edge inside the card, split by thin rules (web: `card divide-y p-0`).
                    NxCard(padding = PaddingValues(0.dp), spacing = 0.dp) {
                        group.items.forEachIndexed { i, item ->
                            if (i > 0) NxDivider()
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
    val p = nexusPalette()
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(
            Modifier.weight(1f)
                .clickable(enabled = canEdit) { model.setItemState(item.id, if (checked) ShopItemState.NEEDED else ShopItemState.IN_CART) }
                .padding(horizontal = NexusSpace.lg, vertical = if (large) NexusSpace.lg else NexusSpace.md),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(NexusSpace.md),
        ) {
            M1RoundCheck(checked, enabled = canEdit, size = if (large) 28.dp else 24.dp)
            item.displayEmoji?.let { Text(it, fontSize = if (large) 24.sp else 20.sp, modifier = Modifier.alpha(if (checked) 0.5f else 1f)) }
            Text(
                item.name,
                style = if (large) MaterialTheme.typography.titleMedium else MaterialTheme.typography.bodyLarge,
                color = if (checked) p.muted else p.text,
                textDecoration = if (checked) TextDecoration.LineThrough else null,
                modifier = Modifier.weight(1f),
            )
            item.quantity?.let {
                Text(
                    it, style = MaterialTheme.typography.bodyMedium, color = if (checked) p.muted else p.text,
                    modifier = Modifier.clip(RoundedCornerShape(NexusRadius.md)).background(p.surface2).padding(horizontal = NexusSpace.sm, vertical = 2.dp),
                )
            }
        }
        if (canRemove) {
            val label = stringResource(Res.string.shopping_remove)
            // The cross alone says nothing to a screen reader: the item name travels with the label.
            NxIconButton(Lucide.X, label + ": " + item.name, onClick = { model.setItemState(item.id, ShopItemState.OFF) }, tint = p.muted)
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
        NxTextField(
            value = name,
            onValueChange = { if (it.length <= 80) name = it },
            placeholder = stringResource(Res.string.shopping_add_placeholder),
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = { submit() }),
            modifier = Modifier.fillMaxWidth(),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
            NxTextField(
                value = quantity,
                onValueChange = { if (it.length <= 40) quantity = it },
                placeholder = stringResource(Res.string.shopping_quantity),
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
        NxButton(stringResource(Res.string.shopping_add), { submit() }, enabled = name.isNotBlank() && !model.busy, icon = Lucide.Plus, fullWidth = true)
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
    NxCard {
        SectionHeader(stringResource(Res.string.shopping_suggestions))
        MutedText(stringResource(Res.string.shopping_suggestions_hint))
        due.forEach { item ->
            NxDivider()
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.xs)) {
                Text(listOfNotNull(item.displayEmoji, item.name).joinToString(" "), style = MaterialTheme.typography.bodyLarge)
                if (item.lastPurchasedAt != null) MutedText(lastBoughtText(item.lastPurchasedAt))
                Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                    NxButton(stringResource(Res.string.shopping_still_have), { model.run { snooze(item.id) } }, variant = NxButtonVariant.Outline, enabled = !model.busy)
                    NxButton(stringResource(Res.string.shopping_add_to_list), { model.setItemState(item.id, ShopItemState.NEEDED) }, icon = Lucide.Plus)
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
        contentPadding = PaddingValues(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.sm),
    ) {
        item {
            NxTextField(
                value = query,
                onValueChange = { query = it },
                placeholder = stringResource(Res.string.shopping_search),
                leadingIcon = { Icon(Lucide.Search, contentDescription = null, tint = nexusPalette().muted, modifier = Modifier.size(18.dp)) },
                modifier = Modifier.fillMaxWidth(),
            )
        }
        model.error?.let { e -> item { M1ErrorBanner(errorText(e)) } }
        if (items.isEmpty()) {
            item { NxCard { MutedText(stringResource(if (data.items.isEmpty()) Res.string.shopping_empty_catalog else Res.string.shopping_no_matches)) } }
        }
        items(items, key = { it.id }) { item ->
            NxCard(onClick = if (access.canEdit) ({ editing = item }) else null, padding = PaddingValues(NexusSpace.md)) {
                BesideOrBelow(
                    action = {
                        if (item.state == ShopItemState.OFF) {
                            if (access.canEdit) NxButton(stringResource(Res.string.shopping_add_to_list), { model.setItemState(item.id, ShopItemState.NEEDED) }, variant = NxButtonVariant.Outline, icon = Lucide.Plus)
                        } else {
                            Text(stringResource(Res.string.shopping_on_list), style = MaterialTheme.typography.labelMedium, color = nexusPalette().muted)
                        }
                    },
                ) { m -> Row(m, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                    Text(item.displayEmoji ?: "", fontSize = 22.sp)
                    Column(Modifier.weight(1f)) {
                        Text(item.name, style = MaterialTheme.typography.bodyLarge)
                        MutedText(item.categoryId?.let { sectionNames[it] } ?: noSection)
                        val reminder = if (item.dueAt != null && item.state == ShopItemState.OFF) " · " + stringResource(Res.string.shopping_due_at, dateText(item.dueAt)) else ""
                        Text(
                            cycleText(item) + " · " + lastBoughtText(item.lastPurchasedAt) + reminder,
                            style = MaterialTheme.typography.bodySmall.merge(NexusNumbers),
                            color = nexusPalette().muted,
                        )
                    }
                } }
            }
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
                NxTextField(name, { if (it.length <= 80) name = it }, label = stringResource(Res.string.shopping_name))
                NxTextField(
                    emoji, { if (it.length <= 16) emoji = it }, label = stringResource(Res.string.shopping_emoji),
                    placeholder = item.displayEmoji ?: "", supportingText = stringResource(Res.string.shopping_emoji_help),
                )
                Text(stringResource(Res.string.shopping_section), style = MaterialTheme.typography.labelLarge)
                M1Dropdown(
                    selectedLabel = data.categories.firstOrNull { it.id == categoryId }?.let { listOfNotNull(it.displayEmoji, it.name).joinToString(" ") } ?: none,
                    options = listOf("" to none) + data.categories.map { it.id to listOfNotNull(it.displayEmoji, it.name).joinToString(" ") },
                    onSelect = { categoryId = it.ifEmpty { null } },
                )
                NxTextField(
                    cycle, { cycle = it.filter(Char::isDigit).take(3) }, label = stringResource(Res.string.shopping_cycle_label),
                    placeholder = item.learnedCycleDays?.toString() ?: "", supportingText = stringResource(Res.string.shopping_cycle_help),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                model.error?.let { M1ErrorBanner(errorText(it)) }
                NxButton(stringResource(Res.string.shopping_delete), { confirmDelete = true }, variant = NxButtonVariant.Danger, icon = Lucide.Trash2)
            }
        },
        confirmButton = {
            NxButton(stringResource(Res.string.m1_save), {
                model.run(onDone = { ok -> if (ok) onClose() }) { edit(item.id, name.trim(), emoji.trim().ifEmpty { null }, categoryId, cycleValue) }
            }, enabled = valid && !model.busy)
        },
        dismissButton = { NxButton(stringResource(Res.string.m1_cancel), onClose, variant = NxButtonVariant.Ghost) },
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
        contentPadding = PaddingValues(NexusSpace.lg),
        verticalArrangement = Arrangement.spacedBy(NexusSpace.sm),
    ) {
        item { MutedText(stringResource(Res.string.shopping_sections_hint)) }
        model.error?.let { e -> item { M1ErrorBanner(errorText(e)) } }
        item {
            NxCard(padding = PaddingValues(0.dp), spacing = 0.dp) {
                data.categories.forEachIndexed { index, category ->
                    if (index > 0) NxDivider()
                    Row(Modifier.fillMaxWidth().padding(start = NexusSpace.lg, end = NexusSpace.xs), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            listOfNotNull(category.displayEmoji, category.name).joinToString(" "),
                            style = MaterialTheme.typography.bodyLarge,
                            modifier = Modifier.weight(1f).clickable { editing = category }.padding(vertical = NexusSpace.md),
                        )
                        NxIconButton(
                            Lucide.ArrowUp, stringResource(Res.string.shopping_move_up), enabled = !model.busy && index > 0,
                            onClick = { ShoppingLogic.moved(order, index, -1)?.let { o -> model.run { reorderCategories(o) } } },
                        )
                        NxIconButton(
                            Lucide.ArrowDown, stringResource(Res.string.shopping_move_down), enabled = !model.busy && index < order.lastIndex,
                            onClick = { ShoppingLogic.moved(order, index, 1)?.let { o -> model.run { reorderCategories(o) } } },
                        )
                    }
                }
            }
        }
        item {
            val submit = {
                if (newName.isNotBlank() && !model.busy) model.run(onDone = { ok -> if (ok) newName = "" }) { createCategory(newName.trim()) }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm), verticalAlignment = Alignment.CenterVertically) {
                NxTextField(
                    newName, { if (it.length <= 40) newName = it }, placeholder = stringResource(Res.string.shopping_new_section),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { submit() }), modifier = Modifier.weight(1f),
                )
                NxButton(stringResource(Res.string.shopping_add), { submit() }, enabled = newName.isNotBlank() && !model.busy, icon = Lucide.Plus)
            }
        }
    }
    editing?.let { SectionDialog(it, model) { editing = null } }
}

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
                NxTextField(name, { if (it.length <= 40) name = it }, label = stringResource(Res.string.shopping_name))
                NxTextField(
                    emoji, { if (it.length <= 16) emoji = it }, label = stringResource(Res.string.shopping_emoji),
                    placeholder = category.displayEmoji ?: "", supportingText = stringResource(Res.string.shopping_emoji_help),
                )
                model.error?.let { M1ErrorBanner(errorText(it)) }
                NxButton(stringResource(Res.string.shopping_delete), { confirmDelete = true }, variant = NxButtonVariant.Danger, icon = Lucide.Trash2)
            }
        },
        confirmButton = {
            NxButton(stringResource(Res.string.m1_save), enabled = name.isNotBlank() && !model.busy, onClick = {
                val newEmoji = emoji.trim().ifEmpty { null }
                model.run(onDone = { ok -> if (ok) onClose() }) {
                    var state: ShoppingData? = null
                    if (name.trim() != category.name) state = renameCategory(category.id, name.trim())
                    if (newEmoji != category.emoji) state = setCategoryEmoji(category.id, newEmoji)
                    state ?: renameCategory(category.id, name.trim())
                }
            })
        },
        dismissButton = { NxButton(stringResource(Res.string.m1_cancel), onClose, variant = NxButtonVariant.Ghost) },
    )
    if (confirmDelete) {
        M1Confirm(
            stringResource(Res.string.shopping_delete), stringResource(Res.string.shopping_delete_section_confirm, category.name), stringResource(Res.string.shopping_delete),
            onConfirm = { confirmDelete = false; model.run(onDone = { ok -> if (ok) onClose() }) { deleteCategory(category.id) } },
            onDismiss = { confirmDelete = false },
        )
    }
}
