import java.util.Properties

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.compose.multiplatform)
}

// Release signing: ~/.config/nexus/android-signing.properties (storeFile, storePassword, keyAlias, keyPassword).
// If the file is missing the release APK is simply left unsigned, so CI and fresh clones still build.
val signingProps = Properties().apply {
    val f = file("${System.getProperty("user.home")}/.config/nexus/android-signing.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val hasSigning = signingProps.getProperty("storeFile") != null

// versionCode = number of commits (always grows); versionName = 0.2.<count>. Override: -PnexusVersionName=...
val commitCount: Int = runCatching {
    providers.exec { commandLine("git", "rev-list", "--count", "HEAD"); workingDir = rootDir }
        .standardOutput.asText.get().trim().toInt()
}.getOrDefault(1)
// google-services.json (Firebase) is per-owner and never committed; without it the build works but push is off.
val hasGoogleServices = file("google-services.json").exists()
if (hasGoogleServices) apply(plugin = "com.google.gms.google-services")

android {
    namespace = "io.github.liavnegev.nexus"
    // Latest stable Compose/AndroidX AARs require compiling against API 37.1; targetSdk stays 36:
    // targeting 37 blocks the home network until the user grants ACCESS_LOCAL_NETWORK (docs/play-protect.md).
    compileSdk {
        version = release(libs.versions.android.compileSdk.get().toInt()) { minorApiLevel = 1 }
    }

    defaultConfig {
        applicationId = "io.github.liavnegev.nexus"
        minSdk = libs.versions.android.minSdk.get().toInt()
        targetSdk = libs.versions.android.targetSdk.get().toInt()
        versionCode = commitCount
        versionName = (project.findProperty("nexusVersionName") as String?) ?: "0.2.$commitCount"
    }
    signingConfigs {
        if (hasSigning) create("release") {
            storeFile = file(signingProps.getProperty("storeFile"))
            storePassword = signingProps.getProperty("storePassword")
            keyAlias = signingProps.getProperty("keyAlias")
            keyPassword = signingProps.getProperty("keyPassword")
            // v2 is what Android 8 reads; v3 (Android 9+) adds the option to rotate the key one day without
            // breaking updates. v1 is only for Android 6 and older, below our minSdk.
            enableV1Signing = false
            enableV2Signing = true
            enableV3Signing = true
        }
    }
    buildTypes {
        release {
            isDebuggable = false // publish-apk.sh also refuses a debuggable APK
            isMinifyEnabled = false
            // Signed only when the owner's properties file exists. Debug and release use different keys,
            // so one cannot update the other (uninstall first when switching); that is expected.
            if (hasSigning) signingConfig = signingConfigs.getByName("release")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(project(":shared"))
    implementation(libs.androidx.activity.compose)
    implementation(libs.androidx.browser)
    implementation(libs.androidx.core.ktx)
    implementation(libs.compose.runtime)
    implementation(libs.compose.foundation)
    implementation(libs.compose.material3)
    implementation(libs.compose.ui)
    implementation(libs.androidx.work.runtime)
    implementation(libs.ktor.client.okhttp) // HTTP engine for the update check and push registration
    implementation(platform(libs.firebase.bom))
    implementation(libs.firebase.messaging)
}
