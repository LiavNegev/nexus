package io.github.liavnegev.nexus.platform

import androidx.compose.runtime.Composable

/** Opaque handle to whatever the platform needs to reach storage/UI (Android: a Context). */
expect abstract class PlatformContext

/** Minimal string key-value storage; the only persistence API commonMain depends on. */
interface KeyValueStore {
    fun get(key: String): String?
    fun put(key: String, value: String)
    fun remove(key: String)
    fun clear()
}

/**
 * Encrypted storage for the bearer token. Android: AES-256-GCM key held in the Android
 * Keystore (hardware-backed where available). iOS later: Keychain.
 */
expect class SecureStore(context: PlatformContext) : KeyValueStore

/** Plain, non-secret storage (files on Android). Separate [name]s are separate stores, so the cache can be cleared without touching preferences. */
expect class PlainStore(context: PlatformContext, name: String) : KeyValueStore

/** Opens a URL in the system browser (Android: Custom Tabs; iOS later: ASWebAuthenticationSession). */
expect class BrowserLauncher(context: PlatformContext) {
    fun open(url: String)
}

/** Cryptographically secure random bytes (PKCE verifier and state). */
expect fun secureRandomBytes(size: Int): ByteArray

/** Primary language of the device as a lowercase code such as "he" or "en". */
expect fun deviceLanguage(): String

/** Makes the platform resource lookup use [language] (Android: default Locale; iOS later: AppleLanguages). */
expect fun applyUiLanguage(language: String)

/**
 * Reports changes of the default network (Wi-Fi <-> mobile data <-> VPN), so the app can pick
 * the right server address again (ADR-025 point 3). [close] must unregister the platform callback.
 */
expect class NetworkMonitor(context: PlatformContext) {
    /** Calls [onChange] (from any thread) whenever the default network appears, disappears or changes. */
    fun start(onChange: () -> Unit)
    fun close()
}

/**
 * The phone's own light tick for "far enough, let go now" (pull to refresh). It goes through the
 * system haptics, so the phone's touch-feedback setting decides whether anything is felt.
 */
@Composable
expect fun rememberThresholdTick(): () -> Unit
