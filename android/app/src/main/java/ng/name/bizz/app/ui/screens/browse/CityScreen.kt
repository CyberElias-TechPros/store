package ng.name.bizz.app.ui.screens.browse

import android.app.Activity
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.AdMobManager
import ng.name.bizz.app.ads.NativeAdCard
import ng.name.bizz.app.data.api.CityResponse
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.MarketTitle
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
    val context = LocalContext.current

    val loadedCitySlug = (state as? UiState.Success<CityResponse>)?.data?.city?.slug
    DisposableEffect(loadedCitySlug) {
        onDispose {
            if (loadedCitySlug != null) {
                (context as? Activity)?.let { AdMobManager.maybeShowInterstitial(it) }
            }
        }
    }

    val successCity = (state as? UiState.Success<CityResponse>)?.data?.city?.city
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            LogoHeader(
                title = successCity ?: "City",
                actions = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        when (val data = state) {
            UiState.Loading -> Column(Modifier.fillMaxSize().padding(padding).navigationBarsPadding()) { LoadingState() }
            is UiState.Error -> Column(Modifier.fillMaxSize().padding(padding).navigationBarsPadding()) {
                ErrorState(data.message, data.offline, onRetry = { viewModel.load(force = true) })
            }
            is UiState.Success -> {
                val city = data.data.city
                val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
                ProductGrid(
                    products = data.data.products,
                    savedIds = savedIds,
                    onOpen = onOpenProduct,
                    onToggleSave = viewModel::toggleSave,
                    modifier = Modifier.fillMaxSize().padding(padding),
                    contentPadding = PaddingValues(bottom = 24.dp + navBottom),
                    inlineAdAfter = 4,
                    inlineAd = {
                        NativeAdCard(modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
                    },
                    header = {
                        item(span = { GridItemSpan(maxLineSpan) }) {
                            Column {
                                Surface(
                                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                                    shape = MaterialTheme.shapes.medium,
                                    color = MaterialTheme.colorScheme.primaryContainer,
                                    contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                                ) {
                                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                                        Text("LOCAL CITY MARKET", style = MaterialTheme.typography.labelSmall)
                                        MarketTitle(city.city)
                                        Text(
                                            "${city.productCount} listings · ${city.storeCount} storefronts",
                                            style = MaterialTheme.typography.bodyMedium,
                                        )
                                    }
                                }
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
}
