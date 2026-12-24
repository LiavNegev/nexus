package io.github.liavnegev.nexus.platform

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier

/** Where the camera is: [Denied] = the person said no, [Unavailable] = the phone has none or it failed to open. */
enum class CameraStatus { Starting, Ready, ReadyWithTorch, Denied, Unavailable }

/**
 * A live camera picture that reads product barcodes (EAN-13, EAN-8, UPC-A, UPC-E) on the phone
 * itself and reports the digits, UPC-E written out as UPC-A. Asks for the camera permission when
 * it first appears, so show it only after the person asked to scan. The camera closes with it.
 */
@Composable
expect fun BarcodeCamera(torch: Boolean, onStatus: (CameraStatus) -> Unit, onCode: (String) -> Unit, modifier: Modifier = Modifier)
