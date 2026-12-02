package ng.name.bizz.app.ui.screens.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductQuery
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.screens.toUiError

data class HomeData(
    val stats: String,
    val categories: List<Pair<String, String>>,
    val cities: List<ng.name.bizz.app.data.api.City>,
    val latest: List<ng.name.bizz.app.data.api.ProductCard>,
)

data class HomeUiState(
    val data: UiState<HomeData> = UiState.Loading,
    val refreshing: Boolean = false,
)

class HomeViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(HomeUiState())
    val state: StateFlow<HomeUiState> = _state.asStateFlow()

    private var loaded = false

    init {
        load()
    }

    fun load(force: Boolean = false) {
        if (!force && loaded) return
        viewModelScope.launch {
            if (force) _state.update { it.copy(refreshing = true) }
            try {
                val bootstrap = container.api.bootstrap()
                val latest = container.api.products(ProductQuery(sort = ng.name.bizz.app.data.api.Sort.NEWEST))
                loaded = true
                _state.value = HomeUiState(
                    data = UiState.Success(
                        HomeData(
                            stats = "${bootstrap.stats.publishedProducts} products · ${bootstrap.stats.publishedStores} stores",
                            categories = bootstrap.categories.map { it.slug to it.name },
                            cities = bootstrap.cities,
                            latest = latest.items.take(10),
                        ),
                    ),
                )
            } catch (error: Exception) {
                _state.update { it.copy(data = error.toUiError()) }
            } finally {
                _state.update { it.copy(refreshing = false) }
            }
        }
    }

    /** Saved state for the grid's hearts; mirrored from the favorites store. */
    val favorites = container.favorites.favorites

    fun toggleSave(card: ng.name.bizz.app.data.api.ProductCard) {
        viewModelScope.launch { container.favorites.toggle(card) }
    }
}
