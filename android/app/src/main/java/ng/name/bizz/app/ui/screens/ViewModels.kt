package ng.name.bizz.app.ui.screens

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import ng.name.bizz.app.data.api.ApiException
import ng.name.bizz.app.ui.components.UiState
import java.io.IOException

/** Turn a failed call into the state the screens render: offline vs. server-said-no. */
fun Throwable.toUiError(): UiState.Error = UiState.Error(
    message = (this as? ApiException)?.message ?: message ?: "Request failed.",
    offline = this is IOException && this !is ApiException,
)

/**
 * "Load one thing, show it" — the shape of every read-only screen. `load()`
 * is idempotent per VM unless forced, so rotating the device does not refetch.
 */
abstract class LoadViewModel<T> : ViewModel() {
    private val _state = MutableStateFlow<UiState<T>>(UiState.Loading)
    val state: StateFlow<UiState<T>> = _state.asStateFlow()

    /** True while a refresh is running over content that is already on screen. */
    private val _refreshing = MutableStateFlow(false)
    val refreshing: StateFlow<Boolean> = _refreshing.asStateFlow()

    /**
     * A refresh that failed while good content stayed on screen.
     *
     * Kept separate from `state` so the screen shows a "could not refresh" line
     * above the content it still has, instead of either hiding the failure or
     * replacing the content. Cleared when a refresh succeeds or the consumer
     * acknowledges it.
     */
    private val _refreshError = MutableStateFlow<String?>(null)
    val refreshError: StateFlow<String?> = _refreshError.asStateFlow()

    fun dismissRefreshError() {
        _refreshError.value = null
    }

    private var loaded = false
    private var inFlight = false

    protected abstract suspend fun fetch(): T

    /**
     * Load or refresh.
     *
     * A forced refresh no longer drops to `Loading` first. It used to, which
     * meant every pull-to-refresh blanked a feed the user was reading and — worse
     * — replaced good content with an error screen when the request failed, on
     * the connection most likely to make it fail. Now the existing data stays put
     * while `refreshing` drives the spinner, and a failed refresh surfaces its
     * error without destroying what was already loaded.
     */
    fun load(force: Boolean = false) {
        if (inFlight || (loaded && !force)) return
        inFlight = true
        viewModelScope.launch {
            val hadContent = _state.value is UiState.Success
            try {
                if (force && !hadContent) _state.value = UiState.Loading
                if (hadContent) {
                    _refreshing.value = true
                    _refreshError.value = null
                }
                _state.value = UiState.Success(fetch())
                loaded = true
            } catch (error: Exception) {
                // Keep the last good render if there is one; a refresh that fails
                // is a message, not a reason to throw the screen away — and an
                // unannounced failure would leave the user reading stale data.
                val uiError = error.toUiError()
                if (hadContent) _refreshError.value = uiError.message else _state.value = uiError
            } finally {
                _refreshing.value = false
                inFlight = false
            }
        }
    }
}
