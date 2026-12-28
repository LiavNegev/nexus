import groovy.json.JsonSlurper

buildscript {
    repositories { mavenCentral() }
    // Only used by the spec-preprocessing task below (YAML parsing).
    dependencies { classpath("org.yaml:snakeyaml:2.4") }
}

plugins {
    alias(libs.plugins.kotlin.multiplatform)
    alias(libs.plugins.kotlin.serialization)
    alias(libs.plugins.kotlin.compose)
    alias(libs.plugins.compose.multiplatform)
    alias(libs.plugins.android.kmp.library)
    alias(libs.plugins.openapi.generator)
}

val generatedApiDir = layout.buildDirectory.dir("generated/openapi")
val generatedThemeDir = layout.buildDirectory.dir("generated/tokens/kotlin")
val preparedSpec = layout.buildDirectory.file("openapi/openapi-android.json")

// ---------------------------------------------------------------------------
// 1. Contract -> API client. The contract is OpenAPI 3.1; the Kotlin generator's
//    3.1 support is partial, so a tiny preprocessing step (see tools in this file)
//    rewrites `type: [x, "null"]` and `const` into 3.0 shapes in a COPY under build/.
//    The contract itself is never edited.
// ---------------------------------------------------------------------------
val prepareOpenApiSpec = tasks.register("prepareOpenApiSpec") {
    val src = rootProject.layout.projectDirectory.file("../contracts/openapi.yaml")
    inputs.file(src)
    outputs.file(preparedSpec)
    doLast {
        val text = src.asFile.readText()
        val out = org.yaml.snakeyaml.Yaml().load<Any>(text)
        @Suppress("UNCHECKED_CAST")
        fun fix(node: Any?): Any? = when (node) {
            is MutableMap<*, *> -> {
                val m = node as MutableMap<String, Any?>
                val t = m["type"]
                if (t is List<*>) {
                    val nonNull = t.filter { it != "null" }
                    m["type"] = nonNull.firstOrNull() ?: "string"
                    if (t.contains("null")) m["nullable"] = true
                    if (nonNull.size > 1) { m.remove("type") }
                }
                // Generator emits invalid Kotlin for `additionalProperties: true` on classes; extra keys
                // are ignored by the client anyway (ignoreUnknownKeys), so drop it.
                if (m["additionalProperties"] == true && m["properties"] != null) m.remove("additionalProperties")
                if (m.containsKey("const")) {
                    val c = m.remove("const")
                    m["enum"] = mutableListOf(c)
                    if (m["type"] == null) m["type"] = "string"
                }
                val one = m["oneOf"]
                if (one is List<*> && one.any { (it as? Map<*, *>)?.get("type") == "null" }) {
                    val rest = one.filter { (it as? Map<*, *>)?.get("type") != "null" }
                    m.remove("oneOf")
                    m["nullable"] = true
                    if (rest.size == 1) {
                        val r = rest[0] as Map<String, Any?>
                        if (r.containsKey("\$ref")) m["allOf"] = mutableListOf(r) else m.putAll(r)
                    } else m["oneOf"] = rest.toMutableList()
                }
                m.keys.toList().forEach { m[it] = fix(m[it]) }
                m
            }
            is MutableList<*> -> { (node as MutableList<Any?>).replaceAll { fix(it) }; node }
            else -> node
        }
        @Suppress("UNCHECKED_CAST")
        val root = out as MutableMap<String, Any?>
        // Keep only what the app uses: operations marked `x-contract: strict`, minus admin/invite/user
        // directory endpoints; then drop schemas nothing references any more. The one admin path
        // kept is /admin/settings: the app's Settings screen shows the registration mode to admins.
        @Suppress("UNCHECKED_CAST")
        val paths = root["paths"] as MutableMap<String, MutableMap<String, Any?>>
        val skipPrefixes = listOf("/admin", "/invites", "/users", "/instances/{instanceId}/shares")
        val keepPaths = setOf("/admin/settings")
        paths.entries.removeIf { (path, ops) ->
            if (path !in keepPaths && skipPrefixes.any { path.startsWith(it) }) return@removeIf true
            ops.entries.removeIf { (k, v) -> k in setOf("get", "put", "post", "patch", "delete") && (v as Map<*, *>)["x-contract"] != "strict" }
            ops.keys.none { it in setOf("get", "put", "post", "patch", "delete") }
        }
        @Suppress("UNCHECKED_CAST")
        val components = root["components"] as MutableMap<String, MutableMap<String, Any?>>
        val schemas = components["schemas"]!!
        fun refsIn(node: Any?, out: MutableSet<String>) {
            when (node) {
                is Map<*, *> -> node.forEach { (k, v) ->
                    if (k == "\$ref" && v is String) out.add(v) else refsIn(v, out)
                }
                is List<*> -> node.forEach { refsIn(it, out) }
            }
        }
        val used = mutableSetOf<String>()
        val queue = ArrayDeque<String>()
        val seedRefs = mutableSetOf<String>()
        refsIn(paths, seedRefs)
        queue.addAll(seedRefs)
        while (queue.isNotEmpty()) {
            val ref = queue.removeFirst()
            if (!used.add(ref)) continue
            val name = ref.substringAfterLast('/')
            if (ref.startsWith("#/components/schemas/")) {
                val inner = mutableSetOf<String>(); refsIn(schemas[name], inner); queue.addAll(inner)
            }
            // A shared response (409, 503) can name a schema nothing else uses.
            if (ref.startsWith("#/components/responses/")) {
                val inner = mutableSetOf<String>(); refsIn(components["responses"]?.get(name), inner); queue.addAll(inner)
            }
        }
        val keepSchemas = used.filter { it.startsWith("#/components/schemas/") }.map { it.substringAfterLast('/') }.toSet()
        schemas.keys.retainAll(keepSchemas)
        fix(root)
        root["openapi"] = "3.0.3"
        (root["info"] as? MutableMap<String, Any?>)?.remove("summary")
        val f = preparedSpec.get().asFile
        f.parentFile.mkdirs()
        f.writeText(groovy.json.JsonOutput.toJson(root))
    }
}

