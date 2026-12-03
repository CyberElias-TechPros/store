package ng.name.bizz.app.navigation

/**
 * Turns a config-supplied route string into somewhere the app already knows how
 * to go.
 *
 * This is the narrowest possible bridge between "the server said something" and
 * "the app navigates". It is a **closed vocabulary**: the server may only choose
 * from destinations compiled into this file, and anything unrecognised resolves
 * to `null` — the banner's action is dropped rather than the app guessing.
 *
 * That is what keeps remote config on the right side of the store rules. The
 * server cannot introduce a destination, only pick one. If a future feature needs
 * a new destination, it ships in an update like everything else.
 */
sealed interface RemoteRoute {
    /** One of the four tabs, by its route name (`Routes.HOME`, …). */
    data class Tab(val route: String) : RemoteRoute

    /** A store page, `open-store:<slug>`. */
    data class Store(val slug: String) : RemoteRoute

    companion object {
        /**
         * `null` for anything the app does not recognise, including URLs — a
         * route is not a link, and treating it as one would be an open redirect
         * driven by a config file.
         */
        fun parse(route: String?): RemoteRoute? {
            val value = route?.trim().orEmpty()
            if (value.isEmpty()) return null
            return when {
                // `points` has no hub in this build yet, so it lands on the
                // account tab, which is where the entry point lives today.
                // When the Points Hub ships, this line changes with it.
                value == "points" -> Tab(Routes.ACCOUNT)
                value == "search" -> Tab(Routes.search())
                value == "saved" -> Tab(Routes.SAVED)
                value == "account" -> Tab(Routes.ACCOUNT)
                value.startsWith(STORE_PREFIX) -> {
                    val slug = value.removePrefix(STORE_PREFIX).trim()
                    // Slugs are lowercase-hyphenated; anything else is not one,
                    // and passing it to the API would just 404.
                    if (slug.matches(SLUG_PATTERN)) Store(slug) else null
                }
                else -> null
            }
        }

        private const val STORE_PREFIX = "open-store:"
        private val SLUG_PATTERN = Regex("^[a-z0-9]+(-[a-z0-9]+)*$")
    }
}
