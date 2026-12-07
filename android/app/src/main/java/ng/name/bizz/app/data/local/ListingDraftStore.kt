package ng.name.bizz.app.data.local

import android.content.Context
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.security.MessageDigest
import java.util.Locale
import java.util.UUID

/** Unsubmitted new listing on this device; neither a server draft nor a publication. */
@Serializable
internal data class LocalListingDraft(
    val requestId: String = UUID.randomUUID().toString(),
    val name: String = "",
    val price: String = "",
    val description: String = "",
    val categoryId: String? = null,
    val inStock: Boolean = true,
    val quantity: String = "",
    val compareAt: String = "",
    val publish: Boolean = false,
    val uploadedPhotos: List<String> = emptyList(),
) {
    val hasChanges: Boolean get() = name.isNotBlank() || price.isNotBlank() || description.isNotBlank() ||
        categoryId != null || !inStock || quantity.isNotBlank() || compareAt.isNotBlank() ||
        publish || uploadedPhotos.isNotEmpty()
}

internal fun listingDraftScope(baseUrl: String, email: String?): String? {
    if (email.isNullOrBlank()) return null
    val scope = "$baseUrl\n${email.trim().lowercase(Locale.ROOT)}"
    return MessageDigest.getInstance("SHA-256").digest(scope.toByteArray()).joinToString("") { "%02x".format(it) }
}

/** One unfinished new listing per account per server. Android backup excludes these preferences. */
internal class ListingDraftStore(context: Context) {
    private val prefs by lazy { context.getSharedPreferences("bizz_listing_drafts_v1", Context.MODE_PRIVATE) }
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    fun load(scope: String): LocalListingDraft? = prefs.getString(scope, null)?.let { raw ->
        runCatching { json.decodeFromString<LocalListingDraft>(raw) }.getOrNull()
    }

    fun save(scope: String, draft: LocalListingDraft) {
        if (!draft.hasChanges) clear(scope)
        else prefs.edit().putString(scope, json.encodeToString(LocalListingDraft.serializer(), draft)).apply()
    }

    fun clear(scope: String) { prefs.edit().remove(scope).apply() }
}
