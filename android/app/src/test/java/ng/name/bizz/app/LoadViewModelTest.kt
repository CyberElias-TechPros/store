package ng.name.bizz.app

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.screens.LoadViewModel
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.io.IOException

/**
 * The refresh contract, which is easy to break and invisible when broken.
 *
 * A failed refresh must not blank a screen the user is reading, and it must not
 * fail silently either — the two mistakes are opposite and both were possible
 * before this class had a test.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class LoadViewModelTest {
    private val dispatcher = StandardTestDispatcher()

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    /** A view model whose `fetch` can be told to fail on the next call. */
    private class Fake : LoadViewModel<String>() {
        var next: () -> String = { "first" }
        var calls = 0
        override suspend fun fetch(): String {
            calls++
            return next()
        }
    }

    @Test
    fun firstLoadShowsContent() = runTest(dispatcher) {
        val vm = Fake()
        vm.load()
        advanceUntilIdle()
        assertEquals(UiState.Success("first"), vm.state.value)
        assertEquals(1, vm.calls)
    }

    @Test
    fun loadIsIdempotentWithoutForce() = runTest(dispatcher) {
        val vm = Fake()
        vm.load()
        advanceUntilIdle()
        vm.load()
        advanceUntilIdle()
        // Rotating the device must not refetch.
        assertEquals(1, vm.calls)
    }

    @Test
    fun failedRefreshKeepsTheContentOnScreen() = runTest(dispatcher) {
        val vm = Fake()
        vm.load()
        advanceUntilIdle()
        assertEquals(UiState.Success("first"), vm.state.value)

        vm.next = { throw IOException("no connection") }
        vm.load(force = true)
        advanceUntilIdle()

        // The screen still has something to show.
        assertEquals(UiState.Success("first"), vm.state.value)
        // ...and the failure is reported rather than swallowed.
        assertEquals("no connection", vm.refreshError.value)
    }

    @Test
    fun failedFirstLoadShowsTheError() = runTest(dispatcher) {
        val vm = Fake()
        vm.next = { throw IOException("no connection") }
        vm.load()
        advanceUntilIdle()

        val state = vm.state.value
        assertTrue("expected an error state, got $state", state is UiState.Error)
        assertEquals(true, (state as UiState.Error).offline)
        assertNull(vm.refreshError.value)
    }

    @Test
    fun successfulRefreshClearsThePreviousError() = runTest(dispatcher) {
        val vm = Fake()
        vm.load()
        advanceUntilIdle()

        vm.next = { throw IOException("no connection") }
        vm.load(force = true)
        advanceUntilIdle()
        assertEquals("no connection", vm.refreshError.value)

        vm.next = { "second" }
        vm.load(force = true)
        advanceUntilIdle()
        assertEquals(UiState.Success("second"), vm.state.value)
        assertNull(vm.refreshError.value)
    }

    @Test
    fun neverDropsToLoadingWhileContentIsShowing() = runTest(dispatcher) {
        val vm = Fake()
        vm.load()
        advanceUntilIdle()

        val seen = mutableListOf<UiState<String>>()
        vm.next = { "second" }
        vm.load(force = true)
        // Before the coroutine runs, the state is still the old content: no flash.
        seen.add(vm.state.value)
        advanceUntilIdle()
        seen.add(vm.state.value)

        assertEquals(UiState.Success("first"), seen[0])
        assertEquals(UiState.Success("second"), seen[1])
    }
}
