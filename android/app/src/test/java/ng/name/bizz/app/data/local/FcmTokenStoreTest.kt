package ng.name.bizz.app.data.local

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

/**
 * `FcmTokenStore` persists the Firebase Cloud Messaging registration token
 * in DataStore so the backend can send targeted push notifications. These
 * tests pin save and clear behaviour.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class FcmTokenStoreTest {

    private lateinit var store: FcmTokenStore
    private val context: Context = ApplicationProvider.getApplicationContext<Context>()

    @Before
    fun setUp() {
        store = FcmTokenStore(context)
        runBlocking { store.clearToken() }
    }

    @Test
    fun saveTokenStoresValue() = runBlocking {
        store.saveToken("fcm-token-abc123")
        assertEquals("fcm-token-abc123", store.token.first())
    }

    @Test
    fun saveTokenOverwritesPrevious() = runBlocking {
        store.saveToken("token-old")
        store.saveToken("token-new")
        assertEquals("token-new", store.token.first())
    }

    @Test
    fun clearTokenRemovesValue() = runBlocking {
        store.saveToken("fcm-token-xyz")
        store.clearToken()
        assertNull(store.token.first())
    }

    @Test
    fun defaultIsNull() = runBlocking {
        assertNull(store.token.first())
    }
}
