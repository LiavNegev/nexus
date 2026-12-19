package io.github.liavnegev.nexus.ui.modules

/**
 * Every native page of the app (ADR-025), one per web panel page. [webPath] is the panel's path,
 * so a brief's `href` (e.g. `/shopping?instance=<uuid>`) opens the same page in the app.
 * [moduleId] matches `GET /modules` ids; null = a page every signed-in user has.
 */
enum class Destination(val webPath: String, val moduleId: String?, val adminOnly: Boolean = false) {
    SHOPPING("/shopping", "shopping"),
    CALENDAR("/calendar", "calendar"),
    TASKS("/tasks", "tasks"),
    FINANCE("/finance", "finance"),
    NUTRITION("/nutrition", "nutrition"),
    SMART_HOME("/smart-home", "smartHome"),
    PRINTER("/printer", "printer"),
    SERVER("/server", "server", adminOnly = true),
    APPS("/apps", "apps", adminOnly = true),
    ADMIN("/admin", null, adminOnly = true),
    NOTIFICATIONS("/notifications", null),
    SHARED("/shared", null),
    ACCOUNT("/account", null);

    companion object {
        /** Maps a panel path to a page plus the `instance` query value, or null when the app has no such page. */
        fun fromHref(href: String): Pair<Destination, String?>? {
            val path = href.substringBefore('?').substringBefore('#').trimEnd('/').ifEmpty { "/" }
            val query = href.substringAfter('?', "").substringBefore('#')
            val instance = query.split('&').firstOrNull { it.startsWith("instance=") }?.substringAfter('=')?.ifEmpty { null }
            // Longest match first, so /server/<name> still opens the server page.
            val d = entries.sortedByDescending { it.webPath.length }
                .firstOrNull { path == it.webPath || path.startsWith(it.webPath + "/") } ?: return null
            return d to instance
        }
    }
}
