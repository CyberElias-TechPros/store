package ng.name.bizz.app.navigation

import android.net.Uri
import ng.name.bizz.app.BuildConfig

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

    companion object {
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
