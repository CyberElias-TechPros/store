package ng.name.bizz.app

import ng.name.bizz.app.data.api.ProductVariant
import ng.name.bizz.app.data.api.VariantOption
import ng.name.bizz.app.data.local.InquiryBasket
import ng.name.bizz.app.data.local.InquiryItem
import ng.name.bizz.app.data.local.LocalListingDraft
import ng.name.bizz.app.data.local.listingDraftScope
import ng.name.bizz.app.ui.screens.vendor.ProductFormState
import kotlinx.serialization.json.Json
import ng.name.bizz.app.data.local.inquiryMessage
import ng.name.bizz.app.navigation.DeepLink
import ng.name.bizz.app.ui.screens.product.chooseVariant
import org.junit.Assert.*
import org.junit.Test

class CommerceFlowsTest {
    @Test fun listingDraftRoundTripRetainsRetryKeyAndSeparatesAccounts() {
        val input = LocalListingDraft(name = "Blue mug", quantity = "0", uploadedPhotos = listOf("products/fixture"))
        assertFalse(LocalListingDraft().hasChanges)
        assertTrue(input.hasChanges)
        val restored = Json.decodeFromString(LocalListingDraft.serializer(), Json.encodeToString(LocalListingDraft.serializer(), input))
        assertEquals(input, restored)
        assertFalse(restored.publish)
        val origin = "https://bizz.name.ng"
        val scope = listingDraftScope(origin, " Mary@example.test ")
        assertEquals(scope, listingDraftScope(origin, "mary@example.test"))
        assertNotEquals(scope, listingDraftScope(origin, "chidi@example.test"))
        assertNotEquals(scope, listingDraftScope("https://other.example.test", "mary@example.test"))
        assertNull(listingDraftScope(origin, null))
    }

    @Test fun listingVisibilityCannotRepublishHiddenProductsInTheEditor() {
        val draft = ProductFormState(loading = false, name = "Blue mug", priceText = "5000")
        assertTrue(draft.valid)
        assertFalse(draft.copy(published = true).valid)
        assertNull(draft.copy(originalStatus = "hidden", published = true).visibilityChange)
        assertNull(draft.copy(originalStatus = "published", published = true).visibilityChange)
        assertEquals("draft", draft.copy(originalStatus = "published").visibilityChange)
    }

    @Test fun selectingColourKeepsSizeAndShareLinkRetainsVariant() {
        fun combo(id: String, size: String, colour: String) = ProductVariant(
            id = id, options = listOf(VariantOption("Size", size), VariantOption("Colour", colour)),
        )
        val original = combo("s-red", "S", "Red")
        val expected = combo("s-blue", "S", "Blue")
        val catalogue = listOf(original, combo("m-blue", "M", "Blue"), expected, combo("m-pink", "M", "Pink"))
        assertEquals(expected, chooseVariant(catalogue, original, "Colour", "Blue"))
        assertNull(chooseVariant(catalogue, original, "Colour", "Pink"))
        val link = DeepLink.parse("https", "bizz.name.ng", "/product/dress", null, "bizz.name.ng", null, "s-blue")
        assertEquals(DeepLink.Product("dress", "s-blue"), link)
        assertEquals(link, DeepLink.parseForState(link?.toStateString()))
    }

    @Test fun enquiryBasketKeepsShopsSeparateAndLabelsPriceEstimate() {
        val basket = InquiryBasket()
        val item = InquiryItem("1:s", "Dress (S)", "https://bizz.name.ng/product/dress?variant=s", 3500000, "NGN")
        basket.add("first", item)
        basket.add("first", item)
        basket.add("second", item.copy(key = "2", title = "Other shop"))
        val message = inquiryMessage(basket.stores.value.getValue("first"), "https://bizz.name.ng/store/first")
        assertTrue(message.contains("Dress (S) × 2"))
        assertTrue(message.contains("Estimated subtotal: ₦70,000"))
        assertFalse(message.contains("Other shop"))
        basket.removeOne("first", item.key)
        assertEquals(1, basket.stores.value.getValue("first").single().quantity)
    }
}
