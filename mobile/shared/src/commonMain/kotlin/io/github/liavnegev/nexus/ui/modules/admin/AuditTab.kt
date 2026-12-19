package io.github.liavnegev.nexus.ui.modules.admin

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import io.github.liavnegev.nexus.ui.NexusCard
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
                entries = if (before != null) entries.orEmpty() + page else page
                more = page.size == AdminRepository.AUDIT_PAGE
                failed = false
            } catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { failed = true }
            finally { loading = false }
        }
    }
    LaunchedEffect(admin) { load(null) }

    PageColumn {
        if (failed) ErrorLine(stringResource(Res.string.admin_audit_error))
        val list = entries
        if (list != null && list.isEmpty()) NexusCard { MutedText(stringResource(Res.string.admin_audit_empty)) }
        if (list == null && !failed) MutedText(stringResource(Res.string.loading))
        list?.forEach { e ->
            val p = nexusPalette()
            NexusCard {
                val label = auditLabel(e.action)?.let { stringResource(it) } ?: e.action
                Text(label, style = MaterialTheme.typography.titleSmall)
                val time = runCatching { Instant.parse(e.at) }.getOrNull()?.let { formatInstant(it) }.orEmpty()
                Text(time + " · " + (e.actor?.name ?: "—"), style = MaterialTheme.typography.bodySmall, color = p.muted)
                if (e.target != null || e.ip != null) {
                    Text(listOfNotNull(e.target, e.ip).joinToString(" · "), style = MaterialTheme.typography.bodySmall.merge(NexusNumbers), color = p.muted)
                }
            }
        }
        if (more && list != null) OutlinedButton(onClick = { load(list.last().id) }, enabled = !loading, modifier = Modifier.align(Alignment.CenterHorizontally)) {
            Text(stringResource(Res.string.admin_audit_load_more))
        }
    }
}
