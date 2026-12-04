package ng.name.bizz.app.data.session

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.atomic.AtomicReference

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

    /**
     * Guard so only one disk read is ever in flight.
     *
     * `tokenBlocking()` runs on an OkHttp worker thread, and several requests
     * (bootstrap, products, favourites) start at once on first launch. Without
     * this, each of them would `runBlocking` its own DataStore read.
     */
    private val warmJob = AtomicReference<Job?>(null)

    /** Signed-in state for Compose — emits on every sign-in/out. */
    val session: Flow<SessionInfo?> = context.sessionDataStore.data.map { prefs -> read(prefs) }

    fun loadAsync() {
        val job = scope.launch { current = context.sessionDataStore.data.first().let(::read) }
        warmJob.set(job)
    }

    /**
     * Read the token for the OkHttp interceptor.
     *
     * The usual path is the in-memory mirror, which is set before any screen can
     * issue a request and costs nothing. The disk fallback exists only for the
     * cold-start race where a request beats `loadAsync()`, and it *waits on that
     * same job* rather than starting a second `runBlocking` read — the previous
     * version blocked a network thread on DataStore every time the token was not
     * yet warm, which is the first frame of a cold launch.
     *
     * If the warm-up job has not been started (unit tests, or a caller that never
     * touched the Application), this returns null and the request goes out
     * unauthenticated — which the server answers with a 401 and the UI treats as
     * signed out. Failing open here is deliberate: a network call must never hang
     * waiting for a token that may not exist.
     */
    fun tokenBlocking(): String? {
        current?.let { return it.token }
        val job = warmJob.get() ?: return null
        if (!job.isCompleted) {
            // Bounded: a slow disk must not hold a request open indefinitely.
            runBlocking { withTimeoutOrNull(WARM_WAIT_MS) { job.join() } }
        }
        return current?.token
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
        /** How long a cold-start request may wait for the token before going out unauthenticated. */
        const val WARM_WAIT_MS = 750L

        val KEY_TOKEN = stringPreferencesKey("session_token_enc")
        val KEY_EMAIL = stringPreferencesKey("email")
        val KEY_EXPIRES = stringPreferencesKey("expires_at")
    }
}
