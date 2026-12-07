package ng.name.bizz.app.data.api

import kotlinx.serialization.Serializable

/**
 * JSON shapes returned by `https://bizz.name.ng/api/v1/...` — the mobile module
 * (`src/modules/mobile/serialize.ts`) on the server side is the source of
 * truth; these mirror it field for field. `ignoreUnknownKeys` is on, so a new
 * server field never breaks an older app.
 */

/** `{ success, data }` or `{ success, error: { code, message } }`. */
@Serializable
data class Envelope<T>(
    val success: Boolean,
    val data: T? = null,
    val error: ErrorBody? = null,
)

@Serializable
data class ErrorBody(val code: String = "ERROR", val message: String = "Request failed.")

@Serializable
data class ImageUrls(
    val thumb: String? = null,
    val medium: String? = null,
    val large: String? = null,
)

@Serializable
data class StoreRef(
    val slug: String,
    val title: String,
    val city: String? = null,
    val state: String? = null,
    val country: String? = null,
    val isVerified: Boolean = false,
)

@Serializable
data class ProductCard(
    val id: String,
    val promoted: Boolean = false,
    val slug: String,
    val name: String,
    val priceMinor: Long,
    val currency: String = "NGN",
    val priceLabel: String,
    val stockStatus: String = "in_stock",
    /** How many are left, or null when the vendor is not counting. */
    val stockQuantity: Int? = null,
    /** The struck-through original price, already formatted ("₦50,000"). */
    val compareAtPriceLabel: String? = null,
    /** The discount as a whole percent, only when there is a genuine sale. */
    val percentOff: Int? = null,
    /** goods, vehicle, property, service or job — decides the words around the card. */
    val listingType: String = "goods",
    /** Server-worded availability for this kind ("In stock", "Open", "Taken"…).
     *  Already carries "Only 3 left" when the vendor counted and it is low. */
    val availabilityLabel: String? = null,
    /** Server-worded chat button for this kind and availability ("Chat to apply"…). */
    val ctaLabel: String? = null,
    val image: ImageUrls = ImageUrls(),
    val store: StoreRef,
) {
    val inStock: Boolean get() = stockStatus == "in_stock"
}

@Serializable
data class Category(
    val id: String,
    val slug: String,
    val name: String,
    val productCount: Int = 0,
    /** What listings in this category are: goods, vehicle, property, service or job. */
    val kind: String = "goods",
    /** The section the category sits under on the home screen (Shop, Vehicles, Jobs & Gigs…). */
    val group: CategoryGroupRef? = null,
)

@Serializable
data class CategoryGroupRef(val slug: String, val name: String)

/** One display-ready detail of a listing — "Bedrooms: 3", "Transmission: Automatic". */
@Serializable
data class ProductDetailRow(val key: String, val label: String, val value: String)

@Serializable
data class City(
    val slug: String,
    val city: String,
    val productCount: Int = 0,
    val storeCount: Int = 0,
)

@Serializable
data class MarketplaceStats(
    val publishedProducts: Int = 0,
    val publishedStores: Int = 0,
    val waClicks: Int = 0,
)

@Serializable
data class Bootstrap(
    val brand: Brand = Brand(),
    val supportEmail: String? = null,
    val categories: List<Category> = emptyList(),
    val cities: List<City> = emptyList(),
    val stats: MarketplaceStats = MarketplaceStats(),
)

@Serializable
data class Brand(val name: String = "Bizz", val domain: String = "bizz.name.ng")

@Serializable
data class ProductPage(
    val items: List<ProductCard> = emptyList(),
    val total: Int = 0,
    val page: Int = 1,
    val pageSize: Int = 24,
    val pageCount: Int = 1,
    val hasQuery: Boolean = false,
)

@Serializable
data class CategoryRef(val slug: String, val name: String? = null)

@Serializable
data class StoreHours(val weekly: String, val timeZone: String, val exceptions: String? = null)

