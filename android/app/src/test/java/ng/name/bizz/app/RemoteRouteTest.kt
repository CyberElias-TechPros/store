package ng.name.bizz.app

import ng.name.bizz.app.navigation.RemoteRoute
import ng.name.bizz.app.navigation.Routes
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * `RemoteRoute` is the only bridge between a config document and navigation, so
 * it is where a bad config would turn into the app going somewhere it should
 * not. These tests are the contract: a closed vocabulary, and `null` for
 * everything else.
 */
class RemoteRouteTest {

    @Test
    fun `resolves the four known tabs`() {
        // `points` deliberately resolves to the account tab: there is no Points
        // Hub in this build, and the account screen is where the entry point
        // lives. That is a product decision, asserted here so changing it is a
        // deliberate edit rather than an accident.
        assertEquals(RemoteRoute.Tab(Routes.ACCOUNT), RemoteRoute.parse("points"))
        assertEquals(RemoteRoute.Tab(Routes.search()), RemoteRoute.parse("search"))
        assertEquals(RemoteRoute.Tab(Routes.SAVED), RemoteRoute.parse("saved"))
        assertEquals(RemoteRoute.Tab(Routes.ACCOUNT), RemoteRoute.parse("account"))
    }

    @Test
    fun `resolves a store slug`() {
        assertEquals(RemoteRoute.Store("ankara-house"), RemoteRoute.parse("open-store:ankara-house"))
        assertEquals(RemoteRoute.Store("shop2"), RemoteRoute.parse("open-store:shop2"))
    }

    @Test
    fun `rejects urls and schemes`() {
        // A route is not a link. Honouring one here would turn the config
        // document into an open redirect.
        assertNull(RemoteRoute.parse("https://evil.example"))
        assertNull(RemoteRoute.parse("javascript:alert(1)"))
        // The app's own App Link scheme: a config must not be able to mint a
        // sign-in verify link, which is why schemes fail the slug check.
        assertNull(RemoteRoute.parse("bizz://verify?token=abc"))
        assertNull(RemoteRoute.parse("//evil.example/path"))
    }

    @Test
    @Test
    fun `rejects near-misses of known routes`() {
        // Prefix matching would let all of these through.
        assertNull(RemoteRoute.parse("pointsextra"))
        assertNull(RemoteRoute.parse("points/../account"))
        assertNull(RemoteRoute.parse("Search"))
        assertNull(RemoteRoute.parse("saved stuff"))
    }

    @Test
    fun `rejects a malformed slug`() {
        assertNull(RemoteRoute.parse("open-store:"))
        assertNull(RemoteRoute.parse("open-store:   "))
        assertNull(RemoteRoute.parse("open-store:Ankara House"))
        assertNull(RemoteRoute.parse("open-store:../admin"))
        assertNull(RemoteRoute.parse("open-store:a/b"))
    }

    @Test
    fun `rejects empty and null`() {
        assertNull(RemoteRoute.parse(null))
        assertNull(RemoteRoute.parse(""))
        assertNull(RemoteRoute.parse("   "))
    }

    @Test
    fun `tolerates surrounding whitespace`() {
        assertEquals(RemoteRoute.Tab(Routes.SAVED), RemoteRoute.parse("  saved  "))
        assertEquals(RemoteRoute.Store("shop"), RemoteRoute.parse("  open-store:shop  "))
    }
}
