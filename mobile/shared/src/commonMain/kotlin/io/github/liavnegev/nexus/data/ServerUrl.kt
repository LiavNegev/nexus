package io.github.liavnegev.nexus.data

/** Result of validating what the user typed into the "server address" field. */
sealed interface ServerUrlResult {
    data class Ok(val url: String) : ServerUrlResult
    data object Invalid : ServerUrlResult
    data object CleartextNotAllowed : ServerUrlResult
}

object ServerUrl {
    /**
     * Normalises user input to `scheme://host[:port]` (no trailing slash, no path).
     * A bare host gets `https://`. `http://` is accepted only when [allowCleartext] is true
     * (debug builds); the platform network policy enforces the same rule independently.
     */
    fun normalize(input: String, allowCleartext: Boolean): ServerUrlResult {
        var s = input.trim()
        if (s.isEmpty() || s.any { it.isWhitespace() }) return ServerUrlResult.Invalid
        if (!s.contains("://")) s = "https://$s"
        val scheme = s.substringBefore("://").lowercase()
        if (scheme != "http" && scheme != "https") return ServerUrlResult.Invalid
        val rest = s.substringAfter("://").trimEnd('/')
        if (rest.isEmpty() || rest.contains('/') || rest.contains('?') || rest.contains('#') || rest.contains('@')) {
            // Paths are not supported: the API lives at the origin root (/api/v1).
            return ServerUrlResult.Invalid
        }
        val host: String
        val port: String?
        if (rest.startsWith("[")) {
            val end = rest.indexOf(']')
            if (end < 0) return ServerUrlResult.Invalid
            host = rest.substring(0, end + 1)
            val after = rest.substring(end + 1)
            port = if (after.startsWith(":")) after.substring(1) else if (after.isEmpty()) null else return ServerUrlResult.Invalid
        } else {
            host = rest.substringBefore(':')
            port = if (rest.contains(':')) rest.substringAfter(':') else null
        }
        if (host.isEmpty() || !host.all { it.isLetterOrDigit() || it in ".-_[]:" }) return ServerUrlResult.Invalid
        if (port != null) {
            val p = port.toIntOrNull() ?: return ServerUrlResult.Invalid
            if (p !in 1..65535) return ServerUrlResult.Invalid
        }
        if (scheme == "http" && !allowCleartext) return ServerUrlResult.CleartextNotAllowed
        return ServerUrlResult.Ok("$scheme://$host" + (if (port != null) ":$port" else ""))
    }
}