openApiGenerate {
    generatorName.set("kotlin")
    library.set("multiplatform")
    inputSpec.set(preparedSpec.get().asFile.absolutePath)
    outputDir.set(generatedApiDir.get().asFile.absolutePath)
    packageName.set("io.github.liavnegev.nexus.api")
    apiPackage.set("io.github.liavnegev.nexus.api.apis")
    modelPackage.set("io.github.liavnegev.nexus.api.models")
    configOptions.set(
        mapOf(
            "dateLibrary" to "string",
            "enumPropertyNaming" to "UPPERCASE",
        ),
    )
    typeMappings.set(mapOf("object" to "JsonObject", "AnyType" to "JsonElement"))
    importMappings.set(mapOf("JsonObject" to "kotlinx.serialization.json.JsonObject", "JsonElement" to "kotlinx.serialization.json.JsonElement"))
    globalProperties.set(mapOf("apiTests" to "false", "modelTests" to "false", "apiDocs" to "false", "modelDocs" to "false"))
}
tasks.named("openApiGenerate") {
    dependsOn(prepareOpenApiSpec)
    // The generator never deletes files it no longer emits; start from a clean directory.
    doFirst { delete(generatedApiDir) }
}

// ---------------------------------------------------------------------------
// 2. design-tokens.json -> Kotlin theme (ADR-012)
// ---------------------------------------------------------------------------
val generateDesignTokens = tasks.register("generateDesignTokens") {
    val src = rootProject.layout.projectDirectory.file("../contracts/design-tokens.json")
    inputs.file(src)
    outputs.dir(generatedThemeDir)
    doLast {
        @Suppress("UNCHECKED_CAST")
        val json = JsonSlurper().parse(src.asFile) as Map<String, Any?>
        fun camel(s: String) = s.split('-').mapIndexed { i, p -> if (i == 0) p else p.replaceFirstChar { it.uppercase() } }.joinToString("")
        fun ident(k: String) = camel(k).let { if (it[0].isDigit()) "s$it" else it }
        fun colorLiteral(hex: String): String = "Color(0xFF" + hex.removePrefix("#").uppercase() + ")"
        @Suppress("UNCHECKED_CAST")
        val colors = json["color"] as Map<String, Map<String, String>>
        @Suppress("UNCHECKED_CAST")
        val radius = json["radius"] as Map<String, Number>
        @Suppress("UNCHECKED_CAST")
        val space = json["space"] as Map<String, Number>
        @Suppress("UNCHECKED_CAST")
        val font = json["font"] as Map<String, Any?>
        @Suppress("UNCHECKED_CAST")
        val sizes = (font["size"] as Map<String, Number>)
        fun idn(s: String) = camel(s).replaceFirstChar { it.uppercase() }
        val sb = StringBuilder()
        sb.appendLine("// GENERATED from contracts/design-tokens.json by :shared:generateDesignTokens. Do not edit.")
        sb.appendLine("package io.github.liavnegev.nexus.theme")
        sb.appendLine()
        sb.appendLine("import androidx.compose.ui.graphics.Color")
        sb.appendLine("import androidx.compose.ui.unit.dp")
        sb.appendLine("import androidx.compose.ui.unit.sp")
        sb.appendLine()
        sb.appendLine("data class NexusPalette(")
        colors.getValue("light").keys.forEach { sb.appendLine("    val ${camel(it)}: Color,") }
        sb.appendLine(")")
        sb.appendLine()
        for (mode in listOf("light", "dark")) {
            sb.appendLine("val Nexus${mode.replaceFirstChar { it.uppercase() }}Palette = NexusPalette(")
            colors.getValue(mode).forEach { (k, v) -> sb.appendLine("    ${camel(k)} = ${colorLiteral(v)},") }
            sb.appendLine(")")
            sb.appendLine()
        }
        sb.appendLine("object NexusRadius {")
        radius.forEach { (k, v) -> sb.appendLine("    val ${camel(k)} = ${v}.dp") }
        sb.appendLine("}")
        sb.appendLine()
        sb.appendLine("object NexusSpace {")
        space.forEach { (k, v) -> sb.appendLine("    val ${ident(k)} = ${v}.dp") }
        sb.appendLine("}")
        sb.appendLine()
        sb.appendLine("object NexusFontSize {")
        sizes.forEach { (k, v) -> sb.appendLine("    val ${ident(k)} = ${v}.sp") }
        sb.appendLine("}")
        val outFile = generatedThemeDir.get().file("io/github/liavnegev/nexus/theme/GeneratedTokens.kt").asFile
        outFile.parentFile.mkdirs()
        outFile.writeText(sb.toString())
    }
}

