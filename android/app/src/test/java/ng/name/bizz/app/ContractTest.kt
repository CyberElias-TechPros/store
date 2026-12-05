package ng.name.bizz.app

import ng.name.bizz.app.data.api.Envelope
import ng.name.bizz.app.data.api.MagicLinkResponse
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.ProductDetailResponse
import ng.name.bizz.app.data.api.ProductPage
import ng.name.bizz.app.data.api.SessionResponse
import ng.name.bizz.app.navigation.DeepLink
import ng.name.bizz.app.ui.screens.vendor.whatsappIsValid
import ng.name.bizz.app.util.Dates
import ng.name.bizz.app.util.Money
import ng.name.bizz.app.util.Slug
import ng.name.bizz.app.util.whatsappStoreUrl
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Pure-logic tests for the pieces the app leans on: money, slugs, deep links,
 * and the JSON contract with the server. The fixtures are copies of what
 * `src/modules/mobile/serialize.ts` emits, so a server-side change that breaks
 * the app shows up here first.
 */
class MoneyTest {
    @Test
    fun formatsNairaWithoutDecimals() {
        assertEquals("₦35,000", Money.format(3_500_000))
        assertEquals("₦1,234,567", Money.format(123_456_700))
        assertEquals("₦500", Money.format(50_000))
    }

    @Test
    fun formatsOtherCurrenciesWithTheirDecimals() {
        assertEquals("USD 12.50", Money.format(1250, "USD"))
        assertEquals("XOF 1,250", Money.format(1250, "XOF"))
    }

    @Test
    fun parsesWhatPeopleTypeIntoAPriceField() {
        assertEquals(3_500_000L, Money.parsePositiveMinor("35,000"))
        assertEquals(3_500_000L, Money.parsePositiveMinor("₦35000"))
        assertEquals(3_500_050L, Money.parsePositiveMinor("35000.50"))
        assertNull(Money.parsePositiveMinor("0"))
        assertNull(Money.parsePositiveMinor(""))
        assertNull(Money.parsePositiveMinor("1.2.3"))
        assertNull(Money.parsePositiveMinor("free"))
    }
}

class SlugTest {
    @Test
    fun matchesTheServersSlugify() {
        assertEquals("adas-ankara-tote", Slug.slugify("Ada's Ankara Tote"))
        assertEquals("cafe-lagos", Slug.slugify("Café Lagos"))
        assertEquals("phone-123", Slug.slugify("  Phone  123!! "))
        assertEquals("", Slug.slugify("!!!"))
    }

    @Test
    fun validatesStoreSlugsLikeTheServer() {
        assertTrue(Slug.isValidStoreSlug("mary-fashion"))
        assertFalse(Slug.isValidStoreSlug("ab"))
        assertFalse(Slug.isValidStoreSlug("Mary Fashion"))
        assertFalse(Slug.isValidStoreSlug("-leading"))
    }
}

class DeepLinkTest {
    private val host = "bizz.name.ng"

    @Test
    fun parsesTheAppVerificationLink() {
        val link = DeepLink.parse("https", host, "/verify/app", "abc123", host, null)
        assertEquals(DeepLink.VerifyToken("abc123"), link)
    }

    @Test
    fun parsesTheCustomSchemeFallback() {
        assertEquals(DeepLink.VerifyToken("xyz"), DeepLink.parse("bizz", "verify", null, "xyz", host, null))
    }

    @Test
    fun parsesProductAndStoreUrls() {
        assertEquals(DeepLink.Product("leather-handbag"), DeepLink.parse("https", host, "/product/leather-handbag", null, host, null))
        assertEquals(DeepLink.Store("mary-fashion"), DeepLink.parse("https", "BIZZ.NAME.NG", "/store/mary-fashion/", null, host, null))
    }

    @Test
    fun ignoresEverythingElse() {
        assertNull(DeepLink.parse("https", "evil.example", "/verify/app", "t", host, null))
        assertNull(DeepLink.parse("https", host, "/dashboard", null, host, null))
        assertNull(DeepLink.parse("https", host, "/verify/app", null, host, null))
        assertNull(DeepLink.parse(null, host, "/verify/app", "t", host, null))
    }

    /**
     * The pending link is written to `onSaveInstanceState` so a rotation does not
     * re-verify an already-consumed magic-link token. A round trip that loses
     * fidelity here would silently reintroduce that bug.
     */
    @Test
    fun roundTripsThroughSavedState() {
        val links = listOf(
            DeepLink.VerifyToken("abc123"),
            DeepLink.Product("leather-handbag"),
            DeepLink.Store("mary-fashion"),
        )
        for (link in links) {
            assertEquals(link, DeepLink.parseForState(link.toStateString()))
        }
    }

