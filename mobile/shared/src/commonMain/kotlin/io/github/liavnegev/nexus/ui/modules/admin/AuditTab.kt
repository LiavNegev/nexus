package io.github.liavnegev.nexus.ui.modules.admin

import io.github.liavnegev.nexus.ui.OnAppRefresh
import io.github.liavnegev.nexus.ui.LoadingSkeleton
import io.github.liavnegev.nexus.ui.SkeletonKind
import io.github.liavnegev.nexus.ui.kit.NxButton
import io.github.liavnegev.nexus.ui.kit.NxButtonVariant
import io.github.liavnegev.nexus.ui.kit.NxCard
import io.github.liavnegev.nexus.theme.NexusType
import androidx.compose.material3.MaterialTheme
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
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.AdminRepository
import io.github.liavnegev.nexus.data.repo.AuditEntry
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusNumbers
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.formatInstant
import io.github.liavnegev.nexus.ui.modules.shared.ErrorLine
import io.github.liavnegev.nexus.ui.modules.shared.MutedText
import io.github.liavnegev.nexus.ui.modules.shared.PageColumn
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource
import kotlin.time.Instant

@Composable
internal fun AuditTab(admin: AdminRepository) {
    val scope = rememberCoroutineScope()
    var entries by remember { mutableStateOf<List<AuditEntry>?>(null) }
    var more by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }

    /** Newest first; each next page asks for ids below the last one shown. */
    fun load(before: Long?) {
        if (loading) return
        scope.launch {
            loading = true
            try {
                val page = admin.audit(before)
                // A reload puts the newest page on top and keeps the older pages already opened.
                val older = if (before == null) entries.orEmpty().filter { e -> page.isNotEmpty() && e.id < page.last().id } else emptyList()
                entries = if (before != null) entries.orEmpty() + page else page + older
                if (older.isEmpty()) more = page.size == AdminRepository.AUDIT_PAGE
                failed = false
            } catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { failed = true }
            finally { loading = false }
        }
    }
    LaunchedEffect(admin) { load(null) }
    OnAppRefresh { load(null) }

    PageColumn {
        if (failed) ErrorLine(stringResource(Res.string.admin_audit_error))
        val list = entries
        if (list != null && list.isEmpty()) NxCard { MutedText(stringResource(Res.string.admin_audit_empty)) }
        if (list == null && !failed) LoadingSkeleton(SkeletonKind.Cards)
        list?.forEach { e ->
            val p = nexusPalette()
            NxCard {
                val label = auditLabel(e.action)?.let { stringResource(it) } ?: e.action
                Text(label, style = NexusType.cardTitle(label), color = p.text)
                val time = runCatching { Instant.parse(e.at) }.getOrNull()?.let { formatInstant(it) }.orEmpty()
                Text(time + " · " + (e.actor?.name ?: "—"), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = p.muted)
                if (e.target != null || e.ip != null) {
                    Text(listOfNotNull(e.target, e.ip).joinToString(" · "), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = p.muted)
                }
            }
        }
        if (more && list != null) NxButton(
            stringResource(Res.string.admin_audit_load_more), onClick = { load(list.last().id) },
            variant = NxButtonVariant.Outline, enabled = !loading, modifier = Modifier.align(Alignment.CenterHorizontally),
        )
    }
}
