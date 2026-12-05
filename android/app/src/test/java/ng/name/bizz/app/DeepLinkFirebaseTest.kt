package ng.name.bizz.app

import ng.name.bizz.app.navigation.DeepLink
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * Firebase email links must survive the two paths that already existed:
 * parsing an incoming intent, and round-tripping through saved instance state.
 *
 * Both are easy to break silently — a link that stops routing looks exactly
 * like "the email never arrived" to a user, and the custom scheme fallback only
 * exists because App Links can go unverified.
 */
class DeepLinkFirebaseTest {

    private val appHost = "bizz.name.ng"

    @Test
    fun `parses a firebase email link on the project domain`() {
        val url = "https://bizz-name-ng.firebaseapp.com/__/auth/links" +
            "?link=https%3A%2F%2Fbizz.name.ng%2Flogin&oobCode=ABC123&mode=signIn"

        val parsed = DeepLink.parse(
            scheme = "https",
            host = "bizz-name-ng.firebaseapp.com",
            path = "/__/auth/links",
            token = null,
            appHost = appHost,
            url = url,
        )

        assertEquals(DeepLink.FirebaseEmailLink(url), parsed)
    }

    @Test
    fun `keeps the full url because firebase parses it itself`() {
        val url = "https://bizz-name-ng.firebaseapp.com/__/auth/links?oobCode=X&mode=signIn"
        val parsed = DeepLink.parse(
            scheme = "https",
            host = "bizz-name-ng.firebaseapp.com",
            path = "/__/auth/links",
            token = null,
            appHost = appHost,
            url = url,
        ) as DeepLink.FirebaseEmailLink

        // Truncating or re-encoding this breaks the SDK's own verification.
        assertEquals(url, parsed.url)
    }

    @Test
    fun `survives a rotation through saved instance state`() {
        val url = "https://bizz-name-ng.firebaseapp.com/__/auth/links?oobCode=X:Y&mode=signIn"
        val original = DeepLink.FirebaseEmailLink(url)

        // ':' appears inside the URL; the round-trip splits on the first one only.
        val restored = DeepLink.parseForState(original.toStateString())

        assertEquals(original, restored)
    }

    @Test
    fun `does not claim other firebase hosting paths`() {
        assertNull(
            DeepLink.parse(
                scheme = "https",
                host = "bizz-name-ng.firebaseapp.com",
                path = "/__/auth/handler",
                token = null,
                appHost = appHost,
                url = "https://bizz-name-ng.firebaseapp.com/__/auth/handler",
            ),
        )
    }

    @Test
    fun `still parses the existing magic link`() {
        assertEquals(
            DeepLink.VerifyToken("abc"),
            DeepLink.parse(
                scheme = "https",
                host = appHost,
                path = "/verify/app",
                token = "abc",
                appHost = appHost,
                url = "https://bizz.name.ng/verify/app?token=abc",
            ),
        )
    }

    @Test
    fun `still parses the custom scheme fallback`() {
        assertEquals(
            DeepLink.VerifyToken("abc"),
            DeepLink.parse(
                scheme = "bizz",
                host = "verify",
                token = "abc",
                path = null,
                appHost = appHost,
                url = "bizz://verify?token=abc",
            ),
        )
    }
}
