package io.github.liavnegev.nexus.ui.modules.shared

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import io.github.liavnegev.nexus.api.models.Permission
import io.github.liavnegev.nexus.api.models.ShareItem
import io.github.liavnegev.nexus.data.UnauthorizedException
import io.github.liavnegev.nexus.data.repo.PersonRef
import io.github.liavnegev.nexus.data.repo.ShareRow
import io.github.liavnegev.nexus.data.repo.SharingRepository
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.modules.ModuleContext
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import org.jetbrains.compose.resources.stringResource

/**
 * Share an instance (the web's Share button): who has access, change or remove, and add a person
 * with view/edit. [itemKey] fixes one calendar or task list; null lets the owner pick one of the
 * instance's items (or everything). Other module screens call this from their own Share button.
 */
@Composable
fun ShareDialog(ctx: ModuleContext, instanceId: String, itemKey: String? = null, onDismiss: () -> Unit) {
    val repo = ctx.repo ?: run { onDismiss(); return }
    val sharing = remember(repo) { SharingRepository(repo) }
    val scope = rememberCoroutineScope()
    var shares by remember { mutableStateOf<List<ShareRow>>(emptyList()) }
    var directory by remember { mutableStateOf<List<PersonRef>>(emptyList()) }
    var items by remember { mutableStateOf<List<ShareItem>>(emptyList()) }
    var loaded by remember { mutableStateOf(false) }
    var failed by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var pickUser by remember { mutableStateOf<PersonRef?>(null) }
    var pickItem by remember { mutableStateOf(itemKey) }
    var pickPermission by remember { mutableStateOf(Permission.VIEW) }
    var userMenu by remember { mutableStateOf(false) }
    var itemMenu by remember { mutableStateOf(false) }

    suspend fun load() {
        try {
            shares = sharing.shares(instanceId).shares
            directory = sharing.directory()
            items = sharing.items(instanceId)
            failed = false
        } catch (e: CancellationException) { throw e }
        catch (e: UnauthorizedException) { }
        catch (e: Exception) { failed = true }
        loaded = true
    }
    LaunchedEffect(instanceId) { load() }

    fun call(block: suspend () -> Unit) {
        scope.launch {
            busy = true; failed = false
            try { block(); load() }
            catch (e: CancellationException) { throw e }
            catch (e: UnauthorizedException) { }
            catch (e: Exception) { failed = true }
            busy = false
        }
    }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(stringResource(Res.string.shared_dialog_title)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(NexusSpace.sm)) {
                MutedText(stringResource(Res.string.shared_dialog_hint))
                if (failed) ErrorLine(stringResource(Res.string.shared_error))
                if (!loaded) MutedText(stringResource(Res.string.loading))
                else if (shares.isEmpty()) MutedText(stringResource(Res.string.shared_dialog_none))
                shares.forEach { s ->
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(s.grantee.name, style = MaterialTheme.typography.titleSmall)
                        if (s.itemKey != null || items.isNotEmpty()) {
                            MutedText(if (s.itemKey == null) stringResource(Res.string.shared_everything) else s.itemName ?: stringResource(Res.string.shared_item_gone))
                        }
                        MutedText(s.grantee.email)
                        ChipChoice(Permission.entries, Permission.decode(s.permission) ?: Permission.VIEW, { permissionLabel(it) }) { p ->
                            if (!busy) call { sharing.setPermission(instanceId, s.id, p) }
                        }
                        TextButton(onClick = { call { sharing.revoke(instanceId, s.id) } }, enabled = !busy) {
                            Text(stringResource(Res.string.shared_remove), color = nexusPalette().danger)
                        }
                    }
                    HorizontalDivider()
                }

                // Add a person: one share per person and item, so the same person can get several items.
                Box { 
                    OutlinedButton(onClick = { userMenu = true }, modifier = Modifier.fillMaxWidth(), enabled = directory.isNotEmpty()) {
                        Text(pickUser?.let { it.name } ?: stringResource(if (directory.isEmpty() && loaded) Res.string.shared_no_one else Res.string.shared_add_person))
                    }
                    DropdownMenu(expanded = userMenu, onDismissRequest = { userMenu = false }) {
                        directory.forEach { u ->
                            DropdownMenuItem(text = { Text(u.name + " (" + u.email + ")") }, onClick = { pickUser = u; userMenu = false })
                        }
                    }
                }
                if (itemKey == null && items.isNotEmpty()) {
                    Box {
                        OutlinedButton(onClick = { itemMenu = true }, modifier = Modifier.fillMaxWidth()) {
                            Text(items.firstOrNull { it.key == pickItem }?.name ?: stringResource(Res.string.shared_everything))
                        }
                        DropdownMenu(expanded = itemMenu, onDismissRequest = { itemMenu = false }) {
                            DropdownMenuItem(text = { Text(stringResource(Res.string.shared_everything)) }, onClick = { pickItem = null; itemMenu = false })
                            items.forEach { i -> DropdownMenuItem(text = { Text(i.name) }, onClick = { pickItem = i.key; itemMenu = false }) }
                        }
                    }
                }
                ChipChoice(Permission.entries, pickPermission, { permissionLabel(it) }) { pickPermission = it }
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Button(
                        enabled = pickUser != null && !busy,
                        onClick = { val u = pickUser ?: return@Button; call { sharing.create(instanceId, u.id, pickPermission, pickItem); pickUser = null } },
                    ) { Text(stringResource(Res.string.shared_add)) }
                }
            }
        },
        confirmButton = { TextButton(onClick = onDismiss) { Text(stringResource(Res.string.shared_close)) } },
    )
}
