@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class)

package io.github.liavnegev.nexus.ui.modules.finance

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import io.github.liavnegev.nexus.ui.kit.FitText
import io.github.liavnegev.nexus.data.repo.TRANSACTION_PAGE_SIZE
import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SnackbarHostState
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
import io.github.liavnegev.nexus.data.repo.FinanceAccount
import io.github.liavnegev.nexus.data.repo.FinanceState
import io.github.liavnegev.nexus.data.repo.FinanceTransaction
import io.github.liavnegev.nexus.data.repo.NetWorthPoint
import io.github.liavnegev.nexus.data.repo.TransactionPage
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.LocalDisplayPrefs
import io.github.liavnegev.nexus.ui.LocalUiLanguage
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.parseInstantOrNull
import kotlinx.coroutines.delay
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import org.jetbrains.compose.resources.StringResource
import org.jetbrains.compose.resources.stringResource
import io.github.liavnegev.nexus.ui.rememberFlag
import io.github.liavnegev.nexus.ui.rememberChoice

private enum class Range(val key: String, val days: Int?, val label: StringResource) {
    M1("1m", 30, Res.string.finance_range_1m),
    M3("3m", 91, Res.string.finance_range_3m),
    Y1("1y", 365, Res.string.finance_range_1y),
    ALL("all", null, Res.string.finance_range_all),
}

@Composable
internal fun OverviewTab(model: FinanceModel, state: FinanceState, snackbar: SnackbarHostState, onGoToConnections: (() -> Unit)?) {
    if (state.connections.isEmpty()) {
        Column(Modifier.padding(NexusSpace.lg)) {
            NxCard {
                Text(stringResource(Res.string.finance_empty), style = MaterialTheme.typography.bodyLarge)
                if (onGoToConnections != null) NxButton(stringResource(Res.string.finance_add_first), onGoToConnections, icon = Lucide.Plus)
            }
        }
        return
    }
    // New data may have arrived whenever a sync finishes.
    val version = state.connections.joinToString(",") { it.lastSuccessAt.orEmpty() }
    var accountId by rememberChoice("finance.account", "", listOf("") + state.accounts.map { it.id })
    var search by remember { mutableStateOf("") }
    var items by remember { mutableStateOf<List<FinanceTransaction>?>(null) }
    var total by remember { mutableStateOf(0) }
    var txFailed by remember { mutableStateOf(false) }
    var loadingMore by remember { mutableStateOf(false) }
    var txAttempt by remember { mutableStateOf(0) }

    suspend fun fetch(offset: Int): TransactionPage? = try {
        model.repo.transactions(accountId.ifEmpty { null }, search, offset).value
    } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { null }

    LaunchedEffect(accountId, search, version, txAttempt) {
        delay(250) // typing in the search box must not fire a request per key
        val page = fetch(0)
        if (page == null) { txFailed = items == null } else { items = page.items; total = page.total; txFailed = false }
    }

    // Not once "load more" was used: the list would jump back to its first page under the reader.
    OnAppRefresh { if (items.orEmpty().size <= TRANSACTION_PAGE_SIZE) txAttempt++ }

    val money = rememberMoney()
    val accountById = state.accounts.associateBy { it.id }
    val shown = items

    LazyColumn(Modifier.fillMaxWidth(), contentPadding = androidx.compose.foundation.layout.PaddingValues(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.lg)) {
        item { NetWorthCard(model, version) }
        item { CashFlowCard(state) }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                SectionHeader(stringResource(Res.string.finance_accounts))
                if (state.accounts.isEmpty()) {
                    NxCard { MutedText(stringResource(Res.string.finance_no_accounts)) }
                } else {
                    NxCard(padding = androidx.compose.foundation.layout.PaddingValues(0.dp), spacing = 0.dp) {
                        state.accounts.forEachIndexed { i, a ->
                            if (i > 0) NxDivider()
                            AccountRow(a, money)
                        }
                    }
                }
            }
        }
        item {
            Column(verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
                SectionHeader(stringResource(Res.string.finance_transactions))
                AccountPicker(state.accounts, accountId) { accountId = it }
                NxTextField(
                    value = search, onValueChange = { search = it }, singleLine = true, modifier = Modifier.fillMaxWidth(),
                    placeholder = stringResource(Res.string.finance_search),
                    leadingIcon = { Icon(Lucide.Search, null, tint = nexusPalette().muted, modifier = Modifier.size(18.dp)) },
                )
            }
        }
        when {
            shown == null -> item {
                if (txFailed) FinanceError(stringResource(Res.string.finance_load_failed), stringResource(Res.string.finance_retry), { txAttempt++ })
                else NxCard { MutedText(stringResource(Res.string.loading)) }
            }
            shown.isEmpty() -> item { NxCard { MutedText(stringResource(Res.string.finance_no_transactions)) } }
            else -> {
                item {
                    NxCard(padding = androidx.compose.foundation.layout.PaddingValues(0.dp), spacing = 0.dp) {
                        shown.forEachIndexed { i, tx ->
                            if (i > 0) NxDivider()
                            TransactionRow(tx, accountById[tx.accountId], money)
                        }
                    }
                }
                item {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text(stringResource(Res.string.finance_showing, shown.size.toString(), total.toString()), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = nexusPalette().muted)
                        if (shown.size < total) NxButton(stringResource(Res.string.finance_load_more), { loadingMore = true }, variant = NxButtonVariant.Outline, enabled = !loadingMore)
                    }
                }
            }
        }
    }
    // "Load more" runs here so the suspend call stays in a coroutine tied to the screen.
    LaunchedEffect(loadingMore) {
        if (!loadingMore) return@LaunchedEffect
        val current = items.orEmpty()
        fetch(current.size)?.let { items = current + it.items; total = it.total }
        loadingMore = false
    }
}

