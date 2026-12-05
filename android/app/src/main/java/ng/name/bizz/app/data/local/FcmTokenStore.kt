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
 * Stores the Firebase Cloud Messaging registration token so the app can
 * send it to the backend and receive targeted push notifications for new
 * enquiries instead of polling every 15 minutes.
 */
class FcmTokenStore(private val context: Context) {
    private val Context.fcmDataStore: DataStore<Preferences> by preferencesDataStore(name = "bizz_fcm")

    val token: Flow<String?> = context.fcmDataStore.data.map { prefs -> prefs[KEY] }

    suspend fun saveToken(token: String) {
        context.fcmDataStore.edit { prefs -> prefs[KEY] = token }
    }

    suspend fun clearToken() {
        context.fcmDataStore.edit { prefs -> prefs.remove(KEY) }
    }

    private companion object {
        val KEY = stringPreferencesKey("fcm_token")
    }
}
