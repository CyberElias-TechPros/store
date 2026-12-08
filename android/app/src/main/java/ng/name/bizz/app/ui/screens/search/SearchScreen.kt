package ng.name.bizz.app.ui.screens.search

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.NativeAdCard
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.Sort
import ng.name.bizz.app.ui.components.ChipRow
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.MarketTitle
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.NoResultsState
import ng.name.bizz.app.ui.components.ProductGrid
import ng.name.bizz.app.ui.components.SearchField

/**
 * Search: text (debounced), category / city / in-stock chips, sort, infinite
 * scroll. Everything scrolls together in one grid with full-span headers.
 */
@Composable
fun SearchScreen(
    container: AppContainer,
    category: String?,
    city: String?,
    onOpenProduct: (ProductCard) -> Unit,
) {
    val viewModel: SearchViewModel = viewModel(factory = viewModelFactory { initializer { SearchViewModel(container) } })
    LaunchedEffect(category, city) { viewModel.applyRoute(category, city) }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val favorites by viewModel.favorites.collectAsState(initial = emptyList())
    val savedIds = remember(favorites) { favorites.map { it.id }.toSet() }
    val gridState: LazyGridState = rememberLazyGridState()
    val coroutineScope = rememberCoroutineScope()
    val searchHistory by viewModel.searchHistory.collectAsState(initial = emptyList())

    // Infinite scroll: when the last visible item is within 4 of the end, fetch the next page.
    val nearEnd by remember {
        derivedStateOf {
            val info = gridState.layoutInfo
            val last = info.visibleItemsInfo.lastOrNull()?.index ?: return@derivedStateOf false
            last >= info.totalItemsCount - 4
        }
    }
    LaunchedEffect(nearEnd) { if (nearEnd) viewModel.loadMore() }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = { LogoHeader(title = "Search") },
    ) { padding ->
        when {
            state.loading && state.items.isEmpty() -> Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
                Filters(state, viewModel)
                LoadingState()
            }
            state.error != null && state.items.isEmpty() -> Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
                Filters(state, viewModel)
                ErrorState(state.error, state.offline, onRetry = viewModel::search)
            }
            state.items.isEmpty() -> Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
                Filters(state, viewModel)
                if (state.filters.query.isNotBlank()) {
                    NoResultsState(state.filters.query)
                } else {
                    RecentSearches(
                        history = searchHistory,
                        onSelect = { query ->
                            viewModel.onQueryChange(query)
                            viewModel.submit()
                        },
                        onClear = {
                            coroutineScope.launch { container.searchHistory.clear() }
                        },
                    )
                }
            }
            else -> ProductGrid(
                products = state.items,
                savedIds = savedIds,
                onOpen = onOpenProduct,
                onToggleSave = viewModel::toggleSave,
                modifier = Modifier.fillMaxSize().padding(padding).imePadding(),
                state = gridState,
                contentPadding = PaddingValues(bottom = 24.dp),
                inlineAdAfter = 6,
                inlineAd = {
                    NativeAdCard(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                },
                header = {
                    item(span = { GridItemSpan(maxLineSpan) }) {
                        Filters(state, viewModel)
                    }
                },
                footer = {
                    if (state.loadingMore || state.loading) {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Row(Modifier.fillMaxWidth().padding(12.dp), horizontalArrangement = Arrangement.Center) {
                                CircularProgressIndicator()
                            }
                        }
                    }
                },
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun Filters(state: SearchUiState, viewModel: SearchViewModel) {
    Column(Modifier.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        SearchField(
            value = state.filters.query,
            onValueChange = viewModel::onQueryChange,
            onSearch = viewModel::submit,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
        if (state.categories.isNotEmpty()) {
            ChipRow(items = state.categories, selected = state.filters.category, onSelect = viewModel::setCategory)
        }
        if (state.cities.isNotEmpty()) {
            ChipRow(
                items = state.cities.map { it.city to it.city },
                selected = state.filters.city,
                onSelect = viewModel::setCity,
                allLabel = "All cities",
            )
        }
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            FilterChip(selected = state.filters.inStockOnly, onClick = { viewModel.setInStockOnly(!state.filters.inStockOnly) }, label = { Text("In stock") })
            Spacer(Modifier.width(4.dp))
            for ((key, label) in listOf(Sort.NEWEST to "Newest", Sort.PRICE_ASC to "Price ↑", Sort.PRICE_DESC to "Price ↓")) {
                FilterChip(selected = state.filters.sort == key, onClick = { viewModel.setSort(key) }, label = { Text(label) })
            }
        }
        if (state.total > 0) {
            Surface(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
                shape = MaterialTheme.shapes.medium,
                color = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
            ) {
                Column(Modifier.padding(horizontal = 14.dp, vertical = 10.dp)) {
                    MarketTitle("Search results")
                    Text(
                        "${state.total} ${if (state.total == 1) "listing" else "listings"}" +
                            (state.filters.city?.let { " in $it" } ?: ""),
                        style = MaterialTheme.typography.labelMedium,
                    )
                }
            }
        }
        if (state.filters.category != null || state.filters.city != null || state.filters.inStockOnly) {
            TextButton(
                onClick = viewModel::clearFilters,
                modifier = Modifier.padding(horizontal = 8.dp),
            ) { Text("Clear filters") }
        }
    }
}

/**
 * Recent search chips — tapping one re-runs that search. Shown when the
 * search tab is empty and the user hasn't typed anything yet.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun RecentSearches(
    history: List<String>,
    onSelect: (String) -> Unit,
    onClear: () -> Unit,
) {
    Column(Modifier.padding(vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            text = "Recent searches",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(horizontal = 16.dp),
        )
        if (history.isEmpty()) {
            Text(
                text = "No recent searches yet.",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
            )
        } else {
            Row(
                Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                for (query in history) {
                    FilterChip(
                        selected = false,
                        onClick = { onSelect(query) },
                        label = { Text(query) },
                        shape = RoundedCornerShape(50),
                        colors = androidx.compose.material3.FilterChipDefaults.filterChipColors(
                            containerColor = MaterialTheme.colorScheme.surfaceContainerLowest,
                            labelColor = MaterialTheme.colorScheme.onSurface,
                        ),
                        border = androidx.compose.material3.FilterChipDefaults.filterChipBorder(
                            enabled = true,
                            selected = false,
                            borderColor = MaterialTheme.colorScheme.outlineVariant,
                        ),
                    )
                }
                TextButton(
                    onClick = onClear,
                    modifier = Modifier.padding(horizontal = 4.dp),
                ) { Text("Clear all") }
            }
        }
    }
}
