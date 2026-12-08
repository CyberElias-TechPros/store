package ng.name.bizz.app.ui.screens.saved

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import kotlinx.coroutines.launch
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.ui.components.EmptyState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.ProductRow
import ng.name.bizz.app.ui.components.TaskPanel

/** Saved data belongs to this device; opening a current listing still uses the existing route. */
@Composable
fun SavedScreen(container: AppContainer, onOpenProduct: (ProductCard) -> Unit) {
    val favorites by container.favorites.favorites.collectAsStateWithLifecycle(initialValue = emptyList())
    val scope = rememberCoroutineScope()

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = { LogoHeader(title = "Saved") },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, bottom = 24.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item {
                TaskPanel("ON THIS DEVICE", "Saved listings", "${favorites.size} saved · Browse this list offline")
            }
            if (favorites.isEmpty()) {
                item {
                    EmptyState(
                        title = "Nothing saved yet",
                        body = "Tap the heart on a listing to keep it here.",
                        icon = Icons.Default.FavoriteBorder,
                    )
                }
            }
            items(favorites, key = { it.id }) { listing ->
                Surface(
                    shape = MaterialTheme.shapes.medium,
                    color = MaterialTheme.colorScheme.surfaceContainerLowest,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) {
                    Column {
                        ProductRow(
                            title = listing.name,
                            subtitle = listOfNotNull(listing.priceLabel, listing.store.title, listing.store.city).joinToString(" · "),
                            imageUrl = listing.image.thumb ?: listing.image.medium,
                            onClick = { onOpenProduct(listing) },
                            trailing = null,
                        )
                        TextButton(onClick = { scope.launch { container.favorites.toggle(listing) } }, modifier = Modifier.padding(horizontal = 8.dp)) {
                            Text("Remove from saved")
                        }
                    }
                }
            }
        }
    }
}
