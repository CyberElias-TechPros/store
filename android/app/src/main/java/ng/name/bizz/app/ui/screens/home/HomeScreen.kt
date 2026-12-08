package ng.name.bizz.app.ui.screens.home

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyGridState
import androidx.compose.foundation.lazy.grid.rememberLazyGridState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Place
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.NativeAdCard
import ng.name.bizz.app.data.api.City
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.ui.components.ChipRow
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.ProductGrid
import ng.name.bizz.app.ui.components.SectionTitle
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.components.MarketTitle

/**
 * Search, category links, listings and city markets share one scrollable
 * grid and one pull-to-refresh surface.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HomeScreen(
    container: AppContainer,
    onOpenProduct: (ProductCard) -> Unit,
    onOpenSearch: () -> Unit,
    onOpenCategory: (String) -> Unit,
    onOpenCity: (String) -> Unit,
) {
    val viewModel: HomeViewModel = viewModel(factory = viewModelFactory { initializer { HomeViewModel(container) } })
    val state by viewModel.state.collectAsStateWithLifecycle()
    val favorites by viewModel.favorites.collectAsState(initial = emptyList())
    val savedIds = remember(favorites) { favorites.map { it.id }.toSet() }
    val gridState: LazyGridState = rememberLazyGridState()

    when (val data = state.data) {
        UiState.Loading -> Column(Modifier.fillMaxSize().navigationBarsPadding()) { LogoHeader(title = "Home"); LoadingState() }
        is UiState.Error -> Column(Modifier.fillMaxSize().navigationBarsPadding()) { LogoHeader(title = "Home"); ErrorState(data.message, data.offline, onRetry = { viewModel.load(force = true) }) }
        is UiState.Success -> {
            val home = data.data
            PullToRefreshBox(
                isRefreshing = state.refreshing,
                onRefresh = { viewModel.load(force = true) },
                modifier = Modifier.fillMaxSize(),
            ) {
                ProductGrid(
                    products = home.latest,
                    savedIds = savedIds,
                    onOpen = onOpenProduct,
                    onToggleSave = viewModel::toggleSave,
                    modifier = Modifier.fillMaxSize(),
                    state = gridState,
                    contentPadding = PaddingValues(bottom = 24.dp),
                    inlineAdAfter = 4,
                    inlineAd = {
                        NativeAdCard(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                    },
                    header = {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Column {
                                LogoHeader(title = null)
                                state.refreshError?.let { err ->
                                    Text(
                                        text = "Could not refresh: $err",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error,
                                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                                    )
                                }
                                SearchEntry(onOpenSearch)
                            }
                        }
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Column {
                                SectionTitle("Shop by category")
                                ChipRow(items = home.categories, selected = null, onSelect = { slug -> slug?.let(onOpenCategory) }, allLabel = null)
                            }
                        }
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            MarketIntro(stats = home.stats)
                        }
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            SectionTitle("Fresh finds", trailing = {
                                TextButton(onClick = onOpenSearch) { Text("See all") }
                            })
                        }
                        if (home.latest.isEmpty()) {
                            item(span = { GridItemSpan(maxLineSpan) }) {
                                Text(
                                    "No listings yet. Try searching or browsing a city market.",
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                                )
                            }
                        }
                    },
                    footer = {
                        if (home.cities.isNotEmpty()) {
                            item(span = { GridItemSpan(maxLineSpan) }) {
                                CityMarkets(home.cities, onOpenCity)
                            }
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun SearchEntry(onOpenSearch: () -> Unit) {
    Surface(
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surfaceContainerLowest,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clickable(onClick = onOpenSearch),
    ) {
        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Default.Search, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                "Search products, stores, cities",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(start = 10.dp).weight(1f),
            )
        }
    }
}

@Composable
private fun MarketIntro(stats: String) {
    Surface(
        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("THE NIGERIAN MARKETPLACE", style = MaterialTheme.typography.labelSmall)
            MarketTitle("Discover local Nigerian sellers")
            Text("Explore storefronts and chat with sellers on WhatsApp.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onPrimaryContainer)
            Text(stats, style = MaterialTheme.typography.labelMedium)
        }
    }
}

@Composable
private fun CityMarkets(cities: List<City>, onOpenCity: (String) -> Unit) {
    Column {
        SectionTitle("Local city markets")
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(cities, key = { it.slug }) { city ->
                Surface(
                    onClick = { onOpenCity(city.slug) },
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceContainerLowest,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(Icons.Default.Place, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                        Column {
                            Text(city.city, style = MaterialTheme.typography.titleMedium)
                            Text(
                                "${city.productCount} ${if (city.productCount == 1) "listing" else "listings"}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
        }
    }
}
