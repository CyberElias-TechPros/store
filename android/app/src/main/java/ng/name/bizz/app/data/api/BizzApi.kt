package ng.name.bizz.app.data.api

import android.os.Build
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import ng.name.bizz.BuildConfig
import ng.name.bizz.app.data.config.MobileConfigDto
import ng.name.bizz.app.data.session.SessionStore
import ng.name.bizz.app.media.ImageVariants
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

/**
 * The server's error envelope as an exception. `status` distinguishes
 * transport problems (0 = no response) and lets callers treat 401 as
 * "signed out" without parsing anything.
 */
class ApiException(
    val code: String,
    override val message: String,
    val status: Int,
) : IOException(message) {
    val isUnauthorized: Boolean get() = status == 401
}

/** Sort keys accepted by `parseSearchFilters` on the server. */
object Sort {
    const val NEWEST = "newest"
    const val PRICE_ASC = "price_asc"
    const val PRICE_DESC = "price_desc"
    const val RELEVANCE = "relevance"
}

data class ProductQuery(
    val q: String = "",
    val category: String? = null,
    /** A city *name* (not slug) — the server compares on `stores.city`. */
    val city: String? = null,
    val minPrice: String? = null,
    val maxPrice: String? = null,
    val inStockOnly: Boolean = false,
    val sort: String = Sort.NEWEST,
)

/**
 * OkHttp + kotlinx.serialization against the Bizz REST API. No Retrofit: the
 * envelope is unwrapped in one place, generics stay reified, and the whole
 * client is one file a contributor can read end to end.
 *
 * Every request carries `Authorization: Bearer <session token>` when one is
 * stored, which is what makes the existing vendor endpoints
 * (`/api/v1/products/...`, `/api/v1/stores/...`, `/api/v1/media/...`) usable from
 * the app. A 401 from the server clears the stored session, so the UI flips
 * back to signed-out on its own.
 */
