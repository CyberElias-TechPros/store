package ng.name.bizz.app.navigation

import android.net.Uri
import ng.name.bizz.BuildConfig

/**
 * The handful of URLs the app claims (see AndroidManifest.xml), as sealed
 * destinations. Parsing works on primitives so it is unit-testable without
 * Android; `parse(uri)` adapts the `Uri`.
 *
 *   https://bizz.name.ng/verify/app?token=…   →  VerifyToken  (sign-in email, App Link)
 *   bizz://verify?token=…                     →  VerifyToken  (custom-scheme fallback)
 *   https://bizz.name.ng/product/<slug>      →  Product
 *   https://bizz.name.ng/store/<slug>        →  Store
 */
sealed interface DeepLink {
    data class VerifyToken(val token: String) : DeepLink
    data class Product(val slug: String) : DeepLink
    data class Store(val slug: String) : DeepLink

    /**
     * A string form that survives `onSaveInstanceState`.
     *
     * Keeping the pending link across a config change is what stops a rotation
     * from re-verifying an already-consumed magic-link token. A URI is not
     * `Parcelable` in a Bundle without extra work, so the state is the same
     * primitive shape [parseForState] reads back.
     */
    fun toStateString(): String = when (this) {
        is VerifyToken -> "verify:$token"
        is Product -> "product:$slug"
        is Store -> "store:$slug"
    }

    companion object {
        /** Reverse of [toStateString]; null for anything unrecognised. */
        fun parseForState(state: String?): DeepLink? {
            val raw = state?.trim().orEmpty()
            val separator = raw.indexOf(':')
            if (separator <= 0) return null
            val kind = raw.substring(0, separator)
            val value = raw.substring(separator + 1)
            if (value.isBlank()) return null
            return when (kind) {
                "verify" -> VerifyToken(value)
                "product" -> Product(value)
                "store" -> Store(value)
                else -> null
            }
        }

        fun parse(uri: Uri?): DeepLink? {
            if (uri == null) return null
            return parse(
                scheme = uri.scheme,
                host = uri.host,
                path = uri.path,
                token = uri.getQueryParameter("token"),
                appHost = BuildConfig.APP_LINK_HOST,
            )
        }

        fun parse(scheme: String?, host: String?, path: String?, token: String?, appHost: String): DeepLink? {
            val normalizedScheme = scheme?.lowercase() ?: return null
            val segments = path.orEmpty().trim('/').split('/').filter { it.isNotEmpty() }

            if (normalizedScheme == "bizz" && host == "verify") {
                return token?.takeIf { it.isNotBlank() }?.let { VerifyToken(it) }
            }
            if (normalizedScheme != "https" || !host.equals(appHost, ignoreCase = true)) return null

            return when {
                segments == listOf("verify", "app") -> token?.takeIf { it.isNotBlank() }?.let { VerifyToken(it) }
                segments.size == 2 && segments[0] == "product" -> Product(segments[1])
                segments.size == 2 && segments[0] == "store" -> Store(segments[1])
                else -> null
            }
        }
    }
}
