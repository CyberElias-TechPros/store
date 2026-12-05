package ng.name.bizz.app.data.auth

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.first

private val Context.emailLinkDataStore: DataStore<Preferences> by preferencesDataStore(name = "bizz_email_link")

/**
 * The address a Firebase sign-in link was sent to.
 *
 * Why this exists at all: `signInWithEmailLink(email, link)` refuses to complete
 * unless the address matches the one the link was sent to, and Firebase's own
 * documentation says not to carry that address in the redirect URL — "this may
 * enable session injections". So it is remembered here when the link is
 * requested, and read back when the link is opened.
 *
 * Consequences worth knowing:
 *
 *  - Opening the link on a **different device** finds nothing stored, and the
 *    user is asked to type the address. That is the documented behaviour, not
 *    a bug — the alternative is trusting whatever address the URL claims.
 *  - The value expires. A stale address from a previous day would complete a
 *    link the user has forgotten about, so anything older than [MAX_AGE_MS] is
 *    treated as absent.
 */
class EmailLinkStore(private val context: Context) {

    suspend fun remember(email: String) {
        val normalised = email.trim().lowercase()
        if (normalised.isBlank()) return
        context.emailLinkDataStore.edit { prefs ->
            prefs[KEY_EMAIL] = normalised
            prefs[KEY_SAVED_AT] = System.currentTimeMillis()
        }
    }

    /** The remembered address, or null when absent or stale. */
    suspend fun pending(): String? {
        val prefs = context.emailLinkDataStore.data.first()
        val email = prefs[KEY_EMAIL]?.takeIf { it.isNotBlank() } ?: return null
        val savedAt = prefs[KEY_SAVED_AT] ?: return null
        if (System.currentTimeMillis() - savedAt > MAX_AGE_MS) {
            clear()
            return null
        }
        return email
    }

    suspend fun clear() {
        context.emailLinkDataStore.edit { prefs ->
            prefs.remove(KEY_EMAIL)
            prefs.remove(KEY_SAVED_AT)
        }
    }

    private companion object {
        val KEY_EMAIL = stringPreferencesKey("pending_email")
        val KEY_SAVED_AT = longPreferencesKey("saved_at")

        /**
         * Firebase's own sign-in links expire after one hour by default, so
         * keeping the address longer serves no purpose.
         */
        const val MAX_AGE_MS = 60L * 60L * 1000L
    }
}
