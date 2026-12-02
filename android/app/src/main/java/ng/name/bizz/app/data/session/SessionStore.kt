package ng.name.bizz.app.data.session

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

private val Context.sessionDataStore: DataStore<Preferences> by preferencesDataStore(name = "bizz_session")

data class SessionInfo(val token: String, val email: String, val expiresAt: String)

/**
 * The signed-in vendor's session, kept on disk Keystore-wrapped and mirrored
 * in memory for the OkHttp interceptor (which must not block on DataStore for
 * every request).
 *
 * The token is the same 30-day session row the website's HttpOnly cookie
 * carries; here the app holds it and sends it as `Authorization: Bearer …`.
 */
class SessionStore(private val context: Context) {
    private val cipher by lazy { TokenCipher() }
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @Volatile
    var current: SessionInfo? = null
        private set

    /** Signed-in state for Compose — emits on every sign-in/out. */
    val session: Flow<SessionInfo?> = context.sessionDataStore.data.map { prefs -> read(prefs) }

    fun loadAsync() {
        scope.launch { current = context.sessionDataStore.data.first().let(::read) }
    }

    /** Synchronous read for the network interceptor; falls back to disk once if not warmed. */
    fun tokenBlocking(): String? = current?.token ?: runBlocking {
        context.sessionDataStore.data.first().let(::read)?.also { current = it }?.token
    }

    suspend fun save(info: SessionInfo) {
        context.sessionDataStore.edit { prefs ->
            prefs[KEY_TOKEN] = cipher.encrypt(info.token)
            prefs[KEY_EMAIL] = info.email
            prefs[KEY_EXPIRES] = info.expiresAt
        }
        current = info
    }

    suspend fun clear() {
        context.sessionDataStore.edit { it.clear() }
        current = null
    }

    /** Fire-and-forget clear for the network thread (401 from the server). */
    fun invalidate() {
        scope.launch { clear() }
    }

    private fun read(prefs: Preferences): SessionInfo? {
        val encrypted = prefs[KEY_TOKEN] ?: return null
        val token = cipher.decrypt(encrypted) ?: return null
        return SessionInfo(token = token, email = prefs[KEY_EMAIL].orEmpty(), expiresAt = prefs[KEY_EXPIRES].orEmpty())
    }

    private companion object {
        val KEY_TOKEN = stringPreferencesKey("session_token_enc")
        val KEY_EMAIL = stringPreferencesKey("email")
        val KEY_EXPIRES = stringPreferencesKey("expires_at")
    }
}
