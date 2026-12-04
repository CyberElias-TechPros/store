package ng.name.bizz.app.ui.screens.saved

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.ui.components.EmptyState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.ProductGrid
import ng.name.bizz.app.ui.theme.BizzOrange

/** Saved products — the hearts. Works offline: the cards are cached with it. */
@Composable
fun SavedScreen(container: AppContainer, onOpenProduct: (ProductCard) -> Unit) {
    val favorites by container.favorites.favorites.collectAsState(initial = emptyList())
    val savedIds = remember(favorites) { favorites.map { it.id }.toSet() }
    val scope = rememberCoroutineScope()

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = { LogoHeader(title = "Saved") },
    ) { padding ->
        if (favorites.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(padding)) {
                EmptyState(
                    title = "Nothing saved yet",
                    body = "Tap the heart on a product to keep it here, even offline.",
                    icon = Icons.Default.FavoriteBorder,
                )
            }
            return@Scaffold
        }
        ProductGrid(
            products = favorites,
            savedIds = savedIds,
            onOpen = onOpenProduct,
            onToggleSave = { card -> scope.launch { container.favorites.toggle(card) } },
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(bottom = 24.dp),
            header = {
                item(span = { GridItemSpan(maxLineSpan) }) {
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 16.dp, vertical = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text("Saved items", style = MaterialTheme.typography.headlineMedium)
                            Text(
                                "Stored on your phone · Available offline",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Surface(shape = RoundedCornerShape(50), color = BizzOrange) {
                            Text(
                                "${favorites.size} saved",
                                style = MaterialTheme.typography.labelSmall,
                                color = Color.White,
                                modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                            )
                        }
                    }
                }
            },
        )
    }
}
