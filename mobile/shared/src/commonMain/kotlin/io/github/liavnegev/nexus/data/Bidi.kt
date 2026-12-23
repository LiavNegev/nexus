package io.github.liavnegev.nexus.data

/*
 * Left-to-right text inside Hebrew. A path, an address or "512 MB" has slashes, periods and
 * spaces at its edges or between digits and letters; the bidi algorithm gives those the
 * paragraph's direction, so in Hebrew "/opt/x." shows as ".opt/x/" and "512 MB" as "MB 512".
 * The isolates U+2066...U+2069 keep the token in order (the web uses `dir="ltr"`); they draw nothing.
 */

/** [text] as one left-to-right island. */
fun isolateLtr(text: String): String = "\u2066$text\u2069"

/** Like [isolateLtr], and a short path also stays on one line ("/" and "-" are line-break points). */
private fun isolateToken(token: String): String =
    isolateLtr(if (token.length > 32) token else token.replace(Regex("[/-]")) { it.value + "\u2060" })

/** URLs, absolute paths and host:port, without the punctuation that ends a sentence. */
private val CODE_TOKEN = Regex("""(?:https?://|(?<![\p{L}\p{N}])/(?=[A-Za-z]))[A-Za-z0-9_\-./:?=&%#~]*[A-Za-z0-9_\-/]|(?<![\w.])\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?""")

/** For text the server sends (app descriptions and notes): isolates every path and address in it. */
fun isolateCode(text: String): String = CODE_TOKEN.replace(text) { isolateToken(it.value) }
