package ng.name.bizz.app.data.config

import android.content.Context
import android.util.Log
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import ng.name.bizz.app.data.api.BizzApi

private val Context.configDataStore: DataStore<Preferences> by preferencesDataStore(name = "bizz_config")

/**
 * Remote config, cached on disk and refreshed in the background.
 *
 * ## The contract
 *
 * 1. **[config] never suspends and never waits on the network.** It starts as
 *    [RemoteDefaults] and is replaced once the cache has been read (~ms), then
 *    again when a fetch succeeds. The UI composes against it directly, so there
 *    is no "config loading" state — the app can never be blocked on this.
 * 2. **A stale cache is better than no cache.** If the fetch fails, the last
 *    known good document stays and nothing is shown to the user. Config is not
 *    something a shopper should ever see an error about.
 * 3. **A broken cache is not fatal.** A decode failure (an older app, a newer
 *    document, a partial write) falls back to defaults and is overwritten on
 *    the next successful fetch, rather than crashing at startup.
 *
 * Deliberately separate from `SessionStore`: that one gates authentication and
 * has to be correct before the first request; this one is cosmetic and a failed
 * read is harmless. Conflating them is how config problems become sign-in
 * problems.
 */
class RemoteConfigStore(
    private val context: Context,
    private val api: BizzApi,
    private val scope: CoroutineScope,
) {
    private val json = Json {
        ignoreUnknownKeys = true
        explicitNulls = false
        coerceInputValues = true
    }

    private val _config = MutableStateFlow(RemoteDefaults.config)

    /**
     * The current document. Read this in composables; it is a hot `StateFlow`
     * whose value is always valid, so no screen needs a config loading state.
     */
    val config: StateFlow<MobileConfigDto> = _config.asStateFlow()

    /**
     * Dismissed announcement ids.
     *
     * Capped at [MAX_DISMISSED] because the id is server-chosen: without a
     * bound, a server that rotated ids on every request would grow this list
     * forever on the device.
     */
    val dismissedAnnouncements: Flow<Set<String>> = context.configDataStore.data
        .catch { emit(emptyPreferences()) }
        .map { prefs -> decodeIds(prefs[KEY_DISMISSED]) }

    /**
     * Load the cached document, then refresh. Call once from `Application`.
     *
     * Sequential on purpose: a device that is online should show its cached
     * values immediately and only then replace them, rather than holding a blank
     * first frame for a network round trip.
     */
    fun start() {
        scope.launch {
            readCache()
            refresh()
        }
    }

    private suspend fun readCache() {
        val prefs = runCatching { context.configDataStore.data.first() }.getOrNull() ?: return
        val raw = prefs[KEY_CONFIG]?.takeIf { it.isNotBlank() } ?: return
        runCatching { json.decodeFromString(MobileConfigDto.serializer(), raw) }
            .onSuccess { _config.value = mergeDefaults(it) }
            .onFailure { error ->
                // Expected when the app is older than the document's shape, or
                // after a bad write. Defaults render; the next fetch replaces it.
                Log.i(TAG, "cached config unreadable, using built-in defaults: ${error.message}")
            }
    }

    /**
     * Fetch and cache. Never throws: a config that fails to refresh is not an
     * error the user should see.
     */
    suspend fun refresh() {
        val fresh = runCatching { api.mobileConfig() }.getOrElse { error ->
            Log.i(TAG, "config refresh failed, keeping cached values: ${error.message}")
            return
        }
        _config.value = mergeDefaults(fresh)
        runCatching {
            context.configDataStore.edit { prefs ->
                prefs[KEY_CONFIG] = json.encodeToString(MobileConfigDto.serializer(), fresh)
            }
        }
    }

    /** Remember that the user closed [id]'s banner, for good. */
    suspend fun dismissAnnouncement(id: String) {
        context.configDataStore.edit { prefs ->
            val current = decodeIds(prefs[KEY_DISMISSED])
            val next = (listOf(id) + current.filterNot { it == id }).take(MAX_DISMISSED)
            prefs[KEY_DISMISSED] = next.joinToString(SEPARATOR)
        }
    }

    /**
     * Whether this build is too old to talk to the API.
     *
     * Kept here rather than in the UI so every caller compares the same way. A
     * gate of 0 is disabled, which is what protects against a config mistake
     * locking out every user at once.
     */
    fun requiresUpdate(currentVersionCode: Int, config: MobileConfigDto = _config.value): Boolean {
        val minimum = config.minSupportedVersionCode
        return minimum > 0 && currentVersionCode < minimum
    }

    private fun decodeIds(raw: String?): Set<String> =
        raw?.split(SEPARATOR)?.filter { it.isNotBlank() }?.toSet() ?: emptySet()

    /**
     * A server field that arrives blank should keep the shipped value rather
     * than blank the UI: an empty support email renders as a dead link.
     */
    private fun mergeDefaults(dto: MobileConfigDto): MobileConfigDto = dto.copy(
        brand = BrandDto(
            name = dto.brand.name.ifBlank { RemoteDefaults.BRAND_NAME },
            domain = dto.brand.domain.ifBlank { RemoteDefaults.BRAND_DOMAIN },
        ),
        supportEmail = dto.supportEmail?.takeIf { it.isNotBlank() } ?: RemoteDefaults.SUPPORT_EMAIL,
        minSupportedVersionCode = dto.minSupportedVersionCode.coerceAtLeast(0),
    )

    private companion object {
        const val TAG = "RemoteConfig"
        const val MAX_DISMISSED = 50

        /** NUL cannot appear in a server-chosen id, so it is a safe separator. */
        const val SEPARATOR = "\u0000"
        val KEY_CONFIG = stringPreferencesKey("config_json")
        val KEY_DISMISSED = stringPreferencesKey("dismissed_announcements")
    }
}
