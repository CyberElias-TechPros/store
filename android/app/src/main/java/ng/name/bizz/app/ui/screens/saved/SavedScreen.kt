package ng.name.bizz.app.ui.screens.saved

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.ui.components.BizzTopBar
import ng.name.bizz.app.ui.components.EmptyState
import ng.name.bizz.app.ui.components.ProductGrid

/** Saved products — the hearts. Works offline: the cards are cached with it. */
@Composable
fun SavedScreen(container: AppContainer, onOpenProduct: (ProductCard) -> Unit) {
    val favorites by container.favorites.favorites.collectAsState(initial = emptyList())
    val savedIds = remember(favorites) { favorites.map { it.id }.toSet() }
    val scope = rememberCoroutineScope()

    if (favorites.isEmpty()) {
        EmptyState(
            title = "Nothing saved yet",
            body = "Tap the heart on a product to keep it here, even offline.",
            icon = Icons.Default.FavoriteBorder,
        )
        return
    }
    ProductGrid(
        products = favorites,
        savedIds = savedIds,
        onOpen = onOpenProduct,
        onToggleSave = { card -> scope.launch { container.favorites.toggle(card) } },
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = 24.dp),
        header = { item(span = { GridItemSpan(maxLineSpan) }) { BizzTopBar("Saved") } },
    )
}
