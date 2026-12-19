package io.github.liavnegev.nexus.data

/**
 * Result of validating what the user typed into the "server address" field. [Ok.candidates] are
 * origins (`scheme://host[:port]`) in the order to try them.
 */
sealed interface ServerUrlResult {
    data class Ok(val candidates: List<String>) : ServerUrlResult {
        constructor(url: String) : this(listOf(url))
        val url: String get() = candidates.first()
    }
    data object Invalid : ServerUrlResult
    data object CleartextNotAllowed : ServerUrlResult
}

object ServerUrl {
    /**
     * Normalises user input to candidate origins `scheme://host[:port]` (no trailing slash, no
     * path). A typed scheme is used as it is. A bare host yields `https://` first and, only when
     * the host is private (ADR-025 point 4), `http://` as a second candidate, so
     * `192.168.1.100:3080` works on a home network without a certificate. `http://` to a public
     * host is refused in every build; the platform network config permits cleartext, so this
     * code is the only gate.
     */
    fun normalize(input: String): ServerUrlResult {
        var s = input.trim()
        if (s.isEmpty() || s.any { it.isWhitespace() }) return ServerUrlResult.Invalid
        val typedScheme = s.contains("://")
        if (!typedScheme) s = "https://$s"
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
        val hostPort = host.lowercase() + (if (port != null) ":$port" else "")
        val private = isPrivateHost(host)
        if (typedScheme) {
            if (scheme == "http" && !private) return ServerUrlResult.CleartextNotAllowed
            return ServerUrlResult.Ok(listOf("$scheme://$hostPort"))
        }
        return ServerUrlResult.Ok(if (private) listOf("https://$hostPort", "http://$hostPort") else listOf("https://$hostPort"))
    }

    /** True when an origin may be contacted: https always, http only for private hosts. */
    fun isAllowedOrigin(origin: String): Boolean {
        val scheme = origin.substringBefore("://", "").lowercase()
        if (scheme == "https") return true
        if (scheme != "http") return false
        return isPrivateHost(hostOf(origin))
    }

    /** The host of an origin, IPv6 keeping its brackets, port dropped. */
    fun hostOf(origin: String): String {
        val rest = origin.substringAfter("://").trimEnd('/')
        return if (rest.startsWith("[")) rest.substring(0, rest.indexOf(']') + 1) else rest.substringBefore(':')
    }

    /**
     * Private = a host that is not reachable from the public internet: RFC 1918, Tailscale's
     * 100.64/10, loopback, link-local/ULA IPv6 and the usual home-network names.
     */
    fun isPrivateHost(rawHost: String): Boolean {
        val host = rawHost.lowercase().trimEnd('.')
        if (host.startsWith("[")) return isPrivateV6(host.removePrefix("[").removeSuffix("]"))
        parseV4(host)?.let { (a, b) ->
            return a == 10 || a == 127 || (a == 172 && b in 16..31) || (a == 192 && b == 168) || (a == 100 && b in 64..127)
        }
        return host == "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".lan") ||
            host.endsWith(".home.arpa") || host.endsWith(".ts.net")
    }

    private fun parseV4(host: String): Pair<Int, Int>? {
        val parts = host.split('.')
        if (parts.size != 4) return null
        val nums = parts.map { p -> p.takeIf { it.isNotEmpty() && it.length <= 3 && it.all(Char::isDigit) }?.toInt()?.takeIf { it <= 255 } ?: return null }
        return nums[0] to nums[1]
    }

    private fun isPrivateV6(addr: String): Boolean {
        if (addr == "::1") return true
        val first = addr.substringBefore(':')
        val g = first.toIntOrNull(16) ?: return false
        return (g and 0xfe00) == 0xfc00 || (g and 0xffc0) == 0xfe80 // fc00::/7 and fe80::/10
    }
}
