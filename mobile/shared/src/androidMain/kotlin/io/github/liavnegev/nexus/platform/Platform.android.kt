package io.github.liavnegev.nexus.platform

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalView
import android.view.HapticFeedbackConstants
import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.browser.customtabs.CustomTabsIntent
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

actual typealias PlatformContext = Context

/**
 * Token storage: a random AES-256-GCM key is generated inside the Android Keystore (never
 * exported); values are encrypted with it and kept in app-private SharedPreferences.
 *
 * Chosen over androidx.security:security-crypto because that library is deprecated by Google
 * (no further releases), and over DataStore+Tink because Tink would add a large dependency for
 * a few hundred bytes of data. This is ~40 lines on the platform's own, maintained APIs.
 */
actual class SecureStore actual constructor(context: PlatformContext) : KeyValueStore {
    private val prefs = context.applicationContext.getSharedPreferences("nexus_secure", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    override fun get(key: String): String? {
        val raw = prefs.getString(key, null) ?: return null
        return try {
            val bytes = Base64.decode(raw, Base64.NO_WRAP)
            val iv = bytes.copyOfRange(0, 12)
            val c = Cipher.getInstance("AES/GCM/NoPadding")
            c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, iv))
            String(c.doFinal(bytes, 12, bytes.size - 12), Charsets.UTF_8)
        } catch (e: Exception) {
            // Key lost (e.g. restored backup on a new device): behave as signed out.
            prefs.edit().remove(key).apply(); null
        }
    }

    override fun put(key: String, value: String) {
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.ENCRYPT_MODE, key())
        val out = c.iv + c.doFinal(value.toByteArray(Charsets.UTF_8))
        prefs.edit().putString(key, Base64.encodeToString(out, Base64.NO_WRAP)).apply()
    }

    override fun remove(key: String) { prefs.edit().remove(key).apply() }
    override fun clear() { prefs.edit().clear().apply() }

    private companion object { const val ALIAS = "nexus_secure_store_v1" }
}

/** One small file per key under filesDir/nexus-store. */
actual class PlainStore actual constructor(context: PlatformContext, name: String) : KeyValueStore {
    private val dir = File(context.applicationContext.filesDir, "nexus-$name").apply { mkdirs() }

    private fun file(key: String): File {
        val safe = key.map { if (it.isLetterOrDigit() || it == '.' || it == '_' || it == '-') it else '_' }.joinToString("").take(120)
        return File(dir, safe + "." + Integer.toHexString(key.hashCode()))
    }

    override fun get(key: String): String? = try {
        file(key).takeIf { it.exists() }?.readText()
    } catch (e: Exception) { null }

    override fun put(key: String, value: String) {
        val f = file(key)
        val tmp = File(dir, f.name + ".tmp")
        tmp.writeText(value)
        if (!tmp.renameTo(f)) { f.writeText(value); tmp.delete() } // atomic replace when possible
    }

    override fun remove(key: String) { file(key).delete() }
    override fun clear() { dir.listFiles()?.forEach { it.delete() } }
}

actual class BrowserLauncher actual constructor(private val context: PlatformContext) {
    actual fun open(url: String) {
        val intent = CustomTabsIntent.Builder().setShowTitle(true).build()
        intent.intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)
        intent.launchUrl(context, Uri.parse(url))
    }
}

private val random = SecureRandom()
actual fun secureRandomBytes(size: Int): ByteArray = ByteArray(size).also { random.nextBytes(it) }

actual fun deviceLanguage(): String = Locale.getDefault().language

actual fun applyUiLanguage(language: String) {
    Locale.setDefault(Locale.forLanguageTag(language))
}

actual class NetworkMonitor actual constructor(context: PlatformContext) {
    private val manager = context.applicationContext.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
    private var callback: ConnectivityManager.NetworkCallback? = null

    actual fun start(onChange: () -> Unit) {
        if (callback != null) return
        val cb = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = onChange()
            override fun onLost(network: Network) = onChange()
        }
        try {
            manager?.registerDefaultNetworkCallback(cb)
            callback = cb
        } catch (e: SecurityException) {
            // ACCESS_NETWORK_STATE missing: the app still re-checks at start and after a failed request.
        }
    }

    actual fun close() {
        callback?.let { try { manager?.unregisterNetworkCallback(it) } catch (_: IllegalArgumentException) { /* already gone */ } }
        callback = null
    }
}

@Composable
actual fun rememberThresholdTick(): () -> Unit {
    val view = LocalView.current
    // The tap of the system's own keys: the same short click as a keyboard's, and every phone has it. The one meant for
    // thresholds (GESTURE_THRESHOLD_ACTIVATE, Android 14+) plays the faintest tick there is, which many phones do not let you feel.
    return remember(view) { { view.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY) } }
}
