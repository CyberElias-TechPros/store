package ng.name.bizz.app.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import ng.name.bizz.app.data.api.ProductCard

private val Context.favoritesDataStore: DataStore<Preferences> by preferencesDataStore(name = "bizz_favorites")

/**
 * Saved products — the heart button. Deliberately a small JSON list in
 * DataStore rather than a Room database: it is a handful of cards the user
 * tapped, there are no queries to run over it, and the cards are cached with
 * their images so "Saved" still has content offline.
 */
class FavoritesStore(private val context: Context) {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }
    private val serializer = ListSerializer(ProductCard.serializer())

    val favorites: Flow<List<ProductCard>> = context.favoritesDataStore.data.map { prefs ->
        prefs[KEY]?.let { raw -> runCatching { json.decodeFromString(serializer, raw) }.getOrNull() } ?: emptyList()
    }

    suspend fun toggle(card: ProductCard): Boolean {
        var savedNow = false
        context.favoritesDataStore.edit { prefs ->
            val current = prefs[KEY]?.let { raw -> runCatching { json.decodeFromString(serializer, raw) }.getOrNull() } ?: emptyList()
            val next = if (current.any { it.id == card.id }) current.filterNot { it.id == card.id } else listOf(card.copy(promoted = false)) + current
            savedNow = next.any { it.id == card.id }
            prefs[KEY] = json.encodeToString(serializer, next)
        }
        return savedNow
    }

    private companion object {
        val KEY = stringPreferencesKey("saved_products")
    }
}