kotlin {
    android {
        namespace = "io.github.liavnegev.nexus.shared"
        compileSdk { version = release(libs.versions.android.compileSdk.get().toInt()) { minorApiLevel = 1 } }
        minSdk = libs.versions.android.minSdk.get().toInt()
        androidResources { enable = true }
        withHostTest { isIncludeAndroidResources = true }
    }
    // iosArm64()/iosSimulatorArm64() can be added here later; commonMain has no Android APIs.

    sourceSets {
        commonMain {
            kotlin.srcDir(generatedApiDir.map { it.dir("src/commonMain/kotlin") })
            kotlin.srcDir(generatedThemeDir)
            dependencies {
                implementation(libs.compose.runtime)
                implementation(libs.compose.foundation)
                implementation(libs.compose.material3)
                implementation(libs.compose.ui)
                implementation(libs.compose.resources)
                api(libs.kotlinx.serialization.json)
                api(libs.kotlinx.coroutines.core)
                api(libs.kotlinx.datetime)
                api(libs.ktor.client.core)
                implementation(libs.ktor.client.content.negotiation)
                implementation(libs.ktor.serialization.json)
            }
        }
        commonTest.dependencies {
            implementation(kotlin("test"))
            implementation(libs.kotlinx.coroutines.test)
            implementation(libs.ktor.client.mock)
        }
        androidMain.dependencies {
            implementation(libs.ktor.client.okhttp)
            implementation(libs.androidx.core.ktx)
            implementation(libs.kotlinx.coroutines.android)
            implementation(libs.androidx.browser)
            implementation(libs.androidx.activity.compose) // camera permission request
            implementation(libs.androidx.camera.camera2)
            implementation(libs.androidx.camera.lifecycle)
            implementation(libs.androidx.camera.view)
            implementation(libs.zxing.core)
        }
        getByName("androidHostTest").dependencies {
            implementation(libs.robolectric)
            implementation(libs.compose.ui.test.junit4)
        }
    }
}

tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompilationTask<*>>().configureEach {
    dependsOn("openApiGenerate", generateDesignTokens)
}

compose.resources {
    packageOfResClass = "io.github.liavnegev.nexus.resources"
    publicResClass = false
}

// The release variant packages an ART profile from the generated-sources folder; make the order explicit.
tasks.matching { it.name.endsWith("ArtProfile") }.configureEach { dependsOn("openApiGenerate") }

// Compose resources accept the same string name in two files at build time, then crash the app with
// "has more than one file" the first time that text is drawn (it took down Calendar and Tasks once).
// Each module keeps its own strings_<module>.xml, so fail the build on a repeated name instead.
val checkDuplicateStrings = tasks.register("checkDuplicateStrings") {
    val resDir = layout.projectDirectory.dir("src/commonMain/composeResources")
    inputs.dir(resDir)
    doLast {
        val nameRe = Regex("""<(string|plurals|string-array)\s+name="([^"]+)"""")
        val problems = resDir.asFile.listFiles { f -> f.isDirectory && f.name.startsWith("values") }.orEmpty().flatMap { dir ->
            dir.listFiles { f -> f.extension == "xml" }.orEmpty()
                .flatMap { f -> nameRe.findAll(f.readText()).map { it.groupValues[2] to f.name } }
                .groupBy({ it.first }, { it.second })
                .filterValues { it.size > 1 }
                .map { (name, files) -> "${dir.name}: '$name' in ${files.joinToString()}" }
        }
        if (problems.isNotEmpty()) throw GradleException("Duplicate string names (the app would crash on them):\n" + problems.joinToString("\n"))
    }
}
tasks.withType<org.jetbrains.kotlin.gradle.tasks.KotlinCompilationTask<*>>().configureEach { dependsOn(checkDuplicateStrings) }
