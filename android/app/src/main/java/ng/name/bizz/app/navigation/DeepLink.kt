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
    data class Product(val slug: String, val variant: String? = null) : DeepLink
    data class Store(val slug: String) : DeepLink

    /**
     * A **Firebase** email-link sign-in: the user clicked the link Firebase
     * sent and it opened `https://<project>.firebaseapp.com/__/auth/links?...`.
     *
     * Distinct from [VerifyToken], which is our own magic link. The whole URL
     * is kept because Firebase's SDK parses the `oobCode` out of it itself,
     * and it rejects a link whose query has been rewritten.
     *
     * The email address is deliberately *not* part of this object. Firebase
     * requires it to complete sign-in, and the docs are explicit that it must
     * not travel in the URL ("this may enable session injections") — it is
     * read from local storage at completion time instead.
     */
    data class FirebaseEmailLink(val url: String) : DeepLink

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
        is Product -> "product:$slug" + (variant?.let { "\t$it" } ?: "")
        is Store -> "store:$slug"
        // The URL itself contains ':', so it follows the first separator
        // unharmed: "firebase-link:https://…".
        is FirebaseEmailLink -> "firebase-link:$url"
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
                "product" -> Product(value.substringBefore('\t'), value.substringAfter('\t', "").takeIf { it.isNotBlank() })
                "store" -> Store(value)
                "firebase-link" -> FirebaseEmailLink(value)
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
                variant = uri.getQueryParameter("variant"),
                appHost = BuildConfig.APP_LINK_HOST,
                url = uri.toString(),
            )
        }


        /**
         * @param url the full link, needed only for Firebase email links —
         *   their SDK wants the original string, not its parts.
         */
        fun parse(
            scheme: String?,
            host: String?,
            path: String?,
            token: String?,
            appHost: String,
            url: String?,
            variant: String? = null,
        ): DeepLink? {
            val normalizedScheme = scheme?.lowercase() ?: return null
            val segments = path.orEmpty().trim('/').split('/').filter { it.isNotEmpty() }

            if (normalizedScheme == "bizz" && host == "verify") {
                return token?.takeIf { it.isNotBlank() }?.let { VerifyToken(it) }
            }
            // Firebase Hosting puts email links here on whichever project
            // domain matched — the default `PROJECT.firebaseapp.com`, or a
            // custom Hosting domain. Matching the path rather than hard-coding
            // the project id means renaming or adding a domain needs no app
            // release.
            if (normalizedScheme == "https" && segments == listOf("__", "auth", "links")) {
                return url?.takeIf { it.isNotBlank() }?.let { FirebaseEmailLink(it) }
            }
            if (normalizedScheme != "https" || !host.equals(appHost, ignoreCase = true)) return null

            return when {
                segments == listOf("verify", "app") -> token?.takeIf { it.isNotBlank() }?.let { VerifyToken(it) }
                segments.size == 2 && segments[0] == "product" -> Product(segments[1], variant?.takeIf { it.isNotBlank() && it.length <= 120 && it.none { character -> character.isISOControl() } })
                segments.size == 2 && segments[0] == "store" -> Store(segments[1])
                else -> null
            }
        }
    }
}
