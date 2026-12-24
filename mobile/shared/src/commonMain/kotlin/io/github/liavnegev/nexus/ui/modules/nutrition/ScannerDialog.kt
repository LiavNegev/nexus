package io.github.liavnegev.nexus.ui.modules.nutrition

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import io.github.liavnegev.nexus.platform.BarcodeCamera
import io.github.liavnegev.nexus.platform.CameraStatus
import io.github.liavnegev.nexus.resources.*
import io.github.liavnegev.nexus.theme.NexusRadius
import io.github.liavnegev.nexus.theme.NexusSpace
import io.github.liavnegev.nexus.theme.NexusType
import io.github.liavnegev.nexus.theme.nexusPalette
import io.github.liavnegev.nexus.ui.icons.Lucide
import io.github.liavnegev.nexus.ui.kit.*
import org.jetbrains.compose.resources.stringResource

/** A page of its own over everything: back closes it, and it cannot be swiped away by accident. */
@Composable
internal fun FullScreenDialog(title: String, onClose: () -> Unit, content: @Composable () -> Unit) {
    val p = nexusPalette()
    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false)) {
        Column(Modifier.fillMaxSize().background(p.bg).safeDrawingPadding().imePadding()) {
            Row(Modifier.fillMaxWidth().padding(start = NexusSpace.lg, end = NexusSpace.xs, top = NexusSpace.xs), verticalAlignment = Alignment.CenterVertically) {
                Text(title, style = NexusType.cardTitle(title), color = p.text, modifier = Modifier.weight(1f))
                NxIconButton(Lucide.X, stringResource(Res.string.nutrition_close), onClick = onClose, needsServer = false)
            }
            content()
        }
    }
}

/** Reads a barcode with the camera, or from typed digits when there is no camera to use. */
@Composable
internal fun ScannerDialog(onClose: () -> Unit, onCode: (String) -> Unit) {
    var status by remember { mutableStateOf(CameraStatus.Starting) }
    var torch by remember { mutableStateOf(false) }
    var digits by remember { mutableStateOf("") }
    val typed = cleanBarcode(digits)
    val p = nexusPalette()
    val noCamera = status == CameraStatus.Denied || status == CameraStatus.Unavailable
    FullScreenDialog(stringResource(Res.string.nutrition_scan), onClose) {
        Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(NexusSpace.lg), verticalArrangement = Arrangement.spacedBy(NexusSpace.md)) {
            if (noCamera) MutedText(stringResource(if (status == CameraStatus.Denied) Res.string.nutrition_scan_denied else Res.string.nutrition_scan_unavailable))
            else {
                MutedText(stringResource(Res.string.nutrition_scan_hint))
                Box(Modifier.fillMaxWidth().heightIn(min = 300.dp, max = 300.dp).clip(RoundedCornerShape(NexusRadius.xl)).background(p.surface2)) {
                    BarcodeCamera(torch, { status = it }, { code -> cleanBarcode(code)?.let(onCode) }, Modifier.fillMaxSize())
                    // Where to hold the barcode; the whole picture is read.
                    Box(Modifier.align(Alignment.Center).fillMaxWidth(0.8f).fillMaxHeight(0.45f).border(2.dp, p.accent, RoundedCornerShape(NexusRadius.lg)))
                    if (status == CameraStatus.ReadyWithTorch) Box(Modifier.align(Alignment.BottomEnd).padding(NexusSpace.sm).clip(RoundedCornerShape(50)).background(p.surface)) {
                        NxIconButton(
                            if (torch) Lucide.FlashlightOff else Lucide.Flashlight, stringResource(if (torch) Res.string.nutrition_torch_off else Res.string.nutrition_torch_on),
                            onClick = { torch = !torch }, needsServer = false,
                        )
                    }
                }
            }
            NxTextField(
                digits, { text -> digits = text.filter { it.isDigit() }.take(14) }, Modifier.fillMaxWidth(), label = stringResource(Res.string.nutrition_scan_digits),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = { typed?.let(onCode) }),
            )
            NxButton(stringResource(Res.string.nutrition_scan_find), { typed?.let(onCode) }, enabled = typed != null, fullWidth = true, icon = Lucide.Search)
        }
    }
}
