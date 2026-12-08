package ng.name.bizz.app.ui.screens.browse

import android.app.Activity
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material.icons.filled.QrCode
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.TextButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil.compose.AsyncImage
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.ads.AdMobManager
import ng.name.bizz.app.ads.NativeAdCard
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.StoreResponse
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.MarketTitle
import ng.name.bizz.app.ui.components.ProductGrid
import ng.name.bizz.app.ui.components.ReportSheet
import ng.name.bizz.app.ui.components.SectionTitle
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.components.VerifiedBadge
import ng.name.bizz.app.ui.theme.OnWhatsAppGreen
import ng.name.bizz.app.ui.theme.WhatsAppGreen
import ng.name.bizz.app.util.Dates
import ng.name.bizz.app.util.Links
import ng.name.bizz.app.util.whatsappStoreUrl

/** Store page: header card (logo, title, city, terms), chat button, then the shelf. */
@Composable
fun StoreScreen(
    container: AppContainer,
    slug: String,
    onBack: () -> Unit,
    onOpenProduct: (ProductCard) -> Unit,
) {
    val viewModel: StoreViewModel = viewModel(factory = viewModelFactory { initializer { StoreViewModel(container, slug) } })
    LaunchedEffect(slug) { viewModel.load() }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val favorites by container.favorites.favorites.collectAsState(initial = emptyList())
    val savedIds = remember(favorites) { favorites.map { it.id }.toSet() }
    val context = LocalContext.current
    // Reporting a *shop* is a different accusation from reporting an item — it
    // is about the seller's whole conduct — which is why the web has two forms
    // and so does this screen.
    val loadedStore = (state as? UiState.Success<StoreResponse>)?.data?.store
    var reporting by remember { mutableStateOf(false) }
    var reportedMessage by remember { mutableStateOf<String?>(null) }
    if (reporting && loadedStore != null) {
        ReportSheet(
            container = container,
            targetType = "store",
            targetId = loadedStore.id,
            targetName = loadedStore.title,
            onDismiss = { reporting = false },
            onReported = { already ->
                reporting = false
                reportedMessage = if (already) {
                    "You had already reported this shop — thank you."
                } else {
                    "Reported. A moderator will look at it."
                }
            },
        )
    }
    reportedMessage?.let { message ->
        AlertDialog(
            onDismissRequest = { reportedMessage = null },
            confirmButton = { TextButton(onClick = { reportedMessage = null }) { Text("OK") } },
            text = { Text(message) },
        )
    }

    val loadedStoreSlug = (state as? UiState.Success<StoreResponse>)?.data?.store?.slug
    DisposableEffect(loadedStoreSlug) {
        onDispose {
            if (loadedStoreSlug != null) {
                (context as? Activity)?.let { AdMobManager.maybeShowInterstitial(it) }
            }
        }
    }

    val successTitle = (state as? UiState.Success<StoreResponse>)?.data?.store?.title
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0),
        topBar = {
            LogoHeader(
                title = successTitle ?: "Store",
                actions = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                    if (loadedStore != null) {
                        IconButton(onClick = { reporting = true }) {
                            Icon(Icons.Default.Flag, contentDescription = "Report this shop")
                        }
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
                val store = data.data.store
                val chatUrl = whatsappStoreUrl(store.whatsappE164, store.title, store.webUrl)
                val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
                var showQrDialog by remember { mutableStateOf(false) }

                if (showQrDialog) {
                    AlertDialog(
                        onDismissRequest = { showQrDialog = false },
                        title = { Text("Store QR Code 📱") },
                        text = {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(12.dp),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                AsyncImage(
                                    model = "https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${android.net.Uri.encode(store.webUrl)}",
                                    contentDescription = "Store QR Code",
                                    modifier = Modifier.size(200.dp),
                                )
                                Text(
                                    "Scan or share this QR code to visit ${store.title} instantly.",
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                            }
                        },
                        confirmButton = {
                            TextButton(onClick = {
                                showQrDialog = false
                                Links.share(context, "${store.title} QR Link\n${store.webUrl}")
                            }) { Text("Share QR Link") }
                        },
                        dismissButton = {
                            TextButton(onClick = { showQrDialog = false }) { Text("Close") }
                        },
                    )
                }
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
                                    Row(
                                        Modifier.padding(16.dp),
                                        verticalAlignment = Alignment.Top,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        Box(
                                            Modifier.size(60.dp).clip(MaterialTheme.shapes.medium)
                                                .background(MaterialTheme.colorScheme.surfaceContainerHigh),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            if (store.logoUrl != null) {
                                                AsyncImage(
                                                    model = store.logoUrl,
                                                    contentDescription = null,
                                                    contentScale = ContentScale.Crop,
                                                    modifier = Modifier.fillMaxSize(),
                                                )
                                            } else {
                                                Text(store.title.take(1).uppercase(), style = MaterialTheme.typography.titleLarge,
                                                    color = MaterialTheme.colorScheme.onSurface)
                                            }
                                        }
                                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Text("PUBLIC STOREFRONT", style = MaterialTheme.typography.labelSmall)
                                            MarketTitle(store.title)
                                            if (store.isVerified) VerifiedBadge()
                                            Text(
                                                listOfNotNull(store.city, "${store.productCount} listings",
                                                    Dates.timeAgo(store.createdAt)?.let { "on Bizz $it" }).joinToString(" · "),
                                                style = MaterialTheme.typography.bodySmall,
                                            )
                                        }
                                    }
                                }
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    store.description?.takeIf { it.isNotBlank() }?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
                                    // Structured delivery first, then the
                                    // vendor's prose: the badge answers "do
                                    // they come here, and what does it cost"
                                    // before the caveats arrive.
                                    store.delivery?.let { delivery ->
                                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                            Text(
                                                delivery.headline,
                                                style = MaterialTheme.typography.labelLarge,
                                                color = MaterialTheme.colorScheme.primary,
                                            )
                                            delivery.areas?.takeIf { it.isNotBlank() }?.let {
                                                Text(
                                                    it,
                                                    style = MaterialTheme.typography.bodySmall,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                        }
                                    }
                                    store.openingHours?.let { hours ->
                                        Text("Opening hours (${hours.timeZone})", style = MaterialTheme.typography.labelLarge)
                                        Text(hours.weekly, style = MaterialTheme.typography.bodySmall)
                                        hours.exceptions?.takeIf { it.isNotBlank() }?.let { Text("Exceptions: $it", style = MaterialTheme.typography.bodySmall) }
                                        Text("Confirm with the seller before visiting.", style = MaterialTheme.typography.bodySmall)
                                    }
                                    store.deliveryTerms?.takeIf { it.isNotBlank() }?.let { Text("Delivery: $it", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                    store.paymentTerms?.takeIf { it.isNotBlank() }?.let { Text("Payment: $it", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                    Button(
                                        onClick = { chatUrl?.let { Links.open(context, it) } },
                                        enabled = chatUrl != null,
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                        shape = RoundedCornerShape(50),
                                        colors = ButtonDefaults.buttonColors(containerColor = WhatsAppGreen, contentColor = OnWhatsAppGreen),
                                    ) { Text("Message the store on WhatsApp") }
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        OutlinedButton(
                                            onClick = { Links.share(context, "${store.title}\n${store.webUrl}") },
                                            modifier = Modifier.weight(1f).heightIn(min = 48.dp),
                                        ) { Text("Share storefront") }
                                        OutlinedButton(
                                            onClick = { showQrDialog = true },
                                            modifier = Modifier.heightIn(min = 48.dp),
                                        ) {
                                            Icon(Icons.Default.QrCode, contentDescription = "Store QR Code")
                                        }
                                    }
                                }
                                SectionTitle("Catalogue")
                            }
                        }
                    },
                )
            }
        }
    }
}
