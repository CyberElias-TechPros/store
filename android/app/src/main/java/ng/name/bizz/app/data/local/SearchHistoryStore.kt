package ng.name.bizz.app.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

/**
 * Recent search queries — shown as chips on the Search tab so users can
 * re-run a past search without retyping. Stored as a comma-separated string
 * in DataStore (capped at 10 entries, most recent first).
 */
class SearchHistoryStore(private val context: Context) {
    private val Context.searchHistoryDataStore: DataStore<Preferences> by preferencesDataStore(name = "bizz_search_history")

    val history: Flow<List<String>> = context.searchHistoryDataStore.data.map { prefs ->
        prefs[KEY]?.let { raw -> raw.split(",").filter { it.isNotEmpty() } } ?: emptyList()
    }

    suspend fun add(query: String) {
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return
        context.searchHistoryDataStore.edit { prefs ->
            val current = prefs[KEY]?.let { raw -> raw.split(",").filter { it.isNotEmpty() } } ?: emptyList()
            val next = (listOf(trimmed) + current.filter { it != trimmed }).take(10)
            prefs[KEY] = next.joinToString(",")
        }
    }

    suspend fun clear() {
        context.searchHistoryDataStore.edit { prefs ->
            prefs[KEY] = ""
        }
    }

    private companion object {
        val KEY = stringPreferencesKey("recent_searches")
    }
}
