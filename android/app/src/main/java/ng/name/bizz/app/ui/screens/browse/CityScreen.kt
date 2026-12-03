package ng.name.bizz.app.ui.screens.browse

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.ui.components.BizzTopBar
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.ProductGrid
import ng.name.bizz.app.ui.components.ProductRow
import ng.name.bizz.app.ui.components.SectionTitle
import ng.name.bizz.app.ui.components.UiState

/** City page: the stores there, then the newest products from the city. */
@Composable
fun CityScreen(
    container: AppContainer,
    slug: String,
    onBack: () -> Unit,
    onOpenProduct: (ProductCard) -> Unit,
    onOpenStore: (String) -> Unit,
) {
    val viewModel: CityViewModel = viewModel(factory = viewModelFactory { initializer { CityViewModel(container, slug) } })
    LaunchedEffect(slug) { viewModel.load() }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val favorites by container.favorites.favorites.collectAsState(initial = emptyList())
    val savedIds = remember(favorites) { favorites.map { it.id }.toSet() }

    when (val data = state) {
        UiState.Loading -> Column(Modifier.fillMaxSize()) { BizzTopBar("City", onBack); LoadingState() }
        is UiState.Error -> Column(Modifier.fillMaxSize()) {
            BizzTopBar("City", onBack)
            ErrorState(data.message, data.offline, onRetry = { viewModel.load(force = true) })
        }
        is UiState.Success -> {
            val city = data.data.city
            ProductGrid(
                products = data.data.products,
                savedIds = savedIds,
                onOpen = onOpenProduct,
                onToggleSave = viewModel::toggleSave,
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 24.dp),
                header = {
                    item(span = { androidx.compose.foundation.lazy.grid.GridItemSpan(maxLineSpan) }) {
                        Column {
                            BizzTopBar(city.city, onBack)
                            Text(
                                "${city.productCount} products from ${city.storeCount} store${if (city.storeCount == 1) "" else "s"}",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                            SectionTitle("Stores in ${city.city}")
                            for (store in data.data.stores) {
                                ProductRow(
                                    title = store.title,
                                    subtitle = "${store.productCount} product${if (store.productCount == 1) "" else "s"}",
                                    imageUrl = store.logoUrl,
                                    onClick = { onOpenStore(store.slug) },
                                )
                            }
                            SectionTitle("Newest in ${city.city}")
                        }
                    }
                },
            )
        }
    }
}
