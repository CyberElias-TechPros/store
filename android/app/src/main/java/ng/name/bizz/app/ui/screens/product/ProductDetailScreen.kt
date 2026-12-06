package ng.name.bizz.app.ui.screens.product

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import android.app.Activity
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import ng.name.bizz.app.ads.AdMobManager
import ng.name.bizz.app.ads.NativeAdCard
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import coil.compose.AsyncImage
import coil.request.ImageRequest
import ng.name.bizz.app.AppContainer
import ng.name.bizz.app.data.api.ProductCard
import ng.name.bizz.app.data.api.ProductDetailResponse
import ng.name.bizz.app.ui.components.ErrorState
import ng.name.bizz.app.ui.components.LoadingState
import ng.name.bizz.app.ui.components.LogoHeader
import ng.name.bizz.app.ui.components.MetaText
import ng.name.bizz.app.ui.components.ProductCard as ProductCardView
import ng.name.bizz.app.ui.components.SectionTitle
import ng.name.bizz.app.ui.components.StockBadge
import ng.name.bizz.app.ui.components.UiState
import ng.name.bizz.app.ui.theme.WhatsAppGreenDeep
import ng.name.bizz.app.util.Dates
import ng.name.bizz.app.util.Links

/**
 * Product page: photo pager, price, store card, description, the WhatsApp
 * button (opens the server's tracked `/go/whatsapp/<token>` link in a Custom
 * Tab, which 302s into WhatsApp and credits the vendor), then more from the
 * same store. Related items are a plain two-column layout — never a lazy grid
 * inside a scroll.
 */