@Composable
private fun AccountPicker(accounts: List<FinanceAccount>, selected: String, onSelect: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    val current = accounts.firstOrNull { it.id == selected }
    Box {
        NxButton(
            current?.let { "${it.connectionLabel} ${maskNumber(it.externalId)}" } ?: stringResource(Res.string.finance_all_accounts),
            { open = true }, variant = NxButtonVariant.Outline, icon = Lucide.ChevronDown, fullWidth = true,
        )
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            DropdownMenuItem(text = { Text(stringResource(Res.string.finance_all_accounts)) }, onClick = { onSelect(""); open = false })
            accounts.forEach { a ->
                DropdownMenuItem(text = { Text("${a.connectionLabel} ${maskNumber(a.externalId)}") }, onClick = { onSelect(a.id); open = false })
            }
        }
    }
}

@Composable
private fun kindLabel(kind: String) = stringResource(
    when (kind) { "card" -> Res.string.finance_kind_card; "investment" -> Res.string.finance_kind_investment; else -> Res.string.finance_kind_bank },
)

@Composable
private fun AccountRow(a: FinanceAccount, money: MoneyFormat) {
    val p = nexusPalette()
    val icon = when (a.kind) { "card" -> Lucide.CreditCard; "investment" -> Lucide.LineChart; else -> Lucide.Landmark }
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
        // The web's small surface-2 square behind the kind icon.
        Box(Modifier.clip(RoundedCornerShape(NexusRadius.lg)).background(p.surface2).padding(8.dp)) {
            Icon(icon, null, tint = p.muted, modifier = Modifier.size(20.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(a.connectionLabel, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(kindLabel(a.kind) + " · " + maskNumber(a.externalId), style = MaterialTheme.typography.bodySmall, color = p.muted)
        }
        Column(horizontalAlignment = Alignment.End) {
            Text(a.balance?.let { money.exact(it, a.currency) } ?: "–", style = MaterialTheme.typography.bodyLarge.merge(NexusNumbers).copy(fontWeight = FontWeight.SemiBold))
            parseInstantOrNull(a.balanceAt)?.let {
                Text(stringResource(Res.string.finance_updated, formatInstant(it)), style = MaterialTheme.typography.bodySmall, color = p.muted)
            }
        }
    }
}

@Composable
private fun TransactionRow(tx: FinanceTransaction, account: FinanceAccount?, money: MoneyFormat) {
    val prefs = LocalDisplayPrefs.current
    val day = parseInstantOrNull(tx.date)?.toLocalDateTime(TimeZone.currentSystemDefault())?.date
        ?.let { DisplayFormat.numericDate(it, prefs.dateFormat) } ?: ""
    val details = listOfNotNull(
        account?.let { "${it.connectionLabel} ${maskNumber(it.externalId)}" },
        if (tx.installmentTotal != null) stringResource(Res.string.finance_installment, (tx.installmentNumber ?: 0).toString(), tx.installmentTotal.toString()) else null,
        if (tx.originalCurrency != null && tx.originalAmount != null) money.exact(kotlin.math.abs(tx.originalAmount), tx.originalCurrency) else null,
        tx.memo?.takeIf { it.isNotBlank() },
    )
    val palette = nexusPalette()
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md), verticalAlignment = Alignment.Top) {
        Text(day, style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = palette.muted, modifier = Modifier.padding(top = 2.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                Text(tx.description, style = MaterialTheme.typography.bodyLarge.copy(fontWeight = FontWeight.Medium), modifier = Modifier.weight(1f, fill = false))
                if (tx.pending) {
                    // The web's pill: soft warning fill, warning text.
                    Text(
                        stringResource(Res.string.finance_pending), style = MaterialTheme.typography.labelMedium, color = palette.warning,
                        modifier = Modifier.clip(CircleShape).background(palette.warningSoft).padding(horizontal = 8.dp, vertical = 2.dp),
                    )
                }
            }
            if (details.isNotEmpty()) Text(details.joinToString(" · "), style = MaterialTheme.typography.bodySmall, color = palette.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        // Money in is marked with a plus and green; money out stays in the normal text colour.
        Text(money.signedExact(tx.amount, tx.currency), style = MaterialTheme.typography.bodyLarge.merge(NexusNumbers).copy(fontWeight = FontWeight.SemiBold), color = if (tx.amount > 0) palette.success else palette.text)
    }
}

// ---- net worth ----

@Composable
private fun NetWorthCard(model: FinanceModel, version: String) {
    var points by remember { mutableStateOf<List<NetWorthPoint>?>(null) }
    var failed by remember { mutableStateOf(false) }
    var attempt by remember { mutableStateOf(0) }
    LaunchedEffect(version, attempt) {
        try {
            points = model.repo.netWorth().value.points
            failed = false
        } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { failed = true }
    }
    OnAppRefresh { attempt++ }
    val money = rememberMoney()
    val prefs = LocalDisplayPrefs.current
    val palette = nexusPalette()
    val pts = points
    NxCard {
        CardTitle(stringResource(Res.string.finance_nw_title))
        if (pts == null) {
            if (failed) {
                FinanceError(stringResource(Res.string.finance_nw_failed), stringResource(Res.string.finance_retry), { attempt++ })
            } else MutedText(stringResource(Res.string.loading))
            return@NxCard
        }
        if (pts.isEmpty()) { MutedText(stringResource(Res.string.finance_nw_empty)); return@NxCard }

        var range by rememberChoice("finance.networth.range", null, listOf<Range?>(null) + Range.entries) { it?.key ?: "auto" }
        var showAssets by rememberFlag("finance.networth.assets", false)
        var showLiabilities by rememberFlag("finance.networth.liabilities", false)
        val span = pts.size - 1
        fun available(r: Range) = r == Range.ALL || span >= r.days!!
        val active = range?.takeIf { available(it) } ?: if (available(Range.M3)) Range.M3 else Range.ALL
        val visible = if (active == Range.ALL) pts else pts.takeLast(active.days!! + 1)
        val latest = pts.last()
        val monthAgo = if (pts.size > 30) pts[pts.size - 31] else null
        val change = monthAgo?.let { latest.net - it.net }
        val hasLiabilities = visible.any { it.liabilities > 0 }

        Text(money.exact(latest.net), style = NexusType.kpi)
        if (change != null) {
            Text(
                (if (change >= 0) "▲ " else "▼ ") + money.signedWhole(change) + " " + stringResource(Res.string.finance_nw_last30),
                style = MaterialTheme.typography.labelLarge.merge(NexusNumbers), color = if (change >= 0) palette.success else palette.danger,
            )
        }
        // Assets and liabilities side by side, as the web's two-column summary.
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            Column(Modifier.weight(1f)) {
                Text(stringResource(Res.string.finance_nw_assets), style = NexusType.label, color = palette.muted)
                FitText(money.exact(latest.assets), MaterialTheme.typography.bodyLarge.merge(NexusNumbers).copy(fontWeight = FontWeight.SemiBold))
            }
            Column(Modifier.weight(1f)) {
                Text(stringResource(Res.string.finance_nw_liabilities), style = NexusType.label, color = palette.muted)
                FitText(money.exact(latest.liabilities), MaterialTheme.typography.bodyLarge.merge(NexusNumbers).copy(fontWeight = FontWeight.SemiBold), color = if (latest.liabilities > 0) palette.danger else palette.text)
            }
        }
        if (hasLiabilities) {
            Row(horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                NxButton(stringResource(Res.string.finance_nw_assets), { showAssets = !showAssets }, variant = if (showAssets) NxButtonVariant.Outline else NxButtonVariant.Ghost, icon = if (showAssets) Lucide.Check else null)
                NxButton(stringResource(Res.string.finance_nw_liabilities), { showLiabilities = !showLiabilities }, variant = if (showLiabilities) NxButtonVariant.Outline else NxButtonVariant.Ghost, icon = if (showLiabilities) Lucide.Check else null)
            }
        }
        // Ranges the history is too short for are left out instead of shown disabled.
        NxSegmented(Range.entries.filter { available(it) }.map { it to stringResource(it.label) }, active, { range = it })
        if (visible.size >= 2) {
            val drawn = evenlySpaced(visible)
            fun line(f: (NetWorthPoint) -> Double) = drawn.map { ChartPoint(dayNumber(it.day), f(it), DisplayFormat.numericDate(LocalDate.parse(it.day), prefs.dateFormat, true)) }
            val netLabel = stringResource(Res.string.finance_nw_title)
            val aLabel = stringResource(Res.string.finance_nw_assets)
            val lLabel = stringResource(Res.string.finance_nw_liabilities)
            val series = buildList {
                add(LineSeries("net", netLabel, palette.accent, line { it.net }, area = true))
                if (hasLiabilities && showAssets) add(LineSeries("assets", aLabel, palette.muted, line { it.assets }))
                if (hasLiabilities && showLiabilities) add(LineSeries("liabilities", lLabel, palette.danger, line { it.liabilities }))
            }
            LineChart(series, formatValue = { money.whole(it) }, readoutIdle = stringResource(Res.string.finance_chart_hint))
        } else MutedText(stringResource(Res.string.finance_nw_not_enough))
        Text(stringResource(Res.string.finance_nw_note), style = MaterialTheme.typography.bodySmall, color = palette.muted)
    }
}

// ---- income vs expenses ----

private val MONTH_KEYS = listOf(
    Res.string.finance_month_1, Res.string.finance_month_2, Res.string.finance_month_3, Res.string.finance_month_4,
    Res.string.finance_month_5, Res.string.finance_month_6, Res.string.finance_month_7, Res.string.finance_month_8,
    Res.string.finance_month_9, Res.string.finance_month_10, Res.string.finance_month_11, Res.string.finance_month_12,
)

@Composable
private fun CashFlowCard(state: FinanceState) {
    val money = rememberMoney()
    val palette = nexusPalette()
    val prefs = LocalDisplayPrefs.current
    var range by rememberChoice("finance.cashflow.range", Range.M3, Range.entries) { it.key }
    NxCard {
        CardTitle(stringResource(Res.string.finance_cf_title))
        if (state.bankMonths.isEmpty()) { MutedText(stringResource(Res.string.finance_cf_empty)); return@NxCard }
        val currentMonth = state.today.take(7)
        val cardThisMonth = state.cardMonths.firstOrNull { it.month == currentMonth }?.expenses ?: 0.0
        val count = when (range) { Range.ALL -> monthsSinceFirst(state.bankMonths, currentMonth); Range.M1 -> 1; Range.M3 -> 3; Range.Y1 -> 12 }
        val shown = if (range == Range.M1) state.bankMonths.filter { it.month == currentMonth } else monthsInRange(state.bankMonths, currentMonth, count)
        val summary = summarize(shown, currentMonth, partialFirstMonth(state.bankMonths, currentMonth))
        val quiet = range == Range.M1 && summary.income == 0.0 && summary.expenses == 0.0
        NxSegmented(Range.entries.map { it to stringResource(it.label) }, range, { range = it })
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
            Figure(stringResource(Res.string.finance_cf_income), money.whole(summary.income), Modifier.weight(1f), null)
            Figure(stringResource(Res.string.finance_cf_expenses), money.whole(summary.expenses), Modifier.weight(1f), null)
            Figure(
                stringResource(if (summary.net >= 0) Res.string.finance_cf_left else Res.string.finance_cf_over), money.signedWhole(summary.net), Modifier.weight(1f),
                if (summary.net >= 0) palette.success else palette.danger,
            )
        }
        val incomeLabel = stringResource(Res.string.finance_cf_income)
        val expensesLabel = stringResource(Res.string.finance_cf_expenses)
        val hint = stringResource(Res.string.finance_chart_hint)
        if (quiet) {
            MutedText(stringResource(Res.string.finance_cf_no_movements))
        } else if (range == Range.M1) {
            val totals = runningTotals(state.bankDays, state.today)
            fun label(day: String) = DisplayFormat.numericDate(LocalDate.parse(day), prefs.dateFormat)
            val start = ChartPoint(dayNumber(state.today.take(8) + "01") - 1, 0.0, "")
            val series = listOf(
                LineSeries("income", incomeLabel, palette.success, listOf(start) + totals.map { ChartPoint(dayNumber(it.day), it.income, label(it.day)) }, area = true),
                LineSeries("expenses", expensesLabel, palette.danger, listOf(start) + totals.map { ChartPoint(dayNumber(it.day), it.expenses, label(it.day)) }, area = true),
            )
            LineChart(series, formatValue = { money.whole(it) }, zeroBased = true, height = 200, readoutIdle = hint)
        } else {
            val monthNames = MONTH_KEYS.map { stringResource(it) }
            val left = stringResource(Res.string.finance_cf_left)
            val over = stringResource(Res.string.finance_cf_over)
            val groups = shown.map { m ->
                val mi = m.month.substring(5, 7).toInt() - 1
                BarGroup(m.month, monthNames[mi], monthNames[mi] + " " + m.month.take(4), listOf(m.income, m.expenses))
            }
            BarChart(
                groups, listOf(palette.success, palette.danger), listOf(incomeLabel, expensesLabel),
                formatValue = { money.exact(it) }, formatAxis = { money.whole(it) }, readoutIdle = hint,
                footer = { g -> val net = g.values[0] - g.values[1]; (if (net >= 0) left else over) + " " + money.signedExact(net) },
            )
        }
        if (range != Range.M1 && summary.averageIncome != null && summary.averageExpenses != null) {
            Text(stringResource(Res.string.finance_cf_average, money.whole(summary.averageIncome), money.whole(summary.averageExpenses)), style = MaterialTheme.typography.bodySmall, color = palette.muted)
        }
        if (range == Range.M1 && cardThisMonth > 0) {
            Text(stringResource(Res.string.finance_cf_cards_this_month, money.whole(cardThisMonth)), style = MaterialTheme.typography.bodySmall, color = palette.muted)
        }
        Text(stringResource(Res.string.finance_cf_note), style = MaterialTheme.typography.bodySmall, color = palette.muted)
    }
}

@Composable
private fun Figure(label: String, value: String, modifier: Modifier, color: androidx.compose.ui.graphics.Color?) {
    val p = nexusPalette()
    Column(modifier) {
        Text(label, style = NexusType.label, color = p.muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        // An amount is never cut: it shrinks to its third of the card.
        FitText(value, MaterialTheme.typography.bodyLarge.merge(NexusNumbers).copy(fontWeight = FontWeight.SemiBold), color = color ?: p.text)
    }
}

@Composable
internal fun CardTitle(text: String) {
    Text(text, style = NexusType.cardTitle(text))
}