    @Test
    fun rejectsMalformedSavedState() {
        assertNull(DeepLink.parseForState(null))
        assertNull(DeepLink.parseForState(""))
        assertNull(DeepLink.parseForState("verify"))
        assertNull(DeepLink.parseForState("verify:"))
        assertNull(DeepLink.parseForState(":abc"))
        assertNull(DeepLink.parseForState("unknown:value"))
    }

    @Test
    fun keepsColonsInsideAToken() {
        // Magic-link tokens are hex, but splitting on the *first* colon only means
        // a token containing one cannot truncate.
        assertEquals(DeepLink.VerifyToken("a:b:c"), DeepLink.parseForState("verify:a:b:c"))
    }
}

class WhatsAppTest {
    @Test
    fun validatesE164LikeTheServer() {
        assertTrue(whatsappIsValid("+2348012345678"))
        assertTrue(whatsappIsValid("+234 801 234 5678"))
        assertFalse(whatsappIsValid("08012345678"))
        assertFalse(whatsappIsValid("+234"))
    }

    @Test
    fun buildsAWaMeLink() {
        val url = whatsappStoreUrl("+2348012345678", "Mary Fashion", "https://bizz.name.ng/store/mary-fashion")
        assertNotNull(url)
        assertTrue(url!!.startsWith("https://wa.me/2348012345678?text="))
        assertNull(whatsappStoreUrl("123", "x", "y"))
    }
}

class DtoContractTest {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false; coerceInputValues = true }

    @Test
    fun decodesAProductPage() {
        val payload = """
            {"success":true,"data":{"items":[{"id":"p1","slug":"ankara-tote","name":"Ankara tote","priceMinor":3500000,
            "currency":"NGN","priceLabel":"₦35,000","stockStatus":"in_stock",
            "image":{"thumb":"https://bizz.name.ng/media/products/a-thumb.webp","medium":null,"large":null},
            "store":{"slug":"mary-fashion","title":"Mary Fashion","city":"Lagos"},"futureField":1}],
            "total":1,"page":1,"pageSize":24,"pageCount":1,"hasQuery":false}}
        """.trimIndent()
        val envelope = json.decodeFromString<Envelope<ProductPage>>(payload)
        assertTrue(envelope.success)
        val item: ProductCard = envelope.data!!.items.single()
        assertEquals("₦35,000", item.priceLabel)
        assertTrue(item.inStock)
        assertNull(item.image.medium)
        assertEquals("Lagos", item.store.city)
    }

    @Test
    fun decodesProductDetailWithTrackedWhatsAppLink() {
        val payload = """
            {"success":true,"data":{"product":{"id":"p1","slug":"x","name":"X","priceMinor":100,"priceLabel":"₦1",
            "stockStatus":"out_of_stock","image":{},"description":null,"category":{"slug":"fashion","name":"Fashion"},
            "images":[{"thumb":null,"medium":null,"large":null}],"viewCount":3,"publishedAt":"2026-12-01T10:00:00.000Z",
            "store":{"id":"s1","slug":"mary-fashion","title":"Mary Fashion","city":"Lagos","country":"NG","whatsappE164":"+2348012345678",
            "createdAt":"2026-11-01T10:00:00.000Z","productCount":7,"webUrl":"https://bizz.name.ng/store/mary-fashion"},
            "webUrl":"https://bizz.name.ng/product/x","whatsapp":{"url":"https://bizz.name.ng/go/whatsapp/a.b.c","tracked":true}},
            "related":[]}}
        """.trimIndent()
        val detail = json.decodeFromString<Envelope<ProductDetailResponse>>(payload).data!!.product
        assertFalse(detail.inStock)
        assertEquals("Fashion", detail.category?.name)
        assertTrue(detail.whatsapp.tracked)
        assertEquals(7, detail.store.productCount)
        assertTrue(detail.photoUrls.isEmpty())
    }

    @Test
    fun parsesServerDates() {
        val time = Dates.parseIso("2026-12-01T10:00:00.000Z")
        assertNotNull(time)
        assertNull(Dates.parseIso(null))
        assertNull(Dates.parseIso("yesterday"))
    }

    @Test
    fun decodesSessionAndErrorEnvelopes() {
        val session = json.decodeFromString<Envelope<SessionResponse>>(
            """{"success":true,"data":{"sessionToken":"abc","expiresAt":"2027-01-01T00:00:00.000Z","user":{"id":"u1","email":"a@b.c","role":"vendor"}}}""",
        ).data!!
        assertEquals("a@b.c", session.user.email)

        val error = json.decodeFromString<Envelope<MagicLinkResponse>>(
            """{"success":false,"error":{"code":"RATE_LIMITED","message":"Too many"}}""",
        )
        assertFalse(error.success)
        assertEquals("RATE_LIMITED", error.error?.code)
    }
}