@Serializable
data class StoreDetail(
    val id: String,
    val slug: String,
    val title: String,
    val description: String? = null,
    val address: String? = null,
    val city: String? = null,
    val state: String? = null,
    val country: String = "NG",
    val postalCode: String? = null,
    val currency: String = "NGN",
    val whatsappE164: String,
    val logoUrl: String? = null,
    val viewCount: Int = 0,
    val deliveryTerms: String? = null,
    val paymentTerms: String? = null,
    val openingHours: StoreHours? = null,
    /** The delivery badge, already worded; null when the vendor has not said. */
    val delivery: DeliverySummary? = null,
    val createdAt: String,
    val productCount: Int = 0,
    val webUrl: String,
    val isVerified: Boolean = false,
)

/** "Delivers nationwide · ₦2,500 · in 3 days", worded by the server. */
@Serializable
data class DeliverySummary(
    val headline: String = "",
    val areas: String? = null,
    val scope: String? = null,
)

@Serializable
data class WhatsAppLink(val url: String? = null, val tracked: Boolean = false)

/** One size/colour combination, already resolved against the product's stock. */
@Serializable
data class ProductVariant(
    val id: String,
    val handle: String? = null,
    val sku: String? = null,
    val options: List<VariantOption> = emptyList(),
    val priceMinor: Long = 0,
    val priceLabel: String = "",
    /** False when the product is sold out *or* this combination is. */
    val available: Boolean = true,
    val image: ImageUrls? = null,
)

@Serializable
data class VariantOption(val name: String, val value: String)

@Serializable
data class ProductDetail(
    val id: String,
    val slug: String,
    val name: String,
    val priceMinor: Long,
    val currency: String = "NGN",
    val priceLabel: String,
    val priceType: String? = null,
    val stockStatus: String = "in_stock",
    /** How many are left, or null when the vendor is not counting. */
    val stockQuantity: Int? = null,
    /** The struck-through original price, when there is a genuine sale. */
    val compareAtPriceLabel: String? = null,
    /** The discount as a whole percent, only when it is truthful. */
    val percentOff: Int? = null,
    val listingType: String = "goods",
    /** Already worded "Only 3 left" when the vendor counted and it is low. */
    val availabilityLabel: String? = null,
    val ctaLabel: String? = null,
    val image: ImageUrls = ImageUrls(),
    val description: String? = null,
    /** Empty for a listing that does not vary, which is most of them. */
    val variants: List<ProductVariant> = emptyList(),
    /** The kind's own facts (year, bedrooms, employment type…), in display order. */
    val details: List<ProductDetailRow> = emptyList(),
    val category: CategoryRef? = null,
    val images: List<ImageUrls> = emptyList(),
    val viewCount: Int = 0,
    val publishedAt: String? = null,
    val store: StoreDetail,
    val webUrl: String,
    val whatsapp: WhatsAppLink = WhatsAppLink(),
) {
    val inStock: Boolean get() = stockStatus == "in_stock"

    /** All photo URLs, largest usable first (medium for detail, large for zoom). */
    val photoUrls: List<String>
        get() = (images.ifEmpty { listOf(image) }).mapNotNull { it.medium ?: it.large ?: it.thumb }
}

@Serializable
data class ProductDetailResponse(
    val product: ProductDetail,
    val related: List<ProductCard> = emptyList(),
)

@Serializable
data class StoreCard(
    val slug: String,
    val title: String,
    val city: String? = null,
    val logoUrl: String? = null,
    val productCount: Int = 0,
    val webUrl: String? = null,
    val isVerified: Boolean = false,
)

@Serializable
data class StoreResponse(val store: StoreDetail, val products: List<ProductCard> = emptyList())

@Serializable
data class CityResponse(
    val city: City,
    val stores: List<StoreCard> = emptyList(),
    val products: List<ProductCard> = emptyList(),
)

// ---- Auth -------------------------------------------------------------------------------

@Serializable
data class MagicLinkRequest(val email: String)

@Serializable
data class MagicLinkResponse(
    val sent: Boolean = false,
    val verifyPath: String? = null,
    val devLink: String? = null,
)

@Serializable
data class ExchangeRequest(val token: String)

@Serializable
data class AuthUser(val id: String, val email: String, val role: String = "vendor")

@Serializable
data class SessionResponse(
    val sessionToken: String,
    val expiresAt: String,
    val user: AuthUser,
)

// ---- Vendor (cookie-free bearer calls to the existing endpoints) ------------------------

