package ng.name.bizz.app.data.local

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.themeDataStore: DataStore<Preferences> by preferencesDataStore(name = "bizz_theme")

class ThemeStore(private val context: Context) {
    val themeMode: Flow<String> = context.themeDataStore.data.map { prefs ->
        prefs[THEME_KEY] ?: "system"
    }

    suspend fun setThemeMode(mode: String) {
        context.themeDataStore.edit { prefs ->
            prefs[THEME_KEY] = mode
        }
    }

    val biometricLocked: Flow<Boolean> = context.themeDataStore.data.map { prefs ->
        prefs[BIOMETRIC_KEY] ?: false
    }

    suspend fun setBiometricLocked(locked: Boolean) {
        context.themeDataStore.edit { prefs ->
            prefs[BIOMETRIC_KEY] = locked
        }
    }

    companion object {
        private val THEME_KEY = stringPreferencesKey("theme_mode")
        private val BIOMETRIC_KEY = booleanPreferencesKey("biometric_locked")
    }
}
