package ng.name.bizz.app.ui.screens.search

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.ProductQuery
import ng.name.bizz.app.data.api.Sort
import ng.name.bizz.app.data.local.SearchHistoryStore

data class SearchFilters(
    val query: String = "",
    val category: String? = null,
    val city: String? = null,
    val inStockOnly: Boolean = false,
    val sort: String = Sort.NEWEST,
)

data class SearchUiState(
    val filters: SearchFilters = SearchFilters(),
    val items: List<ProductCard> = emptyList(),
    val total: Int = 0,
    val page: Int = 0,
    val pageCount: Int = 1,
    val loading: Boolean = false,
    val loadingMore: Boolean = false,
    val error: String? = null,
    val offline: Boolean = false,
    val categories: List<Pair<String, String>> = emptyList(),
    val cities: List<ng.name.bizz.app.data.api.City> = emptyList(),
    val hasQuery: Boolean = false,
) {
    val endReached: Boolean get() = page >= pageCount || items.size >= total
}

/**
 * Search tab state: typed text debounced, chips applied immediately, pages
 * appended for infinite scroll. One request at a time — a new filter while a
 * page is loading cancels the stale job instead of racing it.
 */
class SearchViewModel(private val container: AppContainer) : ViewModel() {
    private val _state = MutableStateFlow(SearchUiState())
    val state: StateFlow<SearchUiState> = _state.asStateFlow()

    private var searchJob: Job? = null
    private var pageJob: Job? = null

    val searchHistory: Flow<List<String>> = container.searchHistory.history

    init {
        viewModelScope.launch {
            runCatching { container.api.bootstrap() }.onSuccess { bootstrap ->
                _state.update {
                    it.copy(
                        categories = bootstrap.categories.map { c -> c.slug to c.name },
                        cities = bootstrap.cities,
                    )
                }
            }
        }
    }

    val favorites = container.favorites.favorites

    fun toggleSave(card: ProductCard) {
        viewModelScope.launch { container.favorites.toggle(card) }
    }

    /** Called once with the route's arguments when the tab is first shown. */
    fun applyRoute(category: String?, city: String?) {
        val filters = _state.value.filters
        if (filters.category == category && filters.city == city && _state.value.items.isNotEmpty()) return
        _state.update { it.copy(filters = it.filters.copy(category = category, city = city)) }
        search()
    }

    fun onQueryChange(text: String) {
        _state.update { it.copy(filters = it.filters.copy(query = text)) }
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            delay(350)
            search()
        }
    }

    fun submit() {
        searchJob?.cancel()
        val query = _state.value.filters.query.trim()
        if (query.isNotEmpty()) {
            viewModelScope.launch { container.searchHistory.add(query) }
        }
        search()
    }

    fun setCategory(slug: String?) = updateFilters { it.copy(category = slug) }
    fun setCity(city: String?) = updateFilters { it.copy(city = city) }
    fun setInStockOnly(value: Boolean) = updateFilters { it.copy(inStockOnly = value) }
    fun setSort(sort: String) = updateFilters { it.copy(sort = sort) }
    fun clearFilters() = updateFilters { SearchFilters(query = it.query) }

    private fun updateFilters(transform: (SearchFilters) -> SearchFilters) {
        _state.update { it.copy(filters = transform(it.filters)) }
        search()
    }

    private fun query(filters: SearchFilters) = ProductQuery(
        q = filters.query.trim(),
        category = filters.category,
        city = filters.city,
        inStockOnly = filters.inStockOnly,
        sort = if (filters.query.isBlank()) (if (filters.sort == Sort.RELEVANCE) Sort.NEWEST else filters.sort) else filters.sort,
    )

    fun search() {
        searchJob?.cancel()
        pageJob?.cancel()
        searchJob = viewModelScope.launch {
            _state.update { it.copy(loading = true, error = null, offline = false) }
            try {
                val page = container.api.products(query(_state.value.filters), page = 1)
                _state.update {
                    it.copy(
                        items = page.items,
                        total = page.total,
                        page = page.page,
                        pageCount = page.pageCount,
                        hasQuery = page.hasQuery,
                        loading = false,
                    )
                }
            } catch (error: Exception) {
                if (error is kotlinx.coroutines.CancellationException) throw error
                _state.update { it.copy(loading = false, error = error.message ?: "Search failed.", offline = error is java.io.IOException && error !is ng.name.bizz.app.data.api.ApiException) }
            }
        }
    }

    fun loadMore() {
        val current = _state.value
        if (current.loading || current.loadingMore || current.endReached || current.error != null) return
        pageJob = viewModelScope.launch {
            _state.update { it.copy(loadingMore = true) }
            try {
                val next = current.page + 1
                val page = container.api.products(query(current.filters), page = next)
                val seen = current.items.map { it.id }.toSet()
                _state.update {
                    it.copy(
                        items = it.items + page.items.filter { item -> item.id !in seen },
                        page = page.page,
                        pageCount = page.pageCount,
                        total = page.total,
                        loadingMore = false,
                    )
                }
            } catch (error: Exception) {
                _state.update { it.copy(loadingMore = false) }
            }
        }
    }
}