@Serializable
data class VendorStore(
    val id: String,
    val slug: String,
    val title: String,
    val address: String? = null,
    val city: String? = null,
    val state: String? = null,
    val country: String = "NG",
    val postalCode: String? = null,
    val whatsappE164: String,
    val currency: String = "NGN",
    val status: String = "published",
    val logoKey: String? = null,
    val createdAt: String,
    val isVerified: Boolean = false,
    val description: String? = null,
    val deliveryTerms: String? = null,
    val paymentTerms: String? = null,
    val openingHours: StoreHours? = null,
    /** Opt-in: where KingsChat notifications go, or null for none. */
    val kingschatUserId: String? = null,
)

@Serializable
data class NextMove(
    val id: String,
    val slug: String,
    val name: String,
    val kind: String,
    val detail: String = "",
    val action: String = "",
)

@Serializable
data class RecentEnquiry(
    val id: String,
    val productName: String? = null,
    val productSlug: String? = null,
    val referrerHost: String? = null,
    val createdAt: String,
)

@Serializable
data class VendorTotals(
    val productCount: Int = 0,
    val publishedCount: Int = 0,
    val viewCount: Int = 0,
    val waClicks: Int = 0,
    val nextMoves: List<NextMove> = emptyList(),
    val recentEnquiries: List<RecentEnquiry> = emptyList(),
)

@Serializable
data class MeResponse(
    val user: AuthUser,
    val stores: List<VendorStore> = emptyList(),
    val totals: VendorTotals = VendorTotals(),
)

@Serializable
data class SeoDraft(val title: String? = null, val description: String? = null, val questions: List<String> = emptyList())

@Serializable
data class SeoDraftResponse(val draft: SeoDraft)

@Serializable
data class SeoDraftRequest(val includePhotos: Boolean, val includeVisualSearch: Boolean = false)

/** `GET /api/v1/products/mine` / `GET /api/v1/products/:id` — image fields are R2 base keys. */
@Serializable
data class VendorProduct(
    val id: String,
    val name: String,
    val slug: String,
    val priceMinor: Long,
    val currency: String = "NGN",
    val categoryId: String? = null,
    val description: String? = null,
    val stockStatus: String = "in_stock",
    /** Null = the vendor is not counting, which the edit form must preserve. */
    val stockQuantity: Int? = null,
    val compareAtPriceMinor: Long? = null,
    val status: String = "published",
    val viewCount: Int = 0,
    val waClicks: Int = 0,
    val createdAt: String,
    val images: List<String> = emptyList(),
)

@Serializable
data class VendorProductsResponse(val products: List<VendorProduct> = emptyList())

@Serializable
data class VendorStoresResponse(val stores: List<VendorStore> = emptyList())

@Serializable
data class VendorProductResponse(val product: VendorProduct, val appealStatus: String? = null)

@Serializable
data class AppealInput(val message: String)

@Serializable
data class StoreAppealStatus(val storeStatus: String, val appealStatus: String? = null)

/** Body of `POST /api/v1/products` — same schema the web form posts. */
@Serializable
data class ProductInput(
    val name: String,
    val priceMinor: Long,
    val currency: String = "NGN",
    val categoryId: String? = null,
    val stockStatus: String = "in_stock",
    /** Null means "not counting" and must be sent as null, not zero. */
    val stockQuantity: Int? = null,
    /** Pre-discount price, or null for no sale. */
    val compareAtPriceMinor: Long? = null,
    val status: String = "published",
    val listingType: String = "goods",
    val description: String? = null,
    val images: List<String> = emptyList(),
)

/** Body of `PATCH /api/v1/products/:id` — every field optional. */
@Serializable
data class ProductPatch(
    val name: String? = null,
    val priceMinor: Long? = null,
    val categoryId: String? = null,
    val stockStatus: String? = null,
    /** Null *clears* the count — kotlinx serialises nulls only when asked, and
     *  `BizzApi` asks, so "stop counting" is expressible. */
    val stockQuantity: Int? = null,
    val compareAtPriceMinor: Long? = null,
    val status: String? = null,
    val description: String? = null,
    val images: List<String>? = null,
)