@Composable
fun ProductDetailScreen(
    container: AppContainer,
    slug: String,
    onBack: () -> Unit,
    onOpenProduct: (ProductCard) -> Unit,
    onOpenStore: (String) -> Unit,
) {
    val viewModel: ProductDetailViewModel =
        viewModel(factory = viewModelFactory { initializer { ProductDetailViewModel(container, slug) } })
    val context = LocalContext.current
    LaunchedEffect(slug) { viewModel.load() }
    val state by viewModel.state.collectAsStateWithLifecycle()
    val saved by viewModel.saved.collectAsStateWithLifecycle()
    val favorites by container.favorites.favorites.collectAsState(initial = emptyList())
    val savedIds = favorites.map { it.id }.toSet()

    val loadedSlug = (state as? UiState.Success<ProductDetailResponse>)?.data?.product?.slug
    DisposableEffect(loadedSlug) {
        onDispose {
            if (loadedSlug != null) {
                (context as? Activity)?.let { AdMobManager.maybeShowInterstitial(it) }
            }
        }
    }

    val successProduct = (state as? UiState.Success<ProductDetailResponse>)?.data?.product
    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = androidx.compose.foundation.layout.WindowInsets(0, 0, 0, 0),
        topBar = {
            LogoHeader(
                title = successProduct?.store?.title ?: "Product",
                actions = {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        IconButton(onClick = onBack) {
                            Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                        }
                        IconButton(onClick = viewModel::toggleSaveCurrent) {
                            Icon(
                                if (saved) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                                contentDescription = if (saved) "Remove from saved" else "Save",
                                tint = if (saved) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                        successProduct?.let { p ->
                            IconButton(onClick = { Links.share(context, "${p.name} — ${p.priceLabel}\n${p.webUrl}") }) {
                                Icon(Icons.Default.Share, contentDescription = "Share")
                            }
                        }
                    }
                },
            )
        },
    ) { padding ->
        when (val detail = state) {
            UiState.Loading -> Column(Modifier.fillMaxSize().padding(padding).navigationBarsPadding()) { LoadingState() }
            is UiState.Error -> Column(Modifier.fillMaxSize().padding(padding).navigationBarsPadding()) {
                ErrorState(detail.message, detail.offline, onRetry = { viewModel.load(force = true) })
            }
            is UiState.Success -> {
                val product = detail.data.product
                Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState())) {
                    PhotoPager(context, product.photoUrls, product.name)

                    Column(Modifier.padding(horizontal = 16.dp, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        // The price, the crossed-out one if there is a sale,
                        // and the discount. All three conditions were settled
                        // on the server: `compareAtPriceLabel` only exists when
                        // the old price was genuinely higher, so this row
                        // cannot claim a discount that is an increase.
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            Text(
                                product.priceLabel,
                                style = MaterialTheme.typography.displaySmall.copy(fontFamily = ng.name.bizz.app.ui.theme.SourceCodePro),
                                color = if (product.inStock) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            product.compareAtPriceLabel?.let { was ->
                                Text(
                                    was,
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    textDecoration = TextDecoration.LineThrough,
                                )
                            }
                            product.percentOff?.let { off ->
                                Surface(
                                    shape = RoundedCornerShape(50),
                                    color = MaterialTheme.colorScheme.errorContainer,
                                ) {
                                    Text(
                                        "-$off%",
                                        style = MaterialTheme.typography.labelMedium,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.onErrorContainer,
                                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                    )
                                }
                            }
                        }
                        Text(product.name, style = MaterialTheme.typography.headlineSmall)
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            StockBadge(product.inStock, product.availabilityLabel)
                            product.category?.let { category ->
                                Text(
                                    category.name ?: category.slug,
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        MetaText(
                            product.viewCount.takeIf { it > 0 }?.let { "$it views" },
                            Dates.timeAgo(product.publishedAt)?.let { "listed $it" },
                        )

                        Card(
                            modifier = Modifier.fillMaxWidth().clickable { onOpenStore(product.store.slug) },
                            shape = RoundedCornerShape(20.dp),
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLowest),
                            border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                        ) {
                            Row(
                                Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp),
                            ) {
                                StoreLogo(context, product.store.logoUrl)
                                Column(Modifier.weight(1f)) {
                                    Text(product.store.title, style = MaterialTheme.typography.titleSmall)
                                    Text(
                                        listOfNotNull(product.store.city, "${product.store.productCount} products").joinToString(" · "),
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                                Text("View store", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                            }
                        }

                        if (product.details.isNotEmpty()) {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                product.details.forEach { detail ->
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(
                                            detail.label,
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                        Text(detail.value, style = MaterialTheme.typography.bodyMedium)
                                    }
                                }
                            }
                        }

                        product.description?.takeIf { it.isNotBlank() }?.let { description ->
                            Text(description, style = MaterialTheme.typography.bodyMedium)
                        }

                        if (product.inStock) {
                            Button(
                                onClick = { product.whatsapp.url?.let { Links.open(context, it) } },
                                enabled = product.whatsapp.url != null,
                                modifier = Modifier.fillMaxWidth().height(52.dp),
                                shape = RoundedCornerShape(50),
                                colors = ButtonDefaults.buttonColors(containerColor = WhatsAppGreenDeep, contentColor = Color.White),
                            ) {
                                Text("${product.ctaLabel ?: "Order"} on WhatsApp · ${product.priceLabel}", style = MaterialTheme.typography.titleMedium)
                            }
                        } else {
                            OutlinedButton(
                                onClick = { product.whatsapp.url?.let { Links.open(context, it) } },
                                enabled = product.whatsapp.url != null,
                                modifier = Modifier.fillMaxWidth().height(52.dp),
                                shape = RoundedCornerShape(50),
                                border = androidx.compose.foundation.BorderStroke(1.dp, ng.name.bizz.app.ui.theme.BizzNavy),
                            ) {
                                Text("${product.ctaLabel ?: "Ask about restock"} on WhatsApp", style = MaterialTheme.typography.titleMedium, color = ng.name.bizz.app.ui.theme.BizzNavy)
                            }
                        }
                        OutlinedButton(
                            onClick = { Links.open(context, product.webUrl) },
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(50),
                        ) {
                            Text("View on bizz.name.ng")
                        }
                    }

                    NativeAdCard(modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))

                    if (detail.data.related.isNotEmpty()) {
                        SectionTitle("More from this store")
                        Column(Modifier.padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            detail.data.related.chunked(2).forEach { pair ->
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    pair.forEach { card ->
                                        ProductCardView(
                                            product = card,
                                            saved = card.id in savedIds,
                                            onOpen = onOpenProduct,
                                            onToggleSave = viewModel::toggleSave,
                                            modifier = Modifier.weight(1f),
                                        )
                                    }
                                    if (pair.size == 1) Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }
                    Spacer(Modifier.navigationBarsPadding().height(48.dp))
                }
            }
        }
    }
}

@Composable
private fun PhotoPager(context: android.content.Context, urls: List<String>, name: String) {
    if (urls.isEmpty()) {
        Box(
            Modifier
                .fillMaxWidth()
                .aspectRatio(1f)
                .background(MaterialTheme.colorScheme.surfaceContainerHigh),
        )
        return
    }
    val pagerState = rememberPagerState(pageCount = { urls.size })
    Box {
        HorizontalPager(state = pagerState, modifier = Modifier.fillMaxWidth().aspectRatio(1f)) { page ->
            AsyncImage(
                model = ImageRequest.Builder(context).data(urls[page]).crossfade(true).build(),
                contentDescription = name,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
        if (urls.size > 1) {
            Row(
                Modifier
                    .align(Alignment.BottomCenter)
                    .padding(12.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                repeat(urls.size) { index ->
                    Box(
                        Modifier
                            .size(if (index == pagerState.currentPage) 8.dp else 6.dp)
                            .clip(CircleShape)
                            .background(if (index == pagerState.currentPage) Color.White else Color.White.copy(alpha = 0.5f)),
                    )
                }
            }
        }
    }
}

@Composable
private fun StoreLogo(context: android.content.Context, url: String?) {
    Box(
        Modifier
            .size(44.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceContainerHigh),
        contentAlignment = Alignment.Center,
    ) {
        if (url != null) {
            AsyncImage(
                model = ImageRequest.Builder(context).data(url).crossfade(true).build(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}
