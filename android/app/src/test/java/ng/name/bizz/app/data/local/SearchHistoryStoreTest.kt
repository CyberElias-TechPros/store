package ng.name.bizz.app.data.local

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

/**
 * `SearchHistoryStore` persists recent searches as a comma-separated string,
 * capped at 10 entries with most recent first. These tests pin the add/dedup
 * and clear behaviour so a refactor can't silently drop or duplicate queries.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class SearchHistoryStoreTest {

    private lateinit var store: SearchHistoryStore
    private val context: Context = ApplicationProvider.getApplicationContext<Context>()

    @Before
    fun setUp() {
        store = SearchHistoryStore(context)
        // Clear any leftover state from a previous run.
        runBlocking { store.clear() }
    }

    @Test
    fun addStoresQuery() = runBlocking {
        store.add("ankara tote")
        val history = store.history.first()
        assertEquals(listOf("ankara tote"), history)
    }

    @Test
    fun addDeduplicatesAndMovesToFront() = runBlocking {
        store.add("first")
        store.add("second")
        store.add("first")
        val history = store.history.first()
        assertEquals(listOf("first", "second"), history)
        assertEquals("first", history[0])
    }

    @Test
    fun addCapsAtTen() = runBlocking {
        for (i in 1..12) {
            store.add("query $i")
        }
        val history = store.history.first()
        assertEquals(10, history.size)
        assertEquals("query 12", history[0])
        assertEquals("query 3", history[9])
    }

    @Test
    fun addIgnoresEmptyQuery() = runBlocking {
        store.add("")
        store.add("   ")
        val history = store.history.first()
        assertTrue(history.isEmpty())
    }

    @Test
    fun clearRemovesAll() = runBlocking {
        store.add("one")
        store.add("two")
        store.clear()
        val history = store.history.first()
        assertTrue(history.isEmpty())
    }
}