class BizzApi(private val baseUrl: String, private val session: SessionStore) {
    /**
     * Reading. Lenient on purpose: a server that starts sending a field this
     * build has never heard of must not break a phone that is three versions
     * behind, and a defaulted field that arrives as null should fall back to
     * its default rather than throw.
     */
    private val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
        encodeDefaults = true
    }

    /**
     * Writing. Separate from `json` because the two want opposite things about
     * null: on the way in, a null is noise to be ignored; on the way out, a null
     * is often the whole message. `stockQuantity = null` means "this vendor
     * stopped counting", and a client that drops it silently leaves the old
     * number in the database — the vendor clears the box, saves, and the badge
     * still says "Only 3 left".
     *
     * `explicitNulls = true` sends nulls as JSON null; the server's patch
     * schemas already accept null for exactly these fields.
     */
    private val jsonOut = Json {
        ignoreUnknownKeys = true
        explicitNulls = true
        encodeDefaults = false
    }
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val webpType = "image/webp".toMediaType()

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(90, TimeUnit.SECONDS)
        .addInterceptor { chain ->
            val original = chain.request()
            val builder = original.newBuilder()
                .header("User-Agent", "Bizz-Android/${BuildConfig.VERSION_NAME} (Android ${Build.VERSION.SDK_INT})")
                .header("Accept", "application/json")
            val token = session.tokenBlocking()
            if (token != null && original.header("Authorization") == null) {
                builder.header("Authorization", "Bearer $token")
            }
            val response = chain.proceed(builder.build())
            if (response.code == 401 && token != null) session.invalidate()
            response
        }
        .build()

    // ---- plumbing ------------------------------------------------------------------------

    private fun url(path: String, params: List<Pair<String, String?>> = emptyList()): HttpUrl {
        val builder = baseUrl.toHttpUrl().newBuilder().addPathSegments(path.trimStart('/'))
        for ((key, value) in params) if (!value.isNullOrEmpty()) builder.addQueryParameter(key, value)
        return builder.build()
    }

    private fun get(path: String, vararg params: Pair<String, String?>): Request =
        Request.Builder().url(url(path, params.toList())).get().build()

    private fun post(path: String, body: RequestBody): Request =
        Request.Builder().url(url(path)).post(body).build()

    private fun patch(path: String, body: RequestBody): Request =
        Request.Builder().url(url(path)).patch(body).build()

    private inline fun <reified T> jsonBody(payload: T): RequestBody =
        jsonOut.encodeToString(payload).toRequestBody(jsonType)

    private val emptyBody: RequestBody get() = ByteArray(0).toRequestBody(null)

    private inline fun <reified T> decode(text: String): T? = try {
        json.decodeFromString(text)
    } catch (_: SerializationException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    /** Run a request and unwrap the `{ success, data }` envelope. */
    private suspend inline fun <reified T> execute(request: Request): T = withContext(Dispatchers.IO) {
        client.newCall(request).execute().use { response ->
            val text = response.body?.string().orEmpty()
            val envelope = decode<Envelope<T>>(text)
            if (envelope == null) {
                throw ApiException("BAD_RESPONSE", "The server sent an unexpected response.", response.code)
            }
            val error = envelope.error
            if (!envelope.success || error != null) {
                throw ApiException(error?.code ?: "ERROR", error?.message ?: "Request failed.", response.code)
            }
            envelope.data ?: throw ApiException("BAD_RESPONSE", "The server returned an empty response.", response.code)
        }
    }

    // ---- public storefront ---------------------------------------------------------------

    suspend fun bootstrap(): Bootstrap = execute(get("api/v1/mobile/bootstrap"))

    /**
     * Remote config. Public, cacheable, and safe to fail: the caller keeps its
     * cached document. See `data/config/RemoteConfigStore.kt`.
     */
    suspend fun mobileConfig(): MobileConfigDto = execute(get("api/v1/mobile/config"))

    suspend fun products(query: ProductQuery, page: Int = 1): ProductPage = execute(
        get(
            "api/v1/mobile/products",
            "q" to query.q,
            "category" to query.category,
            "city" to query.city,
            "min" to query.minPrice,
            "max" to query.maxPrice,
            "in_stock" to if (query.inStockOnly) "1" else null,
            "sort" to query.sort,
            "page" to page.toString(),
        ),
    )

    suspend fun product(slug: String): ProductDetailResponse = execute(get("api/v1/mobile/products/$slug"))

    /** Count this open, as the web product page does on load. */
    suspend fun recordView(productId: String) {
        execute<JsonElement>(post("api/v1/mobile/products/$productId/view", emptyBody))
    }

    suspend fun store(slug: String): StoreResponse = execute(get("api/v1/mobile/stores/$slug"))

    suspend fun city(slug: String): CityResponse = execute(get("api/v1/mobile/cities/$slug"))

    // ---- auth ----------------------------------------------------------------------------

    suspend fun requestMagicLink(email: String): MagicLinkResponse =
        execute(post("api/v1/mobile/auth/magic-link", jsonBody(MagicLinkRequest(email))))

    suspend fun exchange(token: String): SessionResponse =
        execute(post("api/v1/mobile/auth/exchange", jsonBody(ExchangeRequest(token))))

    /**
     * Trade a Firebase ID token (email/password or Google) for a Bizz session.
     *
     * The server verifies the token's signature and audience against our
     * Firebase project before issuing a session, so this is not "trust the
     * client" — an unsigned or foreign token is a 401.
     */
    suspend fun exchangeFirebase(idToken: String): SessionResponse =
        execute(post("api/v1/mobile/auth/firebase", jsonBody(FirebaseExchangeRequest(idToken))))

    suspend fun me(): MeResponse = execute(get("api/v1/mobile/auth/me"))

    suspend fun logout() {
        execute<JsonElement>(post("api/v1/mobile/auth/logout", emptyBody))
    }

    // ---- vendor --------------------------------------------------------------------------

    suspend fun myProducts(): List<VendorProduct> =
        execute<VendorProductsResponse>(get("api/v1/products/mine")).products

    suspend fun vendorProductDetails(id: String): VendorProductResponse = execute(get("api/v1/products/$id"))

    suspend fun submitProductAppeal(id: String, message: String) {
        execute<JsonElement>(post("api/v1/products/$id/appeal", jsonBody(AppealInput(message))))
    }

    suspend fun createProduct(input: ProductInput): IdSlug =
        execute<IdResponse>(post("api/v1/products", jsonBody(input))).product
            ?: throw ApiException("BAD_RESPONSE", "The server did not return the new product.", 201)

    suspend fun generateSeoDraft(id: String, includePhotos: Boolean, includeVisualSearch: Boolean): SeoDraft =
        execute<SeoDraftResponse>(post("api/v1/products/$id/seo-draft", jsonBody(SeoDraftRequest(includePhotos, includeVisualSearch)))).draft

    suspend fun patchProduct(id: String, patch: ProductPatch, clearEditorFields: Boolean = false) {
        val body = if (!clearEditorFields) jsonBody(patch) else {
            val fields = jsonOut.encodeToJsonElement(ProductPatch.serializer(), patch).jsonObject.toMutableMap()
            listOf("categoryId", "description", "stockQuantity", "compareAtPriceMinor").forEach {
                fields.putIfAbsent(it, JsonNull)
            }
            jsonBody(JsonObject(fields))
        }
        execute<JsonElement>(patch("api/v1/products/$id", body))
    }

    suspend fun duplicateProduct(id: String): IdSlug =
        execute<IdResponse>(post("api/v1/products/$id/duplicate", emptyBody)).product
            ?: throw ApiException("BAD_RESPONSE", "The server did not return the duplicate.", 201)

    suspend fun myStores(): List<VendorStore> =
        execute<VendorStoresResponse>(get("api/v1/stores/mine")).stores

    suspend fun checkSlug(slug: String): SlugCheck =
        execute(post("api/v1/stores/check-slug", jsonBody(SlugRequest(slug))))

    /** The vendor's inbox: who asked about what, newest first. */
    suspend fun vendorRequests(days: Int = 14): List<VendorRequest> =
        execute<VendorRequestsResponse>(get("api/v1/mobile/vendor/requests", "days" to days.toString())).requests

    /** Edit the shop's own settings — the app had no way to do this at all. */
    suspend fun patchStore(id: String, patch: StorePatch) {
        val fields = jsonOut.encodeToJsonElement(StorePatch.serializer(), patch).jsonObject.toMutableMap()
        listOf("description", "city", "deliveryTerms", "paymentTerms", "kingschatUserId").forEach {
            fields.putIfAbsent(it, JsonNull)
        }
        execute<JsonElement>(patch("api/v1/stores/$id", jsonBody(JsonObject(fields))))
    }

    suspend fun storeAppeal(id: String): StoreAppealStatus = execute(get("api/v1/stores/$id/appeal"))

    suspend fun submitStoreAppeal(id: String, message: String) {
        execute<JsonElement>(post("api/v1/stores/$id/appeal", jsonBody(AppealInput(message))))
    }

    suspend fun createStore(input: StoreInput): IdSlug =
        execute<IdResponse>(post("api/v1/stores", jsonBody(input))).store
            ?: throw ApiException("BAD_RESPONSE", "The server did not return the new store.", 201)

    suspend fun categories(): List<Category> = execute<CategoriesResponse>(get("api/v1/categories")).categories

    /**
     * Report a listing or a shop.
     *
     * No auth required, which matches the web form: a buyer who has just seen
     * something counterfeit should not have to make an account first. The
     * server de-duplicates by target and reason, so a second report is
     * harmless — it returns the original.
     */
    suspend fun report(input: ReportInput): ReportResult =
        execute(post("api/v1/mobile/reports", jsonBody(input)))

    /** The three WebP variants of one photo → the base key the product form stores. */
    suspend fun uploadProductImage(variants: ImageVariants): String {
        val body = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart("thumb", "thumb.webp", variants.thumb.bytes.toRequestBody(webpType))
            .addFormDataPart("medium", "medium.webp", variants.medium.bytes.toRequestBody(webpType))
            .addFormDataPart("large", "large.webp", variants.large.bytes.toRequestBody(webpType))
            .build()
        val result = execute<UploadResult>(post("api/v1/media/product-images", body))
        return result.baseKey ?: throw ApiException("BAD_RESPONSE", "Upload succeeded without a key.", 201)
    }

    /** A store logo (JPEG/PNG/WebP ≤ 2 MB) → the object key. */
    suspend fun uploadLogo(jpeg: ByteArray): String {
        val body = MultipartBody.Builder()
            .setType(MultipartBody.FORM)
            .addFormDataPart("scope", "logos")
            .addFormDataPart("file", "logo.jpg", jpeg.toRequestBody("image/jpeg".toMediaType()))
            .build()
        val result = execute<UploadResult>(post("api/v1/media/uploads", body))
        return result.key ?: throw ApiException("BAD_RESPONSE", "Upload succeeded without a key.", 201)
    }

    // ---- URL helpers ---------------------------------------------------------------------

    /** Absolute URL for an R2 base key as stored in `product_images.r2_key`. */
    fun productImageUrl(baseKey: String?, variant: String = "thumb"): String? =
        baseKey?.let { "$baseUrl/media/$it-$variant.webp" }

    /** Absolute URL for a raw object key (store logos). */
    fun mediaUrl(key: String?): String? = key?.let { "$baseUrl/media/$it" }

    // ---- monetization & gamification -----------------------------------------------------

    suspend fun pointsSummary(): PointsSummary = execute(get("api/v1/monetization/summary"))

    suspend fun claimDailyCheckin(): ClaimDailyResponse = execute(post("api/v1/monetization/claim-daily", emptyBody))

    suspend fun applyReferral(code: String): ReferralResponse =
        execute(post("api/v1/monetization/referral", jsonBody(ReferralRequest(code))))

    suspend fun boostProduct(productId: String, kind: String): BoostResponse =
        execute(post("api/v1/monetization/boost", jsonBody(BoostRequest(productId, kind))))

    /** Register the FCM push token with the backend. */
    suspend fun registerFcmToken(token: String) {
        // The backend sender currently uses the Samsung Firebase project. Do not
        // submit Play tokens until the backend can route them to a separate sender.
        if (BuildConfig.FLAVOR == "play") return
        execute<JsonElement>(post("api/v1/mobile/fcm/register", jsonBody(FcmTokenRequest(token))))
    }

}
