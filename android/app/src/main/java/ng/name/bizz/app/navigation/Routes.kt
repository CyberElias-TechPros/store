package ng.name.bizz.app.navigation

import android.net.Uri

/** Route names and builders in one place so screens and the nav host agree. */
object Routes {
    const val HOME = "home"
    const val SAVED = "saved"
    const val ACCOUNT = "account"

    /** The search tab doubles as a category / city listing via optional query args. */
    const val SEARCH = "search?category={category}&city={city}"

    fun search(category: String? = null, city: String? = null): String =
        "search?category=${category ?: ""}&city=${city?.let(Uri::encode) ?: ""}"

    const val PRODUCT = "product/{slug}?variant={variant}"
    fun product(slug: String, variant: String? = null) = "product/${Uri.encode(slug)}" + (variant?.let { "?variant=${Uri.encode(it)}" } ?: "")

    const val STORE = "store/{slug}"
    fun store(slug: String) = "store/$slug"

    const val CITY = "city/{slug}"
    fun city(slug: String) = "city/$slug"

    const val PRODUCT_FORM = "product-form?productId={productId}"
    fun productForm(productId: String?) = if (productId == null) "product-form" else "product-form?productId=$productId"

    const val STORE_FORM = "store-form"

    /** Edit the shop that already exists — distinct from onboarding. */
    const val STORE_SETTINGS = "store-settings"

    /** People who tapped to chat — the vendor inbox. */
    const val REQUESTS = "requests"
    const val VENDOR_STOREFRONT = "vendor-storefront"
    const val POINTS_HUB = "points-hub"

    val topLevel = setOf(HOME, SEARCH, SAVED, ACCOUNT)
}