/**
 * The reasons the moderation queue understands. Kept as strings rather than an
 * enum so a server that adds one does not crash an older build — the app only
 * ever sends the six it knows, and shows the labels below.
 */
object ReportReasons {
    val all = listOf(
        "counterfeit" to "Counterfeit or fake",
        "prohibited-item" to "Prohibited item",
        "offensive-content" to "Offensive content",
        "wrong-category" to "Wrong category",
        "scam-or-fraud" to "Scam or fraud",
        "other" to "Something else",
    )
}

@Serializable
data class ReportInput(
    val targetType: String,
    val targetId: String,
    val reason: String,
    val note: String? = null,
)

@Serializable
data class ReportResult(
    val id: String = "",
    /** False when this exact report already existed — not an error. */
    val created: Boolean = true,
    val targetName: String = "",
)

/** One person who tapped to chat, and the reply already worded for them. */
@Serializable
data class VendorRequest(
    val id: String,
    val productName: String? = null,
    val productSlug: String? = null,
    /** A `wa.me` link to the vendor's own number, with the item named. */
    val replyUrl: String? = null,
    val referrerHost: String? = null,
    val source: String? = null,
    val createdAt: String,
)

@Serializable
data class VendorRequestsResponse(val requests: List<VendorRequest> = emptyList())

@Serializable
data class IdSlug(val id: String, val slug: String)

@Serializable
data class IdResponse(val product: IdSlug? = null, val store: IdSlug? = null)

@Serializable
data class CategoriesResponse(val categories: List<Category> = emptyList())

@Serializable
data class SlugRequest(val slug: String)

@Serializable
data class SlugCheck(val available: Boolean, val suggestion: String? = null)

/** Body of `POST /api/v1/stores` — `rulesAccepted` must be the literal `true`. */
@Serializable
data class StoreInput(
    val businessName: String,
    val slug: String,
    val address: String? = null,
    val city: String? = null,
    val state: String? = null,
    val country: String = "NG",
    val postalCode: String? = null,
    val currency: String = "NGN",
    val whatsappE164: String,
    val categoryId: String? = null,
    val description: String? = null,
    val logoKey: String? = null,
    val rulesAccepted: Boolean = true,
    val deliveryTerms: String? = null,
    val paymentTerms: String? = null,
)

/**
 * Body of `PATCH /api/v1/stores/:id` — every field optional, and a null *clears*
 * it. Sent through the write encoder, so "remove my delivery terms" is sayable;
 * with the reading config it would be silently dropped and the old text would
 * survive a save the vendor thought had emptied it.
 *
 * `title` rather than `businessName`: create and patch genuinely name the field
 * differently on the server, and this matches the patch schema.
 */
@Serializable
data class StorePatch(
    val title: String? = null,
    val description: String? = null,
    val address: String? = null,
    val city: String? = null,
    val state: String? = null,
    val whatsappE164: String? = null,
    val deliveryTerms: String? = null,
    val paymentTerms: String? = null,
    val openingHours: StoreHours? = null,
    val kingschatUserId: String? = null,
)

@Serializable
data class UploadResult(
    val key: String? = null,
    val baseKey: String? = null,
)

@Serializable
data class PointLedgerItem(
    val id: String,
    val delta: Int,
    val reason: String,
    val refId: String? = null,
    val createdAt: String,
)

@Serializable
data class PointsSummary(
    val balance: Int = 0,
    val referralCode: String? = null,
    val hasReferrer: Boolean = false,
    val history: List<PointLedgerItem> = emptyList(),
)

@Serializable
data class ClaimDailyResponse(
    val claimed: Boolean,
    val balance: Int,
    val awarded: Int,
)

@Serializable
data class ReferralResponse(val awarded: Int)

@Serializable
data class BoostRequest(
    val productId: String,
    val kind: String,
)

@Serializable
data class BoostResponse(
    val ok: Boolean,
    val expiresAt: String? = null,
    val balance: Int,
)

@Serializable
data class ReferralRequest(val code: String)

@Serializable
data class FcmTokenRequest(val token: String)

/** Body of `POST /api/v1/mobile/auth/firebase` — the Firebase ID token. */
@Serializable
data class FirebaseExchangeRequest(val idToken: String)
