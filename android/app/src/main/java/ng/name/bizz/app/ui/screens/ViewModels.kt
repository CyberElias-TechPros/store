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

    private var loaded = false
    private var inFlight = false

    protected abstract suspend fun fetch(): T

    fun load(force: Boolean = false) {
        if (inFlight || (loaded && !force)) return
        inFlight = true
        viewModelScope.launch {
            try {
                if (force) _state.value = UiState.Loading
                _state.value = UiState.Success(fetch())
                loaded = true
            } catch (error: Exception) {
                _state.value = error.toUiError()
            } finally {
                inFlight = false
            }
        }
    }
}
