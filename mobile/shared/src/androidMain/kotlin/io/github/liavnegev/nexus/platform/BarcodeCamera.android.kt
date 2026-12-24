package io.github.liavnegev.nexus.platform

import android.Manifest
import android.content.pm.PackageManager
import android.util.Size
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.LocalLifecycleOwner
import java.util.concurrent.Executors

/** CameraX for the picture, ZXing for the code: both run on the phone, without Google Play services. */
@Composable
actual fun BarcodeCamera(torch: Boolean, onStatus: (CameraStatus) -> Unit, onCode: (String) -> Unit, modifier: Modifier) {
    val context = LocalContext.current
    val owner = LocalLifecycleOwner.current
    val status by rememberUpdatedState(onStatus)
    val found by rememberUpdatedState(onCode)
    var granted by remember { mutableStateOf(ContextCompat.checkSelfPermission(context, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { ok ->
        granted = ok
        if (!ok) status(CameraStatus.Denied)
    }
    val hasCamera = remember { context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY) }
    LaunchedEffect(Unit) {
        if (!hasCamera) status(CameraStatus.Unavailable) else if (!granted) ask.launch(Manifest.permission.CAMERA)
    }
    if (!granted || !hasCamera) return

    var camera by remember { mutableStateOf<Camera?>(null) }
    val view = remember { PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE } }
    DisposableEffect(owner) {
        val main = ContextCompat.getMainExecutor(context)
        val worker = Executors.newSingleThreadExecutor()
        val decoder = BarcodeDecoder()
        var closed = false
        var provider: ProcessCameraProvider? = null
        val preview = Preview.Builder().build().also { it.surfaceProvider = view.surfaceProvider }
        val analysis = ImageAnalysis.Builder()
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setResolutionSelector(
                ResolutionSelector.Builder().setResolutionStrategy(ResolutionStrategy(Size(1280, 720), ResolutionStrategy.FALLBACK_RULE_CLOSEST_HIGHER_THEN_LOWER)).build(),
            )
            .build()
        analysis.setAnalyzer(worker) { image ->
            val code = image.use { decoder.confirmed(it.luma(), it.width, it.height) }
            if (code != null) main.execute { if (!closed) { closed = true; found(code) } }
        }
        val future = ProcessCameraProvider.getInstance(context)
        future.addListener({
            if (closed) return@addListener
            try {
                val p = future.get().also { provider = it }
                val lens = if (p.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
                camera = p.bindToLifecycle(owner, lens, preview, analysis).also {
                    status(if (it.cameraInfo.hasFlashUnit()) CameraStatus.ReadyWithTorch else CameraStatus.Ready)
                }
            } catch (e: Exception) {
                // In use by another app, disabled by a policy, or broken: the digits can still be typed.
                println("Nexus: camera did not open: ${e::class.simpleName}")
                status(CameraStatus.Unavailable)
            }
        }, main)
        onDispose {
            closed = true
            analysis.clearAnalyzer()
            provider?.unbind(preview, analysis)
            worker.shutdown()
        }
    }
    LaunchedEffect(camera, torch) { camera?.takeIf { it.cameraInfo.hasFlashUnit() }?.cameraControl?.enableTorch(torch) }
    AndroidView({ view }, modifier)
}

/** The brightness plane without the padding at the end of each row. */
private fun ImageProxy.luma(): ByteArray {
    val plane = planes[0]
    val buffer = plane.buffer.apply { rewind() }
    val out = ByteArray(width * height)
    if (plane.rowStride == width) buffer.get(out, 0, minOf(out.size, buffer.remaining()))
    else for (y in 0 until height) { buffer.position(y * plane.rowStride); buffer.get(out, y * width, width) }
    return out
}
